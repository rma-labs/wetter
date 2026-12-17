// „Mein Standort“: genaue und frische Position, Genauigkeit, immer live, Merken mit Namen, Umbenennen, Altdaten
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, wait, F, chipName } = require("./helpers");

const MIN = 60 * 1000;
const lat = u => +(u.match(/latitude=([\d.-]+)/) || [])[1];
const live = (la, lo, extra = {}) => ({ name: "Mein Standort", admin1: "", live: true, latitude: la, longitude: lo, acc: 20, at: Date.now(), ...extra });

test("📍 fragt genaues GPS an (max. 30 s alt) und zeigt die Genauigkeit", async () => {
  const app = await openApp();
  try {
    await app.locate();
    const o = app.gps.calls[0];
    assert.equal(o.enableHighAccuracy, true);
    assert.ok(o.maximumAge <= 30000, "keine alten Positionen");
    assert.match(app.text(".place"), /^📍 Mein Standort/);
    assert.equal(app.text("#locLine"), "● Live · Genauigkeit ±20 m");
    assert.ok(app.d.querySelector(".place .livepin"), "Live-Pin sendet");
    assert.ok(app.d.getElementById("locBtn").classList.contains("active"));
    assert.ok(app.calls.forecast.some(u => lat(u) === 46.1234));
  } finally { app.close(); }
});

test("ohne GPS: grobe Position als Notlösung, mit Hinweis auf Ungenauigkeit", async () => {
  const app = await openApp({ position: o => o.enableHighAccuracy ? { code: 3 } : { latitude: 46.5, longitude: 14.2, accuracy: 2100 } });
  try {
    await app.locate();
    assert.equal(app.gps.calls.length, 2); assert.equal(app.gps.calls[1].enableHighAccuracy, false);
    assert.match(app.text("#locLine"), /^● Live · ⚠ Ungenau \(±2,1 km\): Seehöhe und Werte können abweichen/);
    assert.ok(app.d.getElementById("locLine").classList.contains("warn"));
  } finally { app.close(); }
});

test("Standortzugriff verweigert: Hinweis, gewählter Ort bleibt", async () => {
  const app = await openApp({ position: { code: 1 } });
  try {
    await app.locate();
    assert.equal(app.gps.calls.length, 1, "kein zweiter Versuch ohne Berechtigung");
    assert.match(app.text("#notice"), /Standortzugriff nicht erlaubt/);
    assert.match(app.text(".place"), /^Wien/);
    assert.equal(app.text("#locBtn"), "📍 Mein Standort");
  } finally { app.close(); }
});

test("Start mit Live-Standort: Position neu ermitteln, erst dann laden", async () => {
  const app = await openApp({ storage: { "wetter.place": live(46.6, 14.3, { at: Date.now() - 3600e3 }) }, position: { latitude: 47, longitude: 15 } });
  try {
    assert.equal(app.gps.calls.length, 1);
    assert.equal(app.calls.forecast.length, 4);
    assert.ok(app.calls.forecast.every(u => lat(u) === 47), "keine Abrufe für die alte Position");
    assert.equal(JSON.parse(app.storage()["wetter.place"]).latitude, 47);
  } finally { app.close(); }
});

test("kleine Bewegung (< 100 m) mit frischem Stand: kein neuer Abruf", async () => {
  const a = await openApp();
  await a.locate();
  const storage = a.storage(); a.close();
  const b = await openApp({ storage, position: { latitude: 46.1236, longitude: 14.5679, accuracy: 12 } });
  try {
    assert.equal(b.gps.calls.length, 1);
    assert.equal(b.calls.forecast.length, 0);
    const p = JSON.parse(b.storage()["wetter.place"]);
    assert.equal(p.latitude, 46.1234, "Ort bleibt"); assert.equal(p.acc, 12, "Genauigkeit aktualisiert");
    assert.equal(b.text("#locLine"), "● Live · Genauigkeit ±12 m");
  } finally { b.close(); }
});

