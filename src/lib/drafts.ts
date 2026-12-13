// Angefangene, noch nicht abgeschickte Eingaben (Antwortfeld, Zusammenfassung, „Wo hängst du?“, Nachfrage) im Gerät
// zwischenspeichern und nach Neuladen wiederherstellen (docs/DECISIONS.md 128). Nur Komfort: localStorage.
import { useEffect, useState } from "react";

const PREFIX = "sigma:draft:";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const local = (): Store | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export function loadDraft(key: string, store: Store | null = local()): string {
  return store?.getItem(PREFIX + key) ?? "";
}

export function saveDraft(key: string, value: string, store: Store | null = local()) {
  if (!store) return;
  if (value.trim()) store.setItem(PREFIX + key, value);
  else store.removeItem(PREFIX + key);
}

export function clearDraft(key: string, store: Store | null = local()) {
  store?.removeItem(PREFIX + key);
}

/** Wie useState, aber gespeichert unter `key` (null = nicht speichern). Wechselt der Schlüssel, wird neu geladen. */
export function useDraft(key: string | null): [string, (v: string) => void] {
  const [value, setValue] = useState(() => (key ? loadDraft(key) : ""));
  const [loadedKey, setLoadedKey] = useState(key);
  if (loadedKey !== key) {
    setLoadedKey(key);
    setValue(key ? loadDraft(key) : "");
  }
  useEffect(() => {
    if (key) saveDraft(key, value);
  }, [key, value]);
  return [value, setValue];
}
