// E-Mail-Empfänger pro Kind (Einstellungen). Gleiche Regel wie auf dem Server (_shared/notify.ts) und in der
// Datenbank (private.valid_email_list): höchstens 5 Adressen.
export const MAX_RECIPIENTS = 5;

/** „a@x.de, b@y.de“ → gültige Adressen (klein, ohne Dubletten) und ungültige Teile. */
export function parseEmails(input: string): { emails: string[]; invalid: string[] } {
  const parts = input.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(p) && p.length <= 254) {
      const e = p.toLowerCase();
      if (!emails.includes(e)) emails.push(e);
    } else invalid.push(p);
  }
  return { emails, invalid };
}
