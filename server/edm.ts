import type { Express, RequestHandler } from "express";
import { randomUUID } from "node:crypto";

// Only these test-environment operations are allowed. No invoice writes.
const endpoint = "https://test.edmbilisim.com.tr/EFaturaEDM21ea/EFaturaEDM.svc";
const operations = ["Login", "CheckCounter", "Logout"] as const;
type Operation = typeof operations[number];
type Actions = Record<Operation, string>;
type Contract = { actions: Actions; source: "wsdl" | "configured" | "default" };
type Diagnostic = "TIMEOUT" | "DNS" | "TLS" | "NETWORK" | "HTTP_AUTH" | "HTTP_ERROR" | "SOAP_ACTION" | "SOAP_FAULT" | "SOAP_FORMAT" | "EDM_REJECTED" | "NO_SESSION" | "UNKNOWN";
class EdmError extends Error {
  constructor(readonly code: Diagnostic, readonly operation: Operation, readonly status?: number, readonly providerCode?: string) {
    super(code);
  }
}
const escapeXml = (value: string) => value.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]!));
const getCredentials = () => ({ username: process.env.EDM_TEST_USERNAME || "", password: process.env.EDM_TEST_PASSWORD || "" });
function value(xml: string, name: string) {
  return xml.match(new RegExp("<(?:[\\w.-]+:)?" + name + "(?:\\s[^>]*)?>([^<]*)</(?:[\\w.-]+:)?" + name + "\\s*>", "i"))?.[1]?.trim();
}
function attr(tag: string, key: string) {
  return tag.match(new RegExp("(?:^|\\s)" + key + "\\s*=\\s*([\"'])(.*?)\\1", "i"))?.[2];
}
function safeAction(action: string | undefined): action is string {
  return !!action && action.length <= 512 && /^[A-Za-z0-9_./:#-]+$/.test(action);
}
export function readSoap11Actions(xml: string): Actions | null {
  // Accept only the SOAP 1.1 binding of EFaturaEDMPort. Never follow imports or addresses from metadata.
  const soapPrefixes = Array.from(xml.matchAll(/xmlns:([\w.-]+)\s*=\s*["']http:\/\/schemas\.xmlsoap\.org\/wsdl\/soap\/["']/g), m => m[1]);
  const safePrefixes = new Set(soapPrefixes);
  for (const binding of xml.matchAll(/<((?:[\w.-]+:)?)binding\b([^>]*)>([\s\S]*?)<\/\1binding\s*>/gi)) {
    const type = attr(binding[2], "type");
    if (!type || type.split(":").pop() !== "EFaturaEDMPort") continue;
    if (!Array.from(binding[3].matchAll(/<([\w.-]+):binding\b/g)).some(m => safePrefixes.has(m[1]))) continue;
    const actions: Partial<Actions> = {};
    let invalid = false;
    for (const operation of binding[3].matchAll(/<((?:[\w.-]+:)?)operation\b([^>]*)>([\s\S]*?)<\/\1operation\s*>/gi)) {
      const name = attr(operation[2], "name");
      if (!name || !operations.includes(name as Operation)) continue;
      const soap = Array.from(operation[3].matchAll(/<([\w.-]+):operation\b([^>]*?)\/?>/g)).find(m => safePrefixes.has(m[1]));
      const action = soap && attr(soap[2], "soapAction");
      if (!safeAction(action) || actions[name as Operation]) { invalid = true; break; }
      actions[name as Operation] = action;
    }
    if (!invalid && operations.every(op => actions[op])) return actions as Actions;
  }
  return null;
}
function fallbackContract(): Contract {
  const configured = process.env.EDM_TEST_SOAP_ACTION_PREFIX;
  const prefix = configured || "http://tempuri.org/EFaturaEDMPort/";
  return { actions: {Login: prefix+"Login", CheckCounter: prefix+"CheckCounter", Logout: prefix+"Logout"}, source: configured ? "configured" : "default" };
}
async function resolveContract(): Promise<Contract> {
  const fallback = fallbackContract();
  if (fallback.source === "configured") return fallback;
  try {
    const metadata = await fetch(endpoint+"?singleWsdl", {method:"GET", redirect:"error", signal:AbortSignal.timeout(6000), headers:{Accept:"application/xml, text/xml"}});
    if (metadata.ok) {
      const length = Number(metadata.headers.get("content-length")||"0");
      if (length <= 4_000_000) {
        const xml = await metadata.text();
        const actions = xml.length <= 4_000_000 ? readSoap11Actions(xml) : null;
        if (actions) return {actions,source:"wsdl"};
      }
    }
  } catch { /* Missing metadata does not prevent the original configured test. */ }
  return fallback;
}
function header(session: string) {
  return "<REQUEST_HEADER xmlns=\"\"><SESSION_ID>" + escapeXml(session) + "</SESSION_ID><CLIENT_TXN_ID>" + randomUUID() + "</CLIENT_TXN_ID><ACTION_DATE>" + new Date().toISOString() + "</ACTION_DATE><REASON>Connection test</REASON><APPLICATION_NAME>Caliskan B2B</APPLICATION_NAME><HOSTNAME>Caliskan</HOSTNAME><CHANNEL_NAME>TEST</CHANNEL_NAME><COMPRESSED>N</COMPRESSED></REQUEST_HEADER>";
}
function networkError(error: unknown, op: Operation) {
  const err = error as {name?: string; cause?: {code?: string}};
  const code = err?.cause?.code || "";
  const category: Diagnostic = err?.name==="TimeoutError" || err?.name==="AbortError" || /TIMEOUT|ETIMEDOUT/.test(code) ? "TIMEOUT" :
    /ENOTFOUND|EAI_AGAIN/.test(code) ? "DNS" : /CERT|TLS|SSL/.test(code) ? "TLS" : "NETWORK";
  return new EdmError(category,op);
}
async function call(contract: Contract, op: Operation, session: string, fields = "") {
  const action = contract.actions[op];
  if (!safeAction(action)) throw new EdmError("SOAP_ACTION",op);
  const xml = '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><' + op + 'Request xmlns="http://tempuri.org/">' + header(session) + fields + '</' + op + 'Request></s:Body></s:Envelope>';
  let response: Response, result: string;
  try {
    response = await fetch(endpoint, { method: "POST", redirect: "error", headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: '"' + action + '"' }, body: xml, signal: AbortSignal.timeout(15000) });
    result = await response.text();
  } catch (error) { throw networkError(error, op); }
  const providerCode = [value(result,"ERROR_CODE"),value(result,"RETURN_CODE")].find(v=>v && /^-?\d{1,9}$/.test(v));
  if (response.status===401 || response.status===403) throw new EdmError("HTTP_AUTH",op,response.status,providerCode);
  if (response.status===415 || (/Fault\b/i.test(result) && /ActionNotSupported|ContractFilter|SOAPAction|action.{0,80}not supported/i.test(result))) throw new EdmError("SOAP_ACTION",op,response.status,providerCode);
  if (/<(?:[\w.-]+:)?Fault\b/i.test(result)) throw new EdmError("SOAP_FAULT",op,response.status,providerCode);
  if (!response.ok) throw new EdmError("HTTP_ERROR",op,response.status,providerCode);
  if (!new RegExp("<(?:[\\w.-]+:)?" + op + "Response(?:\\s|>)").test(result)) throw new EdmError("SOAP_FORMAT",op,response.status);
  const code = value(result, "RETURN_CODE");
  if (code !== undefined && code !== "0") throw new EdmError("EDM_REJECTED",op,response.status,providerCode);
  return result;
}
const messages: Record<Diagnostic,string> = {
  TIMEOUT:"EDM sunucusu zamanında yanıt vermedi.",
  DNS:"EDM servis adresi çözümlenemedi.",
  TLS:"EDM ile güvenli HTTPS bağlantısı kurulamadı.",
  NETWORK:"EDM sunucusuyla ağ bağlantısı kurulamadı.",
  HTTP_AUTH:"EDM web servis erişimine izin verilmedi (kullanıcı, servis yetkisi veya IP erişimi kontrol edilmeli).",
  HTTP_ERROR:"EDM web servisi başarısız HTTP yanıtı verdi.",
  SOAP_ACTION:"EDM SOAP işlem başlığını kabul etmedi. Web servis sözleşmesi kontrol edilmeli.",
  SOAP_FAULT:"EDM SOAP isteğini reddetti. Web servis kullanıcı bilgileri ve yetkisi kontrol edilmeli.",
  SOAP_FORMAT:"EDM beklenen SOAP yanıtını döndürmedi.",
  EDM_REJECTED:"EDM işlemi kabul etmedi.",
  NO_SESSION:"EDM geçerli oturum kimliği döndürmedi.",
  UNKNOWN:"EDM bağlantısı doğrulanamadı."
};
function diagnostic(error: unknown, operation: Operation, source: Contract["source"]) {
  const e = error instanceof EdmError ? error : new EdmError("UNKNOWN",operation);
  // Never send or log provider response bodies, fault strings, credentials or session IDs.
  const parts: string[] = [e.code, e.operation, source];
  if(e.status!==undefined)parts.push("HTTP "+e.status);
  if(e.providerCode!==undefined)parts.push("EDM "+e.providerCode);
  return {error: messages[e.code]+" ("+parts.join(" / ")+")",code:e.code,operation:e.operation,contractSource:source};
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
    let contract = fallbackContract();
    try {
      contract = await resolveContract();
      const login = await call(contract,"Login", "0", '<USER_NAME xmlns="">' + escapeXml(username) + '</USER_NAME><PASSWORD xmlns="">' + escapeXml(password) + '</PASSWORD>');
      session = value(login, "SESSION_ID");
      if (!session || session === "0") throw new EdmError("NO_SESSION","Login");
      let counter: number | null = null;
      let counterError: string | undefined;
      try {
        const raw = value(await call(contract,"CheckCounter", session), "COUNTER_LEFT");
        if (raw && /^-?\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) counter = Number(raw);
        else throw new EdmError("SOAP_FORMAT","CheckCounter");
      } catch (error) { counterError = diagnostic(error,"CheckCounter",contract.source).error; }
      try { await call(contract,"Logout",session); } catch { /* Do not leak or log session. */ }
      session = undefined;
      return res.json({ connected: true, mode: "test", counter, ...(counterError ? {counterError} : {}), checkedAt: new Date().toISOString() });
    } catch (error) {
      const details=diagnostic(error,"Login",contract.source);
      console.warn("[EDM test]",details.code,details.operation,details.contractSource);
      return res.status(502).json(details);
    } finally {
      if (session && session!=="0") { try { await call(contract,"Logout", session); } catch { /* Never log session or credentials. */ } }
      busy = false;
    }
  });
}
