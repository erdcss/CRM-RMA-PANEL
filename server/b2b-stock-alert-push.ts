import { pool } from "./db";
import { disableMobilePushToken } from "./push-notifications";

/**
 * Device pushes of the back-in-stock requests. Each device has its own queue row, so a
 * retry reaches only the devices that failed and a failure is never recorded as sent.
 */
type DeliveryRow = {
  id: string;
  user_id: number;
  attempts: number;
  expo_token: string;
  title: string;
  body: string;
  target_path: string;
  notification_id: string;
  product_kind: string;
  product_id: string;
  device_ok: boolean;
};

export const MAX_ATTEMPTS = 5;
const RETRY_MINUTES = [1, 5, 15, 60];
/** Expo keeps receipts for a day and recommends asking after 15 minutes. */
const RECEIPT_DELAY = "15 minutes";

const ERROR_TEXT: Record<string, string> = {
  DeviceNotRegistered: "Cihaz kaydı geçersiz (uygulama silinmiş veya izin kapatılmış)",
  MessageRateExceeded: "Cihaza çok sık bildirim gönderildi",
  MessageTooBig: "Bildirim metni çok uzun",
  InvalidCredentials: "Push sertifikası geçersiz",
  MismatchSenderId: "Push yapılandırması uyumsuz",
};
const errorText = (code: unknown, message?: unknown) =>
  ERROR_TEXT[String(code)] || String(message || code || "Bilinmeyen hata").slice(0, 200);

