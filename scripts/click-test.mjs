// Klicktest im echten Browser (Playwright) gegen die lokale Supabase im CI, nie gegen Produktion.
// Legt eine Testfamilie mit „Testkind“ an, klickt Einheiten mit Aura Farming aus und an durch (kein Taschengeld mehr) und
// speichert Bildschirmfotos in click-shots/ (werden als Artefakt hochgeladen).
// Voraussetzungen: lokale Supabase, KI-Ersatzserver (scripts/mock-anthropic.ts), Frontend per
// `vite preview` auf Port 4173. Umgebung: API_URL, ANON_KEY (oder PUBLISHABLE_KEY), DB_URL.
import { chromium, webkit } from "playwright";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";

const API_URL = process.env.API_URL;
const ANON = process.env.ANON_KEY ?? process.env.PUBLISHABLE_KEY;
const DB_URL = process.env.DB_URL;
const BASE = "http://127.0.0.1:4173/lernkonto/";
// BROWSER=webkit für den WebKit-Lauf (Engine aller iPhone-Browser); Standard Chromium.
const ENGINE = process.env.BROWSER === "webkit" ? "webkit" : "chromium";
const SHOTS = `click-shots/${ENGINE}`;
mkdirSync(SHOTS, { recursive: true });

let failed = 0;
let current = null; // für ein Bildschirmfoto, wenn etwas schiefgeht
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}`);
  if (!ok) {
    failed++;
    if (detail !== undefined) console.log("     ", String(detail).slice(0, 600));
  }
};

async function api(route, body, token) {
  const res = await fetch(`${API_URL}/functions/v1/api/${route}`, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: ANON, "x-sigma-api": "2", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function token(email, password) {
  const res = await fetch(`${API_URL}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { "content-type": "application/json", apikey: ANON }, body: JSON.stringify({ email, password }),
  });
  return (await res.json()).access_token;
}

// --- Testfamilie anlegen (neutral, nur lokal) ---
const pw = `Klick-${randomUUID()}`;
const stamp = Date.now();
const mail = { parent: `ct-eltern-${stamp}@example.com`, parent2: `ct-eltern2-${stamp}@example.com`, child: `ct-kind-${stamp}@example.com` };
const code = `CT-${randomUUID()}`;
const hash = createHash("sha256").update(code).digest("hex");
execFileSync("psql", [DB_URL, "-c", `insert into private.setup_codes (code_sha256) values ('${hash}')`]);
const boot = await api("family_admin", { action: "bootstrap", setup_code: code, family_name: "Klicktest", display_name: "Elternteil A", email: mail.parent, password: pw });
check("Setup: Familie angelegt", boot.status === 200, JSON.stringify(boot));
const pTok = await token(mail.parent, pw);
const kid = await api("family_admin", { action: "create_child", display_name: "Testkind", grade: 6, email: mail.child, password: pw }, pTok);
check("Setup: Testkind angelegt", kid.status === 200, JSON.stringify(kid));
const p2 = await api("family_admin", { action: "create_parent", display_name: "Elternteil B", email: mail.parent2, password: pw }, pTok);
check("Setup: zweites Elternkonto (verwaltet nichts)", p2.status === 200, JSON.stringify(p2));

const browser = await (ENGINE === "webkit" ? webkit : chromium).launch();
console.log(`Browser: ${ENGINE}`);

// Wie Safari auf dem iPhone: canvas.toBlob("image/jpeg") schreibt ein eigenes Exif-Segment (APP1) direkt nach SOI.
// WebKit unter Linux tut das nicht von selbst, deshalb wird es hier nachgestellt. Die App muss es vor dem Upload
// entfernen; das CI prüft danach im Funktions-Log, dass der Server nichts mehr bereinigen musste.
const IOS_EXIF = () => {
  window.__exifInjected = 0;
  const orig = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) {
    return orig.call(this, (blob) => {
      if (!blob || type !== "image/jpeg") return cb(blob);
      blob.arrayBuffer().then((buf) => {
        const b = new Uint8Array(buf);
        const exif = new Uint8Array([0xff, 0xe1, 0x00, 0x12, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 0]);
        window.__exifInjected++;
        cb(new Blob([b.subarray(0, 2), exif, b.subarray(2)], { type: "image/jpeg" }));
      });
    }, type, quality);
  };
};
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "de-DE", timezoneId: "Europe/Berlin" };
const desk = { viewport: { width: 1100, height: 900 }, locale: "de-DE", timezoneId: "Europe/Berlin" };

let sawLogin = false;
async function session(email, opts, init) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(IOS_EXIF);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  current = page;
  page.on("pageerror", (e) => check(`Keine JS-Fehler (${email})`, false, e.message));
  await page.goto(BASE + "#/");
  if (!sawLogin) {
    sawLogin = true;
    await page.waitForSelector("#email");
    check("App-Name: Titel und Anmeldung zeigen „Sigma Brain“", (await page.title()) === "Sigma Brain" && (await page.innerText("h1")).includes("Sigma Brain") && (await page.locator(".app-logo img").count()) === 1, await page.title());
    const manifest = await page.evaluate(async () => {
      const href = document.querySelector("link[rel=manifest]")?.getAttribute("href");
      return href ? await (await fetch(href)).json() : null;
    });
    check("App-Name: Manifest mit name/short_name „Sigma Brain“ und Symbolen",
      manifest?.name === "Sigma Brain" && manifest?.short_name === "Sigma Brain" && manifest.background_color === "#F6F3EA" && manifest.theme_color === "#F6F3EA" &&
        ["icon-192.png", "icon-512.png"].every((n) => manifest.icons.some((i) => i.src.endsWith(n) && i.purpose !== "maskable")) &&
        manifest.icons.some((i) => i.purpose === "maskable" && i.src.endsWith("icon-maskable-512.png")) &&
        (await page.evaluate(() => document.querySelector("link[rel=apple-touch-icon]")?.getAttribute("href") ?? "")).endsWith("apple-touch-icon-180.png"), JSON.stringify(manifest));
  }
  await page.fill("#email", email);
  await page.fill("#pw", pw);
  await page.click("button:has-text('Anmelden')");
  await page.waitForLoadState("networkidle");
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const text = (page) => page.innerText("body");

/** Ein kleines echtes JPEG, im Browser selbst erzeugt (Foto vom Stoff ist Pflicht). */
async function photo(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 640; c.height = 480;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 640, 480);
    g.fillStyle = "#123"; g.font = "48px sans-serif"; g.fillText("2 + 3 = 5", 180, 260);
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  });
  return { name: "heft.jpg", mimeType: "image/jpeg", buffer: Buffer.from(b64, "base64") };
}

async function unit(page, label) {
  current = page;
  await page.goto(BASE + "#/einheit/neu?fach=Englisch");
  await page.fill("#struggle", "Ich verstehe Plusrechnen nicht ganz");
  await page.setInputFiles("#photos", await photo(page));
  await page.waitForTimeout(500);
  await page.waitForFunction(() => window.__exifInjected > 0);
  await page.click("button:has-text('Erklär’s mir')");
  await page.click("button:has-text('Ich probier die Aufgaben')", { timeout: 30000 });
  // Aufgaben nacheinander: jede einzeln prüfen, Rückmeldung abwarten, weiter
  let n = 0;
  for (;;) {
    const cur = page.locator("[data-testid=current-task]");
    await cur.waitFor({ timeout: 30000 });
    const q = await cur.locator(".task-q").innerText();
    const [, a, b] = /(\d+) \+ (\d+)/.exec(q) ?? [];
    await page.fill("[placeholder='Deine Antwort']", String(Number(a) + Number(b)));
    if (n === 0) {
      check("Aufgaben nacheinander: nur die aktuelle Aufgabe hat ein Antwortfeld", (await page.locator("[placeholder='Deine Antwort']").count()) === 1);
      check("Kein Mikrofon bei den Antworten zu Übungsaufgaben", (await page.locator(".dictate [placeholder='Deine Antwort']").count()) === 0);
      await shot(page, `${label}-1-aufgaben`);
    }
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
    n++;
    const last = page.locator("button:has-text('Weiter zur Zusammenfassung')");
    if (await last.count()) { await last.click(); break; }
    const was = await cur.getAttribute("data-idx");
    await page.click("button:text-is('Weiter')");
    await page.waitForFunction((w) => document.querySelector("[data-testid=current-task]")?.getAttribute("data-idx") !== w, was);
  }
  // „Noch ein Schwung?“ → „Nein, Schluss für heute“
  await page.click("button:has-text('Nein, Schluss für heute')", { timeout: 30000 });
  await page.fill("#summary", "Ich habe gelernt, wie man beim Plusrechnen einfach weiterzählt.");
  await page.click("button:has-text('Fertig')");
  await page.waitForSelector("text=Geschafft", { timeout: 30000 });
  await page.waitForTimeout(600);
  await shot(page, `${label}-2-geschafft`);
  return text(page);
}

