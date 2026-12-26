"use strict";
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString("en-US");
const diff = (n) => (n > 0 ? "+" : "") + fmt(n);
const pct = (n) => n.toFixed(1) + "%";
const range = (n) => Array.from({ length: n }, (_, i) => i);
const day = 86400000;
const iso = (n) => new Date(n * day).toISOString().slice(0, 10);
const date = (n, style = { day: "numeric", month: "short" }) =>
  new Date(n * day).toLocaleDateString("en-GB", { timeZone: "UTC", ...style });
const monday = (n) => n - ((n + 3) % 7);
// MYT wall-clock minutes. Production days start at 08:00.
const snapshot = Math.floor(Date.now() / 60000) + 480;
const stamp = (t) =>
  new Date(t * 60000).toISOString().slice(0, 16).replace("T", " ");
let selected = Math.floor((snapshot - 480) / 1440) - 1;
const lastDay = selected + 6 - (selected - monday(selected)),
  firstDay = lastDay - 7 * 52 + 1;
const plans = [4800, 5400, 4200, 6000, 5100, 4500, 5700, 4800];
const lines = range(plans.length);
const name = (i) => "SMT-0" + (i + 1);
const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
let weekly = false,
  line = -1,
  sortKey = 0,
  asc = true,
  model;
$("date").min = iso(firstDay);
$("date").max = iso(lastDay);
lines.forEach((i) => $("line").add(new Option(name(i), String(i))));
// Deterministic per-line, per-date records. Repeated visits produce identical counts.
function plan(n, i) {
  const weekday = n - monday(n);
  return (
    Math.round(
      (plans[i] * (weekday === 6 ? 0.72 : weekday === 5 ? 0.88 : 1)) / 100,
    ) * 100
  );
}
function production(n, i) {
  let seed = (n * 36571 + i * 82739) >>> 0;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const target = plan(n, i);
  const rate =
    [1.04, 0.98, 0.92, 1.03, 1.06, 0.91, 1.02, 0.99][i] +
    (random() - 0.5) * 0.15;
  const shifts = [1.012, 0.988].map((k) =>
    Math.round((target / 2) * rate * (k + (random() - 0.5) * 0.075)),
  );
  return { n, i, target, shifts, actual: shifts[0] + shifts[1] };
}
function sum(rows, f) {
  return rows.reduce((v, r) => v + f(r), 0);
}
function total(rows) {
  const actual = sum(rows, (r) => r.actual),
    target = sum(rows, (r) => r.target);
  return {
    actual,
    target,
    gap: actual - target,
    rate: (100 * actual) / target,
  };
}
function period(n) {
  const start = weekly ? monday(n) : n;
  const dates = range(weekly ? 7 : 1).map((i) => start + i);
  const records = (line < 0 ? lines : [line]).map((i) => {
    const days = dates.map((d) => production(d, i));
    return {
      i,
      days,
      eq: aggregate(days.flatMap(equipment)),
      ...total(days),
      parts: weekly ? days.map((d) => d.actual) : days[0].shifts,
    };
  });
  return {
    start,
    records,
    ...total(records),
    met: records.filter((r) => r.gap >= 0).length,
  };
}
const icons = [
  "M3 8l9-5 9 5v9l-9 5-9-5zM3 8l9 5 9-5M12 13v9M8 6l9 5",
  "M12 2a10 10 0 1 0 .01 0M12 7a5 5 0 1 0 .01 0M12 12l9-9",
  "M4 20L20 4M6 3a3 3 0 1 0 .01 0M18 15a3 3 0 1 0 .01 0",
  "M3 13l6 6L21 5",
];
function card(i, title, value, note, values, color) {
  const low = Math.min(...values),
    span = Math.max(...values) - low || 1;
  const path = values
    .map(
      (v, j) =>
        (j ? "L" : "M") + (3 + j * 15) + " " + (33 - (25 * (v - low)) / span),
    )
    .join(" ");
  return `<article><div class="caption"><span class="ico" style="background:${color}13;color:${color}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9"><path d="${icons[i]}"/></svg></span>${title}</div><div class="value">${value}</div><small>${note}</small><svg class="spark" viewBox="0 0 97 40" aria-hidden="true"><path d="${path} L93 39 H3 Z" fill="${color}" opacity=".07"/><path d="${path}" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" fill="none"/><circle cx="93" cy="${33 - (25 * (values[6] - low)) / span}" r="3" fill="${color}"/></svg></article>`;
}
// For every future weekday, only use observations available at the selected cutoff.
function estimate(i, n, cutoff) {
  const recent = n - 7 * Math.ceil((n - cutoff) / 7);
  const output = sum(
    range(4),
    (j) => (4 - j) * production(recent - j * 7, i).actual,
  );
  return Math.round(output / 10);
}
function predict(start, cutoff, records) {
  const dates = range(weekly ? 7 : 1).map((j) => start + j);
  const forecast = records.map(({ i }) => {
    const actual = sum(dates, (n) => estimate(i, n, cutoff));
    const target = sum(dates, (n) => plan(n, i));
    return { i, actual, target, gap: actual - target };
  });
  return { n: start, ...total(forecast), forecast };
}
function analyze() {
  const step = weekly ? 7 : 1;
  const start = model.start,
    end = start + step - 1;
  const next = predict(end + 1, end, model.records);
  const past = range(weekly ? 8 : 14)
    .map((j) => {
      const n = start - j * step;
      return { n, ...period(n) };
    })
    .reverse();
  const future = range(weekly ? 2 : 7).map((j) =>
    predict(end + 1 + j * step, end, model.records),
  );
  const error =
    sum(past, (r) =>
      Math.abs(r.actual - predict(r.n, r.n - 1, model.records).actual),
    ) / past.length;
  model.next = next.actual;
  model.expectedGap = next.gap;
  model.series = [...past, ...future];
  model.records.forEach((r, j) => {
    r.next = next.forecast[j].actual;
    r.expectedGap = next.forecast[j].gap;
    r.change = r.actual - past.at(-2).records[j].actual;
  });
  const unit = weekly ? "week" : "day";
  const worse = next.forecast
    .filter((f) => f.gap < 0)
    .sort((a, b) => a.gap - b.gap);
  $("span").textContent =
    past.length +
    " " +
    unit +
    "s of history · " +
    future.length +
    " " +
    unit +
    "s projected · PCBs";
  $("futureDate").textContent =
    date(end + 1) + (weekly ? " – " + date(end + 7) : "");
  $("forecastTitle").textContent = weekly
    ? "Next week forecast"
    : "Next day forecast";
  $("summary").innerHTML =
    `<div class="value">${fmt(next.actual)} <em>PCBs</em></div>
 <div class="pair"><span>Planned output</span><strong>${fmt(next.target)}</strong></div>
 <div class="pair"><span>Predicted variance</span><strong class="${next.gap < 0 ? "low" : "good"}">${diff(next.gap)} · ${pct(next.rate)} of target</strong></div>
 <div class="alert">${worse.length ? `<b class="low">${worse.length} of ${model.records.length} lines forecast below target</b><br>${name(worse[0].i)} has the largest projected shortfall of ${fmt(-worse[0].gap)} PCBs.` : '<b class="good">All selected lines forecast on target</b>'}</div>
 <small>Mean absolute error · ${fmt(error)} PCBs / ${unit}</small>`;
  $("method").textContent =
    "For each line, the last four matching weekdays receive weights of 40%, 30%, 20% and 10%, newest first. Weekly estimates sum seven daily estimates. Error compares forecasts to simulated output over the previous " +
    past.length +
    " " +
    unit +
    "s, using only earlier records for each estimate. These figures are for demonstration.";
  const shifts = [0, 1].map((j) =>
    sum(model.records, (r) => sum(r.days, (d) => d.shifts[j])),
  );
  $("shifts").innerHTML = shifts
    .map(
      (v, j) =>
        `<div class="shift"><div class="pair"><span>${j ? "Night" : "Day"} shift</span><strong>${fmt(v)}</strong></div><div class="track"><div style="width:${Math.min(100, (200 * v) / model.target)}%"></div></div><div class="pair"><small>Target ${fmt(model.target / 2)}</small><b class="${v < model.target / 2 ? "low" : "good"}">${pct((200 * v) / model.target)} · ${diff(v - model.target / 2)}</b></div></div>`,
    )
    .join("");
  const lead = shifts[0] - shifts[1];
  $("shiftNote").textContent =
    lead === 0
      ? "Both shifts produced equal output."
      : (lead > 0 ? "Day" : "Night") +
        " shift produced " +
        fmt(Math.abs(lead)) +
        " more PCBs than the " +
        (lead > 0 ? "night" : "day") +
        " shift.";
}

