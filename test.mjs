import { chromium } from "../duit-mana/node_modules/playwright/index.mjs";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 960 } });
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  await p.goto(new URL("index.html", import.meta.url).href);
  await p.screenshot({ path: join(tmpdir(), "smt-pulse-desktop.png") });
  assert.equal(await p.locator("#table tbody tr").count(), 8);
  assert(
    await p.evaluate(() =>
      model.records.every((r) => r.actual === r.parts[0] + r.parts[1]),
    ),
  );
  const go = async (key) => {
    await p.click('a[href="#' + key + '"]');
    await p.waitForSelector('[data-page="' + key + '"]:visible');
  };
  assert.equal(await p.locator("#fleet tbody tr").count(), 8);
  await p.click('[data-scope="stopped"]');
  assert.equal(await p.locator("#fleet tbody tr").count(), 2);
  await p.click('[data-scope="all"]');
  await p.click("#allBtn");
  await p.locator("#alertList button").first().click();
  await p.waitForSelector("#detail[open]");
  assert.match(await p.textContent("#currentJob"), /Due · MYT/);
  await p.click("#close");
  await p.keyboard.press("Escape");
  await p.click("#limitsBtn");
  await p.fill("#minYield", "100");
  await p.click("#limits .save");
  assert.equal(
    await p.evaluate(
      () => issues.filter((i) => i.title.includes("FPY")).length,
    ),
    8,
  );
  await p.reload();
  assert.equal(await p.evaluate(() => thresholds.minYield), 100);
  await p.click("#limitsBtn");
  await p.click("#defaults");
  await p.click("#limits .save");
  await p.click("#wallBtn");
  assert.equal(await p.locator("#monitor tbody tr").count(), 8);
  assert(
    await p.evaluate(() => $("wall").scrollHeight <= $("wall").clientHeight),
  );
  await p.keyboard.press("Escape");
  await go("forecast");
  assert.equal(await p.locator("#delivery tbody tr").count(), 8);
  await go("quality");
  assert(
    await p.evaluate(
      () =>
        [...document.querySelectorAll(".defect b")].reduce(
          (n, x) => n + Number(x.innerText.replaceAll(",", "")),
          0,
        ) === sum(model.records, (r) => r.eq.rejects),
    ),
  );
  await go("production");
  const jobs = await p.locator("#table .wo").allTextContents();
  assert.equal(jobs.length, 8);
  await p.click("#table tbody button");
  assert.match(await p.textContent("#currentJob"), /WO-260481/);
  await p.click("#close");
  const daily = await p.evaluate(() =>
    range(7).map((i) => period(monday(selected) + i)),
  );
  for (const mode of ["daily", "weekly"]) {
    await p.click("#" + mode);
    const ok = await p.evaluate(() => {
      const len = weekly ? 7 : 1,
        end = model.start + len - 1;
      const predictions = model.records.map((r) =>
        sum(range(len), (k) =>
          Math.round(
            sum(
              [4, 3, 2, 1],
              (weight) =>
                weight * production(end + 1 + k - 7 * (5 - weight), r.i).actual,
            ) / 10,
          ),
        ),
      );
      return (
        predictions.every((v, j) => v === model.records[j].next) &&
        model.next === sum(predictions, (v) => v) &&
        model.series.filter((d) => d.forecast).length === (weekly ? 2 : 7)
      );
    });
    assert(ok);
    assert(
      await p.evaluate(() => {
        const eq = aggregate(model.records.map((r) => r.eq));
        return (
          model.hours.length === 24 &&
          sum(model.hours, (h) => h.actual) === model.actual &&
          sum(model.hours, (h) => h.target) === model.target &&
          $("yieldScore").textContent ===
            ((100 * model.actual) / eq.count).toFixed(2) + "%" &&
          sum(pareto(model.records), (c) => c.min) === eq.down &&
          pareto(model.records).at(-1).cumulative === 100 &&
          model.records.every((r) =>
            r.days.every((d) => {
              const segments = intervals(r, d);
              return (
                sum(segments, (x) => x.b - x.a) === 1440 &&
                sum(
                  segments.filter((x) => x.kind === 1),
                  (x) => x.b - x.a,
                ) === aggregate(equipment(d)).down
              );
            }),
          )
        );
      }),
    );
    assert.equal(await p.locator("#yieldLines button").count(), 8);
    assert.equal(await p.locator(".lane").count(), 8);
    await go("downtime");
    if (mode === "weekly") await p.selectOption("#timelineDate", "2");
    await p.locator(".lane .state1").first().click();
    assert.match(await p.textContent("#timeInfo"), /PCBs lost/);
    assert.equal(await p.locator("#hourBars .hot").count(), 24);
    assert(
      await p.evaluate(() => completion(2).eta === null && !!completion(0).eta),
    );

    assert(
      await p.evaluate(() =>
        reportEvents().every((e) => {
          const base =
            Date.parse(e.date) / 60000 + (e.shift === "Night" ? 1200 : 480);
          return (
            e.start >= base && e.end <= base + 720 && e.end - e.start === e.min
          );
        }),
      ),
    );
    await p.click("#openLog");
    assert.equal(
      await p.locator("#logBody tbody tr").count(),
      mode === "weekly" ? 112 : 16,
    );
    const file = p.waitForEvent("download");
    await p.click("#downloadLog");
    const events = readFileSync(await (await file).path(), "utf8")
      .split("\r\n")
      .slice(1);
    for (const row of events) {
      const [, , , , start, end, min] = row.split(",");
      assert.equal(
        (Date.parse(end.replace(" ", "T") + "Z") -
          Date.parse(start.replace(" ", "T") + "Z")) /
          60000,
        +min,
      );
    }
    await p.click("#closeLog");
    assert(
      await p.evaluate(() =>
        model.records.every(
          (r) =>
            r.stops.reduce((a, b) => a + b.min, 0) === r.eq.down &&
            r.causes.reduce((a, b) => a + b[1], 0) === r.eq.down,
        ),
      ),
    );
    assert.equal(await p.locator("#table .stop").count(), 2);
    await go("production");
    await p.locator("#table .loss").first().click();
    assert.equal(
      await p.locator("#stopLog tbody tr").count(),
      mode === "weekly" ? 14 : 2,
    );
    await p.click("#close");
    assert.equal(await p.locator("#equipment tbody tr").count(), 8);
    assert(
      await p.evaluate(() =>
        model.records.every((r) => {
          const m = r.eq;
          return (
            m.good === r.actual &&
            m.count === m.good + m.rejects &&
            m.calendar === 1440 * (weekly ? 7 : 1) &&
            m.run + m.down === m.planned &&
            m.run <= m.planned &&
            m.planned <= m.calendar &&
            Math.abs(
              m.oee - (m.availability * m.performance * m.quality) / 10000,
            ) < 1e-8 &&
            Math.abs(m.oee - r.history.at(-1)) < 1e-8
          );
        }),
      ),
    );
    await go("equipment");
    await p.click("#equipment tbody button");
    assert.equal(
      await p.locator("#equipmentDetails tbody tr").count(),
      mode === "weekly" ? 7 : 2,
    );
    await p.click("#close");

    await go("production");
    assert.equal(
      await p.locator("#table tbody tr:first-child td").count(),
      await p.locator("#table th").count(),
    );
  }

  const week = await p.evaluate(() => model);
  for (const r of week.records)
    for (const key of ["target", "actual"])
      assert.equal(
        r[key],
        daily.reduce((s, d) => s + d.records[r.i][key], 0),
      );
  for (const r of week.records)
    for (const k of ["planned", "run", "good", "rejects"])
      assert.equal(
        r.eq[k],
        daily.reduce((s, d) => s + d.records[r.i].eq[k], 0),
      );
  await p.click("#prev");
  assert.deepEqual(await p.locator("#table .wo").allTextContents(), jobs);
  await p.click("#next");
  await p.selectOption("#line", "3");
  assert.equal(await p.evaluate(() => model.actual), week.records[3].actual);
  assert.deepEqual(await p.locator("#table .wo").allTextContents(), [jobs[3]]);
  await p.click("#table tbody button");
  assert.match(await p.textContent("#currentJob"), /PCBA-4017-A/);
  assert.equal(await p.locator("#detailTable tbody tr").count(), 7);
  await p.click("#close");
  const download = p.waitForEvent("download");
  await p.click("#export");
  const csv = readFileSync(await (await download).path(), "utf8").split("\r\n");
  assert.equal(csv.length, 2);
  assert(csv[0].includes("Delivery status"));
  assert(csv[0].includes("FPY") && csv[0].includes("Estimated finish MYT"));
  assert(csv[0].includes("OEE") && csv[0].includes("Utilization"));
  assert(csv[1].includes("SMT-04,WO-260484,PCBA-4017-A"));
  assert(
    csv[0].includes("Period downtime by reason") && csv[1].includes(" min)"),
  );
  assert(
    csv[1].split(",")[csv[0].split(",").indexOf("Attainment")].endsWith("%"),
  );
  assert.equal(csv[0].split(",").length, csv[1].split(",").length);
  await p.setViewportSize({ width: 375, height: 810 });
  await p.selectOption("#line", "-1");
  for (const mode of ["weekly", "daily"]) {
    await p.click("#" + mode);
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  }
  for (const page of [
    "forecast",
    "equipment",
    "quality",
    "downtime",
    "production",
    "overview",
  ]) {
    await go(page);
    assert(
      await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      page,
    );
  }
  assert(await p.evaluate(() => $("nav").scrollWidth <= $("nav").clientWidth));
  await p.screenshot({ path: join(tmpdir(), "smt-pulse-mobile.png") });
  assert.deepEqual(errors, []);
  console.log("Passed daily, weekly, per-line, details, CSV and mobile checks");
} finally {
  await b.close();
}
