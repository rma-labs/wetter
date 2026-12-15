// Modelle, Konsens, Modellvergleich, Prognosesicherheit
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, forecast, MODELS } = require("./helpers");

// Jedes Modell bekommt eine eindeutige "Signatur"-Temperatur
const SIG = { best_match: 100, icon_seamless: 10, ecmwf_ifs025: 20, gfs_seamless: 30, meteofrance_seamless: 40 };
const sigForecast = m => forecast({ current: { temperature_2m: SIG[m] },
  hourly: { temperature_2m: SIG[m] }, daily: { temperature_2m_max: SIG[m] + 5, temperature_2m_min: SIG[m] - 5 } });

test("jede Modellwahl wirkt auf alle Ansichten", async () => {
  const app = await openApp({ forecast: sigForecast });
  try {
    for (const [mode, k] of [["consensus", 25], ["best_match", 100], ...MODELS.map(m => [m, SIG[m]])]) {
      await app.model(mode);
      assert.equal(app.text(".temp"), `${k}°`, `${mode}: Jetzt-Temperatur`);
      const hourTemps = new Set(app.chartTexts().filter(t => t.endsWith("°")));
      assert.deepEqual([...hourTemps], [`${k}°`], `${mode}: Stundengrafik`);
      assert.equal(app.text(".day .temps").replace(/±\d+°/, "").replace(/ /g, ""), `${k - 5}°${k + 5}°`, `${mode}: 7 Tage`);
    }
    assert.deepEqual(app.errors, []);
  } finally { app.close(); }
});

test("Modellvergleich immer sichtbar, ± nur im Konsens", async () => {
  const app = await openApp({ forecast: sigForecast });
  try {
    const rows = () => [...app.d.querySelectorAll("table.cmp tr")].slice(1).map(r => r.textContent.replace(/\s+/g, " ").trim());
    assert.equal(rows().length, 5, "4 Modelle + Konsens");
    assert.match(app.text(".day .temps"), /±\d+°/);
    assert.match(app.d.querySelector(".day").closest(".card").textContent, /± = Streuung der Modelle/);
    await app.model("gfs_seamless");
    assert.ok(rows().some(r => r.startsWith("▸ GFS")), "gewähltes Modell markiert");
    assert.doesNotMatch(app.text(".day .temps"), /±/);
    assert.doesNotMatch(app.d.querySelector(".day").closest(".card").textContent, /± = Streuung/);
  } finally { app.close(); }
});

test("Prognosesicherheit: Bewertung, Begründung und Ampel pro Tag", async () => {
  // Tag 0: einig · Tag 1: Regen 0 vs 8 mm · Tag 2: Temperatur 5° auseinander
  const app = await openApp({ forecast: m => forecast({ daily: {
    precipitation_sum: [0, m === "gfs_seamless" ? 8 : 0, 0, 0, 0, 0, 0],
    temperature_2m_max: [8, 8, m === "gfs_seamless" ? 13 : 8, 8, 8, 8, 8] } }) });
  try {
    assert.match(app.text("#confBtn"), /eher sicher/);
    assert.equal(app.d.getElementById("confWhy").style.display, "none");
    app.d.getElementById("confBtn").click();
    assert.equal(app.d.getElementById("confWhy").style.display, "block");
    const dots = [...app.d.querySelectorAll(".day .sub span[title]")].map(s => s.title);
    assert.deepEqual(dots.slice(0, 3), ["Prognose eher sicher", "Prognose unsicher", "Prognose unsicher"]);
    app.d.querySelectorAll(".day")[1].click();
    assert.match(app.text("#chartCard + .sub"), /Regen: 0\.0 bis 8\.0 mm/);
    app.d.querySelectorAll(".day")[2].click();
    assert.match(app.text("#chartCard + .sub"), /Temperatur: Modelle bis 5° auseinander/);
  } finally { app.close(); }
});
