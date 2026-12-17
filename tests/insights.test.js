// Wetter in einem Satz, Hinweise aus den Modelldaten, Schnee in der Stundengrafik, Legenden-Tippfläche
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, forecast, wait } = require("./helpers");

// Index i zählt die Stunden ab heute 0 Uhr: Stunde = i % 24, Tag = ⌊i / 24⌋ (0 = heute, 1 = morgen)
const hr = i => i % 24, day = i => Math.floor(i / 24);
const norm = t => t.replace(/\s+/g, " ");

test("Satz: heute Nebel, dann heiter – morgen Schneefall ab 15 Uhr, stürmisch", async () => {
  const snowTomorrow = i => day(i) === 1 && hr(i) >= 15 && hr(i) <= 21;
  const app = await openApp({ forecast: () => forecast({
    hourly: {
      weather_code: i => day(i) === 0 ? (hr(i) < 12 ? 45 : 2) : snowTomorrow(i) ? 73 : 3,
      snowfall: i => snowTomorrow(i) ? 0.6 : 0, precipitation: i => snowTomorrow(i) ? 0.85 : 0,
      wind_gusts_10m: i => snowTomorrow(i) ? 85 : 20 },
    daily: { temperature_2m_min: [-4, -3, 0, 0, 0, 0, 0], temperature_2m_max: [2, 0, 5, 5, 5, 5, 5] } }) });
  try {
    const lines = [...app.d.querySelectorAll(".summary > div")].map(d => norm(d.textContent));
    assert.deepEqual(lines, [
      "Heute: Neblig bis ca. 12 Uhr, danach heiter bis wolkig. Temperaturen um 5°.",
      "Morgen: Zunächst bedeckt, ab 15 Uhr Schneefall (ca. 4 cm), stürmisch. Temperaturen -3° bis 0°."]);
  } finally { app.close(); }
});

test("Satz: Regen jetzt mit Menge; spätabends die Nacht", async () => {
  let app = await openApp({ forecast: () => forecast({ hourly: {
    weather_code: i => day(i) === 0 && hr(i) >= 10 && hr(i) <= 13 ? 61 : 3, precipitation: i => day(i) === 0 && hr(i) >= 10 && hr(i) <= 13 ? 1 : 0 } }) });
  try { assert.deepEqual([...app.d.querySelectorAll(".summary > div")].map(d => norm(d.textContent)),
    ["Heute: Regen (ca. 4 mm) bis ca. 14 Uhr, danach bedeckt. Temperaturen um 5°.", "Morgen: Ganztags bedeckt. Temperaturen 1° bis 8°."]); }
  finally { app.close(); }
  app = await openApp({ forecast: () => forecast({ now: "2026-12-15T22:00", hourly: { weather_code: 0, is_day: i => hr(i) >= 8 && hr(i) < 17 ? 1 : 0 } }) });
  try { assert.deepEqual([...app.d.querySelectorAll(".summary > div")].map(d => norm(d.textContent)),
    ["Heute Nacht: Klar. Tiefstwert 5°.", "Morgen: Ganztags sonnig. Temperaturen 1° bis 8°."]); }
  finally { app.close(); }
});

test("Hinweise: Sturmböen, Starkregen, Schneefall – mit Vermerk, keine amtliche Warnung", async () => {
  const app = await openApp({ forecast: () => forecast({ hourly: {
    wind_gusts_10m: i => day(i) === 1 && hr(i) >= 15 && hr(i) <= 21 ? 85 : 20,
    precipitation: i => day(i) === 0 && hr(i) >= 12 && hr(i) <= 16 ? 5 : day(i) === 1 && hr(i) < 6 ? 2.9 : 0,
    snowfall: i => day(i) === 1 && hr(i) < 6 ? 2 : 0 } }) });
  try {
    const items = [...app.d.querySelectorAll(".alert")].map(a => norm(a.textContent));
    assert.deepEqual(items, ["💨Sturmböen morgen 15–22 Uhr, bis 85 km/h", "🌧️Starkregen heute, ca. 25 mm", "❄️Kräftiger Schneefall morgen, ca. 12 cm"]);
    assert.match(app.text(".alertnote"), /keine amtliche Warnung/);
    assert.ok(app.d.querySelector(".alert.lv1"));
  } finally { app.close(); }
});

test("Hinweise: Glatteis zuerst (rot); ruhiges Wetter ohne Hinweis-Karte", async () => {
  let app = await openApp({ forecast: () => forecast({ hourly: { weather_code: i => day(i) === 0 && hr(i) >= 18 && hr(i) <= 20 ? 66 : 3 } }) });
  try {
    const a = app.d.querySelector(".alert");
    assert.ok(a.classList.contains("lv2")); assert.equal(norm(a.textContent), "🧊Glatteisgefahr heute 18–21 Uhr – gefrierender Regen");
  } finally { app.close(); }
  app = await openApp();
  try { assert.equal(app.d.querySelector(".alerts"), null); } finally { app.close(); }
});

test("Hinweise im Konsens: Sturm nur bei einem Modell → „möglich“", async () => {
  const app = await openApp({ forecast: m => forecast({ hourly: { wind_gusts_10m: i => day(i) === 1 && hr(i) === 14 ? (m === "gfs_seamless" ? 95 : 30) : 20 } }) });
  try {
    assert.equal(norm(app.text(".alert")), "💨Sturmböen möglich morgen 14–15 Uhr – laut einzelnen Modellen bis 95 km/h");
    await app.model("icon_seamless");
    assert.equal(app.d.querySelector(".alerts"), null, "Einzelmodell ohne Sturm: kein Hinweis");
  } finally { app.close(); }
});