async function expo(path: "send" | "getReceipts", body: unknown): Promise<any> {
  const headers: Record<string, string> = { Accept: "application/json", "Content-Type": "application/json" };
  const accessToken = process.env.EXPO_ACCESS_TOKEN?.trim();
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const response = await fetch("https://exp.host/--/api/v2/push/" + path, {
    method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Bildirim servisi HTTP " + response.status);
  return response.json();
}

async function markFailed(id: string, reason: string) {
  await pool!.query(
    "UPDATE b2b_stock_alert_deliveries SET status='failed',last_error=$2,claimed_at=NULL,updated_at=NOW() WHERE id=$1",
    [id, reason],
  );
}

async function retryOrFail(row: { id: string; attempts: number }, reason: string) {
  if (row.attempts >= MAX_ATTEMPTS) return markFailed(row.id, reason);
  const minutes = RETRY_MINUTES[Math.min(row.attempts, RETRY_MINUTES.length) - 1] ?? 1;
  await pool!.query(
    "UPDATE b2b_stock_alert_deliveries SET status='pending',last_error=$2,claimed_at=NULL,ticket_id=NULL,updated_at=NOW()," +
    "next_attempt_at=NOW()+make_interval(mins=>$3::int) WHERE id=$1",
    [row.id, reason, minutes],
  );
}

export async function deliverStockAlertPushes(stillAvailable: (row: DeliveryRow) => Promise<boolean>) {
  if (!pool) return;
  const claimed = await pool.query(`
    WITH due AS (
      SELECT id FROM b2b_stock_alert_deliveries
      WHERE (status='pending' AND next_attempt_at<=NOW())
         OR (status='sending' AND claimed_at<NOW()-INTERVAL '5 minutes')
      ORDER BY next_attempt_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE b2b_stock_alert_deliveries d
      SET status='sending',claimed_at=NOW(),attempts=d.attempts+1,updated_at=NOW()
      FROM due WHERE d.id=due.id RETURNING d.*
    )
    SELECT c.id,c.user_id,c.attempts,c.expo_token,c.notification_id,n.title,n.body,n.target_path,
      s.product_kind,s.product_id,
      EXISTS(SELECT 1 FROM mobile_push_tokens t WHERE t.expo_token=c.expo_token AND t.user_id=c.user_id
        AND t.app='b2b' AND t.active=TRUE AND t.session_active=TRUE) AS device_ok
    FROM claimed c
    JOIN b2b_notifications n ON n.id=c.notification_id
    JOIN b2b_stock_alert_subscriptions s ON s.id=c.subscription_id`);

  const ready: DeliveryRow[] = [];
  for (const row of claimed.rows as DeliveryRow[]) {
    // A device can change hands between queueing and sending.
    if (!row.device_ok) await markFailed(row.id, "Cihazda bu hesabın oturumu kapalı");
    else if (row.attempts > MAX_ATTEMPTS) await markFailed(row.id, "Gönderim tamamlanamadı");
    else if (row.attempts > 1 && !(await stillAvailable(row))) await markFailed(row.id, "Ürün bildirim gönderilmeden yeniden tükendi");
    else ready.push(row);
  }
  if (!ready.length) return;

  let tickets: any[];
  try {
    const result = await expo("send", ready.map(row => ({
      to: row.expo_token,
      sound: "default",
      channelId: "default",
      priority: "high",
      title: row.title,
      body: row.body,
      // A repeated send after a lost answer replaces the first one on the device.
      collapseId: "stock-" + row.notification_id,
      tag: "stock-" + row.notification_id,
      data: {
        type: "stock_replenished", eventKey: "stock_replenished", sender: "ÇALIŞKAN B2B",
        notificationId: String(row.notification_id), targetPath: row.target_path,
      },
    })));
    tickets = Array.isArray(result?.data) ? result.data : [];
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 200) : "Bildirim servisine ulaşılamadı";
    console.error("Stock alert push request failed", { devices: ready.length, reason });
    for (const row of ready) await retryOrFail(row, reason);
    return;
  }

  let accepted = 0;
  for (const [index, row] of ready.entries()) {
    const ticket = tickets[index];
    if (ticket?.status === "ok") {
      accepted += 1;
      await pool.query(
        "UPDATE b2b_stock_alert_deliveries SET status='accepted',ticket_id=$2,accepted_at=NOW(),claimed_at=NULL,last_error=NULL,updated_at=NOW() WHERE id=$1",
        [row.id, ticket.id ? String(ticket.id) : null],
      );
    } else if (ticket?.details?.error === "DeviceNotRegistered") {
      await disableMobilePushToken(row.expo_token);
      await markFailed(row.id, errorText("DeviceNotRegistered"));
    } else {
      await retryOrFail(row, errorText(ticket?.details?.error, ticket?.message || "Bildirim servisi yanıt vermedi"));
    }
  }
  console.log("Stock alert pushes processed", { devices: ready.length, accepted });
}

/** Acceptance by Expo is not delivery: Apple/Google errors only appear in the receipts. */
export async function checkStockAlertReceipts() {
  if (!pool) return;
  const waiting = await pool.query(`
    SELECT id,attempts,ticket_id,expo_token FROM b2b_stock_alert_deliveries
    WHERE status='accepted' AND ticket_id IS NOT NULL
      AND accepted_at<NOW()-INTERVAL '${RECEIPT_DELAY}' AND accepted_at>NOW()-INTERVAL '1 day'
      AND updated_at<NOW()-INTERVAL '${RECEIPT_DELAY}'
    ORDER BY accepted_at LIMIT 300`);
  if (!waiting.rows.length) return;
  let receipts: Record<string, any>;
  try {
    receipts = (await expo("getReceipts", { ids: waiting.rows.map(row => row.ticket_id) }))?.data || {};
  } catch (error) {
    console.warn("Stock alert receipts unavailable", error instanceof Error ? error.message : error);
    return;
  }
  for (const row of waiting.rows) {
    const receipt = receipts[row.ticket_id];
    if (receipt?.status === "ok") {
      await pool.query("UPDATE b2b_stock_alert_deliveries SET status='delivered',delivered_at=NOW(),updated_at=NOW() WHERE id=$1 AND status='accepted'", [row.id]);
    } else if (receipt?.status === "error") {
      const code = receipt.details?.error;
      if (code === "DeviceNotRegistered") await disableMobilePushToken(row.expo_token);
      if (code === "MessageRateExceeded") await retryOrFail(row, errorText(code));
      else await markFailed(row.id, errorText(code, receipt.message));
    } else {
      // Not ready yet: ask again after the same delay.
      await pool.query("UPDATE b2b_stock_alert_deliveries SET updated_at=NOW() WHERE id=$1", [row.id]);
    }
  }
}
