import { createHmac, randomBytes } from "crypto";
import { getPaymentConfig } from "./payment-config";

export async function isIyzicoConfigured() {
  const { iyzico } = await getPaymentConfig();
  return Boolean(iyzico.enabled && iyzico.apiKey && iyzico.secretKey);
}

async function authorization(path: string, body: string) {
  const { iyzico } = await getPaymentConfig();
  if (!iyzico.enabled || !iyzico.apiKey || !iyzico.secretKey) {
    throw new Error("iyzico canlı API anahtarları yapılandırılmamış");
  }

  const randomKey = `${Date.now()}${randomBytes(8).toString("hex")}`;
  const signature = createHmac("sha256", iyzico.secretKey)
    .update(randomKey + path + body)
    .digest("hex");
  const authString =
    `apiKey:${iyzico.apiKey}&randomKey:${randomKey}&signature:${signature}`;

  return {
    baseUrl: iyzico.baseUrl,
    headers: {
      Authorization: `IYZWSv2 ${Buffer.from(authString, "utf8").toString("base64")}`,
      "x-iyzi-rnd": randomKey,
    },
  };
}

async function iyzicoPost<T extends Record<string, any>>(
  path: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const body = JSON.stringify(payload);
  const { baseUrl, headers } = await authorization(path, body);

  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      ...headers,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body,
    signal,
  });

  const result = (await response.json().catch(() => ({}))) as T & {
    status?: string;
    errorCode?: string;
    errorMessage?: string;
  };

  if (!response.ok || result.status === "failure") {
    const message =
      result.errorMessage ||
      result.errorCode ||
      `iyzico isteği başarısız (HTTP ${response.status})`;
    throw new Error(message);
  }

  return result;
}

export type IyzicoCheckoutInitializeResponse = {
  status?: string;
  token?: string;
  tokenExpireTime?: number;
  checkoutFormContent?: string;
  paymentPageUrl?: string;
  conversationId?: string;
};

export type IyzicoCheckoutRetrieveResponse = {
  status?: string;
  paymentStatus?: "SUCCESS" | "FAILURE" | string;
  paymentId?: string;
  token?: string;
  conversationId?: string;
  basketId?: string;
  paidPrice?: number | string;
  price?: number | string;
  installment?: number;
  currency?: string;
  cardType?: string;
  cardAssociation?: string;
  lastFourDigits?: string;
  cardUserKey?: string;
  cardToken?: string;
};

export async function initializeIyzicoCheckout(
  payload: Record<string, unknown>,
) {
  return iyzicoPost<IyzicoCheckoutInitializeResponse>(
    "/payment/iyzipos/checkoutform/initialize/auth/ecom",
    payload,
  );
}

export async function retrieveIyzicoCheckout(token: string) {
  return iyzicoPost<IyzicoCheckoutRetrieveResponse>(
    "/payment/iyzipos/checkoutform/auth/ecom/detail",
    {
      locale: "tr",
      token,
    },
  );
}


/** Read-only: the stored result of a finished payment. Never charges or refunds. */
export async function retrieveIyzicoPayment(paymentId: string) {
  return iyzicoPost<IyzicoCheckoutRetrieveResponse>(
    "/payment/detail",
    { locale: "tr", paymentId },
    AbortSignal.timeout(15_000),
  );
}

/** What iyzico reported about installments, kept on the order as evidence. */
export function installmentEvidence(payment: {
  installment?: number | string; price?: number | string; paidPrice?: number | string; paymentId?: string;
}) {
  const count = Number(payment.installment), basket = Number(payment.price), paid = Number(payment.paidPrice);
  if (!Number.isSafeInteger(count) || count < 1 || count > 36 || !(basket > 0) || !(paid > 0)) return null;
  return { count, basketTotal: basket.toFixed(2), paidTotal: paid.toFixed(2), paymentId: String(payment.paymentId || ""), recordedAt: new Date().toISOString() };
}

export type IyzicoInstallmentPrice = {
  installmentPrice?: number | string;
  totalPrice?: number | string;
  installmentNumber?: number;
};

export type IyzicoInstallmentDetail = {
  binNumber?: string;
  price?: number | string;
  cardType?: string;
  cardAssociation?: string;
  cardFamilyName?: string;
  bankCode?: number;
  bankName?: string;
  force3ds?: number;
  forceCvc?: number;
  commercial?: number;
  installmentPrices?: IyzicoInstallmentPrice[];
};