test("Stundengrafik: Schnee weiß in cm, Schneeregen hellblau, Regen blau in mm", async () => {
  const app = await openApp({ forecast: () => forecast({ hourly: {
    precipitation: i => ({ 12: 1, 14: 0.8, 16: 1 })[i] || 0, snowfall: i => ({ 12: 0.7, 16: 0.3 })[i] || 0 } }) });
  try {
    const bars = [...app.d.querySelectorAll(".hourly svg rect.pbar")].map(r => r.getAttribute("fill"));
    assert.deepEqual(bars, ["#ffffff", "#4fc3f7", "#bcd6f5"]);
    const t = app.chartTexts().map(norm);
    assert.ok(t.includes("0,7")); assert.ok(t.includes("0,8")); assert.ok(t.includes("1,0"));
    assert.ok(!t.some(x => /cm|mm/.test(x)), "keine Einheiten in den Balkenzahlen: " + t.filter(x => /cm|mm/.test(x)));
  } finally { app.close(); }
});

test("Legende: aufgeklappt schließt auch ein Tipp auf den Text", async () => {
  const app = await openApp();
  try {
    const body = () => app.d.querySelector('[data-legbody="days"]');
    app.d.querySelector('.legbtn[data-leg="days"]').click();
    assert.equal(body().hidden, false);
    body().click();
    assert.equal(body().hidden, true);
  } finally { app.close(); }
});

test("Ampel-Begründung sagt bei Schnee „Niederschlag“ statt „Regen“", async () => {
  const app = await openApp({ forecast: m => forecast({ daily: {
    precipitation_sum: [0, m === "gfs_seamless" ? 8 : 0, 0, 0, 0, 0, 0], snowfall_sum: [0, 4, 0, 0, 0, 0, 0] } }) });
  try {
    app.d.querySelectorAll(".day")[1].click();
    assert.match(app.text("#chartCard + .sub"), /Niederschlag: 0,0 bis 8,0 mm/);
  } finally { app.close(); }
});

test("Satz: Wetterwechsel morgen früh ist eindeutig „Morgen“ zugeordnet, Temperaturen je Zeile", async () => {
  const rainTomorrow = i => day(i) === 1 && hr(i) >= 8 && hr(i) <= 11;
  const app = await openApp({ forecast: () => forecast({
    hourly: { weather_code: i => rainTomorrow(i) ? 61 : 3, precipitation: i => rainTomorrow(i) ? 0.5 : 0, temperature_2m: i => day(i) === 0 ? 2 + (hr(i) - 10) * 0.25 : 4 },
    daily: { temperature_2m_min: [1, 3, 0, 0, 0, 0, 0], temperature_2m_max: [5, 6, 5, 5, 5, 5, 5] } }) });
  try {
    const lines = [...app.d.querySelectorAll(".summary > div")].map(d => norm(d.textContent));
    assert.deepEqual(lines, [
      "Heute: Bedeckt bis zum Abend. Temperaturen 2° bis 5°.",
      "Morgen: Zunächst bedeckt, ab 8 Uhr Regen (ca. 2 mm), danach bedeckt. Temperaturen 3° bis 6°."]);
    assert.equal(app.d.querySelector(".summary b").textContent, "Heute:");
  } finally { app.close(); }
});

test("Stimmungshintergrund je nach Wetter und Tageszeit", async () => {
  const bg = async (code, day) => {
    const app = await openApp({ forecast: () => forecast({ current: { weather_code: code, is_day: day } }) });
    try { return app.d.querySelector(".card.hero").getAttribute("style"); } finally { app.close(); }
  };
  assert.match(await bg(0, 1), /255,204,77/, "Sonne: golden");
  assert.match(await bg(63, 1), /79,195,247/, "Regen: blau");
  assert.match(await bg(73, 1), /232,241,255/, "Schnee: eisig");
  assert.match(await bg(0, 0), /150,170,255.*30,45,110/, "Nacht klar: Mondlicht und tiefblau");
  assert.match(await bg(45, 1), /radial-gradient\(circle 170px at calc\(100% - 44px\) 85px/, "Lichthof hinter dem Symbol");
});

test("Nebel-Symbol halbtransparent (Hauptkarte, Grafik)", async () => {
  const app = await openApp({ forecast: () => forecast({ current: { weather_code: 45 }, hourly: { weather_code: 45 } }) });
  try {
    assert.equal(app.d.querySelector(".now .icon span").getAttribute("style"), "opacity:0.55");
    assert.equal(app.d.querySelector(".hourly svg tspan").getAttribute("opacity"), "0.55");
  } finally { app.close(); }
});

test("Schutz: Klassen in der Stundengrafik überschneiden sich nicht mit Stilregeln der Seite", async () => {
  // Hintergrund: ein Regenbalken mit Klasse „bar“ bekam per CSS die 6-px-Höhe des Temperaturbalkens der 7-Tage-Liste
  const app = await openApp({ forecast: () => forecast({ hourly: { precipitation: i => i === 12 ? 1 : 0 } }) });
  try {
    const css = [...app.d.querySelectorAll("style")].map(s => s.textContent).join("\n");
    const cssClasses = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]));
    const svgClasses = new Set([...app.d.querySelectorAll(".hourly svg [class]")].flatMap(e => e.getAttribute("class").split(/\s+/)));
    const clash = [...svgClasses].filter(c => cssClasses.has(c));
    assert.deepEqual(clash, [], "gleichnamige Klassen: " + clash.join(", "));
    assert.ok(app.d.querySelector(".hourly svg rect.pbar"));
  } finally { app.close(); }
});