const status = (r) => (r.gap >= 0 ? "On target" : "Below target");
const reasons = [
  "Feeder jam",
  "Material shortage",
  "Printer alignment",
  "Nozzle cleaning",
  "AOI inspection hold",
  "Placement fault",
  "Conveyor blockage",
  "Reflow alarm",
];
const currentStops = {
  2: { reason: reasons[0], min: 18 },
  5: { reason: reasons[1], min: 36 },
};
function machine(i) {
  const stop = currentStops[i];
  return stop
    ? `<span class="tag stop">Down · ${stop.min}m</span><small>${stop.reason}</small><small>Since ${stamp(snapshot - stop.min)} MYT</small>`
    : '<span class="tag good">Running</span>';
}
// Allocate each shift's simulated downtime exactly once.
function stopData(r) {
  const stops = r.days.flatMap((d) =>
    equipment(d).flatMap((e, j) => {
      const min = e.planned - e.run;
      if (!min) return [];
      const reason =
        reasons[
          (d.i * 3 + Math.floor(d.n / 4) + j * (1 + (d.i % 3))) % reasons.length
        ];
      const shiftStart = d.n * 1440 + 480 + j * 720;
      const start =
        shiftStart +
        15 +
        ((d.n * 37 + d.i * 83 + j * 197) % (e.planned - min - 15));
      return [
        {
          i: d.i,
          date: iso(d.n),
          shift: j ? "Night" : "Day",
          reason,
          min,
          start,
          end: start + min,
        },
      ];
    }),
  );
  const totals = new Map();
  for (const stop of stops)
    totals.set(stop.reason, (totals.get(stop.reason) || 0) + stop.min);
  const causes = [...totals].sort((a, b) => b[1] - a[1]);
  return { stops, causes };
}
function logTable(events) {
  if (!events.length) return "<p>No stops recorded in this period.</p>";
  return `<div class="scroll events"><table><thead><tr><th>Line</th><th>From · MYT</th><th>To · MYT</th><th>Duration</th><th>Reason</th><th>Shift</th><th>Production date</th></tr></thead><tbody>${events.map((e) => `<tr><td>${name(e.i)}</td><td>${stamp(e.start)}</td><td>${stamp(e.end)}</td><td class="low">${minutes(e.min)}</td><td>${e.reason}</td><td>${e.shift}</td><td>${e.date}</td></tr>`).join("")}</tbody></table></div>`;
}
const reportEvents = () =>
  model.records.flatMap((r) => r.stops).sort((a, b) => b.start - a.start);
