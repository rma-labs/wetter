// Stundengrafik: Zeitraum, Schritt, Tag antippen, Wind, Spitzenwerte im Konsens
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, forecast } = require("./helpers");

test("Zeitraum 24/48 h und Schritt 1/3 h, Tageslinien", async () => {
  const app = await openApp({ forecast: () => forecast({ hourly: { precipitation: 0.5 } }) }); // jetzt = 10 Uhr
  try {
    const lines = () => app.d.querySelectorAll(".hourly svg .midnight").length;
    assert.equal(app.hourLabels().length, 25); assert.equal(app.hourLabels()[0], "Jetzt"); assert.equal(lines(), 1);
    app.d.querySelector('[data-step="3"]').click();
    assert.equal(app.hourLabels().length, 8);
    assert.ok(app.chartTexts().includes("1,5"), "3-h-Regen = Summe, mit Dezimalkomma");
    app.d.querySelector('[data-range="48"]').click();
    assert.equal(app.hourLabels().length, 16); assert.match(app.text("#chartCard"), /Nächste 48 Stunden/);
    app.d.querySelector('[data-step="1"]').click();
    assert.equal(app.hourLabels().length, 49); assert.equal(lines(), 2);
    assert.equal(app.storage()["wetter.range"], "48");
  } finally { app.close(); }
});

test("Tag antippen zeigt dessen Stunden, zurück zur Normalansicht", async () => {
  const app = await openApp({ forecast: () => forecast({ hourly: { temperature_2m: i => i } }) });
  try {
    app.d.querySelectorAll(".day")[3].click();
    const l = app.hourLabels();
    assert.equal(l.length, 24); assert.equal(l[0], "00"); assert.equal(l[23], "23");
    assert.equal(app.chartTexts().find(t => t.endsWith("°")), "72°", "Stunde 0 von Tag 4 = Index 72");
    assert.ok(app.d.querySelectorAll(".day")[3].classList.contains("sel"));
    assert.equal(app.d.querySelector("[data-range]"), null, "kein Zeitraum-Schalter bei gewähltem Tag");
    app.d.getElementById("dayBack").click();
    assert.match(app.text("#chartCard"), /Nächste 24 Stunden/);
  } finally { app.close(); }
});

test("Konsens: Windrichtung richtig gemittelt (350° + 10° = Nord)", async () => {
  const DIR = { icon_seamless: 350, ecmwf_ifs025: 10, gfs_seamless: 20, meteofrance_seamless: 340 };
  const app = await openApp({ forecast: m => forecast({ hourly: { wind_direction_10m: DIR[m] ?? 270 } }) });
  try {
    assert.equal(app.d.querySelector(".hourly svg path title").textContent, "aus N");
  } finally { app.close(); }
});

test("Konsens zeigt Spitzenwerte einzelner Modelle (Böen, Regen)", async () => {
  const app = await openApp({ forecast: m => {
    const gfs = m === "gfs_seamless";
    return forecast({ current: { wind_gusts_10m: gfs ? 90 : 30 },
      hourly: { wind_gusts_10m: gfs ? 90 : 30, precipitation: (i) => i === 12 ? (gfs ? 6 : 0) : 0 } });
  }});
  try {
    assert.match(app.text(".grid"), /Böen · bis 90/);
    assert.ok(app.chartTexts().includes("B 45–90"));
    assert.ok([...app.d.querySelectorAll(".hourly rect[stroke-dasharray] title")].some(t => t.textContent === "bis 6,0 mm"));
    await app.model("icon_seamless");
    assert.doesNotMatch(app.text(".grid"), /bis \d/, "im Einzelmodell keine Spitzenwerte");
  } finally { app.close(); }
});

test("trockener Zeitraum: Regenbereich eingeklappt, Wahrscheinlichkeit erst ab 10 %", async () => {
  const dry = await openApp({ forecast: () => forecast({ hourly: { precipitation_probability: 5 }, daily: { precipitation_probability_max: 5 } }) });
  const wet = await openApp({ forecast: () => forecast({ hourly: { precipitation: i => i === 14 ? 0.8 : 0, precipitation_probability: i => i === 14 ? 60 : 5 } }) });
  try {
    const h = a => +a.d.querySelector(".hourly svg").getAttribute("height");
    assert.ok(h(dry) < h(wet), "ohne Regen niedriger");
    assert.ok(!dry.chartTexts().some(t => t.endsWith("%")), "keine 5-%-Angaben");
    assert.deepEqual(wet.chartTexts().filter(t => t.endsWith("%")), ["60%"]);
    assert.equal(dry.text(".day .rainp"), "", "auch in der 7-Tage-Liste keine 10-%-Angabe darunter");
  } finally { dry.close(); wet.close(); }
});