test("Ortung fehlgeschlagen: alte Position mit Zeit, ↻ versucht es erneut", async () => {
  const app = await openApp({ storage: { "wetter.place": live(46.6, 14.3, { at: Date.now() - 3 * 3600e3 }) }, position: { code: 2 } });
  try {
    assert.match(app.text("#locLine"), /^⚠ Standort derzeit nicht verfügbar .* – Position von \d\d:\d\d ↻ erneut$/);
    assert.equal(app.d.querySelector("#locLine .livetag"), null, "kein „Live“, wenn die Ortung fehlschlägt");
    assert.ok(app.calls.forecast.every(u => lat(u) === 46.6), "Wetter für die letzte bekannte Position");
    const n = app.gps.calls.length;
    app.gps.position = { latitude: 46.61, longitude: 14.3 };
    app.d.getElementById("locRetry").click(); await wait(120);
    assert.ok(app.gps.calls.length > n);
    assert.equal(app.text("#locLine"), "● Live · Genauigkeit ±20 m");
  } finally { app.close(); }
});

test("Rückkehr in die App nach > 10 Min.: Live-Standort wird neu ermittelt", async () => {
  const app = await openApp();
  try {
    await app.locate();
    const n = app.gps.calls.length;
    app.gps.position = { latitude: 46.9, longitude: 14.5678 };
    app.vis.state = "hidden"; app.d.dispatchEvent(new app.w.Event("visibilitychange"));
    app.clock.offset = 11 * MIN; app.vis.state = "visible"; app.d.dispatchEvent(new app.w.Event("visibilitychange"));
    await wait(150);
    assert.equal(app.gps.calls.length, n + 1);
    assert.ok(app.calls.forecast.some(u => lat(u) === 46.9));
  } finally { app.close(); }
});

test("anderen Ort gewählt, während die Ortung läuft: der gewählte Ort gewinnt", async () => {
  const app = await openApp({ storage: { "wetter.favs": [F("Wien", 48.2), F("Graz", 47.07)] }, position: { latitude: 46.1234, longitude: 14.5678, delay: 200 } });
  try {
    app.d.getElementById("locBtn").click();
    assert.equal(app.text("#locBtn"), "📍 Suche …");
    app.d.querySelectorAll("#favs .chip")[1].click();
    await wait(300);
    assert.match(app.text(".place"), /^Graz/);
    assert.ok(!app.calls.forecast.some(u => lat(u) === 46.1234));
    assert.equal(app.text("#locBtn"), "📍 Mein Standort");
  } finally { app.close(); }
});

test("☆ / 🏠 auf dem Live-Standort: nur mit Namen als festen Ort merken", async () => {
  const app = await openApp();
  try {
    await app.locate();
    app.d.getElementById("star").click(); await wait(20);
    assert.equal(app.d.getElementById("nameDlg").hidden, false);
    assert.equal(app.d.getElementById("nameOk").disabled, true, "Speichern erst mit Namen");
    assert.equal(app.d.getElementById("nameDel").hidden, true, "beim Merken kein „Löschen“");
    await app.answer(null);
    assert.deepEqual(app.chips(), ["Wien"]); assert.match(app.text(".place"), /^📍/);

    app.d.getElementById("star").click(); await app.answer("Hütte");
    assert.deepEqual(app.chips(), ["Wien", "Hütte", "✏️"]);
    assert.match(app.text(".place"), /^📍 Hütte/);
    assert.equal(app.d.querySelector(".place .livepin"), null, "gemerkter Ort: Pin ohne Signal");
    assert.equal(app.text("#locLine"), "Gemerkter GPS-Standort · Genauigkeit ±20 m");
    assert.ok(!app.d.getElementById("locBtn").classList.contains("active"));
    const h = JSON.parse(app.storage()["wetter.favs"]).find(f => f.name === "Hütte");
    assert.equal(h.latitude, 46.1234); assert.equal(h.own, true); assert.equal(h.acc, 20); assert.equal(h.live, undefined);

    app.gps.position = { latitude: 46.3, longitude: 14.5678 };
    await app.locate();
    app.d.getElementById("home").click(); await app.answer("Zuhause");
    const home = JSON.parse(app.storage()["wetter.home"]);
    assert.equal(home.name, "Zuhause"); assert.equal(home.own, true); assert.equal(home.acc, 20);
    // ein gesuchter Ort hat weder 📌 noch Genauigkeitszeile
    app.d.querySelectorAll("#favs .chip")[1].click(); await wait(80);
    assert.match(app.text(".place"), /^Wien/); assert.equal(app.d.getElementById("locLine"), null);
    assert.deepEqual(app.chips(), ["Zuhause", "Wien", "Hütte", "✏️"]);
  } finally { app.close(); }
});

