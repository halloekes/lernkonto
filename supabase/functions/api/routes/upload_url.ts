// Foto-Upload (SPEC 4.1): signierte Upload-URL ausstellen, danach Zeile in session_photos anlegen.
// Pfad: {family_id}/{child_id}/{yyyy}/{mm}/{session_id}/{präfix}{n}.jpg, Präfix je Zweck (photo_limits.ts):
// material-, solution-t{aufgabe}-a{versuch}-, scratch-t{aufgabe}-a{versuch}- (alt: solution-r{runde}-).
// Grenzen werden pro Zweck gezählt (Stoff-Fotos zählen nie bei Rechenweg oder Notizblock mit).
import { db, loadOwnSession, requireChild } from "../../_shared/db.ts";
import { HttpError, json, str, uuid } from "../../_shared/http.ts";
import { inspectJpeg, sha256Hex, stripJpegMetadata } from "../../_shared/jpeg.ts";
import { LIMITS, limitMessage, parsePurpose, photoPrefix } from "../../_shared/photo_limits.ts";

// Keine sichtbare Grenze für Stoff-Fotos (Wunsch 1.12.2026). Technische Obergrenzen (LIMITS), damit eine KI-Anfrage
// mit allen Fotos (2000 px, je ~0,3–0,6 MB, base64) plus Gedächtnis-Fotos unter dem Anfrage-Limit bleibt.
const MAX_BYTES = 5 * 1024 * 1024;