test("Legenden sind eingeklappt und lassen sich aufklappen", async () => {
  const app = await openApp();
  try {
    const btn = () => app.d.querySelector('.legbtn[data-leg="chart"]'), body = () => app.d.querySelector('[data-legbody="chart"]');
    assert.equal(btn().textContent, "ⓘ Legende"); assert.equal(body().hidden, true);
    btn().click();
    assert.equal(body().hidden, false); assert.match(body().textContent, /Balken = Niederschlag/);
    app.d.querySelector('[data-step="3"]').click();
    assert.equal(body().hidden, false, "bleibt beim Neuzeichnen offen");
    btn().click(); assert.equal(body().hidden, true);
    assert.equal(app.d.querySelectorAll(".legbtn").length >= 3, true, "auch 7 Tage und Modellvergleich");
  } finally { app.close(); }
});

test("Nacht minutengenau ab Sonnenuntergang bis Sonnenaufgang (1 h, 3 h, gewählter Tag)", async () => {
  // Testdaten: Sonnenaufgang 07:40, -untergang 16:20; jetzt = 10 Uhr; eine Spalte = Uhrzeit in ihrer Mitte (46 px)
  const app = await openApp();
  try {
    const nights = () => [...app.d.querySelectorAll(".hourly svg rect.night")].map(r => [+r.getAttribute("x"), +r.getAttribute("width")]);
    const px = (h, step = 1) => h / step * 46 + 23;          // Stunden seit Spalte 0 → x
    const r1 = v => Math.round(v * 10) / 10;
    // heute 16:20 (6⅓ h nach 10 Uhr) bis morgen 07:40 (21⅔ h)
    assert.deepEqual(nights(), [[r1(px(19 / 3)), r1(px(65 / 3) - px(19 / 3))]]);
    app.d.querySelector('[data-step="3"]').click();
    assert.deepEqual(nights(), [[r1(px(19 / 3, 3)), r1(px(65 / 3, 3) - px(19 / 3, 3))]]);
    app.d.querySelector('[data-step="1"]').click();
    app.d.querySelectorAll(".day")[1].click();
    // Tagesansicht ab 0 Uhr: Nacht bis 07:40 und ab 16:20 bis Tagesende
    assert.deepEqual(nights(), [[0, r1(px(23 / 3))], [r1(px(49 / 3)), r1(24 * 46 - px(49 / 3))]]);
  } finally { app.close(); }
});

test("ohne Sonnenzeiten: Nacht stundenweise nach Tag/Nacht-Kennung", async () => {
  const app = await openApp({ forecast: () => { const f = forecast({ hourly: { is_day: i => (i % 24) >= 8 && (i % 24) < 17 ? 1 : 0 } });
    f.daily.sunrise = f.daily.sunrise.map(() => null); f.daily.sunset = f.daily.sunset.map(() => null); return f; } });
  try {
    const nights = [...app.d.querySelectorAll(".hourly svg rect.night")].map(r => [+r.getAttribute("x"), +r.getAttribute("width")]);
    assert.deepEqual(nights, [[7 * 46, 15 * 46]]);
  } finally { app.close(); }
});

test("Mitternacht: Band hinter der Spalte „00“, in 3-h-Schritten Linie an der genauen Stelle", async () => {
  const app = await openApp(); // jetzt = 10 Uhr
  try {
    const mid = () => [...app.d.querySelectorAll(".hourly svg .midnight")].map(e => e.tagName === "rect" ? ["Band", +e.getAttribute("x"), +e.getAttribute("width")] : ["Linie", +e.getAttribute("x1")]);
    assert.deepEqual(mid(), [["Band", 14 * 46 + 23 - 14, 28]], "„00“ ist die 15. Spalte (10 + 14 Stunden)");
    app.d.querySelector('[data-step="3"]').click();   // Spalten 10, 13, 16, 19, 22, 01, 04, 07 → 0 Uhr liegt zwischen 22 und 01
    assert.deepEqual(mid(), [["Linie", Math.round((14 / 3 * 46 + 23) * 10) / 10]]);
    app.d.querySelector('[data-step="1"]').click(); app.d.querySelector('[data-range="48"]').click();
    assert.equal(mid().filter(m => m[0] === "Band").length, 2, "48 h: zwei Mitternächte");
  } finally { app.close(); }
});