try {
  // 1) Kind, Aura Farming aus (Standard)
  {
    const { ctx, page } = await session(mail.child, phone);
    await page.waitForSelector("text=Deine Woche", { state: "attached", timeout: 15000 }).catch(() => {});
    await shot(page, "01-kind-start-aura-aus");
    const start = await text(page);
    check("Alles aus: Startseite ohne Euro und ohne Aura", !start.includes("€") && !start.includes("✨") && !start.includes("Aura") && !start.includes("⭐") && !start.includes("Wünsche"), start);
    check("App-Name auf der Startseite", start.includes("Sigma Brain"), start);
    check("Wochenziel ohne Betrag, kein Bonus", start.includes("Wochenziel") && !start.includes("Bonus"), start);
    await page.waitForSelector("[data-testid=today-state]", { timeout: 15000 });
    const st0 = await page.locator("[data-testid=today-state]").getAttribute("data-state");
    const line0 = await page.innerText("[data-testid=today-state]");
    check("Heute-Zeile ohne Einheit: „Heute: noch keine Einheit“ (Schultag) oder „Heute schulfrei – Lernen zählt als Extra-Tag“, nie „noch offen“",
      ((st0 === "none" && line0.includes("Heute: noch keine Einheit")) || (st0 === "free" && line0.includes("Heute schulfrei – Lernen zählt als Extra-Tag"))) && !start.includes("noch offen"), { st0, line0 });
    const done = await unit(page, "02-kind-einheit-aura-aus");
    check("Alles aus: Abschluss ohne Euro und ohne Aura", !done.includes("€") && !done.includes("✨") && !done.includes("Aura") && !done.includes("⭐") && !done.includes("Kontostand"), done);
    check("Abschluss mit Lerntag, Stufe und Sticker", done.includes("Lerntag geschafft") && done.includes("Stufe") && done.includes("Neuer Sticker"), done);
    await page.goto(BASE + "#/");
    await page.waitForLoadState("networkidle");
    await page.waitForSelector("[data-testid=today-state]", { timeout: 15000 });
    await shot(page, "03-kind-start-nach-einheit");
    const after = await text(page);
    check("Heute-Zeile nach der Einheit: „Heute: geschafft ✓“", (await page.innerText("[data-testid=today-state]")).includes("Heute: geschafft ✓"), after);
    check("Startseite danach ohne Euro, Serie 1", !after.includes("€") && after.includes("1 Tag"), after);
    await page.goto(BASE + "#/heft");
    await page.waitForLoadState("networkidle");
    await shot(page, "04-kind-heft");
    check("Mein Heft ohne Euro", !(await text(page)).includes("€"));
    await ctx.close();
  }

  // 2) Elternteil B (verwaltet nichts): sieht das Kind samt Aura-Stand, kann nichts schalten, kein Geld
  {
    const { ctx, page } = await session(mail.parent2, desk);
    await page.waitForSelector("text=Testkind");
    await page.waitForSelector("text=Aura-Form");
    await shot(page, "05-eltern-b-uebersicht");
    const t = await text(page);
    check("Elternteil B: sieht Testkind mit ✨ 0 Aura und Aura-Form, kein Euro, kein Auszahlen, kein Hinweis zum Einschalten",
      t.includes("Testkind") && t.includes("✨ 0 Aura") && t.includes("Aura-Form") && !t.includes("€") && !t.includes("Auszahlen") && !t.includes("Taschengeld") && !t.includes("Aura Farming ist aus"), t);
    await page.goto(BASE + "#/eltern/einstellungen");
    await page.waitForSelector("text=Optionen pro Kind");
    await shot(page, "06-eltern-b-einstellungen");
    check("Elternteil B: Schalter gesperrt", await page.locator("input[data-option='stars_enabled']").first().isDisabled());
    // „Meine E-Mails“: jedes Elternkonto schaltet für sich selbst ein, auch ohne „verwaltet“
    const optB = page.locator("[data-testid=my-emails] input[role='switch']").first();
    check("Meine E-Mails: Elternteil B kann für sich einschalten (Standard aus)", !(await optB.isChecked()) && !(await optB.isDisabled()));
    await optB.click();
    await page.waitForTimeout(800);
    await page.reload();
    await page.locator("[data-testid=my-emails] input[role='switch']").first().waitFor();
    await page.waitForTimeout(500);
    check("Meine E-Mails: Einstellung bleibt nach Neuladen", await page.locator("[data-testid=my-emails] input[role='switch']").first().isChecked());
    await shot(page, "06b-eltern-b-meine-emails");
    await ctx.close();
  }

  // 3) Hauptkonto: Übersicht mit Aura (Aura Farming aus → ehrlicher Hinweis), Einstellungen ohne Geld, Konten
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.waitForSelector("text=Testkind");
    await page.waitForSelector("text=Aura-Form");
    await shot(page, "07-eltern-a-uebersicht-aura-aus");
    const o = await text(page);
    check("Übersicht: Aura statt Euro – ✨ 0 Aura, +0 Aura diese Woche, Aura-Form, Serie",
      o.includes("✨ 0 Aura") && o.includes("+0 Aura diese Woche") && o.includes("Aura-Form") && o.includes("Serie: 1 Tag") && !o.includes("€") && !o.includes("Auszahlen") && !o.includes("Ausgezahlt"), o);
    check("Übersicht: Hinweis „Aura Farming ist aus – Testkind sieht das nicht“ mit Link", o.includes("Aura Farming ist aus – Testkind sieht das nicht") &&
      (await page.locator(".aura-off a[href*='eltern/einstellungen']").count()) === 1, o);
    await page.goto(BASE + "#/eltern/einstellungen");
    const sw = page.locator("input[data-option='stars_enabled']").first();
    await sw.waitFor();
    await page.waitForSelector("text=Alle Aura-Beträge"); // Familienwerte laden getrennt; Aura-Beträge stehen im Reiter „Aura“
    await shot(page, "08-eltern-a-einstellungen");
    const st = await text(page);
    check("Einstellungen: Schalter „Aura Farming (Aura und Wunschliste)“, Verweis auf die Aura-Regeln",
      st.includes("Aura Farming (Aura und Wunschliste)") && (await page.locator("a[href*='eltern/aura']").count()) === 1 && !st.includes("Stern"), st);
    check("Einstellungen: „Aufgaben pro Einheit“ (Standard 4)", (await page.inputValue("#tasks_per_unit")) === "4" && st.includes("Aufgaben pro Einheit"));
    check("Einstellungen: kein Taschengeld mehr (Schalter, Tagesbetrag, Serienbonus, Wochenhöchstbetrag)",
      !st.includes("Taschengeld") && !st.includes("Serienbonus") && !st.includes("Höchstens pro Woche") && !st.includes("€") &&
      (await page.locator("input[data-option='money_enabled']").count()) === 0, st);
    // E-Mail an die Eltern: Empfänger pro Kind (nur Beispieladressen)
    const notify = page.locator("input[id^='notify-']").first();
    await notify.fill("eltern-a@example.com, Eltern-B@example.com");
    await page.click("button:has-text('Speichern') >> nth=0");
    await page.waitForSelector("text=Gespeichert.");
    await page.reload();
    await page.locator("input[id^='notify-']").first().waitFor();
    await page.waitForFunction(() => (document.querySelector("input[id^=notify-]")?.value ?? "").includes("eltern-b@example.com"));
    check("Einstellungen: weitere E-Mail-Adressen gespeichert (klein geschrieben), „Meine E-Mails“ erklärt, wann",
      (await page.locator("input[id^='notify-']").first().inputValue()) === "eltern-a@example.com, eltern-b@example.com" && (await text(page)).includes("Weitere E-Mail-Adressen") && (await text(page)).includes("Sofort eine E-Mail an"));
    await notify.fill("kein-at");
    await page.click("button:has-text('Speichern') >> nth=0");
    check("Einstellungen: ungültige Adresse wird gemeldet", await page.locator("text=Das sieht nicht nach einer E-Mail-Adresse aus").isVisible());
    await page.goto(BASE + "#/eltern/konten");
    await page.waitForSelector("text=Elternkonten");
    await shot(page, "09-eltern-a-konten");
    check("Hauptkonto: Zuordnung „verwaltet“ sichtbar", (await text(page)).includes("Testkind: verwaltet"));
    await ctx.close();
  }

  // 6) Hauptkonto: Aura Farming einschalten, Wunsch anlegen
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.goto(BASE + "#/eltern/einstellungen");
    const sw = page.locator("input[data-option='stars_enabled']").first();
    await sw.waitFor();
    await sw.click();
    await page.waitForFunction(() => document.querySelector("input[data-option=stars_enabled]")?.checked === true);
    await page.waitForTimeout(800);
    await page.goto(BASE + "#/eltern/wuensche");
    await page.click("button:has-text('Wunsch hinzufügen')");
    check("Wunsch-Formular: Platzhalter „z. B. 5 € Taschengeld“", (await page.locator("input[id^='t-new-']").getAttribute("placeholder")) === "z. B. 5 € Taschengeld");
    await page.fill("input[id^='t-new-']", "Kinoabend");
    await page.fill("input[id^='e-new-']", "🎬");
    await page.fill("input[id^='s-new-']", "10");
    check("Wunsch-Formular: Preis in Aura", (await text(page)).includes("Preis in Aura"));
    await page.click("button:has-text('Hinzufügen')");
    await page.waitForSelector("text=Kinoabend");
    await shot(page, "13-eltern-a-wuensche");
    check("Hauptkonto: Wunsch angelegt", (await text(page)).includes("Kinoabend · 10 Aura"), await text(page));
    await ctx.close();
  }

  // 7) Kind: Aura sammeln, Wunsch einlösen
  {
    const { ctx, page } = await session(mail.child, phone);
    await page.waitForSelector("text=✨ 0 Aura", { timeout: 15000 }).catch(() => {});
    await shot(page, "14-kind-start-sterne");
    const start = await text(page);
    check("Aura an: Startseite mit Aura-Karte „Aura Farming“, ✨ 0 Aura und Link", start.includes("✨ 0 Aura") && start.includes("Aura Farming") && !start.includes("⭐") && !start.includes("Stern"), start);
    // Erste Einheit heute, heute gelernt: einziger Zähltag seit Beginn → 100 %
    check("Aura-Form: neues Kind, heute gelernt → 100 % und „Max Aura ✨“ (Tage vor der ersten Einheit zählen nicht)", start.includes("Aura-Form") && start.includes("100 %") && start.includes("Max Aura ✨") && !/verpasst|verloren|abgezogen/i.test(start), start);
    check("Aura-Form: Balken mit Wert für Screenreader", (await page.locator("[role=meter][aria-label='Aura-Form']").getAttribute("aria-valuenow")) === "100");
    const done = await unit(page, "15-kind-einheit-sterne");
    check("Aura an: Abschluss mit +10 Aura ✨ und Wochenziel mit Aura", done.includes("+10 Aura ✨") && done.includes("Wochenziel (+20 Aura ✨)") && !done.includes("⭐") && !done.includes("Stern"), done);
    await page.goto(BASE + "#/wuensche");
    await page.waitForSelector("text=Kinoabend");
    await shot(page, "16-kind-wuensche");
    check("Aura Farming: Überschrift, Preis „kostet 10 Aura“, genug Aura", (await text(page)).includes("Aura Farming") && (await text(page)).includes("kostet 10 Aura") && (await text(page)).includes("Genug Aura gesammelt"), await text(page));
    await page.click("button:has-text('Einlösen')");
    await page.waitForSelector("text=wartet auf Mama oder Papa");
    await shot(page, "17-kind-wunsch-eingeloest");
    check("Einlösen: Aura reserviert", (await text(page)).includes("✨ 0 Aura") && (await text(page)).includes("10 Aura sind für offene Wünsche reserviert"), await text(page));
    await ctx.close();
  }

  // 8) Elternteil B sieht die Einlösung nicht (verwaltet nicht); Hauptkonto bestätigt
  {
    const { ctx, page } = await session(mail.parent2, desk);
    await page.waitForSelector("text=Testkind");
    check("Elternteil B: keine Einlösung zum Bestätigen", !(await text(page)).includes("Wünsche zum Einlösen"));
    await ctx.close();
  }
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.waitForSelector("text=Wünsche zum Einlösen");
    const ov = await text(page);
    check("Übersicht: Aura-Form-Balken mit 100 %, heute geschafft, +10 Aura diese Woche, 10 Aura reserviert, kein Hinweis (Aura Farming an)",
      ov.includes("Aura-Form") && ov.includes("100 % · Max Aura ✨") && ov.includes("heute geschafft ✓") && ov.includes("+10 Aura diese Woche") && ov.includes("10 Aura reserviert für offene Wünsche") && !ov.includes("Aura Farming ist aus"), ov);
    await page.fill("input[placeholder='Ein Satz ans Kind (optional)']", "Am Samstag gehen wir!");
    await shot(page, "18-eltern-a-einloesung");
    await page.click("button:has-text('Bestätigen')");
    await page.waitForSelector("text=Erfüllt (bei Geld: ausgezahlt)?");
    await shot(page, "18b-eltern-a-erfuellt-dialog");
    check("Bestätigen fragt „Erfüllt (bei Geld: ausgezahlt)?“", (await text(page)).includes("Erfüllt (bei Geld: ausgezahlt)?"));
    await page.click("button:has-text('Ja, erfüllt')");
    await page.waitForSelector("text=Wünsche zum Einlösen", { state: "detached" });
    await ctx.close();
  }
  {
    const { ctx, page } = await session(mail.child, phone);
    await page.goto(BASE + "#/wuensche");
    await page.waitForSelector("text=bestätigt");
    await shot(page, "19-kind-wunsch-bestaetigt");
    const t = await text(page);
    check("Kind sieht Bestätigung und den Satz der Eltern", t.includes("bestätigt") && t.includes("Am Samstag gehen wir!"), t);
    await ctx.close();
  }

  // 9) Reaktion: Hauptkonto reagiert auf eine Einheit, Kind sieht sie auf der Startseite und im Heft
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.goto(BASE + "#/eltern/einheiten");
    await page.locator("a[href*='#/eltern/einheiten/']").first().click();
    await page.waitForSelector("text=Deine Reaktion");
    await page.click("button.emoji-pick:has-text('💪')");
    await page.fill("input[id^='rm-']", "Toll, wie du drangeblieben bist!");
    await shot(page, "20-eltern-a-reaktion");
    await page.click("button:has-text('Reaktion senden')");
    await page.waitForSelector("text=Gespeichert");
    await ctx.close();
  }
  {
    const { ctx, page } = await session(mail.child, phone);
    await page.waitForSelector("text=findet deine", { timeout: 15000 });
    await shot(page, "21-kind-start-reaktion");
    const t = await text(page);
    check("Kind sieht die Reaktion auf der Startseite", t.includes("Elternteil A findet deine Englisch-Einheit 💪") && t.includes("Toll, wie du drangeblieben bist!"), t);
    await page.reload();
    await page.waitForLoadState("networkidle");
    check("Reaktion nach dem Ansehen nicht mehr oben", !(await text(page)).includes("findet deine"));
    await page.goto(BASE + "#/heft");
    await page.locator("a[href*='#/heft/']").first().click();
    await page.waitForSelector("text=Reaktionen");
    await shot(page, "22-kind-heft-reaktion");
    check("Reaktion im Heft", (await text(page)).includes("Elternteil A findet deine Englisch-Einheit 💪"));
    await ctx.close();
  }

  // 10) Blitzrunde: Angebot auf der Startseite, 5 Fragen, Feedback, Ergebnis mit Rekord
  {
    const { ctx, page } = await session(mail.child, phone);
    await page.waitForSelector("text=Blitzrunde starten", { timeout: 15000 });
    await shot(page, "23-kind-start-blitz-angebot");
    const offer = (await page.locator(".blitz-offer").first().innerText()).replace(/\s+/g, " ");
    check("Blitz: Angebot ohne Zeitangabe", offer.includes("5 schnelle Fragen") && !offer.includes("Sekunden"), offer);
    await page.click("text=Blitzrunde starten");
    await page.locator("button:has-text('Los!')").waitFor({ timeout: 30000 });
    const intro = (await text(page)).replace(/\s+/g, " ");
    check("Blitz: Startseite der Runde ohne Zeitangabe", intro.includes("5 schnelle Fragen") && !intro.includes("Sekunden"), intro);
    await page.click("button:has-text('Los!')");
    for (let i = 0; i < 5; i++) {
      await page.locator(".blitz-option").first().waitFor();
      if (i === 0) {
        await shot(page, "24-kind-blitz-frage");
        const q = await text(page);
        check("Blitz: kein Countdown während der Runde", q.includes("Frage 1 von 5") && !/\b\d+ s\b/.test(q) && !q.includes("Sekunden"), q);
        await page.waitForTimeout(1500); // ohne Timer endet die Runde nicht von selbst
        check("Blitz: Runde wartet auf die Antwort", (await page.locator(".blitz-option").count()) === 4 && !(await text(page)).includes("von 5 richtig"));
      }
      await page.locator(".blitz-option").first().click();
      if (i === 0) {
        await page.waitForTimeout(200);
        await shot(page, "25-kind-blitz-feedback");
      }
      await page.waitForTimeout(800);
    }
    await page.waitForSelector("text=von 5 richtig", { timeout: 15000 });
    await page.waitForTimeout(400);
    await shot(page, "26-kind-blitz-ergebnis");
    const t = await text(page);
    check("Blitz: Ergebnis mit erstem Rekord, nur richtige Antworten, keine Zeit", /\d von 5 richtig/.test(t) && t.includes("Dein erster Rekord") && !t.includes("Sekunden"), t);
    await page.goto(BASE + "#/");
    await page.waitForLoadState("networkidle");
    check("Blitz: Angebot auf der Startseite einmal pro Tag", !(await text(page)).includes("Blitzrunde starten"));
    await ctx.close();
  }

  // 11) Teamziel: Hauptkonto schaltet es ein, Kind sieht den gemeinsamen Fortschritt
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.goto(BASE + "#/eltern/einstellungen");
    const sw = page.locator("input[data-option='team_goal_enabled']");
    await sw.waitFor();
    await sw.click();
    await page.fill("#team_goal_units", "3");
    await page.fill("#team_goal_reward", "Pizzaabend");
    await page.click("button[type=submit]:has-text('Speichern')");
    await page.waitForSelector("text=Gespeichert.");
    await shot(page, "27-eltern-a-teamziel");
    await page.goto(BASE + "#/eltern");
    await page.waitForSelector("text=Teamziel: 1 von 3");
    await shot(page, "28-eltern-a-uebersicht-teamziel");
    await ctx.close();
  }

  // 12) Mein Look: Farbschema mit Vorschau, gesperrte Schemata, Emoji; gilt danach in der ganzen Kinderansicht
  {
    const { ctx, page } = await session(mail.child, phone);
    await page.waitForSelector("text=Teamziel: 1 von 3");
    check("Kind sieht das Teamziel", (await text(page)).includes("zusammen schafft ihr Pizzaabend"));
    await page.click("text=Mein Look");
    await page.waitForSelector("text=Farben");
    const t = await text(page);
    check("Look: zwei Schemata frei, höhere gesperrt", t.includes("Karopapier") && t.includes("Ozean") && t.includes("🔒 ab Stufe 3") && t.includes("🔒 ab Stufe 5"), t);
    await page.click("button.theme-card:has-text('Ozean')");
    await page.click("button.emoji-pick:has-text('🦊')");
    await shot(page, "29-kind-mein-look");
    await page.click("button:has-text('Speichern')");
    await page.waitForSelector("text=Gespeichert!");
    await page.goto(BASE + "#/");
    await page.reload();
    await page.waitForSelector("text=Teamziel");
    await page.waitForTimeout(500);
    await shot(page, "30-kind-start-ozean");
    const paper = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim());
    check("Look: Ozean bleibt nach dem Neuladen, Emoji im Titel", paper === "#eaf4fa" && (await page.innerText("h1")).includes("🦊"), paper);
    await ctx.close();
  }
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.waitForSelector("text=Testkind");
    const paper = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim());
    check("Look: Elternbereich bleibt im Standard", paper === "#fbfaf5", paper);
    await ctx.close();
  }

  // 13) Diktieren: simulierte Spracherkennung (Chromium im CI hat kein Mikrofon). Zwischenergebnis live im Feld,
  // Text bleibt editierbar; abgelehnte Freigabe → Hinweis, kein zweites Nachfragen; ohne API → Hinweis.
  {
    const fake = (mode) => {
      window.__recCount = 0;
      if (mode === "none") { delete window.SpeechRecognition; delete window.webkitSpeechRecognition; return; }
      class FakeRec {
        constructor() { window.__recCount++; window.__rec = this; this.lang = ""; }
        start() {
          window.__lang = this.lang;
          if (mode === "denied") { setTimeout(() => { this.onerror?.({ error: "not-allowed" }); this.onend?.(); }, 50); return; }
          setTimeout(() => this.onstart?.(), 20);
          setTimeout(() => this.onresult?.({ results: [Object.assign([{ transcript: "ich verstehe nicht" }], { isFinal: false })] }), 200);
        }
        stop() {
          // wie Safari: Stücke ohne führendes Leerzeichen, das letzte noch vorläufig
          this.onresult?.({ results: [Object.assign([{ transcript: "ich verstehe" }], { isFinal: true }), Object.assign([{ transcript: "nicht warum" }], { isFinal: true }), Object.assign([{ transcript: "man kürzt" }], { isFinal: false })] });
          setTimeout(() => this.onend?.(), 20);
        }
        abort() { this.onend?.(); }
      }
      window.SpeechRecognition = undefined;
      window.webkitSpeechRecognition = FakeRec;
    };
    {
      const { ctx, page } = await session(mail.child, phone, `(${fake})("ok")`);
      await page.goto(BASE + "#/einheit/neu?fach=Englisch");
      await page.waitForSelector("#struggle");
      check("Diktieren: Mikrofon bei „Wo hängst du?“ und „Worum ging es?“", (await page.locator(".dictate .mic").count()) === 2);
      await page.fill("#struggle", "Bei Brüchen:");
      await page.click("button[aria-label='Diktieren: Wo hängst du?']");
      await page.waitForFunction(() => document.querySelector("#struggle").value.includes("ich verstehe nicht"));
      await page.waitForSelector("text=Ich höre zu");
      await shot(page, "31-kind-diktieren");
      check("Diktieren: Deutsch, Knopf gedrückt", (await page.evaluate(() => window.__lang)) === "de-DE" && (await page.getAttribute(".dictate.listening .mic", "aria-pressed")) === "true");
      await page.click("button[aria-label='Diktieren beenden']");
      await page.waitForSelector(".dictate.listening", { state: "detached" });
      const v = await page.inputValue("#struggle");
      check("Diktieren: Text angehängt, Zuhören beendet", v === "Bei Brüchen: ich verstehe nicht warum man kürzt" && !(await text(page)).includes("Ich höre zu"), v);
      await page.waitForTimeout(150);
      await page.keyboard.type("?");
      check("Diktieren: Text bleibt editierbar", (await page.inputValue("#struggle")).endsWith("kürzt?"));
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.child, phone, `(${fake})("denied")`);
      await page.goto(BASE + "#/einheit/neu?fach=Englisch");
      await page.click("button[aria-label='Diktieren: Wo hängst du?']");
      await page.waitForSelector("text=Tipp aufs Mikrofon deiner Tastatur");
      await shot(page, "32-kind-diktieren-abgelehnt");
      await page.click("button[aria-label='Diktieren: Worum ging es im Unterricht?']");
      await page.waitForSelector(".dictate-status:has-text('Tipp aufs Mikrofon deiner Tastatur') >> nth=1");
      check("Diktieren abgelehnt: Hinweis, kein zweites Nachfragen", (await page.evaluate(() => window.__recCount)) === 1);
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.child, phone, `(${fake})("none")`);
      await page.goto(BASE + "#/einheit/neu?fach=Englisch");
      await page.click("button[aria-label='Diktieren: Wo hängst du?']");
      await page.waitForSelector("text=Tipp aufs Mikrofon deiner Tastatur");
      check("Ohne Spracherkennung: Hinweis und Fokus im Feld", (await page.evaluate(() => document.activeElement?.id)) === "struggle");
      await ctx.close();
    }
    // Mitwachsende Felder auf iPhone-Größe: langer Text, Feld wächst bis ca. 40 % der Höhe, dann scrollt es selbst
    {
      const { ctx, page } = await session(mail.child, phone);
      await page.goto(BASE + "#/einheit/neu?fach=Englisch");
      await page.waitForSelector("#struggle");
      const m = () => page.evaluate(() => {
        const el = document.querySelector("#struggle");
        const mic = el.parentElement.querySelector(".mic").getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { h: r.height, sh: el.scrollHeight, ch: el.clientHeight, top: el.scrollTop, oy: cs.overflowY, pr: parseFloat(cs.paddingRight),
          micW: mic.width, micInside: mic.right <= r.right + 1, vh: window.innerHeight };
      });
      const empty = await m();
      const mid = "Ich verstehe nicht, warum man beim Kürzen oben und unten durch dieselbe Zahl teilt. ".repeat(3);
      await page.fill("#struggle", mid);
      const grown = await m();
      check("Textfeld wächst mit dem Text (ohne eigenen Scrollbalken)", grown.h > empty.h + 20 && grown.oy === "hidden" && grown.sh <= grown.ch + 2, { empty, grown });
      await page.fill("#struggle", "");
      await page.click("#struggle");
      await page.keyboard.type("Ich verstehe nicht, warum man beim Kürzen oben und unten durch dieselbe Zahl teilt. ".repeat(12));
      const long = await m();
      await shot(page, "33-kind-langer-text");
      check("Langer Text: Feld höchstens ca. 40 % der Bildschirmhöhe, dann scrollt es selbst", long.h <= long.vh * 0.4 + 4 && long.h >= long.vh * 0.2 && long.oy === "auto" && long.sh > long.ch, long);
      check("Langer Text: Cursorzeile (Ende) ist im Feld zu sehen", long.top + long.ch >= long.sh - 4, long);
      check("Mikrofon verdeckt keinen Text (Innenabstand rechts ≥ Knopfbreite)", long.pr >= long.micW && long.micInside, long);
      check("Langer Text: Feld ist im sichtbaren Bereich", await page.evaluate(() => { const r = document.querySelector("#struggle").getBoundingClientRect(); return r.bottom <= window.innerHeight + 1 && r.top >= -1; }));
      // Antwortfeld und Zusammenfassung nutzen dieselbe Komponente
      check("Gemeinsame Komponente: alle mehrzeiligen Felder wachsen mit", await page.evaluate(() => [...document.querySelectorAll("textarea")].every((t) => t.classList.contains("auto-grow"))));
      await ctx.close();
    }
  }

  // 14) KI-Verbrauch: nur das Hauptkonto sieht die Karte; Preise und Budget in den Einstellungen, ab 80 % Hinweis
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.waitForSelector("[data-testid=ai-usage]", { timeout: 15000 });
    const t = await page.innerText("[data-testid=ai-usage]");
    check("KI-Verbrauch: Karte mit Beschriftung, Link und Hinweis auf fehlende Preise (Ersatz-Modelle)",
      t.includes("KI-Verbrauch im") && t.includes("Schätzung aus der App. Verbindlich ist die Anthropic Console.") && t.includes("kein Preis hinterlegt") &&
        (await page.getAttribute("[data-testid=ai-usage] a[href*='platform.claude.com/spending/api-usage']", "href")) !== null, t);
    await shot(page, "33-eltern-ki-verbrauch");
    await page.goto(BASE + "#/eltern/einstellungen");
    await page.waitForSelector("text=KI-Kosten");
    const models = await page.locator(".price-row").evaluateAll((rows) => rows.map((r) => r.querySelector("input").value));
    check("KI-Kosten: Standardpreise vorbelegt", JSON.stringify(models) === JSON.stringify(["claude-haiku-5-5", "claude-sonnet-5-5"]), models);
    await page.fill("#monthly_ai_budget_usd", "0,01");
    for (const [model, inp, out] of [["mock-main", "1000", "1000"], ["mock-quick", "1000", "1000"]]) {
      await page.click("button:has-text('Modell hinzufügen')");
      const row = page.locator(".price-row").last().locator("input");
      await row.nth(0).fill(model);
      await row.nth(1).fill(inp);
      await row.nth(2).fill(out);
    }
    await shot(page, "34-eltern-ki-kosten");
    await page.click("button:has-text('KI-Kosten speichern')");
    await page.waitForSelector("form[aria-label='KI-Kosten'] >> text=Gespeichert.");
    await page.goto(BASE + "#/eltern");
    await page.waitForSelector("[data-testid=ai-budget-warning]", { timeout: 15000 });
    const w = await page.innerText("[data-testid=ai-budget-warning]");
    check("KI-Verbrauch: ab 80 % Hinweis oben in der Übersicht", w.includes("des Monatsbudgets") && !(await page.innerText("[data-testid=ai-usage]")).includes("kein Preis hinterlegt"), w);
    await shot(page, "35-eltern-ki-warnung");
    await ctx.close();
  }
  {
    const { ctx, page } = await session(mail.parent2, desk);
    await page.waitForSelector("text=Testkind");
    await page.waitForTimeout(1500);
    check("KI-Verbrauch: Elternteil B (kein Hauptkonto) sieht keine Karte und keine KI-Kosten",
      (await page.locator("[data-testid=ai-usage]").count()) === 0 && (await page.locator("[data-testid=ai-budget-warning]").count()) === 0);
    await page.goto(BASE + "#/eltern/einstellungen");
    await page.waitForSelector("text=Für die ganze Familie");
    check("KI-Kosten: Abschnitt nur fürs Hauptkonto", !(await page.innerText("body")).includes("KI-Kosten"));
    await ctx.close();
  }

  // 15) Aufgaben nacheinander (iPhone-Größe), Ablauf bei falschen Antworten: Hilfe nur auf Wunsch und zurück zur
  // selben Aufgabe; falsch → kurze Meldung und drei Knöpfe; Lösungsweg auf Wunsch, „Versteh ich trotzdem nicht“ bis zu
  // den Eltern; Tipp → dieselbe Aufgabe nochmal; Notizblock zeichnen, nach Neuladen noch da, beim Prüfen mitgeschickt
  {
    execFileSync("psql", [DB_URL, "-c", "update public.family_settings set daily_ai_call_limit = 500"]);
    const { ctx, page } = await session(mail.child, phone);
    current = page;
    await page.goto(BASE + "#/einheit/neu?fach=Biologie");
    await page.fill("#struggle", "Ich verstehe Plusrechnen nicht ganz");
    await page.setInputFiles("#photos", await photo(page));
    await page.waitForTimeout(500);
    await page.click("button:has-text('Erklär’s mir')");
    await page.click("button:has-text('Ich probier die Aufgaben')", { timeout: 30000 });
    await page.locator("[data-testid=current-task][data-idx='1']").waitFor({ timeout: 30000 });
    const progress = await page.innerText("[data-testid=task-progress]");
    check("Aufgaben: Fortschritt „Aufgabe 1 von 4“, nur eine Aufgabe sichtbar, kein Pflichtfoto",
      progress === "Aufgabe 1 von 4" && (await page.locator(".task-progress .dots li").count()) === 4 && (await page.locator("button:has-text('Versteh ich nicht')").count()) === 1 &&
        !(await text(page)).includes("Pflicht"), progress);
    check("Rechenweg-Foto: bei einer Rechenaufgabe in Biologie angeboten", (await page.locator("[data-testid=work-photo]").count()) === 1);
    // Aufgabe 1: „Versteh ich nicht“ → Erklärung → „Jetzt hab ich’s“ → zurück zur SELBEN Aufgabe
    await page.locator("button:has-text('Versteh ich nicht')").click();
    await page.waitForSelector("button:has-text('Jetzt hab ich’s 💡')", { timeout: 30000 });
    await shot(page, "50-hilfe-erklaerung");
    const t1 = await text(page);
    check("Hilfe: ausführliche Erklärung direkt an der Aufgabe, Antwortfeld solange weg",
      t1.includes("Lass uns das in Ruhe anschauen") && t1.includes("6 + 2") && t1.includes("Erklär’s mir bitte nochmal ausführlicher") &&
      (await page.locator("[placeholder='Deine Antwort']").count()) === 0, t1);
    const box1 = page.locator("[data-testid=current-task]");
    await page.click("button:has-text('Erklär’s mir bitte nochmal ausführlicher')");
    await box1.locator("text=Erklärung 2 von höchstens 3").waitFor({ timeout: 30000 });
    check("Hilfe: zweite Erklärung mit anderen Worten, die erste eingeklappt", (await box1.locator("details.help-old").count()) === 1);
    await page.click("button:has-text('Jetzt hab ich’s 💡')");
    await page.locator("[placeholder='Deine Antwort']").waitFor({ timeout: 30000 });
    const back1 = await page.innerText("[data-testid=current-task]");
    check("Hilfe: „Jetzt hab ich’s“ führt zurück zur selben Aufgabe (keine Prüfaufgabe, keine neue Aufgabe)",
      (await page.getAttribute("[data-testid=current-task]", "data-idx")) === "1" && back1.includes("nochmal selbst") && !back1.includes("Prüfaufgabe") &&
        (await page.locator(".task-progress .dots li").count()) === 4, back1);
    await shot(page, "51-hilfe-zurueck-zur-aufgabe");
    await page.fill("[placeholder='Deine Antwort']", "5");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
    await page.click("button:text-is('Weiter')");

    // Aufgabe 2: Frust-Antwort → nur kurze Meldung und drei Knöpfe, keine Erklärung von selbst
    await page.locator("[data-testid=current-task][data-idx='2']").waitFor();
    check("Aufgaben: erledigte Aufgabe bleibt eingeklappt sichtbar („mit Erklärung“), Fortschritt 2 von 4",
      (await page.locator("[data-testid=done-task]").count()) === 1 && (await page.innerText("[data-testid=done-task] summary")).includes("mit Erklärung") &&
        (await page.innerText("[data-testid=task-progress]")) === "Aufgabe 2 von 4");
    await page.fill("[placeholder='Deine Antwort']", "GRRR keine Ahnung");
    await page.click("button:has-text('Prüfen')");
    const box2 = page.locator("[data-testid=current-task]");
    await box2.locator("[data-testid=wrong-actions]").waitFor({ timeout: 30000 });
    await shot(page, "52-falsch-drei-knoepfe");
    const w2 = await box2.innerText();
    check("Falsch: kurze Meldung, drei Knöpfe, keine Erklärung, kein Lösungsweg, kein Antwortfeld",
      /noch nicht/i.test(await box2.locator("[data-testid=task-feedback].wrong").innerText()) &&
        ["Tipp bitte", "Nochmal versuchen", "Keine Ahnung – zeig mir den Lösungsweg"].every((b) => w2.includes(b)) &&
        !w2.includes("Lass uns das in Ruhe anschauen") && !w2.includes("Ergebnis") && (await page.locator("[placeholder='Deine Antwort']").count()) === 0, w2);
    await box2.locator("button:has-text('Keine Ahnung – zeig mir den Lösungsweg')").click();
    await box2.locator("[data-testid=solution-way]").waitFor({ timeout: 30000 });
    const way = await box2.locator("[data-testid=solution-way]").innerText();
    check("Lösungsweg: Schritt für Schritt in kurzen Zeilen (höchstens 6), Ergebnis am Ende, dazu „Weiter“ und „Versteh ich trotzdem nicht“",
      (await box2.locator("[data-testid=solution-way] li").count()) <= 6 && (await box2.locator("[data-testid=solution-way] li.way-result").innerText()).includes("7") &&
        (await box2.locator("button:text-is('Weiter')").count()) === 1 && (await box2.locator("button:has-text('Versteh ich trotzdem nicht')").count()) === 1 &&
        (await page.locator(".task-progress .dots li").count()) === 4, way);
    await shot(page, "53-loesungsweg");
    await box2.locator("button:has-text('Versteh ich trotzdem nicht')").click();
    await box2.locator("button:has-text('Erklär’s mir bitte nochmal ausführlicher')").waitFor({ timeout: 30000 });
    check("„Versteh ich trotzdem nicht“ → ausführliche Erklärung", (await box2.innerText()).includes("Lass uns das in Ruhe anschauen"));
    for (const n of [2, 3]) {
      await box2.locator("button:has-text('Erklär’s mir bitte nochmal ausführlicher')").click();
      await box2.locator(`text=Erklärung ${n} von höchstens 3`).waitFor({ timeout: 30000 });
    }
    await box2.locator("button:has-text('Erklär’s mir bitte nochmal ausführlicher')").click();
    await box2.locator("text=Mama oder Papa").waitFor({ timeout: 30000 });
    await page.locator("button:text-is('Weiter')").waitFor({ timeout: 30000 });
    await shot(page, "54-hilfe-eltern");
    const b2 = await box2.innerText();
    check("Hilfe: nach drei Erklärungen freundlich an die Eltern, Lösungsweg bleibt, weiter geht’s", b2.includes("Das schauen wir uns am besten mit Mama oder Papa an") && b2.includes("So geht’s"), b2);
    await page.click("button:text-is('Weiter')");

    // Aufgabe 3: falsch → „Nochmal versuchen“ → falsch → „Tipp bitte“ → Tipp, dieselbe Aufgabe mit leerem Feld → richtig
    await page.locator("[data-testid=current-task][data-idx='3']").waitFor();
    // Fortsetzen nach Neuladen: mitten in Aufgabe 3 neu laden → wieder Aufgabe 3, angefangener Text noch da
    await page.fill("[placeholder='Deine Antwort']", "Mein angefangener Text");
    await page.waitForTimeout(300);
    await page.reload();
    await page.locator("[data-testid=current-task][data-idx='3']").waitFor({ timeout: 30000 });
    check("Fortsetzen: nach Neuladen wieder in Aufgabe 3, angefangener Text noch im Feld",
      (await page.inputValue("[placeholder='Deine Antwort']")) === "Mein angefangener Text" && (await page.innerText("[data-testid=task-progress]")) === "Aufgabe 3 von 4");
    await page.fill("[placeholder='Deine Antwort']", "1");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].wrong").waitFor({ timeout: 30000 });
    const t3 = await page.innerText("[data-testid=current-task]");
    check("Falsch: keine Erklärung der KI („Schau nochmal genau hin“ bleibt weg), noch 2 Versuche", !t3.includes("Schau nochmal genau hin") && t3.includes("Noch 2 Versuche") && !t3.includes("So geht’s"), t3);
    await page.click("button:has-text('Nochmal versuchen')");
    await page.locator("[placeholder='Deine Antwort']").waitFor();
    await page.fill("[placeholder='Deine Antwort']", "2");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=wrong-actions]").waitFor({ timeout: 30000 });
    check("Falsch: nach jedem falschen Versuch wieder die drei Knöpfe, noch 1 Versuch", (await page.innerText("[data-testid=current-task]")).includes("Noch 1 Versuch"));
    await page.click("button:has-text('Tipp bitte')");
    await page.locator("[data-testid=tip]").waitFor({ timeout: 30000 });
    await page.locator("[placeholder='Deine Antwort']").waitFor();
    const tipText = await page.innerText("[data-testid=tip]");
    check("Tipp: ein kurzer Hinweis ohne Ergebnis, danach dieselbe Aufgabe mit leerem Antwortfeld",
      tipText.includes("Fang bei der ersten Zahl an") && !/\b9\b/.test(tipText) && (await page.getAttribute("[data-testid=current-task]", "data-idx")) === "3" &&
        (await page.inputValue("[placeholder='Deine Antwort']")) === "", tipText);
    await shot(page, "55a-tipp");
    await page.fill("[placeholder='Deine Antwort']", "9");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
    check("Sofort-Rückmeldung: richtig → kurzes Lob und „Weiter“", (await page.innerText("[data-testid=task-feedback]")).length > 0 && (await page.locator("button:text-is('Weiter')").count()) === 1);
    await page.click("button:text-is('Weiter')");
    check("Markierung: „Lösung angesehen“ und „mit Tipp“ bei den erledigten Aufgaben",
      (await page.locator("[data-testid=done-task][data-outcome=revealed]").count()) === 1 && (await page.locator("[data-testid=done-task][data-outcome=tip]").count()) === 1);

    // Aufgabe 4: Notizblock – zeichnen (Seite scrollt nicht), Neuladen, Vollbild, aufziehen, beim Prüfen mitschicken
    await page.locator("[data-testid=current-task][data-idx='4']").waitFor();
    await page.click("button:has-text('Notizblock')");
    const canvas = page.locator("[data-testid=scratch-canvas]");
    await canvas.waitFor();
    check("Notizblock: Zeichenfläche verhindert Scrollen (touch-action: none)", (await canvas.evaluate((c) => getComputedStyle(c).touchAction)) === "none");
    const box = await canvas.boundingBox();
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const strokes = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("scratch:")).map(([, v]) => JSON.parse(v).strokes.length)[0] ?? 0);
    await page.evaluate(() => {
      window.__pe = [];
      for (const t of ["pointerdown", "pointerup", "pointercancel", "lostpointercapture"]) window.addEventListener(t, (e) => window.__pe.push(`${t}:${e.pointerType}:${e.pointerId}`), true);
    });
    // 1) Maus/Finger-Strich
    await page.mouse.move(box.x + 30, box.y + 40);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + 30 + i * 15, box.y + 40 + (i % 2) * 25);
    await page.mouse.up();
    const afterMouse = await strokes();
    check("Notizblock: Strich mit Maus/Finger wird gespeichert", afterMouse === 1, JSON.stringify({ afterMouse, events: await page.evaluate(() => window.__pe) }));
    // 2) Stift-Strich wie Apple Pencil (pointerType „pen“, eigene Kennung)
    await page.evaluate(({ x, y }) => {
      const c = document.querySelector("[data-testid=scratch-canvas]");
      const ev = (type, dx, dy) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: "pen", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, pressure: 0.5, clientX: x + dx, clientY: y + dy }));
      ev("pointerdown", 0, 0);
      for (let i = 1; i <= 8; i++) ev("pointermove", i * 15, 6 * i);
      ev("pointerup", 120, 48);
    }, { x: box.x + 60, y: box.y + 120 });
    const afterPen = await strokes();
    check("Notizblock: Strich mit Stift (Apple Pencil) wird gespeichert", afterPen === 2, JSON.stringify({ afterPen, events: await page.evaluate(() => window.__pe) }));
    const ink = () => page.evaluate(() => {
      const c = document.querySelector("[data-testid=scratch-canvas]");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n;
    });
    const inkBefore = await ink();
    check("Notizblock: Zeichnen mit Stift hinterlässt Striche, Seite bleibt stehen", inkBefore > 50 && (await page.evaluate(() => window.scrollY)) === scrollBefore, { inkBefore, scrollBefore });
    await page.click("button:has-text('Rückgängig')");
    const inkUndo = await ink();
    const stored = await strokes();
    check("Notizblock: Rückgängig nimmt den letzten Strich weg", inkUndo < inkBefore && inkUndo > 0 && stored === 1, JSON.stringify({ inkBefore, inkUndo, stored }));
    await shot(page, "56a-notizblock");
    // Höhe aufziehen
    // Griff erst in den sichtbaren Bereich holen (auf dem iPhone liegt er unter dem Rand)
    await page.locator(".scratch-grip").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 150));
    const h0 = (await page.locator(".scratch-paper").boundingBox()).height;
    const grip = await page.locator(".scratch-grip").boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 120, { steps: 5 });
    await page.mouse.up();
    const h1 = (await page.locator(".scratch-paper").boundingBox()).height;
    check("Notizblock: Höhe lässt sich aufziehen", h1 > h0 + 60, JSON.stringify({ h0, h1, grip }));
    // Vollbild
    await page.click("button:has-text('Vollbild')");
    const full = await page.locator(".scratchpad.full").boundingBox();
    check("Notizblock: Vollbild füllt den Bildschirm", !!full && full.width >= 380 && full.height >= 800, full);
    await shot(page, "56b-notizblock-vollbild");
    await page.click("button:has-text('Verkleinern')");
    // Neuladen: Zeichnung ist noch da
    await page.reload();
    await page.locator("[data-testid=current-task][data-idx='4']").waitFor({ timeout: 30000 });
    await canvas.waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    check("Notizblock: nach Neuladen noch da (gleiche Aufgabe, gleiche Striche)", (await ink()) > 0);
    await page.fill("[placeholder='Deine Antwort']", "11");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
    const fb = await page.innerText("[data-testid=task-feedback]");
    check("Notizblock: wird beim Prüfen mitgeschickt, KI bezieht den Weg ein", fb.includes("Notizblock"), fb);
    const meta = execFileSync("psql", [DB_URL, "-tAc", "select count(*) from public.session_photos where kind = 'scratch' and task_idx = 4"]).toString().trim();
    check("Notizblock: als Bild gespeichert (privater Speicher)", Number(meta) >= 1, meta);
    await shot(page, "56c-notizblock-geprueft");
    await page.click("button:has-text('Weiter zur Zusammenfassung')");
    // „Noch ein Schwung?“: Ja → 3 ähnliche Aufgaben im selben Ablauf → Frage erneut → Nein → Zusammenfassung
    const offer = page.locator("[data-testid=extra-offer]");
    await offer.waitFor({ timeout: 30000 });
    check("Noch ein Schwung: Frage mit „Ja, her damit!“ und „Nein, Schluss für heute“",
      (await offer.innerText()).includes("Willst du noch einen Schwung ähnlicher Übungsaufgaben?") && (await offer.locator("button:has-text('Ja, her damit!')").count()) === 1 &&
        (await offer.locator("button:has-text('Nein, Schluss für heute')").count()) === 1);
    await shot(page, "57a-noch-ein-schwung");
    await offer.locator("button:has-text('Ja, her damit!')").click();
    await page.locator("[data-testid=current-task][data-idx='5']").waitFor({ timeout: 30000 });
    check("Noch ein Schwung: neue Aufgaben im selben Ablauf", (await page.innerText("[data-testid=current-task]")).includes("Extra 1"));
    for (const [idx, a] of [[5, "5"], [6, "7"], [7, "9"]]) {
      await page.locator(`[data-testid=current-task][data-idx='${idx}']`).waitFor({ timeout: 30000 });
      await page.fill("[placeholder='Deine Antwort']", a);
      await page.click("button:has-text('Prüfen')");
      await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
      await page.click(idx === 7 ? "button:has-text('Weiter zur Zusammenfassung')" : "button:text-is('Weiter')");
    }
    await page.locator("[data-testid=extra-offer][data-rounds='1']").waitFor({ timeout: 30000 });
    check("Noch ein Schwung: danach erneut die Frage", (await page.locator("[data-testid=extra-offer]").count()) === 1);
    await page.click("button:has-text('Nein, Schluss für heute')");
    await page.fill("#summary", "Ich habe gelernt, wie man beim Plusrechnen einfach weiterzählt.");
    await page.click("button:has-text('Fertig')");
    await page.waitForSelector("text=Geschafft", { timeout: 30000 });
    check("Hilfe: Einheit mit Hilfe ganz normal geschafft", (await text(page)).includes("Geschafft"));
    await ctx.close();
  }
  {
    const { ctx, page } = await session(mail.parent, desk);
    await page.waitForSelector("text=Hier hängt’s gerade", { timeout: 15000 });
    await shot(page, "55-eltern-hier-haengts");
    const o = await text(page);
    check("Eltern: „Hier hängt’s gerade“ mit Fach, Thema, wie oft und Ergebnis", o.includes("Biologie: Plusrechnen") && o.includes("2× Hilfe") && o.includes("noch nicht verstanden – am besten mit dir anschauen"), o);
    await page.click("text=Biologie: Plusrechnen");
    await page.waitForSelector("text=Ausführliche Hilfe zu „Plusrechnen“");
    await shot(page, "56-eltern-einheit-hilfe");
    check("Eltern: Einheit zeigt die Hilfe-Verläufe", (await page.locator("text=Ausführliche Hilfe zu „Plusrechnen“").count()) === 2);
    check("Eltern: Notizblock bei der Aufgabe sichtbar", (await page.locator("[data-testid=parent-scratch]").count()) === 1 && (await page.locator("[data-testid=parent-scratch] img").count()) >= 1);
    const marks = await page.locator("[data-testid=parent-outcome]").evaluateAll((els) => els.map((e) => e.getAttribute("data-outcome")));
    check("Eltern: Markierung je Aufgabe (mit Erklärung, Lösung angesehen, mit Tipp, richtig; dazu der Extra-Schwung)", JSON.stringify(marks) === JSON.stringify(["help", "revealed", "tip", "ok", "ok", "ok", "ok"]), JSON.stringify(marks));
    check("Eltern: sehen bei der Einheit, wie viele Extra-Schwünge gemacht wurden", (await page.locator("[data-testid=extra-rounds]").innerText()).includes("1 Extra-Schwung"));
    await shot(page, "57-eltern-notizblock");
    await ctx.close();
  }
  // 16) Anders gelernt: eigenes Kind (Tage noch frei), Knopf unter den Einheiten, Nachhilfe eintragen; Eltern sehen
  // den Eintrag in Übersicht und Einheiten-Liste und nehmen ihn zurück
  {
    const olMail = `ct-kind-ol-${stamp}@example.com`;
    const olKid = await api("family_admin", { action: "create_child", display_name: "Kind Zwei", grade: 7, email: olMail, password: pw }, pTok);
    check("Anders gelernt: zweites Kind angelegt", olKid.status === 200, JSON.stringify(olKid));
    {
      const { ctx, page } = await session(olMail, phone);
      await page.waitForSelector("[data-testid=today-state]");
      const nudge = page.locator("section[aria-label='Dein Konto'] [data-testid=other-nudge-today]");
      check("Anders gelernt sichtbarer: Link direkt in der Aura-Farming-Karte unter „Heute: …“",
        (await nudge.count()) === 1 && (await page.locator("section[aria-label='Dein Konto']").innerText()).includes("Nachhilfe gehabt oder anders gelernt? Eintragen"));
      await shot(page, "56b-kind-aura-karte-anders-gelernt");
      await nudge.click();
      await page.waitForSelector("#other-note");
      // das Hinscrollen ist animiert: warten, bis das Eingabefeld im Bild ist
      const inView = await page.waitForFunction(() => {
        const r = document.querySelector("#other-note")?.getBoundingClientRect();
        return !!r && r.top < window.innerHeight && r.bottom > 0;
      }, null, { timeout: 5000 }).then(() => true).catch(() => false);
      check("Anders gelernt sichtbarer: Link öffnet das Formular und scrollt hin", inView);
      const y = page.locator("[data-testid=other-nudge-yesterday]");
      if (await y.count()) {
        await page.waitForTimeout(800); // animiertes Scrollen ausklingen lassen, sonst trifft der Klick daneben
        await y.click();
        const yOk = await page.waitForFunction(() => document.querySelectorAll("input[name=other-day]")[1]?.checked === true, null, { timeout: 5000 })
          .then(() => true).catch(() => false);
        check("Gestern-Hinweis: öffnet das Formular für gestern", yOk,
          await page.evaluate(() => JSON.stringify([...document.querySelectorAll("input[name=other-day]")].map((i) => i.checked))));
      } else {
        console.log("     (gestern war kein Schultag – Gestern-Hinweis zu Recht nicht sichtbar)");
      }
      await page.click("button:has-text('Abbrechen')");
      const btn = page.locator("button:has-text('Ich hab heute anders gelernt')");
      check("Anders gelernt: Knopf unter dem Einheiten-Bereich", (await btn.count()) === 1);
      await btn.click();
      await page.click("label:has-text('Nachhilfe')");
      await page.fill("#other-note", "Nachhilfe gehabt");
      await page.click("form button[type=submit]:has-text('Eintragen')");
      await page.waitForSelector("text=Schreib kurz in ein paar Wörtern");
      check("Anders gelernt: 2 Wörter reichen nicht (ohne KI)", true);
      await page.fill("#other-note", "Brüche multiplizieren geübt");
      check("Anders gelernt: mitwachsendes Feld mit Mikrofon", (await page.locator("#other-note.auto-grow").count()) === 1);
      await shot(page, "57-kind-anders-gelernt");
      await page.click("form button[type=submit]:has-text('Eintragen')");
      await page.waitForSelector("text=der Tag zählt", { timeout: 15000 });
      await page.waitForSelector("[data-testid=today-state][data-state=done]", { timeout: 15000 });
      const t = await text(page);
      check("Anders gelernt: Tag zählt sofort (Heute geschafft, Serie 1), Eintrag sichtbar",
        t.includes("Serie: 1 Tag") && t.includes("Nachhilfe – ‚Brüche multiplizieren geübt‘"), t);
      await shot(page, "58-kind-anders-gelernt-fertig");
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.parent, desk);
      const line = page.locator("[data-testid=parent-other-entry]", { hasText: "Nachhilfe – ‚Brüche multiplizieren geübt‘" });
      await line.first().waitFor({ timeout: 15000 });
      check("Anders gelernt: Eltern sehen den Eintrag in der Übersicht", (await line.count()) === 1);
      await shot(page, "59-eltern-anders-gelernt");
      page.once("dialog", (d) => d.accept());
      await line.locator("button:has-text('Zurücknehmen')").click();
      await page.waitForSelector("[data-testid=parent-other-entry][data-status=revoked]", { timeout: 15000 });
      check("Anders gelernt: zurückgenommen, bleibt durchgestrichen sichtbar", (await page.locator("text=zurückgenommen").count()) >= 1);
      await page.goto(BASE + "#/eltern/einheiten");
      await page.waitForSelector("[data-testid=parent-other-entry]", { timeout: 15000 });
      check("Anders gelernt: Eintrag in der Einheiten-Liste", (await text(page)).includes("Kind Zwei · "));
      await shot(page, "60-eltern-einheiten-anders-gelernt");
      await ctx.close();
    }
    {
      const { ctx, page } = await session(olMail, phone);
      await page.waitForSelector("[data-testid=today-state]");
      const st = await page.getAttribute("[data-testid=today-state]", "data-state");
      check("Anders gelernt: nach dem Zurücknehmen zählt der Tag nicht mehr", st === "none" || st === "free", st);
      await ctx.close();
    }
    // 17) „Anders gelernt“ in der Aura-Farming-Karte, Aura-Regeln, Aura nachtragen (docs/DECISIONS.md 112 f.)
    const kzId = String(olKid.data.id);
    execFileSync("psql", [DB_URL, "-c", `update public.child_settings set stars_enabled = true where child_id = '${kzId}'`]);
    // Elternteil B verwaltet danach gar kein Kind mehr (Kind Zwei wurde ihm beim Anlegen automatisch zugeordnet)
    execFileSync("psql", [DB_URL, "-c", `update public.child_managers set active = false where parent_id = '${p2.data.id}'`]);
    {
      // Elternteil B verwaltet kein Kind: sieht die Regeln, darf sie aber nicht ändern
      const { ctx, page } = await session(mail.parent2, desk);
      await page.goto(BASE + "#/eltern/aura");
      await page.waitForSelector("[data-testid=aura-rules]");
      check("Aura-Regeln: ohne verwaltetes Kind nur lesen", await page.locator("#stars_per_unit").isDisabled() &&
        (await page.locator("button:has-text('Aura-Regeln speichern')").count()) === 0 && (await text(page)).includes("Ändern dürfen nur Eltern"));
      check("Nachtragen: ohne verwaltetes Kind kein Formular", (await page.locator("#manual-child").count()) === 0);
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.parent, desk);
      await page.click("button[role=tab]:has-text('Aura')");
      await page.waitForSelector("[data-testid=aura-rules]");
      const t = await text(page);
      check("Aura-Regeln: eigener Menüpunkt mit allen Beträgen, Erklärung und Beispiel",
        ["pro Lerntag (Einheit)", "„anders gelernt“", "Bonus fürs Üben auf eine Arbeit", "Wochenziel: Lerntage pro Woche", "fürs erreichte Wochenziel", "Blitzrunde", "pro abgeschlossenem Extra-Schwung"].every((s) => t.includes(s)) &&
        (await page.locator(".aura-rule").count()) === 7 && t.includes("Beispiel:") && t.includes("Gilt für die ganze Familie"), t);
      const preview = page.locator("[data-testid=aura-preview]");
      check("Aura-Regeln: Vorschau pro Woche bei 5 Lerntagen", (await preview.innerText()).startsWith("So viel Aura gibt es ungefähr pro Woche bei 5 Lerntagen: 70 Aura"), await preview.innerText());
      await page.fill("#stars_per_unit", "12");
      check("Aura-Regeln: Vorschau rechnet beim Tippen mit", (await preview.innerText()).includes(": 80 Aura"), await preview.innerText());
      await shot(page, "62-eltern-aura-regeln");
      await page.click("button:has-text('Aura-Regeln speichern')");
      await page.waitForSelector("text=Gespeichert – gilt ab sofort.");
      const dbv = execFileSync("psql", [DB_URL, "-tAc", `select f.stars_per_unit from public.family_settings f join public.profiles p on p.family_id = f.family_id where p.login_email = '${mail.parent}'`]).toString().trim();
      check("Aura-Regeln: gespeichert", dbv === "12", dbv);
      await page.fill("#stars_per_unit", "10");
      await page.click("button:has-text('Aura-Regeln speichern')");
      await page.waitForSelector("text=Gespeichert – gilt ab sofort.");

      // Aura nachtragen: gestern, mit Lerntag
      const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" });
      await page.selectOption("#manual-child", { label: "Kind Zwei" });
      await page.fill("#manual-date", yesterday);
      check("Nachtragen: Datum höchstens heute", (await page.getAttribute("#manual-date", "max")) === new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Berlin" }));
      await page.fill("#manual-stars", "30");
      await page.fill("#manual-reason", "Nachhilfe Mathe");
      await page.check("[data-testid=manual-learn]");
      await shot(page, "63-eltern-aura-nachtragen");
      await page.click("button:has-text('Nachtragen')");
      await page.waitForSelector("text=Nachgetragen: +30 Aura", { timeout: 15000 });
      check("Nachtragen: Bestätigung mit Lerntag", (await text(page)).includes("Der Tag zählt jetzt als Lerntag."));
      await page.waitForSelector("[data-testid=manual-row]");
      check("Nachtragen: in der Liste der letzten Nachträge", (await page.locator("[data-testid=manual-row]").first().innerText()).includes("Nachhilfe Mathe"));
      const kind = execFileSync("psql", [DB_URL, "-tAc", `select kind || ':' || status from public.other_learning where child_id = '${kzId}' and date = '${yesterday}' and status = 'active'`]).toString().trim();
      check("Nachtragen: Tag zählt als „anders gelernt“, Art „von Eltern nachgetragen“", kind === "parent_added:active", kind);
      await ctx.close();
    }
    {
      const { ctx, page } = await session(olMail, phone);
      const note = page.locator("[data-testid=aura-notes]");
      await note.waitFor({ timeout: 15000 });
      check("Nachtragen: Kind bekommt beim Öffnen einen Hinweis", (await note.innerText()).includes("+30 Aura – von Elternteil A nachgetragen: Nachhilfe Mathe"), await note.innerText());
      await shot(page, "64-kind-aura-nachgetragen");
      // „gesehen“ wird im Hintergrund gespeichert: erst die Antwort abwarten, dann neu laden
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("rpc/mark_aura_seen"), { timeout: 15000 }),
        note.locator("button:has-text('Super, danke!')").click(),
      ]);
      await page.reload();
      await page.waitForSelector("[data-testid=today-state]");
      check("Nachtragen: Hinweis nur einmal", (await page.locator("[data-testid=aura-notes]").count()) === 0);
      await page.goto(BASE + "#/wuensche");
      await page.waitForSelector("[data-testid=aura-history]");
      check("Nachtragen: im Aura-Verlauf des Kindes", (await page.locator("[data-testid=aura-history] li[data-kind=manual]").innerText()).includes("+30 Aura – von Elternteil A nachgetragen: Nachhilfe Mathe"));
      await shot(page, "65-kind-aura-verlauf");
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.parent, desk);
      const row = page.locator("[data-testid=manual-row]", { hasText: "Nachhilfe Mathe" });
      await row.first().waitFor({ timeout: 15000 });
      check("Nachtragen: Liste der letzten Nachträge in der Übersicht", (await row.count()) === 1);
      page.once("dialog", (d) => d.accept());
      await row.locator("button:has-text('Zurücknehmen')").click();
      await page.waitForSelector("[data-testid=manual-row][data-status=revoked]", { timeout: 15000 });
      const sum = execFileSync("psql", [DB_URL, "-tAc", `select coalesce(sum(stars), 0) from public.star_ledger where child_id = '${kzId}' and kind in ('manual', 'manual_revoke')`]).toString().trim();
      check("Nachtragen: Zurücknehmen per Gegenbuchung (Summe 0, nichts gelöscht)", sum === "0", sum);
      await shot(page, "66-eltern-nachtrag-zurueck");
      await ctx.close();
    }
  }
  // 18) Wunsch vorschlagen: Kind schlägt vor, Eltern geben mit Preis frei bzw. lehnen ab, Kind sieht den Hinweis
  {
    {
      const { ctx, page } = await session(mail.child, phone);
      await page.goto(BASE + "#/wuensche");
      await page.click("button:has-text('Wunsch vorschlagen')");
      await page.fill("#proposal-title", "Kinobesuch");
      await page.fill("#proposal-emoji", "🎬");
      await page.fill("#proposal-stars", "300");
      await shot(page, "67-kind-wunsch-vorschlagen");
      await page.click("button:has-text('Vorschlagen')");
      await page.waitForSelector("text=Dein Vorschlag wartet jetzt auf Freigabe", { timeout: 15000 });
      await page.click("button:has-text('Wunsch vorschlagen')");
      await page.fill("#proposal-title", "Neues Buch");
      await page.click("button:has-text('Vorschlagen')");
      await page.locator("[data-testid=proposal]").nth(1).waitFor({ timeout: 15000 });
      const waiting = await page.locator("[data-testid=proposal][data-status=open]").count();
      check("Vorschlag: erscheint beim Kind als „wartet auf Freigabe“, ist noch nicht auf der Wunschliste",
        waiting === 2 && (await page.innerText("[data-testid=proposals]")).includes("wartet auf Freigabe") && (await page.locator(".wish", { hasText: "Kinobesuch" }).count()) === 0);
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.parent, desk);
      const row = page.locator("[data-testid=parent-proposal]", { hasText: "Kinobesuch" });
      await row.waitFor({ timeout: 15000 });
      check("Vorschlag: Eltern sehen ihn in der Übersicht, Aura-Vorschlag des Kindes vorausgefüllt", (await row.locator("[data-testid=proposal-stars]").inputValue()) === "300");
      await row.locator("[data-testid=proposal-stars]").fill("350");
      await shot(page, "68-eltern-vorschlag");
      await row.locator("button:has-text('Freigeben')").click();
      await row.waitFor({ state: "detached", timeout: 15000 });
      const other = page.locator("[data-testid=parent-proposal]", { hasText: "Neues Buch" });
      await other.locator("button:has-text('Ablehnen')").click();
      await other.locator("input[placeholder^='Kurze Nachricht']").fill("Bücher holen wir aus der Bücherei.");
      await other.locator("button:has-text('Ablehnen')").click();
      await other.waitFor({ state: "detached", timeout: 15000 });
      await page.goto(BASE + "#/eltern/wuensche");
      await page.waitForSelector("text=Kinobesuch", { timeout: 15000 });
      check("Vorschlag: freigegeben → normaler Wunsch mit Elternpreis auf der Wunschliste", (await text(page)).includes("350"));
      await ctx.close();
    }
    {
      const { ctx, page } = await session(mail.child, phone);
      const news = page.locator("[data-testid=wish-news]");
      await news.waitFor({ timeout: 15000 });
      check("Vorschlag: Kind bekommt den Hinweis „… ist jetzt auf der Liste – 350 Aura“", (await news.innerText()).includes("Dein Wunsch ‚Kinobesuch‘ ist jetzt auf der Liste – 350 Aura"), await news.innerText());
      await shot(page, "69-kind-wunsch-freigegeben");
      await Promise.all([
        page.waitForResponse((r) => r.url().includes("rpc/mark_proposals_seen"), { timeout: 15000 }),
        news.locator("button:has-text('Super!')").click(),
      ]);
      await page.goto(BASE + "#/wuensche");
      await page.waitForSelector("text=Kinobesuch", { timeout: 15000 });
      const declined = page.locator("[data-testid=proposal][data-status=declined]");
      check("Vorschlag: abgelehnter mit Nachricht sichtbar, freigegebener auf der Liste",
        (await declined.innerText()).includes("Bücher holen wir aus der Bücherei.") && (await page.locator(".wish", { hasText: "Kinobesuch" }).count()) === 1);
      await declined.locator("button:has-text('Ausblenden')").click();
      await declined.waitFor({ state: "detached", timeout: 15000 });
      check("Vorschlag: abgelehnten ausgeblendet (bleibt gespeichert)", execFileSync("psql", [DB_URL, "-tAc", "select count(*) from public.wish_proposals where hidden and status = 'declined'"]).toString().trim() !== "0");
      await page.goto(BASE + "#/");
      await page.waitForSelector("[data-testid=today-state]");
      check("Vorschlag: Hinweis nur einmal", (await page.locator("[data-testid=wish-news]").count()) === 0);
      await ctx.close();
    }
  }

  // 19) Fairere Bewertung: iPhone-Apostroph und verrutschter Apostroph → richtig, mit freundlichem Lernhinweis
  {
    const { ctx, page } = await session(mail.child, phone);
    current = page;
    await page.goto(BASE + "#/einheit/neu?fach=Englisch");
    await page.fill("#struggle", "Verneinung im Past Simple");
    await page.setInputFiles("#photos", await photo(page));
    await page.waitForTimeout(500);
    await page.click("button:has-text('Erklär’s mir')");
    await page.click("button:has-text('Ich probier die Aufgaben')", { timeout: 30000 });
    await page.locator("[data-testid=current-task][data-idx='1']").waitFor({ timeout: 30000 });
    check("Rechenweg-Foto: in Sprachen ausgeblendet, Notizblock bleibt", (await page.locator("[data-testid=work-photo]").count()) === 0 && (await page.locator("button:has-text('Notizblock')").count()) === 1);
    execFileSync("psql", [DB_URL, "-c", `update public.session_tasks set solution = E'1. was + not.\\nErgebnis: She wasn''t in the kitchen.' where session_id in (select s.id from public.sessions s join auth.users u on u.id = s.child_id where u.email = '${mail.child}' and s.subject = 'Englisch' and s.status = 'started')`]);
    await page.fill("[placeholder='Deine Antwort']", "She was’nt in the kitchen");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
    const note = await page.locator("[data-testid=task-note]").innerText();
    check("Fair: „She was’nt in the kitchen“ → richtig mit Lernhinweis zur üblichen Schreibweise", note.includes("Kleiner Tipp") && note.includes("wasn't"), note);
    await shot(page, "72-richtig-mit-hinweis");
    await page.click("button:text-is('Weiter')");
    await page.locator("[data-testid=current-task][data-idx='2']").waitFor();
    await page.fill("[placeholder='Deine Antwort']", "she wasn’t in the kitchen");
    await page.click("button:has-text('Prüfen')");
    await page.locator("[data-testid=task-feedback].right").waitFor({ timeout: 30000 });
    check("Fair: nur Kleinschreibung, Punkt fehlt → richtig ohne Hinweis", (await page.locator("[data-testid=task-note]").count()) === 0);
    const done = await page.locator("[data-testid=done-task] summary").first().innerText();
    check("Fair: Aufgabe mit Hinweis zählt als richtig gelöst (nicht „mit Tipp“)", !done.includes("Tipp"), done);
    execFileSync("psql", [DB_URL, "-c", `update public.sessions set status = 'abandoned' where subject = 'Englisch' and status = 'started' and child_id = (select id from auth.users where email = '${mail.child}')`]);
    await ctx.close();
  }
} catch (e) {
  failed++;
  if (current) await shot(current, "99-fehler").catch(() => {});
  console.log("FAIL Abbruch –", e instanceof Error ? e.message : String(e));
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} fehlgeschlagen` : "\nKlicktest OK");
process.exit(failed ? 1 : 0);
