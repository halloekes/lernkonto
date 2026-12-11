import { assert, assertEquals } from "jsr:@std/assert@1";
import { parseProposal } from "./wish_proposal.ts";
import { wishMail } from "./notify.ts";
import { PROPOSAL_STARS_BAD, PROPOSAL_TITLE_BAD } from "./wording.ts";

Deno.test("Wunschvorschlag: Titel Pflicht (max. 60), Emoji/Notiz/Aura optional", () => {
  assertEquals(parseProposal({ title: "  Neues Buch  " }), { title: "Neues Buch", emoji: null, note: null, stars: null });
  assertEquals(parseProposal({ title: "Kino", emoji: "🎬", note: "https://example.com/film", stars: "300" }),
    { title: "Kino", emoji: "🎬", note: "https://example.com/film", stars: 300 });
  assertEquals(parseProposal({ title: "" }), { error: PROPOSAL_TITLE_BAD });
  assertEquals(parseProposal({ title: "x".repeat(61) }), { error: PROPOSAL_TITLE_BAD });
  assertEquals(parseProposal({ title: "Kino", stars: 0 }), { error: PROPOSAL_STARS_BAD });
  assertEquals(parseProposal({ title: "Kino", stars: 2.5 }), { error: PROPOSAL_STARS_BAD });
  assert("error" in parseProposal({ title: "Kino", note: "x".repeat(301) }));
});

Deno.test("E-Mail bei Vorschlägen: gesammelt, ohne Preis-Versprechen", () => {
  const m = wishMail({ child: "Kim", titles: ["Kino", "Neues Buch"], link: "https://example.com/#/eltern/wuensche" });
  assert(m.subject.includes("Kim") && m.text.includes("„Kino“, „Neues Buch“") && m.text.includes("2 Wünsche") && m.text.includes("höchstens einmal am Tag"));
  assert(m.html.includes("#/eltern/wuensche"));
});
