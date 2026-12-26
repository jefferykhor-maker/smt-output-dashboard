"use strict";
const sections = [
  "Overview",
  "Production",
  "Equipment",
  "Downtime",
  "Quality",
  "Forecast",
];
const baseLimits = { minYield: 98, minOee: 80, minOut: 95, buffer: 60 };
let thresholds = { ...baseLimits },
  scope = "all",
  issues = [];
try {
  const stored = JSON.parse(localStorage.smtLimits || "{}");
  for (const key of Object.keys(baseLimits))
    if (
      Number.isFinite(stored[key]) &&
      stored[key] >= 0 &&
      stored[key] <= (key === "buffer" ? 1440 : 100)
    )
      thresholds[key] = stored[key];
} catch {}
const signals = [
  "M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z",
  "M3 21V9l6 4V9l6 4V4h5l1 17z",
  "M3 5h18v13H3zM8 22h8M12 18v4M6 12h3l2-4 3 7 2-3h2",
  "M12 2a10 10 0 1 0 .01 0M12 6v6l4 2",
  "M12 2l8 3v7q0 6-8 10-8-4-8-10V5zM8 12l3 3 5-6",
  "M3 18l6-7 4 3 8-10M14 4h7v7",
];
function icon(d) {
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${d}"/></svg>`;
}
function route() {
  const slug = location.hash.slice(1);
  const active = sections.find((n) => n.toLowerCase() === slug) || sections[0];
  const key = active.toLowerCase();
  document
    .querySelectorAll("[data-page]")
    .forEach((s) => (s.hidden = s.dataset.page !== key));
  document.querySelectorAll("#nav a").forEach((a) => {
    if (a.hash === "#" + key) {
      a.setAttribute("aria-current", "page");
      a.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else a.removeAttribute("aria-current");
  });
  $("heading").textContent =
    active === "Overview" ? "Production overview" : active;
  document.title = "SMT Pulse · " + active;
  if (active === "Overview") $("overviewChart").append($("trendPanel"));
  else $("forecastGrid").prepend($("trendPanel"));
  charts();
  window.scrollTo(0, 0);
}
function initViews() {
  $("nav").innerHTML = sections
    .map((n, i) => `<a href="#${n.toLowerCase()}">${icon(signals[i])}${n}</a>`)
    .join("");
  window.addEventListener("hashchange", route);
  $("wallBtn").onclick = () => {
    const down = model.records.filter((r) => currentStops[r.i]);
    $("monitor").innerHTML =
      `<p>${$("period").textContent} · ${$("plantTime").textContent}</p><div class="cards">${$("cards").innerHTML}</div>${fleetTable(model.records, true)}<p class="low">${down.map(({ i }) => name(i) + " · " + currentStops[i].reason + " · " + currentStops[i].min + "m").join("　") || "All selected lines running"}</p>`;
    $("wall").showModal();
  };
  $("openLog").onclick = () => $("showLog").click();
  $("allBtn").onclick = () => $("alerts").showModal();
  const fill = (values) =>
    Object.keys(baseLimits).forEach((k) => ($(k).value = values[k]));
  $("limitsBtn").onclick = () => {
    fill(thresholds);
    $("limits").showModal();
  };
  $("defaults").onclick = () => fill(baseLimits);
  $("limitForm").onsubmit = (e) => {
    e.preventDefault();
    Object.keys(baseLimits).forEach(
      (k) => (thresholds[k] = $(k).valueAsNumber),
    );
    try {
      localStorage.smtLimits = JSON.stringify(thresholds);
    } catch {
      $("limitsBtn").title = "Changes apply to this session only";
    }
    $("limits").close();
    updateViews();
  };
  document.querySelectorAll("[data-scope]").forEach(
    (b) =>
      (b.onclick = () => {
        scope = b.dataset.scope;
        renderFleet();
      }),
  );
  route();
}
function updateCards(history) {
  const eqs = history.map((h) => aggregate(h.records.map((r) => r.eq)));
  const eq = eqs.at(-1);
  const delta = 100 * (model.actual / history[5].actual - 1);
  const prior = " vs last " + (weekly ? "week" : "day");
  const change = (n, unit) =>
    `<b class="${n < 0 ? "low" : "good"}">${n > 0 ? "+" : ""}${n.toFixed(1)}${unit}</b>${prior}`;
  $("cards").innerHTML = [
    card(
      0,
      "Output · PCBs",
      fmt(model.actual),
      change(delta, "%"),
      history.map((h) => h.actual),
      "#52dba3",
    ),
    card(
      1,
      "Target attainment",
      pct(model.rate),
      fmt(model.target) + " planned · " + diff(model.gap),
      history.map((h) => h.rate),
      "#90b5ff",
    ),
    card(
      2,
      "Overall OEE",
      pct(eq.oee),
      change(eq.oee - eqs.at(-2).oee, " pp"),
      eqs.map((e) => e.oee),
      "#bfa7ff",
    ),
    card(
      3,
      "First pass yield",
      eq.quality.toFixed(2) + "%",
      fmt(eq.rejects) + " failed of " + fmt(eq.count),
      eqs.map((e) => e.quality),
      "#59d6c0",
    ),
  ].join("");
}
function orderRisk(i) {
  const estimate = completion(i);
  const due = [820, 540, 930, 305, 450, 1100, 710, 525][i];
  const slack = due - estimate.mins;
  return {
    ...estimate,
    due: stamp(snapshot + due),
    slack,
    state: !estimate.eta
      ? "Paused"
      : slack < 0
        ? "Late"
        : slack <= thresholds.buffer
          ? "At risk"
          : "On track",
  };
}
function collectIssues() {
  const result = [];
  for (const r of model.records) {
    const i = r.i,
      stop = currentStops[i],
      wo = orderRisk(i);
    const add = (severity, title, note) =>
      result.push({ i, severity, title, note });
    if (stop) add(0, stop.reason, "Down " + stop.min + " min · Snapshot");
    if (wo.state === "Late" || wo.state === "At risk")
      add(
        wo.slack < 0 ? 1 : 2,
        wo.slack < 0 ? "Expected late" : "Delivery at risk",
        jobs[i].order +
          " · " +
          minutes(Math.abs(wo.slack)) +
          " " +
          (wo.slack < 0 ? "late" : "to spare"),
      );
    for (const [key, v, min] of [
      ["FPY", r.eq.quality, thresholds.minYield],
      ["OEE", r.eq.oee, thresholds.minOee],
      ["Attainment", r.rate, thresholds.minOut],
    ]) {
      if (v < min)
        add(
          3,
          key + " below " + min + "%",
          v.toFixed(2) + "% · " + $("period").textContent,
        );
    }
  }
  return result.sort(
    (a, b) =>
      a.severity - b.severity ||
      (a.severity === 0
        ? currentStops[b.i].min - currentStops[a.i].min
        : a.severity < 3
          ? orderRisk(a.i).slack - orderRisk(b.i).slack
          : a.i - b.i),
  );
}
function issueList(items) {
  return (
    items
      .map(
        ({ i, severity, title, note }) =>
          `<button class="issue" onclick="details(${i})"><i class="${severity === 0 ? "redDot" : ""}"></i><span><strong>${name(i)} · ${title}</strong><small>${note}</small></span><b>›</b></button>`,
      )
      .join("") || "<p>No alerts for this selection.</p>"
  );
}
function fleetTable(records, wall = false) {
  if (!records.length)
    return '<p class="empty">No matching lines. Select All to show the full list.</p>';
  return `<table><thead><tr>${["Line", "Snapshot", "Current WO", "Output / target", "Attainment", "OEE", "FPY"].map((k) => "<th>" + k + "</th>").join("")}</tr></thead><tbody>${records
    .map((r) => {
      const { i, eq } = r,
        stop = currentStops[i];
      return `<tr><td>${wall ? name(i) : `<button onclick="details(${i})">${name(i)} ↗</button>`}</td>
 <td><span class="tag ${stop ? "stop" : "good"}">${stop ? "Down · " + stop.min + "m" : "Running"}</span></td><td>${jobs[i].order}</td>
 <td>${fmt(r.actual)} <small>/ ${fmt(r.target)}</small></td><td>${wall ? "" : `<span class="meter ${r.gap < 0 ? "low" : "good"}"><i style="width:${Math.min(100, r.rate)}%"></i></span>`}<span class="${r.gap < 0 ? "low" : "good"} rate">${pct(r.rate)}</span></td>
 <td class="${eq.oee < thresholds.minOee ? "low" : ""}">${pct(eq.oee)}</td><td class="${eq.quality < thresholds.minYield ? "low" : ""}">${eq.quality.toFixed(2)}%</td></tr>`;
    })
    .join("")}</tbody></table>`;
}
function renderFleet() {
  document
    .querySelectorAll("[data-scope]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.scope === scope));
  $("fleet").innerHTML = fleetTable(
    model.records.filter(
      (r) =>
        scope === "all" ||
        (scope === "stopped"
          ? currentStops[r.i]
          : issues.some((a) => a.i === r.i)),
    ),
  );
}
function delivery() {
  $("dueNote").textContent =
    "Simulated deadlines · Snapshot " +
    stamp(snapshot) +
    " MYT · " +
    thresholds.buffer +
    " min warning window";
  $("delivery").innerHTML =
    "<table><thead><tr>" +
    [
      "Line",
      "Work order",
      "Remaining",
      "Due · MYT",
      "Estimated finish",
      "Margin",
      "Delivery",
    ]
      .map((h) => "<th>" + h + "</th>")
      .join("") +
    "</tr></thead><tbody>" +
    model.records
      .map(({ i }) => {
        const w = orderRisk(i);
        return `<tr><td><button onclick="details(${i})">${name(i)} ↗</button></td><td>${jobs[i].order}</td><td>${fmt(w.remaining)}</td><td>${w.due}</td><td>${w.eta || "Awaiting restart"}</td><td>${w.eta ? diff(w.slack) + " min" : "—"}</td><td><span class="tag ${w.state === "On track" ? "good" : w.state === "At risk" ? "low" : "stop"}">${w.state}</span></td></tr>`;
      })
      .join("") +
    "</tbody></table>";
}
function defects() {
  const reasons = [
    "Solder bridging",
    "Missing component",
    "Insufficient solder",
    "Misalignment",
    "Tombstone",
    "Other",
  ];
  const counts = reasons.map(() => 0);
  for (const r of model.records)
    for (const d of r.days) {
      const n = sum(equipment(d), (e) => e.rejects);
      for (let k = 0; k < n; k++) {
        const v = (k * 37 + d.n + 13 * d.i) % 100;
        counts[[31, 55, 74, 88, 96, 100].findIndex((x) => v < x)]++;
      }
    }
  const max = Math.max(1, ...counts);
  $("defects").innerHTML = reasons
    .map(
      (reason, i) =>
        `<div class="defect"><span>${reason}</span><div><i style="width:${(100 * counts[i]) / max}%"></i></div><b>${fmt(counts[i])}</b></div>`,
    )
    .join("");
  $("yieldLimit").textContent = "Minimum FPY · " + thresholds.minYield + "%";
  $("weak").innerHTML = [...model.records]
    .sort((a, b) => a.eq.quality - b.eq.quality)
    .map(
      (r) =>
        `<button onclick="details(${r.i})">${name(r.i)}<span class="${r.eq.quality < thresholds.minYield ? "low" : "good"}">${(r.eq.quality - thresholds.minYield).toFixed(2)} pp</span></button>`,
    )
    .join("");
}
function updateViews() {
  if (!$("nav").children.length) initViews();
  issues = collectIssues();
  const down = model.records.filter((r) => currentStops[r.i]).length;
  $("plantTime").textContent =
    model.records.length -
    down +
    " running · " +
    down +
    " down · Snapshot " +
    stamp(snapshot) +
    " MYT";
  $("alertContext").textContent =
    "Equipment and orders as of " +
    stamp(snapshot) +
    " MYT · KPI report " +
    $("period").textContent;
  $("count").textContent = issues.length;
  $("priority").innerHTML = issueList(issues.slice(0, 3));
  $("allBtn").textContent = "Review all alerts (" + issues.length + ") →";
  $("allBtn").hidden = !issues.length;
  $("alertList").innerHTML = issueList(issues);
  const events = reportEvents();
  $("lossTotals").textContent =
    events.length + " stops · " + minutes(sum(events, (e) => e.min)) + " lost";
  $("longest").innerHTML = issueList(
    events
      .sort((a, b) => b.min - a.min)
      .slice(0, 5)
      .map((e) => ({
        ...e,
        title: e.reason,
        note: minutes(e.min) + " · " + stamp(e.start),
      })),
  );
  renderFleet();
  delivery();
  defects();
}