export type IyzicoInstallmentResponse = {
  status?: string;
  locale?: string;
  conversationId?: string;
  installmentDetails?: IyzicoInstallmentDetail[];
};

export async function retrieveIyzicoInstallments(
  price: number,
  binNumber: string,
  conversationId?: string,
) {
  const normalizedPrice = Number(Number(price).toFixed(2));
  const normalizedBin = String(binNumber || "").replace(/\D/g, "").slice(0, 8);
  if (!/^\d{8}$/.test(normalizedBin)) {
    throw new Error("Taksit sorgulaması için 8 haneli kart BIN bilgisi gerekir");
  }
  if (!Number.isFinite(normalizedPrice) || normalizedPrice <= 0) {
    throw new Error("Taksit sorgulaması için geçerli bir ödeme tutarı gerekir");
  }

  return iyzicoPost<IyzicoInstallmentResponse>(
    "/payment/iyzipos/installment",
    {
      locale: "tr",
      price: normalizedPrice,
      binNumber: normalizedBin,
      ...(conversationId ? { conversationId } : {}),
    },
  );
}


export type Iyzico3DSInitializeResponse = {
  status?: string;
  threeDSHtmlContent?: string;
  paymentId?: string;
  conversationId?: string;
  errorCode?: string;
  errorMessage?: string;
};

export type Iyzico3DSAuthResponse = {
  status?: string;
  paymentId?: string;
  conversationId?: string;
  basketId?: string;
  paidPrice?: number | string;
  price?: number | string;
  installment?: number;
  currency?: string;
  fraudStatus?: number;
  cardUserKey?: string;
  cardToken?: string;
  lastFourDigits?: string;
  cardAssociation?: string;
  errorCode?: string;
  errorMessage?: string;
};

export async function initializeIyzico3DS(
  payload: Record<string, unknown>,
) {
  return iyzicoPost<Iyzico3DSInitializeResponse>(
    "/payment/3dsecure/initialize",
    payload,
  );
}

export async function completeIyzico3DS(
  payload: Record<string, unknown>,
) {
  return iyzicoPost<Iyzico3DSAuthResponse>(
    "/payment/3dsecure/auth",
    payload,
  );
}

/** Revoke a stored payment instrument at iyzico before deleting its local alias. */
export async function deleteIyzicoStoredCard(cardUserKey: string, cardToken: string) {
  if (!cardUserKey || !cardToken) throw new Error("Kayıtlı kart anahtarı eksik");
  const path = "/cardstorage/card";
  const body = JSON.stringify({
    locale: "tr", cardUserKey, cardToken,
  });
  const { baseUrl, headers } = await authorization(path, body);
  const response = await fetch(`${baseUrl}${path}`, {
    method: "DELETE",
    headers: { ...headers, "Content-Type": "application/json", Accept: "application/json" },
    body,
  });
  const result = await response.json().catch(() => ({})) as { status?: string; errorMessage?: string };
  if (!response.ok || result.status !== "success") {
    throw new Error(result.errorMessage || "Kart iyzico üzerinden silinemedi");
  }
  return true;
}


/**
 * Check saved iyzico credentials without charging a card or creating an order.
 * The BIN/installment lookup uses a public test BIN and a nominal query amount.
 * Returns only a boolean and generic messages; never echoes API credentials.
 */
export async function testSavedIyzicoCredentials(): Promise<{ ok: boolean; message: string }> {
  const { iyzico } = await getPaymentConfig();
  if (!iyzico.enabled || !iyzico.apiKey || !iyzico.secretKey) {
    return { ok: false, message: "iyzico etkin değil veya API anahtarları eksik." };
  }
  try {
    const result = await iyzicoPost<{ status?: string }>(
      "/payment/iyzipos/installment",
      { locale: "tr", conversationId: "connection_check_" + Date.now(), binNumber: "552608", price: "1" },
      AbortSignal.timeout(10000),
    );
    return result.status === "success"
      ? { ok: true, message: "iyzico API bağlantısı doğrulandı. Kimlik doğrulaması başarılı; ödeme tahsilatı yapılmadı." }
      : { ok: false, message: "iyzico doğrulama isteği kabul edilmedi. API anahtarlarını ve seçili ortamı kontrol edin." };
  } catch {
    return { ok: false, message: "iyzico bağlantısı doğrulanamadı. API Key, Secret Key ve canlı/test ortamı eşleşmesini kontrol edin." };
  }
}
