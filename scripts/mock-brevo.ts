// Ersatz für die Brevo-API im CI (Integrations- und Klicktest): nimmt Mails an, verschickt nichts.
// POST /v3/smtp/email → 201; GET /sent → alle angenommenen Mails (zum Prüfen). Port 8789.
const sent: unknown[] = [];
Deno.serve({ port: 8789, hostname: "0.0.0.0" }, async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname === "/sent") return Response.json(sent);
  if (req.method === "POST" && url.pathname === "/v3/smtp/email") {
    if (req.headers.get("api-key") !== "mock") return Response.json({ code: "unauthorized", message: "Key not found" }, { status: 401 });
    const body = await req.json();
    sent.push(body);
    return Response.json({ messageId: `<mock-${sent.length}@example.com>` }, { status: 201 });
  }
  return new Response("ok");
});
