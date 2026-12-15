// Offline, Abruf-Limit, Kurzzeit-Speicher (Modellwechsel, F5), automatische Aktualisierung
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, forecast, wait, F } = require("./helpers");

const MIN = 60 * 1000;

test("Modellwechsel und F5 lösen innerhalb von 9 Min. keine neuen Abrufe aus", async () => {
  const a = await openApp();
  let storage;
  try {
    assert.equal(a.calls.forecast.length, 4, "Konsens = 4 Modelle");
    for (const m of ["icon_seamless", "ecmwf_ifs025", "gfs_seamless", "consensus"]) await a.model(m);
    assert.equal(a.calls.forecast.length, 4);
    await a.model("best_match");
    assert.equal(a.calls.forecast.length, 5, "nur Automatisch braucht einen Abruf extra");
    await a.model("consensus");
    storage = a.storage();
  } finally { a.close(); }
  const f5 = await openApp({ storage });
  try { assert.equal(f5.calls.forecast.length, 0, "F5 sofort"); } finally { f5.close(); }
  const later = await openApp({ storage, offset: 10 * MIN });
  try { assert.equal(later.calls.forecast.length, 4, "F5 nach 10 Min."); } finally { later.close(); }
});

test("ohne Verbindung: letzter Stand mit Hinweis, ohne Stand verständliche Meldung", async () => {
  const a = await openApp({ forecast: () => forecast({ current: { temperature_2m: 7 } }) });
  const storage = a.storage(); a.close();
  const off = await openApp({ storage, offset: 10 * MIN, forecast: () => new TypeError("Failed to fetch") });
  try {
    assert.match(off.text("#out .card"), /^Keine Verbindung – letzter Stand vor 10 Min\./);
    assert.equal(off.text(".temp"), "7°");
    assert.ok(off.d.getElementById("retryBtn"));
  } finally { off.close(); }
  const other = await openApp({ storage: { ...storage, "wetter.place": F("Graz", 47.07) }, forecast: () => new TypeError("x") });
  try { assert.match(other.text("#out"), /Keine Verbindung – und für diesen Ort ist noch kein Stand gespeichert/); } finally { other.close(); }
  const old = JSON.parse(storage["wetter.cache"]);
  for (const k in old) old[k].at -= 49 * 60 * MIN;
  const stale = await openApp({ storage: { ...storage, "wetter.cache": old }, forecast: () => new TypeError("x") });
  try { assert.match(stale.text("#out"), /kein Stand gespeichert/, "Stand älter als 48 h wird nicht gezeigt"); } finally { stale.close(); }
});

test("Abruf-Limit (429): eigene Meldung statt 'Keine Verbindung'", async () => {
  const a = await openApp();
  const storage = a.storage(); a.close();
  const lim = await openApp({ storage, offset: 10 * MIN, forecast: () => ({ __status: 429 }) });
  try { assert.match(lim.text("#out .card"), /^Abruf-Limit erreicht – letzter Stand/); } finally { lim.close(); }
  const none = await openApp({ forecast: () => ({ __status: 429 }) });
  try { assert.match(none.text("#out"), /kostenlose Abruf-Limit/); } finally { none.close(); }
});

test("automatisch aktualisieren beim Zurückkehren nach mehr als 10 Min.", async () => {
  const a = await openApp();
  try {
    const n = a.calls.forecast.length;
    const comeBack = async ms => { a.vis.state = "hidden"; a.d.dispatchEvent(new a.w.Event("visibilitychange"));
      a.clock.offset = ms; a.vis.state = "visible"; a.d.dispatchEvent(new a.w.Event("visibilitychange")); await wait(100); };
    await comeBack(5 * MIN);
    assert.equal(a.calls.forecast.length, n, "nach 5 Min. kein Neuladen");
    await comeBack(11 * MIN);
    assert.equal(a.calls.forecast.length, n + 4, "nach 11 Min. neu geladen");
  } finally { a.close(); }
});
