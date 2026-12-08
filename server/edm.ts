import type { Express, RequestHandler } from "express";
import { randomUUID } from "node:crypto";

// Phase 1: the only allowed remote actions are read-only, on EDM's test endpoint.
const endpoint = "https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc";
const escapeXml = (value: string) => value.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
type Operation = "Login" | "Logout" | "CheckCounter";
const getCredentials = () => ({ username: process.env.EDM_TEST_USERNAME || "", password: process.env.EDM_TEST_PASSWORD || "" });
function value(xml: string, name: string) {
  return xml.match(new RegExp("<(?:[\\w.-]+:)?" + name + "(?:\\s[^>]*)?>([^<]*)</(?:[\\w.-]+:)?" + name + "\\s*>", "i"))?.[1]?.trim();
}
function header(session: string) {
  return "<REQUEST_HEADER xmlns=\"\"><SESSION_ID>" + escapeXml(session) + "</SESSION_ID><CLIENT_TXN_ID>" + randomUUID() + "</CLIENT_TXN_ID><ACTION_DATE>" + new Date().toISOString() + "</ACTION_DATE><REASON>Connection test</REASON><APPLICATION_NAME>Caliskan B2B</APPLICATION_NAME><HOSTNAME>Caliskan</HOSTNAME><CHANNEL_NAME>TEST</CHANNEL_NAME><COMPRESSED>N</COMPRESSED></REQUEST_HEADER>";
}
async function call(op: Operation, session: string, fields = "") {
  const action = (process.env.EDM_TEST_SOAP_ACTION_PREFIX || "http://tempuri.org/EFaturaEDMPort/") + op;
  const xml = '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><' + op + 'Request xmlns="http://tempuri.org/">' + header(session) + fields + '</' + op + 'Request></s:Body></s:Envelope>';
  const response = await fetch(endpoint, { method: "POST", redirect: "error", headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"' + action + '"' }, body: xml, signal: AbortSignal.timeout(10000) });
  const result = await response.text();
  if (!response.ok || /<(?:[\w.-]+:)?Fault\b/i.test(result) || !new RegExp("<(?:[\\w.-]+:)?" + op + "Response(?:\\s|>)").test(result)) throw new Error("EDM request failed");
  const code = value(result, "RETURN_CODE");
  if (code !== undefined && code !== "0") throw new Error("EDM operation rejected");
  return result;
}
export function registerEdmRoutes(app: Express, requireAdmin: RequestHandler) {
  let busy = false;
  let lastAttempt = 0;
  app.get("/api/admin/edm/status", requireAdmin, (_req, res) => {
    const { username, password } = getCredentials();
    res.set("Cache-Control", "no-store").json({ configured: Boolean(username && password), mode: "test", sendingEnabled: false });
  });
  app.post("/api/admin/edm/test", requireAdmin, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    const { username, password } = getCredentials();
    if (!username || !password) return res.status(409).json({ error: "Railway üzerinde EDM test bilgileri tanımlanmadı." });
    if (busy || Date.now() - lastAttempt < 5000) return res.status(429).json({ error: "Bir bağlantı testi zaten devam ediyor veya çok sık denendi." });
    busy = true;
    lastAttempt = Date.now();
    let session: string | undefined;
    try {
      const login = await call("Login", "0", '<USER_NAME xmlns="">' + escapeXml(username) + '</USER_NAME><PASSWORD xmlns="">' + escapeXml(password) + '</PASSWORD>');
      session = value(login, "SESSION_ID");
      if (!session || session === "0") throw new Error("Missing session");
      let counter: number | null = null;
      try {
        const raw = value(await call("CheckCounter", session), "COUNTER_LEFT");
        if (raw && /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) counter = Number(raw);
      } catch { /* Connection and counter status are separate. */ }
      return res.json({ connected: true, mode: "test", counter, checkedAt: new Date().toISOString() });
    } catch {
      return res.status(502).json({ error: "EDM test bağlantısı doğrulanamadı. Web servis yetkisini, bilgileri ve SOAP sözleşmesini kontrol edin." });
    } finally {
      if (session) { try { await call("Logout", session); } catch { /* Never log session or credentials. */ } }
      busy = false;
    }
  });
}