$("showLog").onclick = () => {
  const events = reportEvents();
  $("logTitle").textContent = "Downtime · " + $("period").textContent;
  $("logBody").innerHTML =
    `<p>${events.length} stops · ${minutes(sum(events, (e) => e.min))} total · ${line < 0 ? "All lines" : name(line)}</p>` +
    logTable(events);
  $("logDialog").showModal();
};
$("closeLog").onclick = () => $("logDialog").close();
$("downloadLog").onclick = () => {
  const csv = [
    [
      "Source",
      "Line",
      "Production date",
      "Shift",
      "From MYT",
      "To MYT",
      "Minutes",
      "Reason",
    ],
    ...reportEvents().map((e) => [
      "Demo",
      name(e.i),
      e.date,
      e.shift,
      stamp(e.start),
      stamp(e.end),
      e.min,
      e.reason,
    ]),
  ]
    .map((r) => r.join(","))
    .join("\r\n");
  download(csv, "SMT-stops-");
};
function tableData() {
  const heads = [
    "Line",
    "Current WO / Part no. / ETA",
    "State now",
    "Downtime / Top reason",
    ...(weekly ? weekDays : ["Day shift", "Night shift"]),
    "Target",
    "Actual",
    "Variance",
    "Attainment",
    weekly ? "Next week" : "Next day",
    "Forecast gap",
    "Status",
  ];
  const vals = (r) => [
    name(r.i),
    jobs[r.i].order,
    currentStops[r.i]?.min || 0,
    r.eq.down,
    ...r.parts,
    r.target,
    r.actual,
    r.gap,
    r.rate,
    r.next,
    r.expectedGap,
    status(r),
  ];
  const records = model.records.slice().sort((a, b) => {
    const x = vals(a)[sortKey],
      y = vals(b)[sortKey];
    return (
      (asc ? 1 : -1) * (typeof x === "string" ? x.localeCompare(y) : x - y)
    );
  });
  return { heads, records, vals };
}
function renderTable() {
  const { heads, records } = tableData();
  $("asOf").textContent = stamp(snapshot) + " MYT";
  const downCount = records.filter((r) => currentStops[r.i]).length;
  $("running").textContent =
    records.length -
    downCount +
    " running · " +
    downCount +
    " down now · " +
    $("period").textContent +
    " report";
  function row(r, all = false) {
    const job = jobs[r.i],
      cause = r.causes?.[0];
    const info = all
      ? `<td>—</td><td>—</td><td class="info">${minutes(sum(records, (r) => r.eq.down))}</td>`
      : `<td class="info"><span class="wo">${job.order}</span><small>${job.part} · ${pct((100 * job.done) / job.qty)}</small><small>ETA · ${etaLabel(r.i)}</small></td>
 <td class="info">${machine(r.i)}</td>
 <td class="info">${cause ? `<button class="loss" onclick="details(${r.i})">${minutes(r.eq.down)}</button><small>${cause[0]} · ${cause[1]}m</small>` : "No stops"}</td>`;
    const cls = r.gap >= 0 ? "good" : "low";
    return `<tr><td>${all ? "Total" : `<button onclick="details(${r.i})">${name(r.i)} ↗</button>`}</td>${info}${r.parts.map((n) => "<td>" + fmt(n) + "</td>").join("")}<td>${fmt(r.target)}</td><td>${fmt(r.actual)}</td><td class="${cls}">${diff(r.gap)}</td><td><span class="meter ${cls}"><i style="width:${Math.min(100, r.rate)}%"></i></span><span class="rate">${pct(r.rate)}</span></td><td>${fmt(r.next)}</td><td class="${r.expectedGap < 0 ? "low" : "good"}">${diff(r.expectedGap)}</td><td><span class="tag ${cls}">${status(r)}</span></td></tr>`;
  }
  const combined = {
    ...model,
    parts: records[0].parts.map((_, i) => sum(records, (r) => r.parts[i])),
  };
  $("table").innerHTML =
    "<table><thead><tr>" +
    heads
      .map(
        (h, i) =>
          `<th tabindex="0" aria-sort="${sortKey === i ? (asc ? "ascending" : "descending") : "none"}">${h}${sortKey === i ? (asc ? " ↑" : " ↓") : ""}</th>`,
      )
      .join("") +
    "</tr></thead><tbody>" +
    records.map((r) => row(r)).join("") +
    "</tbody>" +
    (records.length > 1 ? "<tfoot>" + row(combined, true) + "</tfoot>" : "") +
    "</table>";
  $("table")
    .querySelectorAll("th")
    .forEach((th, i) => {
      th.onclick = () => {
        asc = sortKey === i ? !asc : true;
        sortKey = i;
        renderTable();
      };
      th.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          th.click();
          $("table").querySelectorAll("th")[i].focus();
        }
      };
    });
}
// The existing output is first-pass good count. Simulate losses separately,
// keeping the ideal cycle fixed per line and both shifts physically possible.
function equipment(d) {
  const cycle = 1080 / plans[d.i]; // minutes per PCB
  return d.shifts.map((good, s) => {
    const noise = (k) =>
      0.5 + 0.5 * Math.sin((d.n * 17 + d.i * 149 + s * 79) * k);
    const planned = Math.round(
      (d.target / plans[d.i]) * (622 + 42 * noise(0.13)),
    );
    const rejects = Math.round(good * (0.004 + 0.024 * noise(0.27)));
    const count = good + rejects;
    const run = Math.max(
      Math.ceil(count * cycle),
      Math.round(planned * (0.86 + 0.12 * noise(0.61))),
    );
    return {
      calendar: 720,
      planned,
      run,
      good,
      rejects,
      count,
      ideal: cycle * count,
      productive: cycle * good,
    };
  });
}
function aggregate(entries) {
  const m = {};
  for (const key of [
    "calendar",
    "planned",
    "run",
    "good",
    "rejects",
    "count",
    "ideal",
    "productive",
  ])
    m[key] = sum(entries, (e) => e[key]);
  return {
    ...m,
    down: m.planned - m.run,
    util: (100 * m.planned) / m.calendar,
    running: (100 * m.run) / m.calendar,
    availability: (100 * m.run) / m.planned,
    performance: (100 * m.ideal) / m.run,
    quality: (100 * m.good) / m.count,
    oee: (100 * m.productive) / m.planned,
  };
}
const minutes = (v) =>
  Math.floor(v / 60) + "h " + String(v % 60).padStart(2, "0") + "m";