export default async function handler(req: Request, body: Record<string, unknown>): Promise<Response> {
  const caller = await requireChild(req);
  const action = str(body, "action");
  const session = await loadOwnSession(caller, uuid(body, "session_id"));
  if (session.status !== "started") throw new HttpError(409, "Zu dieser Einheit kannst du keine Fotos mehr hinzufügen.");

  const purpose = parsePurpose(body);
  if (!purpose) throw new HttpError(400, "Die Anfrage war ungültig.", "bad purpose");
  const { kind, round, taskIdx } = purpose;

  const [yyyy, mm] = session.date.split("-");
  const folder = `${caller.profile.family_id}/${caller.userId}/${yyyy}/${mm}/${session.id}`;
  const prefix = photoPrefix(purpose);

  if (action === "sign") {
    if (kind === "material") {
      const { count } = await db().from("session_messages").select("id", { count: "exact", head: true }).eq("session_id", session.id);
      if ((count ?? 0) > 0) throw new HttpError(409, "Die Erklärung läuft schon – neue Fotos gehen erst in einer neuen Einheit.");
    }
    // vorhandene Objekte zählen (auch noch nicht bestätigte), damit Pfade nie kollidieren
    const { data: objects, error: listErr } = await db().storage.from("photos").list(folder, { limit: 100 });
    if (listErr) throw new HttpError(500, "Der Upload konnte nicht vorbereitet werden.", listErr.message);
    const existing = (objects ?? []).filter((o) => o.name.startsWith(prefix)).length;
    const max = LIMITS[kind];
    // angefangene, nie bestätigte Uploads (Abbrüche) großzügig zulassen, aber nicht unbegrenzt
    if (existing >= max * 2 + 3) throw new HttpError(409, `Hier wurden schon ${existing} Fotos hochgeladen – das reicht.`);
    // bestätigte Fotos genau dieses Zwecks zählen (Einheit bzw. Aufgabe + Versuch)
    let q = db().from("session_photos").select("id", { count: "exact", head: true }).eq("session_id", session.id).eq("kind", kind);
    q = round === null ? q.is("round", null) : q.eq("round", round);
    q = taskIdx === null ? q.is("task_idx", null) : q.eq("task_idx", taskIdx);
    const { count: confirmed } = await q;
    const tooMany = limitMessage(purpose, confirmed ?? 0);
    if (tooMany) throw new HttpError(409, tooMany);

    const path = `${folder}/${prefix}${existing + 1}.jpg`;
    const { data, error } = await db().storage.from("photos").createSignedUploadUrl(path);
    if (error || !data) throw new HttpError(500, "Der Upload konnte nicht vorbereitet werden.", error?.message);
    return json({ path, token: data.token, signed_url: data.signedUrl });
  }

  if (action === "confirm") {
    const path = str(body, "path", { max: 300 });
    if (!path.startsWith(`${folder}/${prefix}`) || !/^[\w\-/]+\.jpg$/.test(path)) {
      throw new HttpError(400, "Die Anfrage war ungültig.", "path mismatch");
    }
    const { data: blob, error } = await db().storage.from("photos").download(path);
    if (error || !blob) throw new HttpError(404, "Das Foto ist nicht angekommen. Versuch es noch einmal.", error?.message);
    let bytes = new Uint8Array(await blob.arrayBuffer());
    let info = inspectJpeg(bytes);
    // Ungültige Uploads (zu groß, kein JPEG, mit EXIF/GPS) werden nicht gespeichert, sondern sofort entfernt.
    // Das ist kein Löschen von Nutzerdaten: die Datei wurde nie angenommen.
    const reject = async (status: number, msg: string) => {
      await db().storage.from("photos").remove([path]);
      throw new HttpError(status, msg);
    };
    if (bytes.length > MAX_BYTES) await reject(413, "Das Foto ist zu groß.");
    if (!info) return await reject(415, "Das Foto konnte nicht gelesen werden.");
    if (info.metadata.length) {
      // Nur die Art loggen, nie Bildinhalte oder Werte. Bereinigen statt ablehnen; abgelehnt wird nur,
      // was sich nicht bereinigen lässt. Die Datei war noch nicht angenommen, überschrieben wird also nichts Gespeichertes.
      const found = info.metadata.join(",");
      const cleaned = stripJpegMetadata(bytes);
      const cleanedInfo = cleaned ? inspectJpeg(cleaned) : null;
      if (!cleaned || !cleanedInfo || cleanedInfo.metadata.length) {
        console.warn(`upload_url: Metadaten ${found} gefunden, nicht bereinigbar – abgelehnt`);
        await reject(422, "Das Foto enthält noch Zusatzdaten (z. B. Standort). Bitte lade die App neu und versuch es noch einmal.");
      } else {
        const { error: upErr } = await db().storage.from("photos").upload(path, cleaned, { contentType: "image/jpeg", upsert: true });
        if (upErr) {
          console.warn(`upload_url: Metadaten ${found} gefunden, bereinigte Datei nicht speicherbar – abgelehnt`);
          await reject(500, "Das Foto konnte nicht gespeichert werden. Versuch es noch einmal.");
        }
        console.warn(`upload_url: Metadaten ${found} gefunden – serverseitig entfernt`);
        bytes = cleaned;
        info = cleanedInfo;
      }
    }
    const sha256 = await sha256Hex(bytes);

    const row = {
      session_id: session.id,
      child_id: caller.userId,
      family_id: caller.profile.family_id,
      kind,
      round,
      task_idx: taskIdx,
      storage_path: path,
      width: info.width,
      height: info.height,
      bytes: bytes.length,
      sha256,
      subject: session.subject,
    };
    const { data: inserted, error: insErr } = await db()
      .from("session_photos")
      .upsert(row, { onConflict: "storage_path", ignoreDuplicates: true })
      .select("id")
      .maybeSingle();
    if (insErr) throw new HttpError(500, "Das Foto konnte nicht gespeichert werden.", insErr.message);
    let id = inserted?.id;
    if (!id) {
      const { data: again } = await db().from("session_photos").select("id").eq("storage_path", path).single();
      id = again?.id;
    }
    return json({ photo_id: id, width: info.width, height: info.height, bytes: bytes.length });
  }

  throw new HttpError(400, "Unbekannte Aktion.");
}