test("Favorit umbenennen im Bearbeiten-Modus (auch Startort)", async () => {
  const graz = F("Graz", 47.07);
  const app = await openApp({ storage: { "wetter.favs": [F("Wien", 48.2), graz], "wetter.home": graz, "wetter.place": graz } });
  try {
    const chips = () => [...app.d.querySelectorAll("#favs .chip")];
    chips().pop().click();
    assert.match(app.text("#favs"), /Namen antippen zum Umbenennen/);
    chips()[1].click(); await wait(20);
    assert.equal(app.d.getElementById("nameInput").value, "Graz");
    await app.answer("Graz Süd");
    assert.deepEqual(app.chips(), ["Wien", "Graz Süd", "✓ Fertig"]);
    assert.equal(JSON.parse(app.storage()["wetter.home"]).name, "Graz Süd");
    assert.match(app.text(".place"), /^Graz Süd/);
  } finally { app.close(); }
});

test("alte eingefrorene „Mein Standort“-Favoriten werden zu „Gemerkter Standort“", async () => {
  const old1 = { name: "Mein Standort", admin1: "", latitude: 46.6, longitude: 14.3 }, old2 = { ...old1, latitude: 47.2, longitude: 13.1 };
  const app = await openApp({ storage: { "wetter.favs": [F("Wien", 48.2), old1, old2], "wetter.home": old1, "wetter.place": F("Wien", 48.2) } });
  try {
    assert.deepEqual(app.chips(), ["Wien", "Gemerkter Standort", "Gemerkter Standort 2", "✏️"]);
    assert.equal(JSON.parse(app.storage()["wetter.home"]).name, "Gemerkter Standort");
    assert.equal(JSON.parse(app.storage()["wetter.home"]).own, true);
    assert.equal(app.gps.calls.length, 0, "kein Live-Standort → keine Ortung");
  } finally { app.close(); }
  const b = await openApp({ storage: { "wetter.place": old1 } });
  try { assert.equal(b.gps.calls.length, 1, "zuletzt gezeigter alter Standort wird wieder live"); assert.match(b.text(".place"), /^📍 Mein Standort/); }
  finally { b.close(); }
});

test("Offline-Speicher: Live-Standorte verdrängen keine Favoriten", async () => {
  const app = await openApp({ storage: { "wetter.favs": [F("Wien", 48.2), F("Graz", 47.07)], "wetter.place": F("Wien", 48.2) } });
  try {
    app.d.querySelectorAll("#favs .chip")[1].click(); await wait(100);
    for (let k = 0; k < 6; k++) { app.gps.position = { latitude: 46 + k * 0.05, longitude: 14 }; await app.locate(); }
    const keys = Object.keys(JSON.parse(app.storage()["wetter.cache"]));
    assert.ok(keys.length <= 6);
    assert.ok(keys.includes("48.200,14.000") && keys.includes("47.070,14.000"), "Wien und Graz noch offline verfügbar");
    assert.ok(keys.includes("46.250,14.000"), "aktueller Ort gespeichert");
  } finally { app.close(); }
});

test("gemerkter Ort mit ungenauer Position: Warnung bleibt sichtbar", async () => {
  const app = await openApp({ position: { latitude: 46.5, longitude: 14.2, accuracy: 2100 } });
  try {
    await app.locate();
    app.d.getElementById("star").click(); await app.answer("Alm");
    assert.match(app.text("#locLine"), /^⚠ Gemerkter GPS-Standort, ungenau \(±2,1 km\)/);
  } finally { app.close(); }
});

test("Wechsel vom gemerkten Ort zum Live-Standort an derselben Stelle: nur 📍 markiert", async () => {
  const hut = F("Hütte", 46.1234, 14.5678, { own: true, acc: 15 });
  const app = await openApp({ storage: { "wetter.favs": [F("Wien", 48.2), hut], "wetter.place": hut } });
  try {
    assert.equal(chipName(app.d.querySelector("#favs .chip.active")), "Hütte");
    await app.locate();
    assert.equal(app.d.querySelectorAll("#favs .chip.active").length, 0);
    assert.ok(app.d.getElementById("locBtn").classList.contains("active"));
    app.d.querySelectorAll("#favs .chip")[1].click(); await wait(80);
    assert.equal(chipName(app.d.querySelector("#favs .chip.active")), "Hütte");
    assert.ok(!app.d.getElementById("locBtn").classList.contains("active"));
  } finally { app.close(); }
});
