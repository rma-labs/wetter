// Hilfsfunktionen für die Tests: App in jsdom öffnen, Open-Meteo simulieren, Testdaten bauen.
const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");

const HTML = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const DAY0 = "2026-12-15";
const MODELS = ["icon_seamless", "ecmwf_ifs025", "gfs_seamless", "meteofrance_seamless"];

const wait = ms => new Promise(r => setTimeout(r, ms));
const addDays = (day, n) => new Date(Date.parse(day + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

function times(days = 7, start = DAY0){
  const out = [];
  for (let d = 0; d < days; d++) for (let h = 0; h < 24; h++) out.push(`${addDays(start, d)}T${String(h).padStart(2, "0")}:00`);
  return out;
}

// Wert-Angabe: Konstante, Array oder Funktion (index, zeit) → Wert
const fill = (spec, keys, def) => keys.map((k, i) =>
  typeof spec === "function" ? spec(i, k) : Array.isArray(spec) ? spec[i] : spec === undefined ? def : spec);

const H_DEF = { temperature_2m: 5, precipitation: 0, precipitation_probability: 10, weather_code: 3, is_day: 1, snowfall: 0,
  freezing_level_height: 1500, wind_speed_10m: 10, wind_gusts_10m: 20, wind_direction_10m: 270,
  temperature_850hPa: -3, relative_humidity_2m: 80 };
const D_DEF = { weather_code: 3, temperature_2m_max: 8, temperature_2m_min: 1, precipitation_sum: 0, snowfall_sum: 0,
  precipitation_probability_max: 10, sunshine_duration: 3600, uv_index_max: 1 };

// Eine Open-Meteo-Antwort. o.hourly / o.daily überschreiben einzelne Werte, o.current die aktuellen.
function forecast(o = {}){
  const t = times(7, o.start || DAY0), days = [...new Set(t.map(x => x.slice(0, 10)))];
  const hourly = { time: t }, daily = { time: days };
  for (const k of new Set([...Object.keys(H_DEF), ...Object.keys(o.hourly || {})])) hourly[k] = fill(o.hourly?.[k], t, H_DEF[k]);
  for (const k of new Set([...Object.keys(D_DEF), ...Object.keys(o.daily || {})])) daily[k] = fill(o.daily?.[k], days, D_DEF[k]);
  daily.sunrise = days.map(d => d + "T07:40"); daily.sunset = days.map(d => d + "T16:20");
  const current = { time: o.now || `${DAY0}T10:00`, temperature_2m: 5, apparent_temperature: 3, relative_humidity_2m: 80,
    weather_code: 3, is_day: 1, precipitation: 0, wind_speed_10m: 10, wind_direction_10m: 270, wind_gusts_10m: 20,
    pressure_msl: 1015, ...(o.current || {}) };
  return { elevation: o.elevation ?? 500, timezone: "Europe/Vienna", current, hourly, daily };
}

const modelOf = u => (u.match(/models=([a-z_0-9]+)/) || [])[1] || "best_match";

function respond(r){
  if (r instanceof Error) throw r;
  if (r && r.__status) return { status: r.__status, json: async () => r.body || { error: true, reason: "Minutely API request limit exceeded" } };
  return { status: 200, json: async () => r };
}

/**
 * Öffnet die App.
 * o.forecast(model, url) → Antwort (Objekt, Error zum Werfen, oder {__status:429})
 * o.geo(name, nurAT) → Trefferliste;  o.previous(model) → Previous-Runs-Antwort
 * o.storage → localStorage-Inhalt;  o.url → Adresse (z. B. mit #f=…);  o.offset → Uhr verstellen (ms)
 * answer("LÖSCHEN") tippt im Namensdialog auf „Löschen“.
 * o.favwx(lat, lon, nr) → aktuelles Wetter für die Favoritenleiste {temperature_2m, weather_code, is_day} (Aufrufe in calls.favwx)
 * o.position → GPS-Antwort: {latitude, longitude, accuracy, delay?, timestamp?} oder {code} für einen Fehler,
 *              oder Funktion (optionen, nr) → so ein Objekt. Änderbar über app.gps.position. Aufrufe in app.gps.calls.
 */
async function openApp(o = {}){
  const calls = { forecast: [], geo: [], previous: [], favwx: [] };
  const clock = { offset: o.offset || 0 }, vis = { state: "visible" };
  const gps = { calls: [], position: o.position ?? { latitude: 46.1234, longitude: 14.5678, accuracy: 20 } };
  const dom = new JSDOM(HTML, { runScripts: "dangerously", url: o.url || "https://rma-labs.github.io/wetter/", beforeParse(w){
    w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
    for (const [k, v] of Object.entries(o.storage || {})) w.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
    w.Date.now = () => Date.now() + clock.offset;
    Object.defineProperty(w.document, "visibilityState", { configurable: true, get: () => vis.state });
    w.navigator.geolocation = { getCurrentPosition: (ok, fail, opts) => {
      gps.calls.push(opts || {});
      const r = typeof gps.position === "function" ? gps.position(opts || {}, gps.calls.length) : gps.position;
      setTimeout(() => r.code ? fail({ code: r.code }) : ok({ coords: { accuracy: 20, ...r }, timestamp: r.timestamp ?? Date.now() + clock.offset }), r.delay ?? 5);
    } };
    w.fetch = async input => {
      const u = String(input);
      if (u.includes("geocoding")) {
        calls.geo.push(u);
        const name = decodeURIComponent(u.split("name=")[1]);
        return respond({ results: (o.geo || (() => []))(name, u.includes("countryCode=AT")) });
      }
      if (u.includes("previous-runs")) { calls.previous.push(u); return respond(o.previous ? o.previous(modelOf(u)) : { error: true, reason: "test" }); }
      if (!u.includes("hourly=")) {  // Sammelabfrage für die Favoritenleiste (nur aktuelle Werte, mehrere Orte)
        calls.favwx.push(u);
        const q = new URL(u).searchParams, la = q.get("latitude").split(","), lo = q.get("longitude").split(",");
        const one = (k) => ({ current: { temperature_2m: 5 + k, weather_code: 3, is_day: 1, ...(o.favwx ? o.favwx(+la[k], +lo[k], k) : {}) } });
        return respond(la.length > 1 ? la.map((_, k) => one(k)) : one(0));
      }
      calls.forecast.push(u);
      return respond((o.forecast || (() => forecast()))(modelOf(u), u));
    };
  }});
  const errors = [];
  dom.window.addEventListener("error", e => errors.push(e.message));
  await wait(o.settle ?? 150);
  const w = dom.window, d = w.document;
  return {
    dom, w, d, calls, clock, vis, errors, gps,
    close: () => w.close(),
    storage(){ const s = {}; for (let i = 0; i < w.localStorage.length; i++){ const k = w.localStorage.key(i); s[k] = w.localStorage.getItem(k); } return s; },
    async model(v){ const s = d.getElementById("model"); s.value = v; s.dispatchEvent(new w.Event("change")); await wait(80); },
    async search(name){ const q = d.getElementById("q"); q.value = name; q.dispatchEvent(new w.Event("input")); await wait(330); },
    async pick(name){ await this.search(name); d.querySelector("#suggest button:not([disabled])").click(); await wait(100); },
    text: sel => (d.querySelector(sel)?.textContent || "").replace(/\s+/g, " ").trim(),
    // Namen der Favoriten-Chips (ohne Wetteranzeige, ✕ und Pfeile)
    chips: () => [...d.querySelectorAll("#favs .chip")].map(c => chipName(c)),
    chipWx: () => [...d.querySelectorAll("#favs .chip .fw")].map(e => e.textContent.replace(/\s+/g, " ")),
    hourLabels: () => [...d.querySelector(".hourly svg").children].filter(n => n.tagName === "text").map(t => t.textContent),
    chartTexts: () => [...d.querySelectorAll(".hourly svg g text")].map(t => t.textContent),
    // Namensdialog beantworten: Name eintippen und speichern (null = abbrechen)
    async answer(name){
      const dlg = d.getElementById("nameDlg");
      if (dlg.hidden) throw new Error("Namensdialog ist nicht offen");
      if (name === null) d.getElementById("nameCancel").click();
      else if (name === "LÖSCHEN") d.getElementById("nameDel").click();
      else { const inp = d.getElementById("nameInput"); inp.value = name; inp.dispatchEvent(new w.Event("input")); d.getElementById("nameOk").click(); }
      await wait(30);
    },
    // Auswahl-Dialog beantworten (null = abbrechen)
    async choose(v){
      const dlg = d.getElementById("choiceDlg");
      if (dlg.hidden) throw new Error("Auswahl-Dialog ist nicht offen");
      (v === null ? d.getElementById("choiceCancel") : dlg.querySelector(`[data-v="${v}"]`)).click();
      await wait(30);
    },
    async locate(){ d.getElementById("locBtn").click(); await wait(120); },
    inversion: () => [...d.querySelectorAll(".snowl")].map(x => x.textContent.replace(/\s+/g, " ").trim()).find(t => t.includes("Inversion")) || null,
  };
}

const chipName = c => { const x = c.cloneNode(true); x.querySelectorAll(".fw, .x").forEach(e => e.remove()); return x.textContent.replace(/[◀▶]/g, "").trim(); };

const F = (name, lat, lon = 14, extra = {}) => ({ name, admin1: "", latitude: lat, longitude: lon, ...extra });

module.exports = { openApp, forecast, times, addDays, wait, MODELS, DAY0, F, chipName };
