// Calendar minutes are in Malaysia time, relative to the start of a production day.
function completion(i) {
  const remaining = jobs[i].qty - jobs[i].done;
  const day0 = Math.floor((snapshot - 480) / 1440);
  const daily = sum(range(7), (j) => production(day0 - 1 - j, i).actual) / 7;
  const mins = Math.ceil((1440 * remaining) / daily);
  return {
    remaining,
    daily,
    mins,
    eta: currentStops[i] ? null : stamp(snapshot + mins),
  };
}
function etaLabel(i) {
  const estimate = completion(i);
  return estimate.eta
    ? estimate.eta.slice(5) + " MYT"
    : "Paused · awaiting restart";
}
const station = [
  "Feeder",
  "Material supply",
  "Printer",
  "Placement head",
  "AOI",
  "Pick and place",
  "Conveyor",
  "Reflow oven",
];
const states = ["Running", "Downtime", "Changeover", "Planned maintenance"];
function intervals(record, d) {
  const blocks = [];
  const origin = d.n * 1440 + 480;
  equipment(d).forEach((e, j) => {
    const start = origin + j * 720,
      end = start + e.planned;
    const stop = record.stops.find((s) => s.start >= start && s.start < end);
    function add(a, b, kind, info = "") {
      if (b > a) blocks.push({ a, b, kind, info });
    }
    if (stop) {
      add(start, stop.start, 0);
      add(
        stop.start,
        stop.end,
        1,
        station[reasons.indexOf(stop.reason)] +
          " · " +
          stop.reason +
          " · ~" +
          fmt((stop.min * e.good) / e.run) +
          " PCBs lost",
      );
      add(stop.end, end, 0);
    } else add(start, end, 0);
    // Scheduled non-production time remains outside the OEE denominator.
    const split = end + Math.round((start + 720 - end) * 0.45);
    add(end, split, 2);
    add(split, start + 720, 3);
  });
  return blocks;
}
function renderTimeline() {
  const j = Number($("timelineDate").value);
  const origin = (model.start + j) * 1440 + 480;
  const all = [];
  const header = range(13)
    .map(
      (k) =>
        "<span>" + String((8 + 2 * k) % 24).padStart(2, "0") + ":00</span>",
    )
    .join("");
  $("timeTracks").innerHTML =
    '<div class="ticks">' +
    header +
    "</div>" +
    model.records
      .map((r) => {
        const blocks = intervals(r, r.days[j]);
        return `<div class="lane"><button onclick="details(${r.i})">${name(r.i)}</button><div>${blocks
          .map((b) => {
            const hint = [
              name(r.i),
              states[b.kind],
              stamp(b.a) + " – " + stamp(b.b) + " MYT",
              minutes(b.b - b.a),
              b.info,
            ]
              .filter(Boolean)
              .join(" · ");
            const id = all.push(hint) - 1;
            return `<button aria-label="${hint}" class="state${b.kind}" data-tip="${id}" style="width:${(100 * (b.b - b.a)) / 1440}%"></button>`;
          })
          .join("")}</div></div>`;
      })
      .join("");
  $("timeInfo").textContent =
    "Hover or tap a segment for start, end and duration. Night shift continues past midnight.";
  $("timeTracks")
    .querySelectorAll("[data-tip]")
    .forEach((el) => {
      el.onclick =
        el.onfocus =
        el.onmouseenter =
          () => {
            $("timeInfo").textContent = all[el.dataset.tip];
          };
    });
}
function hourlyOutput(records) {
  const data = range(24).map((h) => {
    const label = String((h + 8) % 24).padStart(2, "0");
    return {
      actual: 0,
      target: 0,
      short: label,
      label,
      full: label + ":00–" + String((h + 9) % 24).padStart(2, "0") + ":00",
    };
  });
  for (const r of records)
    for (const d of r.days) {
      const blocks = intervals(r, d).filter((b) => b.kind === 0);
      equipment(d).forEach((e, j) => {
        const origin = d.n * 1440 + 480 + j * 720;
        // Rounding cumulative production conserves every board at the shift boundary.
        for (let h = 0; h < 12; h++) {
          const entry = data[j * 12 + h];
          const elapsed = (t) =>
            sum(blocks, (b) =>
              Math.max(0, Math.min(t, b.b) - Math.max(origin, b.a)),
            );
          const actual = (t) =>
            Math.round((e.good * elapsed(origin + t)) / e.run);
          const target = (t) =>
            Math.round((d.target / 2) * Math.min(1, t / e.planned));
          entry.actual += actual((h + 1) * 60) - actual(h * 60);
          entry.target += target((h + 1) * 60) - target(h * 60);
        }
      });
    }
  return data;
}
function pareto(records) {
  const causes = reasons
    .map((reason) => ({
      reason,
      min: sum(
        records.flatMap((r) => r.stops).filter((s) => s.reason === reason),
        (s) => s.min,
      ),
    }))
    .filter((r) => r.min)
    .sort((a, b) => b.min - a.min);
  const total = sum(causes, (c) => c.min);
  let cumulative = 0;
  return causes.map((r) => ({
    ...r,
    cumulative: (100 * (cumulative += r.min)) / total,
  }));
}
function operations() {
  const records = model.records;
  $("timelineDate").innerHTML = records[0].days
    .map(
      (d, j) =>
        `<option value="${j}">${weekDays[d.n - monday(d.n)]} · ${date(d.n)}</option>`,
    )
    .join("");
  $("timelineDate").value = String(selected - model.start);
  $("timelineDate").disabled = !weekly;
  $("timelineDate").onchange = renderTimeline;
  renderTimeline();
  model.hours = hourlyOutput(records);
  $("hourNote").textContent =
    (weekly
      ? "Seven days combined by clock hour"
      : "Production day from 08:00 to 08:00") + " · MYT · Simulated PCBs";
  const ranked = pareto(records);
  const points = ranked
    .map((c, i) => c.cumulative + "," + (i + 0.5) * 36)
    .join(" ");
  $("pareto").innerHTML = ranked.length
    ? `<div class="causes">${ranked.map((r) => `<div><span>${r.reason}</span><div><i style="width:${(100 * r.min) / ranked[0].min}%"></i></div><b>${fmt(r.min)}m</b><small>${pct(r.cumulative)}</small></div>`).join("")}<svg viewBox="0 0 100 ${36 * ranked.length}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}" fill="none" stroke="#ffca7d" stroke-width="2" vector-effect="non-scaling-stroke"/></svg></div>`
    : "No downtime in this period.";
  const eq = aggregate(records.map((r) => r.eq));
  $("yieldScore").textContent = eq.quality.toFixed(2) + "%";
  $("yieldCount").textContent =
    fmt(eq.good) +
    " first-pass good / " +
    fmt(eq.count) +
    " inspected · " +
    fmt(eq.rejects) +
    " failed";
  $("yieldLines").innerHTML = records
    .map((r) => {
      const m = r.eq;
      return `<button onclick="details(${r.i})"><span>${name(r.i)}</span><span class="yieldTrack"><i style="width:${m.quality}%"></i></span><strong>${m.quality.toFixed(2)}%</strong><small>${fmt(m.rejects)} failed</small></button>`;
    })
    .join("");
  const shiftData = records.flatMap((r) => r.days.map(equipment));
  $("yieldShifts").innerHTML = ["Day", "Night"]
    .map(
      (s, j) =>
        `<span>${s} shift <b>${aggregate(shiftData.map((a) => a[j])).quality.toFixed(2)}%</b></span>`,
    )
    .join("");
}