const metrics = [
  ["util", "Utilization"],
  ["running", "Run share"],
  ["availability", "Availability"],
  ["performance", "Performance"],
  ["quality", "Quality"],
  ["oee", "OEE"],
];
function meter(v, color) {
  return `<div class="gauge" style="--color:${color}"><strong>${pct(v)}</strong><div><i style="width:${v}%"></i></div></div>`;
}
function trendCell(series) {
  const points = series.map((v, i) => [i * 14 + 3, 31 - (v - 60) * 0.69]);
  const last = points.at(-1);
  return `<svg width="92" height="34" viewBox="0 0 92 34" role="img" aria-label="OEE ${series.map(pct).join(", ")}"><title>${series.map(pct).join(" → ")}</title><polyline points="${points.join(" ")}" fill="none" stroke="#52dba3" stroke-width="2"/><circle cx="${last[0]}" cy="${last[1]}" r="3" fill="#52dba3"/></svg>`;
}
// Static demo snapshot, separate from the selected reporting period.
const jobs = [
  ["WO-260481", "PCBA-1032-A", 3840, 6000],
  ["WO-260482", "PCBA-2045-B", 5200, 8000],
  ["WO-260483", "PCBA-3081-C", 1260, 5000],
  ["WO-260484", "PCBA-4017-A", 7620, 9000],
  ["WO-260485", "PCBA-1032-A", 4290, 5500],
  ["WO-260486", "PCBA-5019-D", 960, 4000],
  ["WO-260487", "PCBA-6082-B", 5180, 7000],
  ["WO-260488", "PCBA-7093-C", 2970, 4500],
].map(([order, part, done, qty]) => ({ order, part, done, qty }));
function jobInfo(i) {
  const { order, part, done, qty } = jobs[i],
    rate = (100 * done) / qty;
  return `<span class="flex"><strong>Current order · Demo</strong><span>${machine(i)}</span></span>
 <span class="flex"><small>Work order</small><b>${order}</b></span>
 <span class="flex"><small>Part number</small><b>${part}</b></span>
 <span class="flex"><small>Estimated finish</small><b>${etaLabel(i)}</b></span><span class="flex"><small>Remaining</small><b>${fmt(completion(i).remaining)} PCBs</b></span><span class="track"><i style="width:${rate}%"></i></span>
 <span class="flex"><small>${fmt(done)} / ${fmt(qty)} PCBs</small><strong>${pct(rate)}</strong></span>`;
}
function lineHealth() {
  const rows = model.records;
  rows.forEach((r) => Object.assign(r, stopData(r)));
  for (const r of rows) {
    r.history = range(7).map((j) => {
      const length = weekly ? 7 : 1;
      return aggregate(
        range(length).flatMap((k) =>
          equipment(production(model.start - (6 - j) * length + k, r.i)),
        ),
      ).oee;
    });
  }
  const all = aggregate(rows.map((r) => r.eq));
  const weakest = rows.reduce((a, b) => (a.eq.oee < b.eq.oee ? a : b));
  $("healthSummary").innerHTML = [
    ["Utilization", pct(all.util), "Planned ÷ calendar time"],
    ["Run share", pct(all.running), minutes(all.run) + " running"],
    ["Overall OEE", pct(all.oee), "Weighted by planned time"],
    [
      "Downtime",
      minutes(all.down),
      rows.length === 1
        ? name(weakest.i)
        : "Lowest OEE · " + name(weakest.i) + " (" + pct(weakest.eq.oee) + ")",
    ],
  ]
    .map(
      ([k, v, n]) =>
        `<div><small>${k}</small><b>${v}</b><small>${n}</small></div>`,
    )
    .join("");
  const heads = [
    "Line",
    "Utilization",
    "OEE",
    "Last 7 " + (weekly ? "weeks" : "days"),
    "Availability",
    "Performance",
    "Quality / FPY",
    "Run share",
    "Planned",
    "Running",
    "Downtime",
    "Rejects",
  ];
  $("equipment").innerHTML =
    "<table><thead><tr>" +
    heads.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map((r) => {
        const m = r.eq;
        return `<tr><td><button onclick="details(${r.i})">${name(r.i)} ↗</button></td><td>${meter(m.util, "#8aaafa")}</td><td>${meter(m.oee, "#52dba3")}</td><td>${trendCell(r.history)}</td><td>${pct(m.availability)}</td><td>${pct(m.performance)}</td><td>${m.quality.toFixed(2) + "%"}</td><td>${pct(m.running)}</td><td>${minutes(m.planned)}</td><td>${minutes(m.run)}</td><td>${minutes(m.down)}</td><td>${fmt(m.rejects)}</td></tr>`;
      })
      .join("") +
    "</tbody></table>";
}
function equipmentDetails(r) {
  const data = weekly
    ? r.days.map((d) => aggregate(equipment(d)))
    : equipment(r.days[0]).map((s) => aggregate([s]));
  const heads = [
    "Period",
    "Utilization",
    "OEE",
    "Planned",
    "Running",
    "Downtime",
    "Rejects",
    "Availability",
    "Performance",
    "Quality / FPY",
  ];
  $("equipmentDetails").innerHTML =
    `<h2>Equipment effectiveness</h2><p>Ideal cycle ${(64800 / plans[r.i]).toFixed(2)} s/PCB · ${fmt(r.eq.good)} good of ${fmt(r.eq.count)} total PCBs</p><div class="scroll"><table><thead><tr>${heads.map((h) => "<th>" + h + "</th>").join("")}</tr></thead><tbody>${data.map((m, j) => "<tr>" + [weekly ? date(r.days[j].n) : j ? "Night" : "Day", pct(m.util), pct(m.oee), minutes(m.planned), minutes(m.run), minutes(m.down), fmt(m.rejects), pct(m.availability), pct(m.performance), m.quality.toFixed(2) + "%"].map((x) => "<td>" + x + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`;
}

