// Fotos im Browser verkleinern (max. 2000 px lange Kante), als JPEG ~0,85 neu kodieren.
// Das Neukodieren über <canvas> verwirft die EXIF-Daten des Originals (inkl. GPS). Das Original verlässt das Handy nie.
// WebKit (alle Browser auf iPhone/iPad) schreibt beim Kodieren aber ein eigenes Exif-Segment (ohne GPS) –
// deshalb danach alle APP1-/APP13-Segmente entfernen (stripJpegMetadata), bevor hochgeladen wird.
import { api } from "./api";
import { supabase } from "./supabase";
import { JPEG_QUALITY, targetSize } from "./imageSize";
import { stripJpegMetadata } from "./jpegStrip";

export interface PreparedImage {
  blob: Blob;
  width: number;
  height: number;
  previewUrl: string;
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width, height } = targetSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const encoded = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("JPEG fehlgeschlagen"))), "image/jpeg", JPEG_QUALITY)
  );
  const blob = await withoutMetadata(encoded);
  return { blob, width, height, previewUrl: URL.createObjectURL(blob) };
}

/** Fertiges JPEG (z. B. Notizblock) wie ein Foto behandeln: Metadaten entfernen (WebKit schreibt Exif). */
export async function prepareJpeg(jpeg: Blob, width: number, height: number): Promise<PreparedImage> {
  const blob = await withoutMetadata(jpeg);
  return { blob, width, height, previewUrl: "" };
}

/** Metadaten-Segmente entfernen; lässt sich die Datei nicht lesen, bleibt sie, wie sie ist (der Server prüft ohnehin). */
async function withoutMetadata(jpeg: Blob): Promise<Blob> {
  const cleaned = stripJpegMetadata(new Uint8Array(await jpeg.arrayBuffer()));
  return cleaned ? new Blob([cleaned], { type: "image/jpeg" }) : jpeg;
}

/** Lädt ein vorbereitetes Foto über eine signierte Upload-URL hoch und bestätigt es beim Server. */
export async function uploadPhoto(
  sessionId: string,
  img: PreparedImage,
  kind: "material" | "solution" | "scratch",
  round?: 1 | 2 | 3,
  taskIdx?: number,
): Promise<string> {
  const signed = await api<{ path: string; token: string }>("upload_url", { action: "sign", session_id: sessionId, kind, round, task_idx: taskIdx });
  const { error } = await supabase.storage.from("photos").uploadToSignedUrl(signed.path, signed.token, img.blob, {
    contentType: "image/jpeg",
  });
  if (error) throw new Error("Das Foto konnte nicht hochgeladen werden. Versuch es noch einmal.");
  const confirmed = await api<{ photo_id: string }>("upload_url", {
    action: "confirm",
    session_id: sessionId,
    kind,
    round,
    task_idx: taskIdx,
    path: signed.path,
  });
  return confirmed.photo_id;
}
