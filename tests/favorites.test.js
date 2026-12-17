// Ortssuche (Österreich zuerst), Flaggen, Favoriten, Startort, Umsortieren, Teilen per Link
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, F, wait } = require("./helpers");

const GEO = {
  "Linz|AT": [{ name: "Linz", admin1: "Oberösterreich", country_code: "AT", latitude: 48.3064, longitude: 14.2861, elevation: 266 }],
  "Linz|W": [{ name: "Linz", admin1: "Oberösterreich", country_code: "AT", latitude: 48.3064, longitude: 14.2861, elevation: 266 },
             { name: "Linz am Rhein", admin1: "Rheinland-Pfalz", country_code: "DE", latitude: 50.57, longitude: 7.28, elevation: 60 }],
  "Wanstead|W": [{ name: "Wanstead", admin1: "England", country_code: "GB", latitude: 51.5778, longitude: 0.0286, elevation: 25 }],
  "Wörgl|AT": [{ name: "Wörgl", admin1: "Tirol", country_code: "AT", latitude: 47.4894, longitude: 12.0617, elevation: 511 }],
};
const geo = (name, at) => GEO[`${name}|${at ? "AT" : "W"}`] || [];
const list = app => [...app.d.querySelectorAll("#suggest button")].map(b => b.textContent.trim());

test("Suche: nur Österreich, Weltweit auf Wunsch oder ohne Treffer, Flagge, Zeitzone", async () => {
  const app = await openApp({ geo });
  try {
    assert.match(app.calls.forecast[0], /timezone=auto/);
    await app.search("Linz");
    assert.equal(list(app).length, 2); assert.match(list(app)[1], /Weltweit suchen/);
    app.d.querySelectorAll("#suggest button")[1].click(); await new Promise(r => setTimeout(r, 60));
    assert.ok(list(app).some(t => t.startsWith("Linz am Rhein 🇩🇪")));
    await app.pick("Wanstead");
    assert.match(app.text(".place"), /^Wanstead, England 🇬🇧/);
  } finally { app.close(); }
});

test("Favoriten: Stern, Startort, Zurücksetzen, Umsortieren", async () => {
  const app = await openApp({ geo });
  try {
    await app.pick("Wörgl"); app.d.getElementById("star").click(); app.d.getElementById("home").click();
    await app.pick("Linz"); app.d.getElementById("star").click();
    assert.deepEqual(app.chips(), ["Wien", "Wörgl", "Linz", "✏️"]);
    // Bearbeiten über ✏️ und ◀
    const chips = () => [...app.d.querySelectorAll("#favs .chip")];
    chips().pop().click();
    chips()[0].click(); // im Bearbeiten-Modus: Tipp auf Namen wählt keinen Ort
    assert.match(app.text(".place"), /^Linz/);
    chips()[2].querySelector('[data-d="-1"]').click();
    assert.deepEqual(app.chips(), ["Wien", "Linz", "Wörgl", "✓ Fertig"]);
    chips().pop().click();
    assert.deepEqual(JSON.parse(app.storage()["wetter.favs"]).map(f => f.name), ["Wien", "Linz", "Wörgl"]);
    // langes Drücken öffnet ebenfalls den Bearbeiten-Modus
    const c = chips()[1]; c.dispatchEvent(new app.w.Event("pointerdown"));
    await new Promise(r => setTimeout(r, 650)); c.dispatchEvent(new app.w.Event("pointerup"));
    assert.ok(app.d.querySelector(".chip.editing"));
    // Zurücksetzen: Startort, Favoriten nur noch der Startort
    app.d.getElementById("resetBtn").click(); await new Promise(r => setTimeout(r, 60));
    assert.match(app.text(".place"), /^Wörgl/);
    assert.deepEqual(app.chips(), ["Wörgl"]);
  } finally { app.close(); }
});