function details(i) {
  const r = model.records.find((r) => r.i === i);
  $("detailTitle").textContent = name(i) + " · " + fmt(r.actual) + " PCBs";
  $("detailInfo").textContent =
    $("period").textContent + " · " + pct(r.rate) + " of target";
  const data = weekly
    ? r.days.map((d) => [
        date(d.n),
        ...d.shifts,
        d.target,
        d.actual,
        d.actual - d.target,
      ])
    : r.parts.map((v, j) => [
        j ? "Night" : "Day",
        r.target / 2,
        v,
        v - r.target / 2,
      ]);
  const heads = weekly
    ? ["Date", "Day", "Night", "Target", "Actual", "Variance"]
    : ["Shift", "Target", "Actual", "Variance"];
  $("detailTable").innerHTML =
    "<table><thead><tr>" +
    heads.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    data
      .map(
        (a) =>
          "<tr>" +
          a
            .map(
              (v, j) =>
                "<td>" +
                (j === 0 ? v : j === a.length - 1 ? diff(v) : fmt(v)) +
                "</td>",
            )
            .join("") +
          "</tr>",
      )
      .join("") +
    "</tbody></table>";
  $("detailInfo").textContent +=
    " · " +
    diff(r.change) +
    " vs previous " +
    (weekly ? "week" : "day") +
    " · Forecast " +
    fmt(r.next) +
    " PCBs (" +
    diff(r.expectedGap) +
    " vs plan)";
  $("currentJob").className = "job";
  const risk = orderRisk(i);
  $("currentJob").innerHTML =
    jobInfo(i) +
    `<div class="flex"><small>Due · MYT</small><b>${risk.due}</b></div><div class="flex"><small>Delivery</small><b class="${risk.state === "On track" ? "good" : "low"}">${risk.state}${risk.eta ? " · " + minutes(Math.abs(risk.slack)) + (risk.slack < 0 ? " late" : " to spare") : ""}</b></div>`;
  $("stopLog").innerHTML =
    `<h2>Downtime · ${minutes(r.eq.down)}</h2>` +
    (r.stops.length
      ? `<p>${r.causes.map(([reason, m]) => reason + " · " + minutes(m)).join(" &nbsp; / &nbsp; ")}</p>${logTable(r.stops)}`
      : "<p>No stops recorded in this period.</p>");
  equipmentDetails(r);
  $("detail").showModal();
  $("detail").scrollTop = 0;
}
function draw(id, items, isBar) {
  if (!$(id).clientWidth) return;
  const box = $(id),
    w = box.clientWidth,
    h = w < 420 ? 211 : 248,
    x0 = 44,
    x1 = w - 10,
    y0 = 20,
    y1 = h - 31;
  const peak = Math.max(...items.flatMap((a) => [a.actual, a.target]));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
  const step = (Math.ceil((peak / 4 / magnitude) * 2) * magnitude) / 2;
  const lower = isBar
    ? 0
    : Math.max(
        0,
        Math.min(...items.flatMap((a) => [a.actual, a.target])) * 0.96,
      );
  const unit = isBar
    ? step
    : Math.max(50, Math.ceil((peak * 1.025 - lower) / 4 / 50) * 50);
  const floor = Math.floor(lower / 50) * 50;
  const y = (v) => y1 - ((v - floor) / (unit * 4)) * (y1 - y0);
  const dx = (x1 - x0) / items.length,
    x = (i) => x0 + dx * (i + 0.5);
  const bw = Math.min(54, dx * 0.56);
  let html = `<svg role="img" aria-label="${$(id === "hourBars" ? "hourTitle" : isBar ? "barTitle" : "trendTitle").textContent}" viewBox="0 0 ${w} ${h}">`;
  for (let j = 0; j <= 4; j++) {
    const v = floor + unit * j;
    html += `<path d="M${x0} ${y(v)}H${x1}" stroke="#2b3943" stroke-dasharray="3 3"/><text x="${x0 - 7}" y="${y(v) + 4}" text-anchor="end">${v >= 10000 ? v / 1000 + "k" : fmt(v)}</text>`;
  }
  const boundary = items.findIndex((a) => a.forecast);
  const path = (key, from, to) =>
    items
      .slice(from, to)
      .map((a, i) => (i ? "L" : "M") + x(i + from) + " " + y(a[key]))
      .join(" ");
  if (!isBar) {
    const cutoff = x(boundary) - dx / 2;
    html += `<defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#52dba3" stop-opacity=".25"/><stop offset="1" stop-color="#52dba3" stop-opacity=".01"/></linearGradient></defs>
 <rect x="${cutoff}" y="${y0}" width="${x1 - cutoff}" height="${y1 - y0}" fill="#83aaff0e"/>
 <path d="M${cutoff} ${y0} V${y1}" stroke="#7292bd" stroke-dasharray="3 4"/>
 <path d="${path("actual", 0, boundary)}V${y1}H${x(0)}Z" fill="url(#fade)"/>
 <path d="${path("target", 0)}" stroke="#97a6b6" stroke-width="1.7" stroke-dasharray="4 5" fill="none"/>
 <path d="${path("actual", 0, boundary)}" stroke="#52dba3" stroke-width="2.7" fill="none" stroke-linejoin="round"/>
 <path d="${path("actual", boundary - 1)}" stroke="#9ab9ff" stroke-width="2.5" stroke-dasharray="6 4" fill="none"/>`;
  }
  items.forEach((a, i) => {
    const cx = x(i),
      ty = y(a.target),
      ay = y(a.actual);
    if (isBar) {
      html += `<rect x="${cx - bw / 2}" y="${ay}" width="${bw}" height="${y1 - ay}" rx="4" fill="#50c896"/><path d="M${cx - bw * 0.69} ${ty}h${bw * 1.38}" stroke="#151e25" stroke-width="4"/><path d="M${cx - bw * 0.69} ${ty}h${bw * 1.38}" stroke="#d3dae4" stroke-width="2" stroke-dasharray="4 2"/>`;
      if (dx > 47)
        html += `<text class="num" text-anchor="middle" x="${cx}" y="${Math.min(ty, ay) - 8}">${fmt(a.actual)}</text>`;
    } else
      html += `<circle cx="${cx}" cy="${ay}" r="${w < 440 ? 2.5 : 3.5}" stroke="${a.forecast ? "#9ab9ff" : "#52dba3"}" stroke-width="1.7" fill="#151e25"/>`;
    const show = (isBar && id !== "hourBars") || i % Math.ceil(58 / dx) === 0;
    if (show)
      html += `<text text-anchor="middle" x="${Math.min(w - 22, cx)}" y="${h - 9}">${dx < 48 ? a.short : a.label}</text>`;
    html += `<rect class="hot" tabindex="0" role="button" aria-label="${a.full} ${a.forecast ? "predicted" : "actual"} ${a.actual} target ${a.target}" x="${cx - dx / 2}" y="0" width="${dx}" height="${y1}"/>`;
  });
  box.innerHTML = html + '</svg><div hidden class="tip"></div>';
  const tip = box.lastElementChild;
  box.querySelectorAll(".hot").forEach((el, i) => {
    const a = items[i];
    el.onmouseenter = el.onfocus = () => {
      tip.hidden = false;
      tip.style.left =
        Math.max(0, Math.min(w - 153, x(i) > w / 2 ? x(i) - 153 : x(i) + 8)) +
        "px";
      tip.innerHTML =
        "<strong>" +
        a.full +
        "</strong><br>" +
        (a.forecast ? "Forecast " : "Actual ") +
        fmt(a.actual) +
        "<br>Target " +
        fmt(a.target) +
        "<br>" +
        (a.target ? pct((100 * a.actual) / a.target) : "No target") +
        (!a.target ? "" : a.forecast ? " projected" : " achieved");
    };
    el.onmouseleave = el.onblur = () => (tip.hidden = true);
    el.onclick = () => {
      if (id === "hourBars" || a.forecast || a.n < firstDay) {
        el.onfocus();
        return;
      }
      tip.hidden = true;
      if (isBar) details(a.i);
      else {
        selected = a.n;
        refresh(true);
      }
    };
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.onclick();
      }
    };
  });
}
function charts() {
  draw("hourBars", model.hours, true);
  const records = model.records;
  const bars =
    line < 0
      ? records.map((r) => ({
          ...r,
          label: name(r.i),
          short: "0" + (r.i + 1),
          full: name(r.i),
        }))
      : weekly
        ? records[0].days.map((r, j) => ({
            ...r,
            label: weekDays[j],
            short: weekDays[j],
            full: date(r.n),
          }))
        : records[0].parts.map((actual, j) => ({
            actual,
            target: model.target / 2,
            label: j ? "Night shift" : "Day shift",
            full: j ? "Night shift" : "Day shift",
            i: line,
          }));
  $("barTitle").textContent =
    "Output by " + (line < 0 ? "line" : weekly ? "day" : "shift");
  draw("bars", bars, true);
  draw(
    "trend",
    model.series.map((r) => ({
      ...r,
      label: date(r.n),
      short: date(r.n),
      full: (weekly ? "Week of " : "") + date(r.n),
    })),
    false,
  );
}
function refresh(reset = false) {
  if (reset) {
    sortKey = 0;
    asc = true;
  }
  model = period(selected);
  const { start, actual, target, gap, rate, met, records } = model;
  const end = weekly ? start + 6 : start;
  $("date").value = iso(selected);
  $("period").textContent = weekly
    ? date(start) + " – " + date(end) + " " + iso(end).slice(0, 4)
    : date(start) + " " + iso(start).slice(0, 4);
  $("prev").disabled = start <= firstDay;
  $("next").disabled = end >= lastDay;
  $("daily").setAttribute("aria-pressed", !weekly);
  $("weekly").setAttribute("aria-pressed", weekly);
  $("subtitle").textContent =
    (line < 0 ? "All 8 SMT lines" : name(line)) +
    " · " +
    (weekly ? "Monday to Sunday" : "Day and night shifts") +
    " · Units in PCBs";
  const history = range(7).map((i) =>
    period(start - (6 - i) * (weekly ? 7 : 1)),
  );
  updateCards(history);
  analyze();
  lineHealth();
  operations();
  updateViews();
  charts();
  renderTable();
}
$("line").onchange = (e) => {
  line = +e.target.value;
  refresh(true);
};
$("date").onchange = (e) => {
  const d = e.target.valueAsNumber / day;
  if (d >= firstDay && d <= lastDay) selected = d;
  refresh();
};
$("daily").onclick = () => {
  weekly = false;
  refresh(true);
};
$("weekly").onclick = () => {
  weekly = true;
  refresh(true);
};
$("prev").onclick = () => {
  selected -= weekly ? 7 : 1;
  refresh();
};
$("next").onclick = () => {
  selected += weekly ? 7 : 1;
  refresh();
};
$("close").onclick = () => $("detail").close();
$("export").onclick = () => {
  const { heads, records, vals } = tableData();
  const rows = records.map((r) => [
    "Demo",
    iso(model.start),
    iso(model.start + (weekly ? 6 : 0)),
    name(r.i),
    jobs[r.i].order,
    jobs[r.i].part,
    jobs[r.i].done,
    jobs[r.i].qty,
    completion(r.i).eta || "Awaiting restart",
    completion(r.i).remaining,
    orderRisk(r.i).due,
    orderRisk(r.i).state,
    r.eq.quality.toFixed(2) + "%",
    currentStops[r.i] ? "Down" : "Running",
    currentStops[r.i]?.reason || "",
    currentStops[r.i] ? stamp(snapshot - currentStops[r.i].min) : "",
    stamp(snapshot),
    currentStops[r.i]?.min || 0,
    r.causes.map(([reason, m]) => reason + " (" + m + " min)").join("; "),
    ...metrics.map(([key]) => pct(r.eq[key])),
    r.eq.calendar,
    r.eq.planned,
    r.eq.run,
    r.eq.down,
    r.eq.rejects,
    r.eq.count,
    (64800 / plans[r.i]).toFixed(4),
    ...vals(r)
      .slice(4)
      .map((v, i) => (i === heads.length - 8 ? pct(v) : v)),
  ]);
  const csv = [
    [
      "Source",
      "Start",
      "End",
      "Line",
      "Current work order",
      "Current part number",
      "Current WO completed",
      "Current WO quantity",
      "Estimated finish MYT",
      "WO remaining",
      "Required finish MYT",
      "Delivery status",
      "FPY",
      "Current state",
      "Current stop reason",
      "Current stop start MYT",
      "Snapshot MYT",
      "Current stop min",
      "Period downtime by reason",
      ...metrics.map(([, label]) => label),
      "Calendar min",
      "Planned min",
      "Running min",
      "Downtime min",
      "Rejects",
      "Total boards",
      "Ideal sec per PCB",
      ...heads.slice(4),
    ],
    ...rows,
  ]
    .map((row) => row.join(","))
    .join("\r\n");
  download(csv, "SMT-");
};
function download(csv, prefix) {
  const a = document.createElement("a");
  a.download =
    prefix + (weekly ? "weekly" : "daily") + "-" + iso(model.start) + ".csv";
  a.href = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1200);
}
window.addEventListener("resize", charts);
refresh();
