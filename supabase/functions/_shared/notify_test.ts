import { assert, assertEquals } from "jsr:@std/assert@1";
import { brevoRequest, parentsMail, parseEmails, recipientList, sorgeMail, unitLink } from "./notify.ts";

Deno.test("Empfänger: Komma, Semikolon, Leerzeichen; klein, ohne Dubletten; Ungültiges getrennt", () => {
  assertEquals(parseEmails("Eltern-A@Example.com, eltern-b@example.com; eltern-a@example.com"), { emails: ["eltern-a@example.com", "eltern-b@example.com"], invalid: [] });
  assertEquals(parseEmails("  "), { emails: [], invalid: [] });
  assertEquals(parseEmails("kein-at, a@b, x@y.de"), { emails: ["x@y.de"], invalid: ["kein-at", "a@b"] });
});

Deno.test("Link zur Einheit im Elternbereich", () => {
  assertEquals(unitLink("https://example.org/app", "s1"), "https://example.org/app/#/eltern/einheiten/s1");
  assertEquals(unitLink("https://example.org/app/", "s1"), "https://example.org/app/#/eltern/einheiten/s1");
});

Deno.test("Mail „an die Eltern“: Fach, Thema, Kind, Link; freundlich, ohne Versagen", () => {
  const m = parentsMail({ child: "Kim", subject: "Biologie", topic: "Plusrechnen", link: "https://x/#/eltern/einheiten/s1" });
  assertEquals(m.subject, "Sigma Brain: Kim – Biologie: Plusrechnen bitte gemeinsam anschauen");
  assert(m.text.includes("Kim kommt bei Biologie: Plusrechnen gerade nicht weiter – bitte mit Kim anschauen.") && m.text.includes("https://x/#/eltern/einheiten/s1"));
  assert(m.html.includes('href="https://x/#/eltern/einheiten/s1"'));
  assert(!/versag|schlecht|faul/i.test(m.text));
});

Deno.test("Mail bei Belastung: ohne Inhalte des Kindes, HTML sicher", () => {
  const m = sorgeMail({ child: "<b>Kim</b>", subject: "Deutsch", link: "https://x/#/eltern/einheiten/s2" });
  assert(m.subject.includes("Bitte schau bei"));
  assert(!m.html.includes("<b>Kim</b>") && m.html.includes("&lt;b&gt;Kim&lt;/b&gt;"));
});

Deno.test("Brevo-Anfrage: sender, to, subject, htmlContent, textContent", () => {
  const r = brevoRequest({ from: "absender@example.com", to: ["a@example.com", "b@example.com"], mail: { subject: "S", text: "T", html: "<p>H</p>" } });
  assertEquals(r, {
    sender: { name: "Sigma Brain", email: "absender@example.com" },
    to: [{ email: "a@example.com" }, { email: "b@example.com" }],
    subject: "S", htmlContent: "<p>H</p>", textContent: "T",
  });
});

Deno.test("Empfänger: eingeschaltete Eltern plus weitere Adressen, ohne Dubletten", () => {
  assertEquals(recipientList(["Eltern-A@example.com", null, ""], ["eltern-a@example.com", "oma@example.com"]), ["eltern-a@example.com", "oma@example.com"]);
  assertEquals(recipientList([], []), []);
});