test("Teilen per Link: benannte Orte ja, Live-Standort nein, Übernahme ja/nein, kaputte Links ignoriert", async () => {
  const sender = await openApp({ geo });
  let link;
  try {
    await sender.pick("Wörgl"); sender.d.getElementById("star").click(); sender.d.getElementById("home").click();
    await sender.pick("Wanstead"); sender.d.getElementById("star").click();
    // selbst benannter Standort wird geteilt, der Live-Standort nicht
    await sender.locate(); sender.d.getElementById("star").click(); await sender.answer("Hütte");
    await sender.locate();
    sender.d.getElementById("shareBtn").click(); await wait(20);
    assert.equal(sender.text("#choiceHint"), "„Hütte“ ist ein selbst gemerkter Ort mit genauer Position.");
    await sender.choose("exact");
    link = sender.d.getElementById("shareText").value;
    assert.match(link, /^https:\/\/rma-labs\.github\.io\/wetter\/#f=[A-Za-z0-9_-]+$/);
  } finally { sender.close(); }

  const friendFavs = { "wetter.favs": [F("Linz", 48.3064, 14.2861), F("Wörgl", 47.4894, 12.0617)] };
  const yes = await openApp({ url: link, storage: friendFavs });
  try {
    assert.match(yes.text("#importBanner"), /Startort: Wörgl/);
    yes.d.getElementById("impYes").click(); await new Promise(r => setTimeout(r, 80));
    assert.deepEqual(yes.chips().filter(c => c !== "✏️"), ["Linz", "Wörgl", "Wien", "Wanstead", "Hütte"], "ergänzt, ohne Doppelte, ohne Live-Standort");
    assert.equal(yes.w.location.hash, "");
    assert.match(yes.text(".place"), /^Wörgl/);
    const gb = JSON.parse(yes.storage()["wetter.favs"]).find(f => f.name === "Wanstead");
    assert.equal(gb.cc, "GB");
    const hut = JSON.parse(yes.storage()["wetter.favs"]).find(f => f.name === "Hütte");
    assert.equal(hut.own, true, "📌-Kennzeichen kommt mit"); assert.equal(hut.acc, 20);
    assert.equal(gb.own, undefined);
  } finally { yes.close(); }

  const no = await openApp({ url: link, storage: friendFavs });
  try {
    no.d.getElementById("impNo").click();
    assert.deepEqual(no.chips().filter(c => c !== "✏️"), ["Linz", "Wörgl"]);
  } finally { no.close(); }

  for (const bad of ["#f=kaputt!!", "#f=eyJhIjoxfQ"]) {
    const b = await openApp({ url: "https://rma-labs.github.io/wetter/" + bad });
    try { assert.equal(b.text("#importBanner"), ""); assert.ok(b.d.querySelector(".place")); } finally { b.close(); }
  }
});

test("Teilen gemerkter GPS-Orte: genau, gerundet, weglassen, abbrechen", async () => {
  const hut = F("Hütte", 46.71234, 13.65432, { own: true, acc: 18 });
  const storage = { "wetter.favs": [F("Wien", 48.2), hut] };
  const linkFor = async choice => {
    const a = await openApp({ storage });
    try {
      a.d.getElementById("shareBtn").click(); await wait(20);
      await a.choose(choice);
      return a.d.getElementById("sharePanel").style.display === "block" ? a.d.getElementById("shareText").value : null;
    } finally { a.close(); }
  };
  const receive = async link => {
    const b = await openApp({ url: link });
    try { b.d.getElementById("impYes").click(); await wait(80); return JSON.parse(b.storage()["wetter.favs"]); } finally { b.close(); }
  };
  const exact = (await receive(await linkFor("exact"))).find(f => f.name === "Hütte");
  assert.equal(exact.latitude, 46.7123); assert.equal(exact.acc, 18);
  const round = (await receive(await linkFor("round"))).find(f => f.name === "Hütte");
  assert.equal(round.latitude, 46.71); assert.equal(round.longitude, 13.65); assert.equal(round.acc, 1000, "Empfänger sieht: nur auf ca. 1 km genau");
  assert.equal((await receive(await linkFor("omit"))).find(f => f.name === "Hütte"), undefined);
  assert.equal(await linkFor(null), null, "abgebrochen: nichts geteilt");

  // ohne gemerkte GPS-Orte keine Rückfrage
  const plain = await openApp({ storage: { "wetter.favs": [F("Wien", 48.2), F("Graz", 47.07)] } });
  try {
    plain.d.getElementById("shareBtn").click(); await wait(20);
    assert.equal(plain.d.getElementById("choiceDlg").hidden, true);
    assert.match(plain.d.getElementById("shareText").value, /#f=/);
  } finally { plain.close(); }
});
