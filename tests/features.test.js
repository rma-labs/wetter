// Schneefallgrenze, Inversion, Sonne/UV, Temperaturbalken (Farbe, 0°), Trefferquote
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, forecast, times, addDays, DAY0, wait } = require("./helpers");

test("Schneefallgrenze = Nullgradgrenze − 300 m, Hinweis wenn sie bis zum Ort sinkt", async () => {
  const app = await openApp({ forecast: () => forecast({ elevation: 450, hourly: { freezing_level_height: 800, precipitation: 1, snowfall: 0.7 } }) });
  try {
    assert.match(app.text(".grid"), /❄ 500 m ?Schneefallgrenze/);
    assert.match(app.text(".grid"), /800 m ?Nullgradgrenze/);
    assert.ok([...app.d.querySelectorAll(".snowl")].some(x => /Schneefallgrenze sinkt/.test(x.textContent)));
  } finally { app.close(); }
});

test("Inversion: Einzelmodell, Konsens ab 2 Modellen, nicht über 1000 m", async () => {
  // Inversion = in 1500 m wärmer als am Ort (hier 5°), sonst kälter
  const inv = (on, elevation = 450) => forecast({ elevation, hourly: { temperature_2m: 1, temperature_850hPa: on ? 6 : -4, relative_humidity_2m: 95 } });
  let app = await openApp({ forecast: m => inv(m === "icon_seamless" || m === "meteofrance_seamless") });
  try {
    assert.match(app.inversion(), /Inversionslage laut ICON und Météo-Fr\. \(2 von 4 Modellen\): jetzt hier 1°, in ca\. 1500 m 6°\. Nebel oder Hochnebel wahrscheinlich/);
    await app.model("icon_seamless");
    assert.match(app.inversion(), /^🌫 Inversionslage: jetzt hier 1°/);
    await app.model("gfs_seamless");
    assert.equal(app.inversion(), null);
  } finally { app.close(); }
  app = await openApp({ forecast: m => inv(m === "icon_seamless") });
  try { assert.equal(app.inversion(), null, "nur 1 Modell → im Konsens kein Hinweis"); } finally { app.close(); }
  app = await openApp({ forecast: () => inv(true, 1600) });
  try { assert.equal(app.inversion(), null, "Bergort"); } finally { app.close(); }
});

test("Sonnenstunden und UV-Index (UV erst ab 3)", async () => {
  const app = await openApp({ forecast: () => forecast({ daily: { sunshine_duration: [0, 9000, 18000, 0, 0, 0, 0], uv_index_max: [1, 1, 6.4, 1, 1, 1, 1] } }) });
  try {
    const s = [...app.d.querySelectorAll(".day .suninfo")].map(x => x.textContent.replace(/\s+/g, " "));
    assert.deepEqual(s.slice(0, 3), ["☀ 0 h Sonne", "☀ 2,5 h Sonne", "☀ 5 h Sonne · UV 6"]);
  } finally { app.close(); }
});

test("Temperaturbalken: Farbe nach echter Temperatur, 0°-Markierung", async () => {
  const winter = { temperature_2m_min: [-15, -8, -2, 1, -4, -10, -3], temperature_2m_max: [-10, -1, 4, 6, 2, -5, 3] };
  let app = await openApp({ forecast: () => forecast({ daily: winter }) });
  try {
    const bars = [...app.d.querySelectorAll(".day .bar")];
    assert.match(bars[0].querySelector("i").getAttribute("style"), /rgb\(37,64,160\) 0%/, "−15° = dunkelblau");
    const z = bars.map(b => b.querySelector(".zero"));
    assert.ok(z.every(Boolean), "Markierung in jeder Zeile");
    assert.deepEqual(z.map(x => x.classList.contains("in")), [false, false, true, false, true, false, true]);
    assert.equal(new Set(z.map(x => x.style.left)).size, 1, "überall an derselben Stelle");
  } finally { app.close(); }
  app = await openApp({ forecast: () => forecast({ daily: { temperature_2m_min: 20, temperature_2m_max: 34 } }) });
  try {
    assert.equal(app.d.querySelector(".bar .zero"), null, "keine 0° in der Woche → keine Markierung");
    assert.match(app.d.querySelector(".bar i").getAttribute("style"), /rgb\(250,204,21\) 0%/, "20° = gelb");
  } finally { app.close(); }
});

test("Trefferquote: Fehler pro Modell, Konsens, Regentage", async () => {
  const t = times(8, addDays(DAY0, -7)), day = i => Math.floor(i / 24);
  const ERR = { icon_seamless: 1, ecmwf_ifs025: -2, gfs_seamless: 3 };
  const WET = { icon_seamless: [2, 5], ecmwf_ifs025: [2], gfs_seamless: [0, 2, 5] }; // tatsächlich nass: Tag 2 und 5
  const previous = m => {
    const h = { time: t, temperature_2m: t.map(() => 5), precipitation: t.map((_, i) => [2, 5].includes(day(i)) ? 0.1 : 0) };
    if (m in ERR) {
      h.temperature_2m_previous_day1 = t.map(() => 5 + ERR[m]);
      h.precipitation_previous_day1 = t.map((_, i) => WET[m].includes(day(i)) ? 0.1 : 0);
    }
    return { hourly: h };
  };
  const app = await openApp({ previous });
  try {
    await wait(100);
    const rows = [...app.d.querySelectorAll("#skillBox tr")].slice(1).map(r => r.textContent.replace(/\s+/g, " ").trim());
    assert.deepEqual(rows, ["ICON ±1,0° 7 von 7", "ECMWF ±2,0° 6 von 7", "GFS ±3,0° 6 von 7", "Météo-Fr. – –", "Konsens ±0,7° 7 von 7"]);
    assert.equal(app.d.querySelector("#skillBox tr.mean td:nth-child(2)").getAttribute("style"), "color:#8be0b4", "kleinster Fehler grün");
  } finally { app.close(); }
});

test("Zahlen mit Dezimalkomma, Zahl und Einheit bleiben zusammen", async () => {
  const app = await openApp({ forecast: () => forecast({ elevation: 450, current: { precipitation: 0.4 },
    hourly: { freezing_level_height: 1600, precipitation: 1, snowfall: 0.4 }, daily: { precipitation_sum: [4.5, 0, 0, 0, 0, 0, 0] } }) });
  try {
    const tiles = [...app.d.querySelectorAll(".grid b")].map(b => b.textContent);
    assert.ok(tiles.includes("0,4\u00A0mm")); assert.ok(tiles.includes("10,0\u00A0cm"));
    assert.ok(tiles.includes("❄ 1\u00A0300\u00A0m"), "Tausender und Einheit ohne Umbruch");
    assert.match(app.d.querySelector(".day .rainp").textContent, /4,5\u00A0mm/);
    assert.match(app.d.querySelector(".day .snowl").textContent, /1\u00A0300\u00A0m/);
  } finally { app.close(); }
});
