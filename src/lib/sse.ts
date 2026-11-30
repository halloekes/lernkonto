// Zerlegt einen Server-Sent-Events-Strom in JSON-Ereignisse ("data: {...}\n\n").

export function createSseParser(onEvent: (data: unknown) => void) {
  let buffer = "";
  return (chunk: string) => {
    buffer += chunk;
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const data = raw
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        onEvent(JSON.parse(data));
      } catch {
        // unvollständige oder fremde Zeile ignorieren
      }
    }
  };
}
