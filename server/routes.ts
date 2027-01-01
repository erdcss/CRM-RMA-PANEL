import { SALES_AGREEMENT_VERSION, SALES_AGREEMENT_TEXT } from "../shared/b2b-sales-agreement";
import { generateSupplierPassword } from "./supplier-password";
import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertCustomerSchema, insertWarehouseSchema, insertSupplierSchema, insertInvoiceSchema, insertUserSchema } from "@shared/schema";
import { saveImageDataUrl, persistProductImageUrl } from "./image-storage";
import { z } from "zod";
import { isOptionalSupplierIbanValid, normalizeOptionalSupplierIban, supplierOnboardingFieldError } from "@shared/marketplace-supplier-input";
import OpenAI from "openai";
import {startCredentialReminderWorker} from "./b2b-automation-center";
import {startWhatsAppSalesWorker} from "./b2b-whatsapp-inbox";
import { registerProductAIRoutes } from "./product-ai";
import { registerBusinessAiProductRoutes } from "./business-ai-products";
import { db, pool } from "./db";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { registerAdminPlatformRoutes } from "./admin-platform";
import { registerBusinessWidgetLive } from "./business-widget-live";
import {ensureB2BFulfillmentSchema,registerB2BFulfillmentRoutes} from "./b2b-order-fulfillment";
import {customerOrderStatus} from "../shared/b2b-order-fulfillment";
import {ensurePrivateProductSchema} from "./b2b-private-products";
import {
  registerB2BTimedCampaignRoutes,
  B2B_TIMED_CAMPAIGN_JOIN,
  B2B_EFFECTIVE_PRICE_SQL,
  B2B_ORIGINAL_PRICE_SQL,
} from "./b2b-timed-campaigns";
import {CALISKAN_META_PIXEL_ID} from "./b2b-meta-dataset";
import { registerDukkanRoutes } from "./dukkan";
import {recentSaleArrivals} from "./b2b-sale-arrivals";
import {isDukkanSetupCode,validDukkanSetupCode,registerDukkanStaffPasswordRoutes} from "./dukkan-staff-password";
import {
  completeIyzico3DS,
  installmentEvidence,
  deleteIyzicoStoredCard,
  initializeIyzico3DS,
  initializeIyzicoCheckout,
  isIyzicoConfigured,
  retrieveIyzicoInstallments,
  retrieveIyzicoCheckout,
} from "./iyzico";
import { getPaymentConfig, encryptStoredCardToken, decryptStoredCardToken } from "./payment-config";
import { ensureMobilePushTable, registerMobilePushToken, markB2BPushSession, sendBusinessPushToSuperAdmins, sendPushToUsers } from "./push-notifications";
import { makeBusinessApplicationAlert } from "./business-application-alerts";
import { registerB2BNotificationCenter, notifyB2BEvent, notifyB2BSupportMessage, ensureB2BNotificationTables } from "./b2b-notification-center";
import { registerB2BLocationAdmin } from "./b2b-location-admin";
import { registerB2BStockAlertRoutes, startB2BStockAlertWorker } from "./b2b-stock-alerts";
import { registerB2BStockAlertAdmin } from "./b2b-stock-alert-admin";
import { registerB2BFavoriteRoutes } from "./b2b-favorites";
import { createMobileSignupEnrollment, claimMobileSignupEnrollment } from "./b2b-push-enrollment";
import { registerB2BBankPaymentApproval } from "./b2b-bank-payment-approval";
import { registerB2BInvoiceDocumentRoutes, B2B_INVOICE_AUTO_SCHEMA_SQL } from "./b2b-invoice-documents";
import { startB2BInvoiceSync } from "./b2b-invoice-sync";
import { startB2BInvoiceMails } from "./b2b-invoice-mail";
import { registerEdmRoutes } from "./edm";
import { registerOfficialDraftRoutes } from "./edm-official-drafts";
import { registerB2BShortageRoutes } from "./b2b-shortages";
import { registerB2BLedgerRoutes } from "./b2b-ledger";
import { registerB2BAdminCustomerCenter } from "./b2b-admin-customer-center";
import {B2B_REAPPLICATION_URL,canApproveB2BApplication,ensureB2BRejectionTable,isValidRejectionRecipient,normalizeB2BRejectionReason,rejectionEmail} from "./b2b-application-rejection";
import {isValidVknChecksum} from "../shared/tax-number";
import {passwordSetupProof,validPasswordSetupProof,normalizedB2BCustomerEmail} from "./b2b-customer-credentials";
import { registerB2BCustomerInsights } from "./b2b-customer-insights";
import { registerB2BLedgerImportRoutes } from "./b2b-ledger-import";
import { registerB2BLedgerAdvancedRoutes } from "./b2b-ledger-advanced";
import {registerMarketingRoutes,saveMarketingConsent,queueMarketingWelcome,startMarketingWorker,readMarketingPreference,updateMarketingPreference} from "./b2b-whatsapp-marketing";
import {saveApprovalWhatsAppConsent,queueApprovalWhatsApp,startApprovalWhatsAppWorker,registerApprovalWhatsAppRoutes,readApprovalWhatsAppPreference,updateApprovalWhatsAppPreference} from "./b2b-approval-whatsapp";
import { registerMarketplaceRoutes, ensureMarketplaceSchema } from "./marketplace";
import { registerMetaCatalogFeed } from "./meta-catalog";
import { registerMetaCatalogAdmin } from "./meta-catalog-sync";
import { expandScanLookupValues } from "@shared/shipment-barcode";
import { registerMarketplaceMediaRoutes } from "./marketplace-media";
import { registerMarketplaceVideoUploadRoutes } from "./marketplace-video-upload";
import { registerMarketplaceCartRoutes } from "./marketplace-cart";
import {registerB2BAbandonedCartRoutes,startB2BCartReminderWorker} from "./b2b-abandoned-carts";
import {registerCartWhatsAppRoutes,startCartWhatsAppWorker} from "./b2b-cart-whatsapp";
import {registerProductReportRoutes} from "./product-report";
import { isMarketplaceLine, deductMarketplaceStock, notifyVerifiedSupplierOrder, removePurchasedMarketplaceCartItems } from "./marketplace-paid-orders";
import { ensureSupplierSalesLedger, recordVerifiedSupplierSales } from "./b2b-supplier-sales-ledger";
import { hashPassword, verifyPassword } from "./password-hash";
import { createLoginRateLimiter, resolveMobileAuthSecret, safeEqualStrings, upgradeLegacyPasswords } from "./auth-hardening";
import { reserveB2BBankReference, lockB2BBankReference, bindB2BBankReference, findB2BBankReferenceOrder, ensureB2BBankReferenceTable, BankReferenceError } from "./b2b-bank-transfer-code";

let dbReady = false;

type MobileAuthPayload = {
  uid: number;
  exp: number;
  setupProof?: string;
  credentialVersion?: number;
};

function mobileAuthSecret() {
  return resolveMobileAuthSecret();
}

function issueMobileAuthToken(userId: number, setupProof?: string, credentialVersion?: number) {
  const payload: MobileAuthPayload = {
    uid: userId,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30,
    ...(setupProof ? { setupProof } : {}),
    ...(credentialVersion!==undefined?{credentialVersion}:{}),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", mobileAuthSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

// Proof is bound to the random invalidated temporary password hash, and
// becomes invalid as soon as the permanent password is saved.
function sessionCredentialVersion(req:Request):number|null {
  if(String(req.headers.authorization||"").trim()){
    const token=String(req.headers.authorization).trim().replace(/^bearer\s+/i,"");
    if(!verifiedMobileTokenUserId(token))return null;
    try{
      const encoded=token.split(".")[0]||"";
      const version=JSON.parse(Buffer.from(encoded,"base64url").toString("utf8")).credentialVersion;
      return Number.isSafeInteger(version)?version:null;
    }catch{return null;}
  }
  const value=(req.session as any).b2bAuthVersion;
  return Number.isSafeInteger(value)?value:null;
}
function authorizedCredentialVersion(req:Request,user:{role:string;b2bAuthVersion?:number|null}):boolean {
  if(user.role!=="b2b_customer"||!Number.isSafeInteger(user.b2bAuthVersion)||
     Number(user.b2bAuthVersion)<=0)return true;
  return sessionCredentialVersion(req)===Number(user.b2bAuthVersion);
}
function bearerPasswordSetupProof(req: Request): string | null {
  const authorization=String(req.headers.authorization||"").trim();
  if(!authorization.toLowerCase().startsWith("bearer "))return null;
  const token=authorization.slice(7).trim();
  if(!verifiedMobileTokenUserId(token))return null;
  try {
    const payload=JSON.parse(Buffer.from(token.split(".")[0]||"","base64url").toString("utf8"));
    return typeof payload.setupProof==="string"&&payload.setupProof.length===43?payload.setupProof:null;
  }catch{return null;}
}
function mobileTokenUserId(req: Request): number | undefined {
  const authorization = String(req.headers.authorization || "").trim();
  if (!authorization.toLowerCase().startsWith("bearer ")) return undefined;
  return verifiedMobileTokenUserId(authorization.slice(7).trim());
}

// Both the native API and the in-app web workspace use the same signed identity.
// Never derive web session identity from unverified POST data or an existing cookie.
function verifiedMobileTokenUserId(token: string): number | undefined {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return undefined;

  const expected = createHmac("sha256", mobileAuthSecret())
    .update(encoded)
    .digest("base64url");

  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return undefined;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as MobileAuthPayload;

    if (
      !Number.isFinite(payload.uid) ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= Date.now()
    ) {
      return undefined;
    }

    return Number(payload.uid);
  } catch {
    return undefined;
  }
}

function sessionUserId(req: Request): number | undefined {
  // Authorization is an explicit identity. Never let a pre-existing browser
  // cookie override a Business mobile Bearer token from a different account.
  const authorization=String(req.headers.authorization||"").trim();
  if(authorization)return mobileTokenUserId(req);
  return (req.session as {userId?:number}).userId;
}

function authResponseUser(user: any, usernameOverride?: string) {
  const username = String(usernameOverride || user.username || "").trim();
  return {
    id: user.id,
    username,
    email: username,
    role: user.role,
    appAccess: user.appAccess,
    isActive: user.isActive === 1 || user.isActive === true,
    mustChangePassword: user.mustChangePassword === 1 || user.mustChangePassword === true,
  };
}

function authResponse(user: any, usernameOverride?: string) {
  const profile = authResponseUser(user, usernameOverride);
  return {
    ...profile,
    user: profile,
    token: issueMobileAuthToken(Number(user.id),undefined,
      user.role==="b2b_customer"?Number(user.b2bAuthVersion)||0:undefined),
  };
}

// A valid cookie or token is not enough: the account must still exist and be
// active, so deactivated or rejected users lose access immediately.
async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const userId = sessionUserId(req);
  if (!userId) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
  try {
    const user = await storage.getUser(userId);
    if (!user || user.isActive !== 1 || user.role === "system") {
      return res.status(401).json({ error: "Oturum geçersiz. Lütfen tekrar giriş yapın." });
    }
    (res.locals as any).authUser = user;
    return next();
  } catch (error) {
    console.error("requireAuth failed:", error);
    return res.status(503).json({ error: "Oturum doğrulanamadı. Tekrar deneyin." });
  }
}

// Internal panel data (RMA records, customers, invoices, suppliers, warehouses,
// uploads, AI chat) is for company staff only, never B2B customers or suppliers.
const INTERNAL_STAFF_ROLES = new Set(["super_admin", "admin", "staff"]);
async function requireStaff(req: Request, res: Response, next: NextFunction) {
  const userId = sessionUserId(req);
  if (!userId) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
  try {
    const user = await storage.getUser(userId);
    if (!user || user.isActive !== 1) {
      return res.status(401).json({ error: "Oturum geçersiz. Lütfen tekrar giriş yapın." });
    }
    if (!INTERNAL_STAFF_ROLES.has(user.role)) {
      return res.status(403).json({ error: "Bu işlem için personel yetkisi gerekiyor" });
    }
    (res.locals as any).authUser = user;
    return next();
  } catch (error) {
    console.error("requireStaff failed:", error);
    return res.status(503).json({ error: "Oturum doğrulanamadı. Tekrar deneyin." });
  }
}

const loginRateLimit = createLoginRateLimiter();

const aiChatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(8000),
  })).min(1).max(20),
});

const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const userId = sessionUserId(req);
  if (!userId) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
  const user = await storage.getUser(userId);
  if (!user || user.isActive !== 1 || !["super_admin", "admin"].includes(user.role)) {
    return res.status(403).json({ error: "Bu işlem için yönetici yetkisi gerekiyor" });
  }
  return next();
}

async function requireMarketplaceSuperAdmin(req: Request, res: Response, next: NextFunction) {
  const userId = sessionUserId(req);
  if (!userId) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
  const user = await storage.getUser(userId);
  if (!user || user.isActive !== 1 || user.role !== "super_admin") {
    return res.status(403).json({ error: "Pazaryeri süper yönetici yetkisi gerekiyor" });
  }
  return next();
}

async function requireSeller(req: Request, res: Response, next: NextFunction) {
  const id = sessionUserId(req);
  if (!id) return res.status(401).json({error:"Satıcı girişi gerekiyor"});
  const user = await storage.getUser(id);
  if (!user || user.isActive !== 1 || user.role !== "b2b_seller") return res.status(403).json({error:"Bu işlem için satıcı hesabıyla giriş yapın"});
  (res.locals as any).b2bUser = user;
  return next();
}

async function requireMarketplaceParticipant(req: Request, res: Response, next: NextFunction) {
  const id = sessionUserId(req);
  if(!id) return res.status(401).json({error:"Giriş yapmanız gerekiyor"});
  const user = await storage.getUser(id);
  if(!user || user.isActive !== 1 || !["b2b_customer","b2b_seller"].includes(user.role)) return res.status(403).json({error:"Marketplace hesabı gerekiyor"});
  if(user.mustChangePassword===1)return res.status(403).json({error:"Önce ilk giriş şifrenizi oluşturun.",mustChangePassword:true});
  (res.locals as any).b2bUser=user;
  return next();
}

async function requireB2B(req: Request, res: Response, next: NextFunction) {
  const userId = sessionUserId(req);
  if (!userId) return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });

  const user = await storage.getUser(userId);
  if (!user || user.isActive !== 1 || user.role !== "b2b_customer") {
    return res.status(403).json({ error: "Aktif B2B hesabı gerekiyor" });
  }
  if (user.mustChangePassword === 1) {
    return res.status(403).json({ error: "İlk girişte yeni şifre belirlemeniz gerekiyor.", mustChangePassword: true });
  }

  (res.locals as any).b2bUser = user;
  return next();
}

async function canViewB2BPrices(req: Request): Promise<boolean> {
  const userId = sessionUserId(req);
  if (!userId) return false;

  const user = await storage.getUser(userId);
  return Boolean(
    user &&
    user.isActive === 1 &&
    user.role === "b2b_customer" &&
    user.mustChangePassword !== 1,
  );
}

type CheckoutProduct = {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  minOrderQty: number;
  unitsPerBox: number;
  maxBoxQty: number;
  image: string | null;
  supplierId?: number;
  sellerName?: string;
  sellerSlug?: string;
  marketplaceRevisionId?: number;
};

function cleanOrderQuantity(value: unknown) {
  const qty = Number.parseInt(String(value ?? "0"), 10);
  return Number.isFinite(qty) ? qty : 0;
}

function isValidPaymentCardNumber(value: string) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 15 || digits.length > 19) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function requestIp(req: Request) {
  const forwarded = req.headers["x-forwarded-for"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return String(raw || req.socket.remoteAddress || "127.0.0.1")
    .split(",")[0]
    .trim()
    .replace(/^::ffff:/, "")
    .slice(0, 64);
}

function newB2BOrderNumber() {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
  return `CLK-${stamp}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

async function newBankTransferCode() {
  if (!pool) throw new Error("Veritabanı bağlantısı yok");

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const randomValue = randomBytes(4).readUInt32BE(0) % 1_000_000;
    const code = `CLK${String(randomValue).padStart(6, "0")}`;
    const exists = await pool.query(
      `SELECT 1 FROM b2b_orders WHERE transfer_code = $1 LIMIT 1`,
      [code],
    );
    if (!exists.rows[0]) return code;
  }

  throw new Error("Benzersiz havale açıklama kodu oluşturulamadı");
}

async function checkoutProduct(productId: unknown, quantity: unknown, previewOnly = false, customerId: number | null = null): Promise<CheckoutProduct> {
  if (!pool) throw new Error("Veritabanı bağlantısı yok");

  const qty = cleanOrderQuantity(quantity);
  if (!String(productId || "").trim() || qty <= 0) {
    throw new Error("Ürün ve adet bilgisi geçersiz");
  }

  const id=String(productId).trim();
  if (/^mp-[1-9][0-9]*$/.test(id)) {
    // Preview must remain available for multi-supplier orders. Never permit
    // an actual payment or unpaid bank order until supplier settlement is enabled.
    if (!previewOnly && process.env.B2B_SUPPLIER_CHECKOUT_ENABLED !== "true")
      throw new Error("Tedarikçi ürünleri için ödeme henüz etkinleştirilmedi. Lütfen daha sonra tekrar deneyin.");
    await ensureMarketplaceSchema();
    if (!previewOnly) await ensureSupplierSalesLedger();
    const productNumber=Number(id.slice(3));
    const q=await pool.query(`SELECT p.id,p.sku,p.stock,
       s.id AS supplier_id,s.slug,s.company_name,v.id AS revision_id,
       (v.content || jsonb_build_object('price',COALESCE(p.current_price,(v.content->>'price')::numeric))) AS content
       FROM mp_products p
       JOIN mp_suppliers s ON s.id=p.supplier_id AND s.status='approved'
         AND s.is_holiday=FALSE AND s.is_admin_paused=FALSE
       JOIN mp_product_versions v ON v.product_id=p.id AND v.is_live=TRUE AND v.status='approved'
       WHERE p.id=$1 AND p.is_enabled=TRUE LIMIT 1`,[productNumber]);
    const row=q.rows[0];
    if(!row)throw new Error("Tedarikçi ürünü satışta değil");
    const data=row.content||{};
    const price=Number(data.price),stock=Math.max(0,Number(row.stock));
    const unitsPerBox=Number(data.unitsPerBox),minOrderQty=Number(data.minBoxes||1);
    if(!Number.isFinite(price)||price<=0||!Number.isSafeInteger(unitsPerBox)||unitsPerBox<1||
       !Number.isSafeInteger(minOrderQty)||minOrderQty<1)
      throw new Error("Tedarikçi fiyat veya koli bilgisi eksik");
    const maxBoxQty=Math.floor(stock/unitsPerBox);
    if(qty<minOrderQty||qty>maxBoxQty)throw new Error("Tedarikçi ürününde minimum koli veya stok koşulu sağlanmadı");
    return {
      id,sku:String(row.sku||""),name:String(data.name||"Ürün"),
      category:String(data.category||"Genel"),price,stock,minOrderQty,unitsPerBox,maxBoxQty,
      image:typeof data.imageUrl==="string"&&data.imageUrl?data.imageUrl:null,
      supplierId:Number(row.supplier_id),sellerName:String(row.company_name),
      sellerSlug:String(row.slug),marketplaceRevisionId:Number(row.revision_id),
    };
  }

  await ensurePrivateProductSchema();
  const result = await pool.query(
    `SELECT p.id,p.sku,p.name,p.category,${B2B_EFFECTIVE_PRICE_SQL} AS price,
            p.stock,p.allow_backorder,p.min_order_qty,p.units_per_box,p.image_data,p.images
     FROM b2b_products p
     ${B2B_TIMED_CAMPAIGN_JOIN}
     WHERE p.id::text = $1
       AND p.is_active IS DISTINCT FROM FALSE
       AND (p.assigned_customer_id IS NULL OR p.assigned_customer_id=$2)
     LIMIT 1`,
    [String(productId),customerId],
  );

  const row = result.rows[0];
  if (!row) throw new Error("Ürün bulunamadı");

  const price = Number(row.price);
  const stock = Math.max(0, Number(row.stock || 0));
  const minOrderQty = Math.max(1, Number(row.min_order_qty || 1));
  const unitsPerBox = Math.max(1, Number(row.units_per_box || 1));
  const maxBoxQty = row.allow_backorder===true ? Math.max(minOrderQty,10000) : Math.max(0, Math.floor(stock / unitsPerBox));

  if (!Number.isFinite(price) || price < 0) throw new Error("Ürün fiyatı geçersiz");
  if (qty < minOrderQty) throw new Error(`Minimum sipariş koli adedi ${minOrderQty}`);
  if (maxBoxQty < minOrderQty) throw new Error("Tam koli siparişi için yeterli stok yok");
  if (qty > maxBoxQty) {
    throw new Error("Seçilen sipariş miktarı şu anda karşılanamıyor. Miktarı azaltarak tekrar deneyin.");
  }

  return {
    id: String(row.id),
    sku: String(row.sku || ""),
    name: String(row.name || "Ürün"),
    category: String(row.category || "Genel"),
    price,
    stock,
    minOrderQty,
    unitsPerBox,
    maxBoxQty,
    image:
      typeof row.image_data === "string" && row.image_data.trim()
        ? row.image_data
        : Array.isArray(row.images) && typeof row.images[0] === "string"
          ? row.images[0]
          : null,
  };
}

function installmentTrace(payment: Parameters<typeof installmentEvidence>[0]) {
  const installment = installmentEvidence(payment);
  return JSON.stringify(installment ? { installment } : {});
}

async function checkoutItems(rawItems: unknown, previewOnly = false, customerId: number | null = null) {
  if (!Array.isArray(rawItems) || rawItems.length > 100) throw new Error("Sipariş listesinde en fazla 100 ürün olabilir");
  const source = rawItems;
  if (source.length === 0) throw new Error("Siparişe ürün eklenmedi");

  const items: Array<{
    product: CheckoutProduct;
    quantity: number;
    totalUnits: number;
    total: number;
  }> = [];

  const uniqueIds=new Set<string>();
  for (const raw of source) {
    const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const quantity = cleanOrderQuantity(value.quantity);
    const key=String(value.productId||"");
    if(uniqueIds.has(key))throw new Error("Sipariş listesinde aynı ürün birden fazla kez bulunamaz");
    uniqueIds.add(key);
    const product = await checkoutProduct(value.productId, quantity, previewOnly, customerId);
    const totalUnits = quantity * product.unitsPerBox;
    items.push({
      product,
      quantity,
      totalUnits,
      total: Number((product.price * totalUnits).toFixed(2)),
    });
  }

  const total = Number(
    items.reduce((sum, item) => sum + item.total, 0).toFixed(2),
  );
  const boxCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const itemCount = items.reduce((sum, item) => sum + item.totalUnits, 0);

  return { items, total, itemCount, boxCount };
}

type ShippingSelection =
  | { method: "cargo"; details: { carrier: "PTT Kargo" } }
  | { method: "freight"; details: { companyName: string; phone: string } }
  | { method: "pickup"; details: { address: string; pickupTime: "09:00" | "15:00" | "17:00" } };

function checkoutShipping(value: unknown): ShippingSelection {
  const raw = value && typeof value === "object"
    ? value as Record<string, unknown>
    : {};
  const method = String(raw.method || "").trim();

  if (method === "cargo") {
    return {
      method: "cargo",
      details: { carrier: "PTT Kargo" },
    };
  }

  if (method === "freight") {
    const companyName = String(raw.companyName || "").trim().slice(0, 160);
    const phone = String(raw.phone || "").trim().slice(0, 40);
    if (companyName.length < 2 || phone.replace(/\D/g, "").length < 7) {
      throw new Error("Ambar için firma adı ve geçerli telefon numarası zorunludur");
    }
    return {
      method: "freight",
      details: { companyName, phone },
    };
  }

  if (method === "pickup") {
    const pickupTime = String(raw.pickupTime || "").trim();
    if (!["09:00", "15:00", "17:00"].includes(pickupTime)) {
      throw new Error("Teslim alma saati 09:00, 15:00 veya 17:00 olmalıdır");
    }
    return {
      method: "pickup",
      details: {
        address: "İSTOÇ Toptan Ticaret Merkezi Mahmutbey Mh. 19 Ada 23 Numara Bağcılar/İstanbul",
        pickupTime: pickupTime as "09:00" | "15:00" | "17:00",
      },
    };
  }

  throw new Error("Nakliye seçeneği seçin");
}

async function assertCheckoutVisibility(payment:"card"|"bank_transfer",shipping:ShippingSelection){
  const config=await getPaymentConfig();
  if(!config.checkoutVisibility[payment])
    throw new Error("Seçilen ödeme yöntemi yönetici tarafından kullanıma kapatılmıştır.");
  if(!config.checkoutVisibility[shipping.method])
    throw new Error("Seçilen teslimat yöntemi yönetici tarafından kullanıma kapatılmıştır.");
}

async function checkoutAddress(userId: number, addressId: unknown) {
  if (!pool) throw new Error("Veritabanı bağlantısı yok");

  const cleanAddressId = String(addressId || "").trim();
  const result = cleanAddressId
    ? await pool.query(
        `SELECT id, recipient, phone, city, district, address_line, postal_code, is_default
         FROM b2b_addresses
         WHERE user_id = $1 AND id::text = $2
         LIMIT 1`,
        [userId, cleanAddressId],
      )
    : await pool.query(
        `SELECT id, recipient, phone, city, district, address_line, postal_code, is_default
         FROM b2b_addresses
         WHERE user_id = $1
         ORDER BY is_default DESC, created_at DESC
         LIMIT 1`,
        [userId],
      );

  if (!result.rows[0]) {
    throw new Error("Ödeme için kayıtlı teslimat adresi gerekiyor");
  }
  return result.rows[0];
}

async function bankTransferSettings() {
  const config = await getPaymentConfig();
  return config.bankTransfer;
}

function buildOrderSnapshots(
  user: any,
  address: any,
  shipping: ShippingSelection,
  rawContext: unknown,
) {
  const context =
    rawContext && typeof rawContext === "object"
      ? rawContext as Record<string, unknown>
      : {};

  const source = String(context.source || "B2B mağaza").slice(0, 120);
  const entryPath = String(context.entryPath || "").slice(0, 500);
  const previousPath = String(context.previousPath || "").slice(0, 500);
  const cartMode = context.cartMode === true;
  const productId = String(context.productId || "").slice(0, 120);

  const billingDetails = {
    companyName: String(user.companyName || ""),
    taxNumber: String(user.taxNumber || ""),
    taxOffice: String(user.taxOffice || ""),
    recipient: String(address.recipient || ""),
    phone: String(address.phone || ""),
    addressLine: String(address.address_line || ""),
    district: String(address.district || ""),
    city: String(address.city || ""),
    postalCode: String(address.postal_code || ""),
  };

  const shippingAddress =
    shipping.method === "pickup"
      ? {
          method: shipping.method,
          recipient: String(address.recipient || ""),
          phone: String(address.phone || ""),
          addressLine: shipping.details.address,
          district: "Bağcılar",
          city: "İstanbul",
          postalCode: "34218",
          pickupTime: shipping.details.pickupTime,
        }
      : {
          method: shipping.method,
          recipient: String(address.recipient || ""),
          phone: String(address.phone || ""),
          addressLine: String(address.address_line || ""),
          district: String(address.district || ""),
          city: String(address.city || ""),
          postalCode: String(address.postal_code || ""),
          ...(shipping.method === "cargo"
            ? { carrier: shipping.details.carrier }
            : {
                freightCompany: shipping.details.companyName,
                freightPhone: shipping.details.phone,
              }),
        };

  const checkoutTrace = {
    salesAgreement: {version: SALES_AGREEMENT_VERSION, acceptedAt: new Date().toISOString(), text: SALES_AGREEMENT_TEXT},
    source,
    entryPath,
    previousPath,
    cartMode,
    productId: productId || null,
    stages: [
      source,
      "Ödeme sayfası",
      "iyzico güvenli ödeme",
    ],
    capturedAt: new Date().toISOString(),
  };

  return { billingDetails, shippingAddress, checkoutTrace };
}

async function ensureB2BAccountTables() {
  if (!pool) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS b2b_addresses (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      title TEXT,
      recipient TEXT,
      phone TEXT,
      city TEXT,
      district TEXT,
      address_line TEXT,
      postal_code TEXT,
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS title TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS recipient TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS phone TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS city TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS district TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS address_line TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS postal_code TEXT;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE b2b_addresses ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    CREATE INDEX IF NOT EXISTS b2b_addresses_user_idx ON b2b_addresses(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS b2b_payment_methods (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT,
      brand TEXT,
      last4 TEXT,
      holder_name TEXT,
      is_default BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS provider TEXT;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS brand TEXT;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS last4 TEXT;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS holder_name TEXT;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS card_user_key TEXT;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS card_token TEXT;
    ALTER TABLE b2b_payment_methods ADD COLUMN IF NOT EXISTS card_token_hash TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS b2b_payment_methods_card_token_unique
      ON b2b_payment_methods(user_id, card_token_hash) WHERE card_token_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS b2b_payment_methods_user_idx ON b2b_payment_methods(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS b2b_orders (
      id BIGSERIAL PRIMARY KEY,
      order_number TEXT UNIQUE,
      customer_email TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      item_count INTEGER NOT NULL DEFAULT 0,
      total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      payment_method TEXT,
      payment_provider TEXT,
      payment_status TEXT,
      payment_id TEXT,
      payment_token TEXT,
      shipping_method TEXT,
      shipping_details JSONB NOT NULL DEFAULT '{}'::jsonb,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS order_no TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS order_number TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS customer_email TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS item_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS payment_method TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS payment_provider TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS payment_status TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS payment_id TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS payment_token TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS shipping_method TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS shipping_details JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS card_last4 TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS save_card_requested BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS card_association TEXT;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS billing_details JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS shipping_address JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS checkout_trace JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS cancel_requested_at TIMESTAMPTZ;
    ALTER TABLE b2b_orders ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

    CREATE INDEX IF NOT EXISTS b2b_orders_user_idx ON b2b_orders(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS b2b_orders_payment_token_idx ON b2b_orders(payment_token);

    CREATE TABLE IF NOT EXISTS b2b_returns (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      order_number TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE b2b_returns ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
    ALTER TABLE b2b_returns ADD COLUMN IF NOT EXISTS order_number TEXT;
    ALTER TABLE b2b_returns ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE b2b_returns ADD COLUMN IF NOT EXISTS reason TEXT;
    ALTER TABLE b2b_returns ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    CREATE INDEX IF NOT EXISTS b2b_returns_user_idx ON b2b_returns(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS b2b_invoices (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      invoice_number TEXT,
      order_number TEXT,
      total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
      download_url TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS invoice_number TEXT;
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS order_number TEXT;
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14,2) NOT NULL DEFAULT 0;
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS download_url TEXT;
    ALTER TABLE b2b_invoices ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    CREATE INDEX IF NOT EXISTS b2b_invoices_user_idx ON b2b_invoices(user_id, created_at DESC);
    ${B2B_INVOICE_AUTO_SCHEMA_SQL}

    CREATE TABLE IF NOT EXISTS b2b_support_tickets (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT,
      message TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE b2b_support_tickets ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
    ALTER TABLE b2b_support_tickets ADD COLUMN IF NOT EXISTS subject TEXT;
    ALTER TABLE b2b_support_tickets ADD COLUMN IF NOT EXISTS message TEXT;
    ALTER TABLE b2b_support_tickets ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
    ALTER TABLE b2b_support_tickets ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE b2b_support_tickets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;

    CREATE TABLE IF NOT EXISTS b2b_support_messages (
      id BIGSERIAL PRIMARY KEY,
      ticket_id BIGINT NOT NULL REFERENCES b2b_support_tickets(id) ON DELETE CASCADE,
      sender_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      sender_role TEXT NOT NULL CHECK (sender_role IN ('customer','admin')),
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS b2b_support_attachments (
      id BIGSERIAL PRIMARY KEY,
      ticket_id BIGINT NOT NULL REFERENCES b2b_support_tickets(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      contents BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE b2b_support_messages ADD COLUMN IF NOT EXISTS attachment_id BIGINT REFERENCES b2b_support_attachments(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS b2b_support_attachment_ticket_idx ON b2b_support_attachments(ticket_id,id);
    CREATE INDEX IF NOT EXISTS b2b_support_messages_ticket_time_idx
      ON b2b_support_messages(ticket_id, created_at ASC, id ASC);
    CREATE INDEX IF NOT EXISTS b2b_support_user_idx ON b2b_support_tickets(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS b2b_support_updated_idx
      ON b2b_support_tickets(COALESCE(updated_at,created_at) DESC);
  `);

  await ensureB2BOrderIdDefault();
}

async function ensureB2BOrderIdDefault() {
  if (!pool) return;

  const idInfo = await pool.query(
    `SELECT data_type, column_default
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'b2b_orders'
       AND column_name = 'id'
     LIMIT 1`,
  );

  const idType = String(idInfo.rows[0]?.data_type || "");
  const idDefault = idInfo.rows[0]?.column_default;
  if (!idType || idDefault) return;

  if (["smallint", "integer", "bigint"].includes(idType)) {
    await pool.query(`CREATE SEQUENCE IF NOT EXISTS b2b_orders_id_seq`);
    await pool.query(`ALTER SEQUENCE b2b_orders_id_seq OWNED BY b2b_orders.id`);

    const maxResult = await pool.query(
      `SELECT COALESCE(MAX(id::bigint), 0::bigint) AS max_id FROM b2b_orders`,
    );
    const nextId = Math.max(1, Number(maxResult.rows[0]?.max_id || 0) + 1);

    await pool.query(
      `SELECT setval('b2b_orders_id_seq', $1::bigint, false)`,
      [nextId],
    );
    await pool.query(
      `ALTER TABLE b2b_orders
       ALTER COLUMN id SET DEFAULT nextval('b2b_orders_id_seq')`,
    );
    return;
  }

  if (idType === "uuid") {
    await pool.query(
      `ALTER TABLE b2b_orders
       ALTER COLUMN id SET DEFAULT (md5(random()::text || clock_timestamp()::text)::uuid)`,
    );
    return;
  }

  if (["text", "character varying"].includes(idType)) {
    await pool.query(
      `ALTER TABLE b2b_orders
       ALTER COLUMN id SET DEFAULT md5(random()::text || clock_timestamp()::text)`,
    );
    return;
  }

  throw new Error(`Desteklenmeyen b2b_orders.id tipi: ${idType}`);
}

const B2B_COMPANY_CATEGORIES = [
  "Elektrik & Elektronik",
  "Ev Gereçleri",
  "Yapı & Hırdavat",
  "Otomotiv",
  "Gıda",
  "Tekstil",
  "Kozmetik & Kişisel Bakım",
  "Petshop",
  "Market & Perakende",
  "Toptan Ticaret",
  "Diğer",
] as const;

type TaxLookupResult = {
  structurallyValid: boolean;
  verified: boolean;
  taxOffice: string | null;
  companyName: string | null;
  serviceConfigured: boolean;
};

function normalizeTaxLookupPayload(payload: Record<string, any>): {
  taxOffice: string | null;
  companyName: string | null;
  valid: boolean;
} {
  const root =
    payload && typeof payload.data === "object" && payload.data
      ? payload.data as Record<string, any>
      : payload;

  const taxOfficeRaw =
    root.taxOffice ??
    root.tax_office ??
    root.taxOfficeName ??
    root.vergiDairesi ??
    root.vergi_dairesi ??
    root.vergi_dairesi_adi;

  const companyNameRaw =
    root.companyName ??
    root.company_name ??
    root.title ??
    root.unvan ??
    root.companyTitle ??
    root.firma_unvani;

  const explicitInvalid =
    root.valid === false ||
    root.verified === false ||
    root.isError === true ||
    root.success === false;

  return {
    taxOffice:
      typeof taxOfficeRaw === "string" && taxOfficeRaw.trim()
        ? taxOfficeRaw.trim().slice(0, 180)
        : null,
    companyName:
      typeof companyNameRaw === "string" && companyNameRaw.trim()
        ? companyNameRaw.trim().slice(0, 240)
        : null,
    valid: !explicitInvalid,
  };
}

async function lookupTaxpayer(vkn: string): Promise<TaxLookupResult> {
  const configured =
    Boolean(process.env.MUKELLEF_INFO_API_KEY?.trim()) ||
    Boolean(process.env.RAPIDAPI_KEY?.trim()) ||
    Boolean(process.env.TAX_VERIFICATION_API_URL?.trim());

  if (!isValidVknChecksum(vkn)) {
    return {
      structurallyValid: false,
      verified: false,
      taxOffice: null,
      companyName: null,
      serviceConfigured: configured,
    };
  }

  const errors: string[] = [];

  const mukellefInfoKey = process.env.MUKELLEF_INFO_API_KEY?.trim();
  if (mukellefInfoKey) {
    try {
      const response = await fetch(
        `https://api.mukellef.info/v2/query.php?TaxNumber=${encodeURIComponent(vkn)}`,
        {
          headers: { ApiKey: mukellefInfoKey },
          signal: AbortSignal.timeout(8000),
        },
      );

      if (!response.ok) {
        throw new Error(`Mükellef.info HTTP ${response.status}`);
      }

      const payload = await response.json() as Record<string, any>;
      const normalized = normalizeTaxLookupPayload(payload);

      if (normalized.valid && normalized.taxOffice) {
        return {
          structurallyValid: true,
          verified: true,
          taxOffice: normalized.taxOffice,
          companyName: normalized.companyName,
          serviceConfigured: true,
        };
      }

      errors.push("Mükellef.info eşleşme döndürmedi");
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Mükellef.info sorgusu başarısız");
    }
  }

  const rapidApiKey = process.env.RAPIDAPI_KEY?.trim();
  if (rapidApiKey) {
    try {
      const host =
        process.env.RAPIDAPI_TAX_HOST?.trim() ||
        "turkey-company-lookup-api.p.rapidapi.com";

      const response = await fetch(
        `https://${host}/v1/company/vkn-lookup?vkn=${encodeURIComponent(vkn)}&lang=tr`,
        {
          headers: {
            "X-RapidAPI-Key": rapidApiKey,
            "X-RapidAPI-Host": host,
          },
          signal: AbortSignal.timeout(8000),
        },
      );

      if (!response.ok) {
        throw new Error(`TRApi HTTP ${response.status}`);
      }

      const payload = await response.json() as Record<string, any>;
      const normalized = normalizeTaxLookupPayload(payload);

      if (normalized.valid && normalized.taxOffice) {
        return {
          structurallyValid: true,
          verified: true,
          taxOffice: normalized.taxOffice,
          companyName: normalized.companyName,
          serviceConfigured: true,
        };
      }

      errors.push("TRApi vergi dairesi eşleşmesi döndürmedi");
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "TRApi sorgusu başarısız");
    }
  }

  const endpoint = process.env.TAX_VERIFICATION_API_URL?.trim();
  if (endpoint) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const apiKey = process.env.TAX_VERIFICATION_API_KEY?.trim();

      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
        headers["X-API-Key"] = apiKey;
      }

      const response = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ taxNumber: vkn, vkn }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        throw new Error(`Özel vergi servisi HTTP ${response.status}`);
      }

      const payload = await response.json() as Record<string, any>;
      const normalized = normalizeTaxLookupPayload(payload);

      if (normalized.valid && normalized.taxOffice) {
        return {
          structurallyValid: true,
          verified: true,
          taxOffice: normalized.taxOffice,
          companyName: normalized.companyName,
          serviceConfigured: true,
        };
      }

      errors.push("Özel vergi servisi eşleşme döndürmedi");
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "Özel vergi servisi sorgusu başarısız");
    }
  }

  if (configured && errors.length > 0) {
    console.error("All configured tax lookup providers failed:", errors.join(" | "));
  }

  return {
    structurallyValid: true,
    verified: false,
    taxOffice: null,
    companyName: null,
    serviceConfigured: configured,
  };
}

function generateTemporaryPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  let password = "";
  for (let index = 0; index < 10; index += 1) {
    password += alphabet[bytes[index] % alphabet.length];
  }
  return password;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function encodeMimeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function toBase64Url(value: string): string {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function normalizeMailError(error: unknown): string {
  const anyError = error as any;
  const codes = [
    anyError?.code,
    ...(Array.isArray(anyError?.errors) ? anyError.errors.map((item: any) => item?.code) : []),
  ].filter(Boolean);

  if (codes.includes("ETIMEDOUT")) {
    return "Google Mail SMTP bağlantısı zaman aşımına uğradı. Railway SMTP çıkışını engelliyor; Gmail API OAuth bağlantısı kullanılmalı.";
  }

  if (codes.includes("ECONNREFUSED") || codes.includes("ENETUNREACH")) {
    return "Google Mail SMTP bağlantısına ulaşılamadı. Gmail API OAuth bağlantısı kullanılmalı.";
  }

  if (error instanceof Error && error.message?.trim()) {
    return error.message.trim();
  }

  return "Google Mail gönderimi tamamlanamadı";
}

async function sendViaGoogleSmtp(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const senderEmail = process.env.GOOGLE_GMAIL_SENDER?.trim();
  const appPassword = process.env.GOOGLE_GMAIL_APP_PASSWORD
    ?.replace(/\s+/g, "")
    .trim();
  const senderName =
    process.env.GOOGLE_GMAIL_SENDER_NAME?.trim() ||
    "Çalışkan B2B";

  if (!senderEmail || !appPassword) {
    throw new Error("Google Mail SMTP bilgileri eksik");
  }

  const { connect } = await import("tls");
  const { createInterface } = await import("readline");

  const socket = connect({
    host: "smtp.gmail.com",
    port: 465,
    servername: "smtp.gmail.com",
    rejectUnauthorized: true,
  });

  socket.setTimeout(12000);

  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("secureConnect", () => resolve());
      socket.once("error", reject);
      socket.once("timeout", () => reject(new Error("Google Mail SMTP bağlantısı zaman aşımına uğradı")));
    });
  } catch (error) {
    socket.destroy();
    throw new Error(normalizeMailError(error));
  }

  const reader = createInterface({
    input: socket,
    crlfDelay: Infinity,
  });
  const iterator = reader[Symbol.asyncIterator]();

  async function readResponse(expectedCode: number): Promise<void> {
    const lines: string[] = [];

    while (true) {
      const next = await iterator.next();
      if (next.done || typeof next.value !== "string") {
        throw new Error("Google Mail SMTP bağlantısı beklenmedik şekilde kapandı");
      }

      const line = next.value;
      lines.push(line);

      const match = /^(\d{3})([ -])/.exec(line);
      if (!match) continue;
      if (match[2] === "-") continue;

      const code = Number(match[1]);
      if (code !== expectedCode) {
        throw new Error(`Google Mail SMTP hatası (${code}): ${lines.join(" ")}`);
      }
      return;
    }
  }

  function write(command: string) {
    socket.write(command.endsWith("\r\n") ? command : `${command}\r\n`);
  }

  try {
    await readResponse(220);

    write("EHLO b2b.ecalisgan.com");
    await readResponse(250);

    write("AUTH LOGIN");
    await readResponse(334);

    write(Buffer.from(senderEmail, "utf8").toString("base64"));
    await readResponse(334);

    write(Buffer.from(appPassword, "utf8").toString("base64"));
    await readResponse(235);

    write(`MAIL FROM:<${senderEmail}>`);
    await readResponse(250);

    write(`RCPT TO:<${input.to}>`);
    await readResponse(250);

    write("DATA");
    await readResponse(354);

    const boundary = `b2b-${randomBytes(12).toString("hex")}`;
    const mime = [
      `From: ${encodeMimeHeader(senderName)} <${senderEmail}>`,
      `To: ${input.to}`,
      `Subject: ${encodeMimeHeader(input.subject)}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      input.text,
      "",
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      input.html,
      "",
      `--${boundary}--`,
      "",
    ]
      .join("\r\n")
      .replace(/(^|\r\n)\./g, "$1..");

    socket.write(`${mime}\r\n.\r\n`);
    await readResponse(250);

    write("QUIT");
    await readResponse(221);
  } finally {
    reader.close();
    socket.end();
  }
}

// Railway environment variables should be entered without quotes, but
// copy-pasting a JSON-style quoted string is a common configuration mistake.
// Remove exactly one surrounding matching quote pair, never print secrets.
function cleanGoogleOAuthCredential(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  let value = raw.trim();
  if (value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
       (value.startsWith("'") && value.endsWith("'")))) {
    value = value.slice(1, -1).trim();
  }
  return value || undefined;
}

async function getGoogleMailAccessToken(): Promise<string> {
  const clientId = cleanGoogleOAuthCredential(process.env.GOOGLE_GMAIL_CLIENT_ID);
  const clientSecret = cleanGoogleOAuthCredential(process.env.GOOGLE_GMAIL_CLIENT_SECRET);
  const refreshToken = cleanGoogleOAuthCredential(process.env.GOOGLE_GMAIL_REFRESH_TOKEN);

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google Mail OAuth bilgileri eksik");
  }

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(10000),
  });

  const payload = await response.json().catch(() => ({})) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!response.ok || !payload.access_token) {
    // Google OAuth commonly returns invalid_grant when an account revokes
    // consent, a refresh token expires, or the OAuth app remains in Testing.
    // Never log access tokens, client secrets or refresh tokens.
    const oauthCode = String(payload.error || "").trim();
    if (oauthCode === "invalid_grant" || (response.status === 400 && !oauthCode)) {
      throw new Error("Google OAuth invalid_grant: Refresh Token süresi dolmuş, iptal edilmiş veya farklı bir OAuth istemcisinden oluşturulmuş olabilir. Yönetici panelinde istemci numarasını kontrol edin ve aynı istemciden yeni token oluşturun.");
    }
    if (oauthCode === "invalid_client") {
      throw new Error("Google Gmail OAuth istemci bilgileri geçersiz. GOOGLE_GMAIL_CLIENT_ID ve GOOGLE_GMAIL_CLIENT_SECRET kontrol edilmeli.");
    }
    const safeCode = oauthCode && /^[a-z_]+$/.test(oauthCode) ? oauthCode : `HTTP ${response.status}`;
    throw new Error(`Google Gmail yetkilendirmesi başarısız (${safeCode}). E-posta bağlantısını Ayarlar'dan test edin.`);
  }

  return payload.access_token;
}

async function sendViaGoogleMail(input: B2BMailMessage): Promise<void> {
  const senderEmail = process.env.GOOGLE_GMAIL_SENDER?.trim();
  const senderName =
    process.env.GOOGLE_GMAIL_SENDER_NAME?.trim() ||
    "Çalışkan B2B";

  if (!senderEmail) {
    throw new Error("Google Mail gönderici adresi tanımlı değil");
  }

  const accessToken = await getGoogleMailAccessToken();
  const boundary = `b2b-${randomBytes(12).toString("hex")}`;

  let mime = [
    `From: ${encodeMimeHeader(senderName)} <${senderEmail}>`,
    `To: ${input.to}`,
    `Subject: ${encodeMimeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    input.text,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    input.html,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");

  if(input.attachment){
    const mixed=`mixed-${randomBytes(12).toString("hex")}`;
    const separator=mime.indexOf("Content-Type: multipart/alternative");
    const alternative=mime.slice(separator);
    mime=mime.slice(0,separator)+[`Content-Type: multipart/mixed; boundary="${mixed}"`,"",`--${mixed}`,alternative,`--${mixed}`,`Content-Type: application/pdf; name="${input.attachment.filename}"`,`Content-Disposition: attachment; filename="${input.attachment.filename}"`,"Content-Transfer-Encoding: base64","",input.attachment.content.match(/.{1,76}/g)?.join("\r\n")||"",`--${mixed}--`,""].join("\r\n");
  }
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw: toBase64Url(mime) }),
      signal: AbortSignal.timeout(10000),
    },
  );

  if (!response.ok) {
    await response.body?.cancel().catch(()=>{});
    console.error("Google Mail send failed:", response.status);
    throw new Error("Google Mail gönderimi başarısız (HTTP "+response.status+").");
  }
}

type B2BMailProvider = "resend" | "gmail_api" | "webhook" | "gmail_smtp" | "none";
type B2BMailMessage = { to: string; subject: string; text: string; html: string; attachment?: {filename:string;content:string} };

let latestB2BMailAttempt: {
  at: string; provider: B2BMailProvider; success: boolean; error?: string;
} | null = null;

function b2bMailProvider(): B2BMailProvider {
  // Prefer authenticated HTTPS mail APIs on Railway. Raw SMTP egress is
  // often blocked and a configured but revoked Google token must not
  // override a healthy, verified Resend configuration.
  if (process.env.RESEND_API_KEY?.trim() && process.env.B2B_MAIL_FROM?.trim()) return "resend";
  if (process.env.GOOGLE_GMAIL_CLIENT_ID?.trim()
    && process.env.GOOGLE_GMAIL_CLIENT_SECRET?.trim()
    && process.env.GOOGLE_GMAIL_REFRESH_TOKEN?.trim()
    && process.env.GOOGLE_GMAIL_SENDER?.trim()) return "gmail_api";
  if (process.env.B2B_MAIL_WEBHOOK_URL?.trim()) return "webhook";
  if (process.env.GOOGLE_GMAIL_SENDER?.trim()
    && process.env.GOOGLE_GMAIL_APP_PASSWORD?.replace(/\s+/g, "").trim()) return "gmail_smtp";
  return "none";
}

async function dispatchB2BMail(input: B2BMailMessage): Promise<void> {
  const provider = b2bMailProvider();
  try {
    if (provider === "resend") {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.B2B_MAIL_FROM!.trim(),
          to: [input.to], subject: input.subject, text: input.text, html: input.html,
          ...(input.attachment?{attachments:[{filename:input.attachment.filename,content:input.attachment.content}]}:{}),
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        // Do not print provider responses containing mailbox or account details.
        throw new Error(`Resend e-posta gönderimi başarısız (HTTP ${response.status}). Gönderici alan adını ve RESEND_API_KEY yetkisini kontrol edin.`);
      }
    } else if (provider === "gmail_api") {
      await sendViaGoogleMail(input);
    } else if (provider === "webhook") {
      const response = await fetch(process.env.B2B_MAIL_WEBHOOK_URL!.trim(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error(`E-posta webhook servisi HTTP ${response.status} yanıtı verdi.`);
    } else if (provider === "gmail_smtp") {
      await sendViaGoogleSmtp(input);
    } else {
      throw new Error("E-posta servisi tanımlı değil. Ayarlar > E-posta Servisi bölümündeki kurulum adımlarını tamamlayın.");
    }
    latestB2BMailAttempt = { at: new Date().toISOString(), provider, success: true };
  } catch (error) {
    const safeMessage = normalizeMailError(error);
    latestB2BMailAttempt = {
      at: new Date().toISOString(), provider, success: false, error: safeMessage,
    };
    console.error("B2B mail delivery error", { provider, error: safeMessage });
    throw new Error(safeMessage);
  }
}

async function sendTemporaryPasswordEmail(input: {
  to: string;
  firstName?: string | null;
  companyName?: string | null;
  temporaryPassword: string;
  reason?: "approval" | "reset";
}): Promise<void> {
  const loginUrl =
    process.env.B2B_PUBLIC_URL?.trim() ||
    process.env.RAILWAY_SERVICE_CALISKAN_B2B_WEB_URL?.trim() ||
    "https://b2b.ecalisgan.com/uye-girisi";

  const reset = input.reason === "reset";
  const subject = reset
    ? "Çalışkan B2B şifre yenileme"
    : "Çalışkan B2B hesabınız onaylandı";
  const greeting = input.firstName?.trim() ? `Merhaba ${input.firstName.trim()},` : "Merhaba,";
  const intro = reset
    ? "Çalışkan B2B hesabınız için yeni bir tek kullanımlık giriş şifresi oluşturuldu."
    : "Çalışkan B2B başvurunuz onaylandı.";
  const text = [
    greeting,
    "",
    intro,
    `Tek kullanımlık giriş şifreniz: ${input.temporaryPassword}`,
    "",
    "Bu şifre yalnızca ilk girişte kullanılabilir. Giriş yaptıktan hemen sonra yeni şifrenizi oluşturmanız istenecektir.",
    `Giriş: ${loginUrl}`,
  ].join("\n");

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0f172a">
      <h2 style="margin:0 0 16px">${reset ? "Çalışkan B2B şifre yenileme" : "Çalışkan B2B hesabınız onaylandı"}</h2>
      <p>${escapeHtml(greeting)}</p>
      <p>${escapeHtml(intro)}</p>
      <div style="margin:22px 0;padding:18px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc">
        <div style="font-size:12px;color:#64748b;margin-bottom:6px">Tek kullanımlık şifreniz</div>
        <div style="font-size:26px;font-weight:700;letter-spacing:2px">${escapeHtml(input.temporaryPassword)}</div>
      </div>
      <p style="font-size:13px;color:#475569">Bu şifre yalnızca ilk girişte kullanılabilir. Giriş yaptıktan sonra yeni şifre oluşturma ekranı açılacaktır.</p>
      <p><a href="${escapeHtml(loginUrl)}">Çalışkan B2B giriş ekranını aç</a></p>
    </div>
  `;

  await dispatchB2BMail({ to: input.to, subject, text, html });
}

async function initDatabase(): Promise<void> {
  const maxRetries = 20;
  const delayMs = 5000;
  for (let i = 0; i < maxRetries; i++) {
    try {
      await storage.ensureSystemUser();
      try {
        await upgradeLegacyPasswords(db);
      } catch (error) {
        console.error("Legacy password upgrade failed:", error instanceof Error ? error.message : error);
      }
      dbReady = true;
      console.log("Database connected successfully");
      return;
    } catch (error: any) {
      const msg = error?.message || "";
      if (msg.includes("disabled") || msg.includes("endpoint") || msg.includes("connect")) {
        console.log(`Database waking up... retry ${i + 1}/${maxRetries}`);
        await new Promise(resolve => setTimeout(resolve, delayMs));
      } else {
        throw error;
      }
    }
  }
  console.error("Database failed to connect after retries - app running without DB");
}

async function hydrateB2BOrderItems(rawItems: unknown) {
  if (!pool) return Array.isArray(rawItems) ? rawItems : [];
  const items = Array.isArray(rawItems) ? rawItems.map((item) => ({ ...(item || {}) })) : [];
  const ids = Array.from(
    new Set(
      items
        .map((item: any) => String(item?.productId || "").trim())
        .filter(Boolean),
    ),
  );

  if (!ids.length) return items;

  const products = await pool.query(
    `SELECT id::text AS id, image_data, images
     FROM b2b_products
     WHERE id::text = ANY($1::text[])`,
    [ids],
  );

  const imageById = new Map<string, string | null>();
  for (const row of products.rows) {
    const image =
      typeof row.image_data === "string" && row.image_data.trim()
        ? row.image_data
        : Array.isArray(row.images) && typeof row.images[0] === "string"
          ? row.images[0]
          : null;
    imageById.set(String(row.id), image);
  }

  return items.map((item: any) => ({
    ...item,
    image:
      typeof item?.image === "string" && item.image.trim()
        ? item.image
        : imageById.get(String(item?.productId || "")) || null,
  }));
}

function hasObjectValues(value: unknown) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value as Record<string, unknown>).length,
  );
}

async function hydrateB2BOrderDetail(row: any) {
  if (!pool) return row;

  let cardLast4 = String(row.card_last4 || "").trim();
  let cardAssociation = String(row.card_association || "").trim();

  if (
    !cardLast4 &&
    row.payment_token &&
    String(row.payment_status || "").toUpperCase() === "SUCCESS"
  ) {
    try {
      const payment = await retrieveIyzicoCheckout(String(row.payment_token));
      cardLast4 = String(payment.lastFourDigits || "").trim();
      cardAssociation = String(payment.cardAssociation || "").trim();

      if (cardLast4 || cardAssociation) {
        await pool.query(
          `UPDATE b2b_orders
           SET card_last4 = COALESCE(NULLIF($2, ''), card_last4),
               card_association = COALESCE(NULLIF($3, ''), card_association)
           WHERE id::text = $1`,
          [String(row.id), cardLast4, cardAssociation],
        );
      }
    } catch (error) {
      console.warn(
        "Legacy order card summary could not be refreshed:",
        error instanceof Error ? error.message : "unknown",
      );
    }
  }

  let billingDetails = hasObjectValues(row.billing_details)
    ? row.billing_details
    : {};
  let shippingAddress = hasObjectValues(row.shipping_address)
    ? row.shipping_address
    : {};

  if ((!hasObjectValues(billingDetails) || !hasObjectValues(shippingAddress)) && row.user_id) {
    const fallback = await pool.query(
      `SELECT
         u.company_name,
         u.tax_number,
         u.tax_office,
         a.recipient,
         a.phone,
         a.city,
         a.district,
         a.address_line,
         a.postal_code
       FROM users u
       LEFT JOIN LATERAL (
         SELECT recipient, phone, city, district, address_line, postal_code
         FROM b2b_addresses
         WHERE user_id = u.id
         ORDER BY is_default DESC, created_at DESC
         LIMIT 1
       ) a ON TRUE
       WHERE u.id = $1
       LIMIT 1`,
      [row.user_id],
    );
    const info = fallback.rows[0] || {};

    if (!hasObjectValues(billingDetails)) {
      billingDetails = {
        companyName: info.company_name || "",
        taxNumber: info.tax_number || "",
        taxOffice: info.tax_office || "",
        recipient: info.recipient || "",
        phone: info.phone || "",
        addressLine: info.address_line || "",
        district: info.district || "",
        city: info.city || "",
        postalCode: info.postal_code || "",
      };
    }

    if (!hasObjectValues(shippingAddress)) {
      shippingAddress = {
        method: row.shipping_method || "cargo",
        recipient: info.recipient || "",
        phone: info.phone || "",
        addressLine: info.address_line || "",
        district: info.district || "",
        city: info.city || "",
        postalCode: info.postal_code || "",
        ...(row.shipping_details && typeof row.shipping_details === "object"
          ? row.shipping_details
          : {}),
      };
    }
  }

  return {
    ...row,
    items: await hydrateB2BOrderItems(row.items),
    billing_details: billingDetails,
    shipping_address: shippingAddress,
    card_last4: cardLast4 || null,
    card_association: cardAssociation || null,
  };
}

// Order snapshots are persisted before payment; only placed EFT and verified card orders are mailed.
let agreementMailWorkerStarted=false;
let agreementMailRunning=false;
function startAgreementMailWorker(){
  if(agreementMailWorkerStarted||!pool||b2bMailProvider()==="none")return;
  agreementMailWorkerStarted=true;
  const run=async()=>{
    if(agreementMailRunning||!pool)return;
    agreementMailRunning=true;
    try{
      for(let n=0;n<10;n++){
        const claim=await pool.query(`
          WITH candidate AS (
            SELECT id FROM b2b_orders
            WHERE checkout_trace->'salesAgreement'->>'version' IS NOT NULL
              AND checkout_trace->'salesAgreement'->>'text' IS NOT NULL
              AND checkout_trace->>'agreementMailSentAt' IS NULL
              AND COALESCE(checkout_trace->>'agreementMailRetryAt','') <= to_char(NOW() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              AND ( (payment_method='bank_transfer' AND status IN ('awaiting_bank_transfer','awaiting_bank_confirmation','paid','paid_stock_review','approved','processing','completed','shipped','delivered'))
                OR (payment_method='card' AND LOWER(COALESCE(payment_status,''))='success' AND status NOT IN ('cancelled','payment_failed')) )
            ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED
          )
          UPDATE b2b_orders o SET checkout_trace=COALESCE(o.checkout_trace,'{}'::jsonb) ||
            jsonb_build_object('agreementMailRetryAt',to_char((NOW()+INTERVAL '10 minutes') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'agreementMailState','sending')
          FROM candidate WHERE o.id=candidate.id
          RETURNING o.id,o.order_number,o.customer_email,o.payment_method,o.payment_status,o.total_amount,o.items,o.billing_details,o.shipping_address,o.checkout_trace
        `);
        const order=claim.rows[0];if(!order)break;
        try{
          const to=String(order.customer_email||"").trim();
          if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(to))throw new Error("Geçersiz müşteri e-posta adresi");
          const trace=order.checkout_trace||{},agreement=trace.salesAgreement,discount=trace.bankTransferDiscount;
          const money=(v:unknown)=>Number(v||0).toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL";
          const billing=order.billing_details||{},delivery=order.shipping_address||{};
          const lines=[
            "Çalışkan B2B | Sipariş özeti ve kabul edilen satış sözleşmesi",
            "Sipariş No: "+String(order.order_number),
            "Alıcı: "+String(billing.companyName||""),
            "Sözleşme onayı: "+String(agreement.acceptedAt)+" · Sürüm: "+String(agreement.version),
            "Ödeme yöntemi: "+(order.payment_method==="bank_transfer"?"Havale/EFT":"Kart"),
            "Ödeme durumu: "+(String(order.payment_status).toLowerCase()==="success"||order.payment_status==="bank_confirmed"?"Ödeme doğrulandı":"Banka doğrulaması bekleniyor"),
            "Teslimat: "+[delivery.addressLine,delivery.district,delivery.city].filter(Boolean).join(" / "),
            "", "ÜRÜNLER",
            ...(Array.isArray(order.items)?order.items:[]).map((item:any)=>String(item.name||"")+" · "+String(item.sku||"")+" · "+String(item.quantity)+" koli × "+String(item.unitsPerBox)+" adet · Birim "+money(item.unitPrice)+" · "+money(item.total)),
            ...(discount?["Ara toplam: "+money(discount.subtotal),"Havale/EFT iskontosu (%"+discount.rate+"): −"+money(discount.discountAmount)]:[]),
            "Ödenecek toplam: "+money(order.total_amount),"",
            String(agreement.text),"","Destek: https://b2b.ecalisgan.com/destek"
          ];
          const body=lines.join("\n");
          await dispatchB2BMail({to,subject:"Çalışkan B2B · "+String(order.order_number)+" · Sipariş ve satış sözleşmesi",text:body,html:'<div style="font:14px/1.6 Arial,sans-serif;max-width:720px;margin:auto;white-space:pre-wrap">'+escapeHtml(body)+'</div>'});
          await pool.query("UPDATE b2b_orders SET checkout_trace=checkout_trace||jsonb_build_object('agreementMailSentAt',NOW(),'agreementMailState','sent') WHERE id=$1",[order.id]);
        }catch(error){
          await pool.query("UPDATE b2b_orders SET checkout_trace=checkout_trace||jsonb_build_object('agreementMailState','retry') WHERE id=$1",[order.id]);
          console.error("Order agreement email delivery failed", {orderId:order.id});
        }
      }
    }catch(error){console.error("Agreement email worker failed",error instanceof Error?error.message:"unknown");}
    finally{agreementMailRunning=false;}
  };
  void run();
  setInterval(()=>void run(),30000).unref();
}

export async function registerRoutes(app: Express): Promise<Server> {
  initDatabase()
    .then(async () => {
      await ensureB2BAccountTables();
      await ensureMobilePushTable();
      startAgreementMailWorker();
      if (process.env.B2B_BACKGROUND_WORKERS_ENABLED === "true") {
        startMarketingWorker();
        startWhatsAppSalesWorker();
        startCredentialReminderWorker(dispatchB2BMail);
        startApprovalWhatsAppWorker();
        startB2BCartReminderWorker();
        startCartWhatsAppWorker();
        startB2BStockAlertWorker();
      }
    })
    .catch(err => console.error("DB/B2B account init error:", err));

  // Google Play review is browse-only: real payments and order mutations are
  // never available even if the reviewer reaches checkout.
  app.use("/api/b2b",async(req,res,next)=>{
    if(req.method==="GET" || !(
      req.path.startsWith("/payments/") || req.path.startsWith("/orders/") ||
      req.path.startsWith("/returns/") || req.path.startsWith("/checkout/place")
    ))return next();
    const id=sessionUserId(req);
    if(!id)return next();
    try{
      const user=await storage.getUser(id);
      if(user?.role==="b2b_customer" && user.companyName==="Çalışkan B2B - Google Play İnceleme"){
        return res.status(403).json({
          error:"Bu hesap Google Play incelemesi içindir; gerçek sipariş veya ödeme yapılamaz."
        });
      }
      return next();
    }catch(error){
      console.error("Google review purchase guard",error);
      return res.status(503).json({error:"İnceleme hesabı yetkisi doğrulanamadı."});
    }
  });

  registerMarketingRoutes(app,requireAdmin);
  registerApprovalWhatsAppRoutes(app,requireAdmin);

  // Fail closed: a newly approved B2B customer may hold a login cookie or
  // mobile bearer token, but cannot use ANY authenticated API before choosing
  // their permanent password. Only onboarding/session and public assets remain.
  app.use("/api", async (req, res, next) => {
    const id = sessionUserId(req);
    if (!id) return next();
    const allowed = new Set([
      "/auth/session", "/auth/me", "/auth/logout", "/b2b/login",
      "/b2b/change-initial-password", "/b2b/forgot-password",
      "/b2b/register", "/b2b/tax-verify", "/health",
    ]);
    if (allowed.has(req.path) || (req.method === "GET" && req.path.startsWith("/public/"))) return next();
    try {
      const user = await storage.getUser(id);
      // The Business App Review identity may view only the isolated, bundled
      // preview UI. Never expose live customer, sales or admin APIs to it.
      if(user?.role==="b2b_customer"&&!authorizedCredentialVersion(req,user)){
        return res.status(401).json({error:"Giriş bilgileriniz değişti. Lütfen yeni e-postanız ve şifrenizle tekrar giriş yapın."});
      }
      if (user?.role === "business_reviewer") {
        return res.status(403).json({ error: "İnceleme hesabıyla gerçek işletme verilerine erişilemez." });
      }
      if (user?.role === "b2b_customer" && user.mustChangePassword === 1) {
        return res.status(403).json({
          error: "Hesabınızı kullanmak için önce yeni şifrenizi oluşturun.",
          mustChangePassword: true,
        });
      }
      return next();
    } catch (error) {
      console.error("B2B initial password gate failed:", error);
      return res.status(503).json({ error: "Oturum doğrulanamadı. Tekrar deneyin." });
    }
  });

  registerMetaCatalogFeed(app);
  registerMetaCatalogAdmin(app, requireAdmin);

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ status: "ok", database: dbReady ? "ready" : "starting" });
  });

  app.post("/api/push/register", requireAuth, async (req, res) => {
    const userId = sessionUserId(req);
    if (!userId) return res.status(401).json({ error: "Oturum bulunamadı" });

    const user = await storage.getUser(userId);
    if (!user || user.isActive !== 1) {
      return res.status(401).json({ error: "Oturum geçersiz" });
    }

    const appName = req.body?.app === "business" ? "business" : req.body?.app === "b2b" ? "b2b" : "";
    if (!appName) return res.status(400).json({ error: "Geçersiz uygulama bilgisi" });

    if (appName === "business" && !["admin", "super_admin", "b2b_seller"].includes(user.role)) {
      return res.status(403).json({ error: "Business bildirimi için yönetici veya tedarikçi hesabı gerekiyor" });
    }
    if (appName === "b2b" && user.role !== "b2b_customer") {
      return res.status(403).json({ error: "B2B bildirimi için müşteri hesabı gerekiyor" });
    }

    try {
      await registerMobilePushToken({
        userId,
        app: appName,
        expoToken: String(req.body?.expoToken || ""),
        platform: typeof req.body?.platform === "string" ? req.body.platform.slice(0, 30) : undefined,
      });
      return res.json({ ok: true });
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Push token kaydedilemedi",
      });
    }
  });

  // A registered mobile applicant can opt in to generic marketing pushes
  // without signing in yet. A 256-bit secret from THEIR registration response
  // is required; caller-supplied user ID/email is never trusted.
  app.post("/api/push/b2b-enroll",async(req,res)=>{
    if(req.body?.marketingConsent!==true)return res.status(400).json({error:"Bildirim izni gerekli"});
    try{
      const secret=typeof req.body?.enrollmentToken==="string"?req.body.enrollmentToken:"";
      const userId=await claimMobileSignupEnrollment(secret);
      if(!userId)return res.status(401).json({error:"Başvuru cihaz eşleştirme süresi dolmuş veya zaten kullanılmış"});
      await registerMobilePushToken({userId,app:"b2b",
        expoToken:String(req.body?.expoToken||""),
        platform:typeof req.body?.platform==="string"?req.body.platform.slice(0,30):undefined,
        sessionActive:false});
      return res.json({ok:true});
    }catch(error){console.error("Registration push opt-in",error);
      return res.status(500).json({error:"Cihaz bildirim kaydı tamamlanamadı"});}
  });

  app.post("/api/push/session",requireAuth,async(req,res)=>{
    const userId=sessionUserId(req);
    if(!userId)return res.status(401).json({error:"Oturum bulunamadı"});
    const user=await storage.getUser(userId);
    if(!user||user.isActive!==1||user.role!=='b2b_customer')return res.status(403).json({error:"Yalnızca B2B müşterileri"});
    const token=typeof req.body?.expoToken==='string'?req.body.expoToken:'';
    if(req.body?.sessionActive!==false)return res.status(400).json({error:"Geçersiz oturum işlemi"});
    try{
      const updated=await markB2BPushSession(userId,token,false);
      return res.json({ok:true,updated});
    }catch(error){console.error("Push session",error);return res.status(500).json({error:"Bildirim oturumu güncellenemedi"});}
  });

  app.post("/api/push/unregister",requireAuth,async(req,res)=>{
    const userId=sessionUserId(req);
    const token=String(req.body?.expoToken||"");
    if(!userId||!token)return res.status(400).json({error:"Geçersiz cihaz"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    await pool.query(`UPDATE mobile_push_tokens SET active=FALSE,updated_at=NOW()
      WHERE user_id=$1 AND expo_token=$2`,[userId,token]);
    return res.json({ok:true});
  });


  const SUPPORT_ALLOWED_MIMES=new Set([
    "image/jpeg","image/png","image/webp","application/pdf",
    "text/plain",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ]);
  const SUPPORT_MAX_BYTES=5*1024*1024;
  function supportFileFromBody(input:any){
    const mime=String(input?.mimeType||"").toLowerCase();
    const fileName=String(input?.fileName||"dosya")
      .replace(/[\\/\x00-\x1f\x7f"<>]/g,"_").slice(0,110);
    const raw=typeof input?.base64==="string"?input.base64:"";
    if(!SUPPORT_ALLOWED_MIMES.has(mime)||!raw||raw.length>Math.ceil(SUPPORT_MAX_BYTES*4/3)+12
       ||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)){
      throw new Error("Desteklenen görsel veya belge seçin (en fazla 5 MB)");
    }
    const bytes=Buffer.from(raw,"base64");
    if(!bytes.length||bytes.length>SUPPORT_MAX_BYTES)throw new Error("Dosya 5 MB sınırını aşıyor");
    const png=bytes.length>8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpg=bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
    const webp=bytes.length>12&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
    const pdf=bytes.length>5&&bytes.toString("ascii",0,5)==="%PDF-";
    const zip=bytes.length>4&&bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
    const plain=bytes.length<=512*1024&&!bytes.includes(0);
    const valid=mime==="image/png"?png:mime==="image/jpeg"?jpg:mime==="image/webp"?webp:
      mime==="application/pdf"?pdf:mime==="text/plain"?plain:zip;
    if(!valid)throw new Error("Dosyanın içeriği belirtilen formatla eşleşmiyor");
    return {bytes,mime,fileName};
  }

  async function serveSupportAttachment(req:any,res:any,role:"admin"|"customer"){
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    if(!pool)return res.status(503).json({error:"Dosya servisi kullanılamıyor"});
    const ticketId=Number(req.params.id),fileId=Number(req.params.fileId);
    if(!Number.isSafeInteger(ticketId)||ticketId<1||!Number.isSafeInteger(fileId)||fileId<1)
      return res.status(400).json({error:"Geçersiz dosya"});
    if(role==="admin"){
      const adminId=sessionUserId(req);
      const admin=adminId?await storage.getUser(adminId):null;
      if(!admin)return res.status(403).json({error:"Erişim reddedildi"});
      if(admin.role!=="super_admin"){
        const state=await pool.query("SELECT status FROM b2b_support_tickets WHERE id=$1",[ticketId]);
        if(state.rows[0]?.status==="closed")return res.status(403).json({error:"Arşive erişim kısıtlı"});
      }
    }
    const userId=role==="customer"?(res.locals as any).b2bUser?.id:null;
    const f=await pool.query(`
      SELECT a.file_name,a.mime_type,a.contents
      FROM b2b_support_attachments a
      JOIN b2b_support_tickets t ON t.id=a.ticket_id
      WHERE a.id=$1 AND t.id=$2
        AND ($3::int IS NULL OR (t.user_id=$3 AND t.status NOT IN ('closed','resolved','done')))
      LIMIT 1`,[fileId,ticketId,userId]);
    const file=f.rows[0];
    if(!file)return res.status(404).json({error:"Dosya bulunamadı"});
    const mime=String(file.mime_type);
    const filename=String(file.file_name||"ek").replace(/[^a-zA-Z0-9._-]/g,"_");
    res.setHeader("Content-Type",mime);
    res.setHeader("Content-Disposition",
      `${mime.startsWith("image/")?"inline":"attachment"}; filename="${filename}"`);
    return res.send(file.contents);
  }

  async function createSupportAttachment(req:any,res:any,role:"admin"|"customer"){
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const ticketId=Number(req.params.id);
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    let parsed:ReturnType<typeof supportFileFromBody>;
    try{parsed=supportFileFromBody(req.body);}catch(e){
      return res.status(400).json({error:e instanceof Error?e.message:"Geçersiz dosya"});
    }
    const note=typeof req.body?.message==="string"?req.body.message.trim().slice(0,1000):"";
    const actor=role==="admin"?sessionUserId(req):Number((res.locals as any).b2bUser?.id);
    if(!actor)return res.status(401).json({error:"Oturum bulunamadı"});
    const client=await pool.connect();
    let inserted:any;
    let recipient=0;
    try{
      await client.query("BEGIN");
      // Lock ticket so a concurrent close cannot archive while a file is sent.
      const ticket=await client.query(
        `SELECT user_id,status FROM b2b_support_tickets WHERE id=$1 FOR UPDATE`,[ticketId]);
      if(!ticket.rows[0]||["closed","resolved","done"].includes(ticket.rows[0].status)
        ||role==="customer"&&Number(ticket.rows[0].user_id)!==Number(actor)){
        await client.query("ROLLBACK");
        return res.status(409).json({error:"Görüşme bulunamadı veya kapatılmış"});
      }
      recipient=Number(ticket.rows[0].user_id);
      const a=await client.query(
        `INSERT INTO b2b_support_attachments(ticket_id,file_name,mime_type,file_size,contents)
         VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [ticketId,parsed.fileName,parsed.mime,parsed.bytes.length,parsed.bytes]);
      const message=await client.query(`
        INSERT INTO b2b_support_messages(ticket_id,sender_user_id,sender_role,message,attachment_id)
        VALUES($1,$2,$3,$4,$5)
        RETURNING id,ticket_id,sender_role,message,created_at,attachment_id
      `,[ticketId,actor,role,note,a.rows[0].id]);
      await client.query(
        "UPDATE b2b_support_tickets SET status=$2,updated_at=NOW() WHERE id=$1",
        [ticketId,role==="admin"?"answered":"open"]);
      await client.query("COMMIT");
      inserted={...message.rows[0],attachment_name:parsed.fileName,
        attachment_mime:parsed.mime,attachment_size:parsed.bytes.length};
    }catch(error){
      await client.query("ROLLBACK").catch(()=>undefined);
      console.error("Support file upload failed",error);
      return res.status(503).json({error:"Dosya yüklenemedi"});
    }finally{client.release();}
    if(role==="admin"&&recipient>0){
      void notifyB2BSupportMessage({
        userId:recipient,ticketId,kind:"reply",
        message:note||`Dosya gönderildi: ${parsed.fileName}`,
        dedupeKey:`support-file-${inserted.id}`
      }).catch(e=>console.error("Support attachment customer push",e));
    }else if(role==="customer"){
      const displayName=String((res.locals as any).b2bUser?.companyName||"Müşteri").slice(0,100);
      void sendBusinessPushToSuperAdmins({
        title:"Yeni dosya · "+displayName,
        body:note||`Dosya gönderdi: ${parsed.fileName}`,
        data:{type:"support",ticketId}
      }).catch(e=>console.error("Support attachment admin push",e));
    }
    return res.status(201).json(inserted);
  }

  // Admin-only support inbox: customer identities never leave protected routes.
  // Active conversations only; closed tickets belong to the private archive.
  app.get("/api/admin/b2b-support", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control","private, no-store");
    if (!pool) return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const archive=req.query.view==="archive";
    if(archive){
      const adminId=sessionUserId(req);
      const admin=adminId?await storage.getUser(adminId):null;
      if(admin?.role!=="super_admin")return res.status(403).json({error:"Sohbet arşivine yalnızca süper yönetici erişebilir"});
    }
    try {
      const result = await pool.query(`
        SELECT t.id,t.user_id,t.subject,t.message,t.status,t.created_at,
          COALESCE(t.updated_at,t.created_at) AS updated_at,
          u.email AS customer_email,
          COALESCE(NULLIF(u.company_name,''),NULLIF(TRIM(CONCAT_WS(' ',u.first_name,u.last_name)),''),u.email,'Müşteri') AS customer_name,
          u.phone AS customer_phone,
          (SELECT COUNT(*)::int FROM b2b_support_messages m WHERE m.ticket_id=t.id) AS reply_count,
          COALESCE((SELECT m.message FROM b2b_support_messages m
            WHERE m.ticket_id=t.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1),t.message) AS last_message
        FROM b2b_support_tickets t
        LEFT JOIN users u ON u.id=t.user_id
        WHERE ($1::boolean AND t.status IN ('closed','resolved','done'))
           OR (NOT $1::boolean AND t.status NOT IN ('closed','resolved','done'))
        ORDER BY COALESCE(t.updated_at,t.created_at) DESC,t.id DESC LIMIT 200
      `,[archive]);
      return res.json(result.rows);
    } catch(error) {
      console.error("Support inbox failed:",error);
      return res.status(503).json({error:"Destek talepleri alınamadı"});
    }
  });

  app.get("/api/admin/b2b-support/:id", requireAdmin, async (req,res) => {
    res.setHeader("Cache-Control","private, no-store");
    const ticketId=Number(req.params.id);
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    try {
      const [details,messages]=await Promise.all([
        pool.query(`
          SELECT t.id,t.user_id,t.subject,t.message,t.status,t.created_at,
            COALESCE(t.updated_at,t.created_at) AS updated_at,
            u.company_name AS customer_company_name,u.first_name AS customer_first_name,
            u.last_name AS customer_last_name,u.email AS customer_email,
            u.phone AS customer_phone,u.company_category AS customer_category,
            u.tax_number AS customer_tax_number,u.tax_office AS customer_tax_office,
            u.application_status AS customer_application_status,
            u.created_at AS customer_registered_at,
            a.city AS customer_city,a.district AS customer_district,
            a.address_line AS customer_address
          FROM b2b_support_tickets t
          LEFT JOIN users u ON u.id=t.user_id
          LEFT JOIN LATERAL (
            SELECT city,district,address_line FROM b2b_addresses
            WHERE user_id=u.id ORDER BY is_default DESC,created_at DESC LIMIT 1
          ) a ON TRUE
          WHERE t.id=$1 LIMIT 1
        `,[ticketId]),
        pool.query(`SELECT m.id,m.ticket_id,m.sender_role,m.message,m.created_at,
            a.id AS attachment_id,a.file_name AS attachment_name,
            a.mime_type AS attachment_mime,a.file_size AS attachment_size
          FROM b2b_support_messages m
          LEFT JOIN b2b_support_attachments a ON a.id=m.attachment_id
          WHERE m.ticket_id=$1 ORDER BY m.created_at,m.id`,[ticketId])
      ]);
      if(!details.rows[0])return res.status(404).json({error:"Talep bulunamadı"});
      if(["closed","resolved","done"].includes(String(details.rows[0].status))){
        const adminId=sessionUserId(req);
        const admin=adminId?await storage.getUser(adminId):null;
        if(admin?.role!=="super_admin")return res.status(403).json({error:"Arşivlenmiş görüşmeye yalnızca süper yönetici erişebilir"});
      }
      return res.json({ticket:details.rows[0],messages:messages.rows});
    }catch(error){
      console.error("Support detail failed:",error);
      return res.status(503).json({error:"Talep ayrıntıları alınamadı"});
    }
  });

  app.post("/api/admin/b2b-support/:id/attachments",requireAdmin,
    (req,res)=>{void createSupportAttachment(req,res,"admin");});
  app.get("/api/admin/b2b-support/:id/attachments/:fileId",requireAdmin,
    (req,res)=>{void serveSupportAttachment(req,res,"admin").catch(()=>res.status(503).end());});

  app.post("/api/admin/b2b-support/:id/messages",requireAdmin,async(req,res)=>{
    const ticketId=Number(req.params.id);
    const message=typeof req.body?.message==="string"?req.body.message.trim():"";
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    if(message.length<2||message.length>4000)return res.status(400).json({error:"Yanıt 2-4000 karakter arasında olmalı"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    try {
      const userId=sessionUserId(req);
      const reply=await pool.query(`
        INSERT INTO b2b_support_messages(ticket_id,sender_user_id,sender_role,message)
        SELECT id,$2,'admin',$3 FROM b2b_support_tickets
        WHERE id=$1 AND status NOT IN ('closed','resolved','done')
        RETURNING id,ticket_id,sender_role,message,created_at
      `,[ticketId,userId,message]);
      if(!reply.rows[0])return res.status(409).json({error:"Görüşme kapalı veya bulunamadı"});
      const updated=await pool.query(`
        UPDATE b2b_support_tickets SET status='answered',updated_at=NOW()
        WHERE id=$1 AND status NOT IN ('closed','resolved','done')
        RETURNING user_id
      `,[ticketId]);
      const recipient=Number(updated.rows[0]?.user_id);
      if(Number.isSafeInteger(recipient)&&recipient>0){
        void notifyB2BSupportMessage({
          userId:recipient,ticketId,kind:"reply",
          message,dedupeKey:`support-reply-${reply.rows[0].id}`
        }).catch(error=>console.error("Support reply notification failed:",error));
      }
      return res.status(201).json(reply.rows[0]);
    }catch(error){
      console.error("Admin support reply failed:",error);
      return res.status(503).json({error:"Yanıt gönderilemedi"});
    }
  });

  app.patch("/api/admin/b2b-support/:id/status",requireAdmin,async(req,res)=>{
    const ticketId=Number(req.params.id);
    const status=req.body?.status;
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    if(!["open","closed"].includes(status))return res.status(400).json({error:"Geçersiz talep durumu"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const adminId=sessionUserId(req);
    const admin=adminId?await storage.getUser(adminId):null;
    if(admin?.role!=="super_admin")return res.status(403).json({error:"Talebi yalnızca süper yönetici sonlandırabilir veya açabilir"});
    try{
      const result=await pool.query(`
        UPDATE b2b_support_tickets SET status=$2,updated_at=NOW()
        WHERE id=$1 AND status IS DISTINCT FROM $2
        RETURNING id,user_id,subject,status,updated_at
      `,[ticketId,status]);
      if(!result.rows[0])return res.status(409).json({error:"Talep bulunamadı veya zaten bu durumda"});
      const updated=result.rows[0];
      if(status==="closed"&&Number.isSafeInteger(Number(updated.user_id))&&Number(updated.user_id)>0){
        void notifyB2BSupportMessage({
          userId:Number(updated.user_id),ticketId,kind:"closed",
          message:String(updated.subject||""),
          dedupeKey:`support-closed-${ticketId}-${new Date(updated.updated_at).getTime()}`
        }).catch(error=>console.error("Support closed notification failed:",error));
      }
      return res.json({id:updated.id,status:updated.status,updated_at:updated.updated_at});
    }catch(error){
      console.error("Support status update failed:",error);
      return res.status(503).json({error:"Talep durumu güncellenemedi"});
    }
  });

  app.get("/api/auth/session", async (req, res) => {
    const userId = sessionUserId(req);
    if (!userId) {
      return res.status(401).json({ error: "Oturum bulunamadı" });
    }

    const user = await storage.getUser(userId);
    if (!user || user.isActive !== 1||!authorizedCredentialVersion(req,user)) {
      return res.status(401).json({ error: "Oturum geçersiz; lütfen tekrar giriş yapın." });
    }

    return res.json({ user: authResponseUser(user) });
  });

  app.get("/api/auth/me", async (req, res) => {
    res.setHeader("Cache-Control","private, no-store, max-age=0");
    res.vary("Cookie");
    res.vary("Authorization");
    const userId = sessionUserId(req);
    if (!userId) {
      return res.status(401).json({ error: "Giriş yapmanız gerekiyor" });
    }
    const user = await storage.getUser(userId);
    if (!user||!authorizedCredentialVersion(req,user)) {
      if(!req.headers.authorization)req.session.destroy(() => undefined);
      return res.status(401).json({ error: "Oturum geçersiz; lütfen tekrar giriş yapın." });
    }
    res.json({
      id: user.id,
      username: user.username,
      role: user.role,
      appAccess: user.appAccess,
      isActive: user.isActive === 1,
      mustChangePassword: user.mustChangePassword === 1,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      companyName: user.companyName,
    });
  });

  app.post("/api/auth/login", loginRateLimit, async (req, res) => {
    const identifier =
      typeof req.body?.username === "string"
        ? req.body.username.trim()
        : typeof req.body?.email === "string"
          ? req.body.email.trim()
          : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!identifier || !password) {
      return res.status(400).json({ error: "E-posta/kullanıcı adı ve şifre gerekli" });
    }

    const primaryAdminEmail = (process.env.PRIMARY_ADMIN_EMAIL || "").trim().toLowerCase();
    const primaryAdminAuthEmail = (process.env.PRIMARY_ADMIN_AUTH_EMAIL || primaryAdminEmail).trim().toLowerCase();
    const identifierLower = identifier.toLowerCase();
    const isPrimaryAdminAttempt =
      Boolean(primaryAdminEmail) &&
      (identifierLower === primaryAdminEmail || identifierLower === primaryAdminAuthEmail);

    const localUsername = isPrimaryAdminAttempt ? "admin" : identifier;
    const localUser = await storage.getUserByUsername(localUsername);
    const primaryAdminTemporaryPassword = process.env.PRIMARY_ADMIN_TEMP_PASSWORD || "";

    if (
      isPrimaryAdminAttempt &&
      primaryAdminTemporaryPassword &&
      safeEqualStrings(password, primaryAdminTemporaryPassword)
    ) {
      await storage.ensureSystemUser();
      const adminUser = await storage.getUserByUsername("admin");
      if (!adminUser || adminUser.isActive !== 1) {
        return res.status(403).json({ error: "Yönetici hesabı aktif değil" });
      }

      (req.session as { userId?: number }).userId = adminUser.id;
      return res.json(
        authResponse(
          { ...adminUser, role: "super_admin", isActive: 1 },
          primaryAdminEmail,
        ),
      );
    }

    if (
      localUser &&
      localUser.isActive === 1 &&
      ["super_admin", "admin"].includes(localUser.role) &&
      verifyPassword(password, localUser.password)
    ) {
      (req.session as { userId?: number }).userId = localUser.id;
      return res.json(
        authResponse(
          localUser,
          isPrimaryAdminAttempt ? primaryAdminEmail : localUser.username,
        ),
      );
    }

    const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
    const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || "";

    if (isPrimaryAdminAttempt && supabaseUrl && supabaseKey && primaryAdminAuthEmail) {
      try {
        const supabaseAuthResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: supabaseKey,
          },
          body: JSON.stringify({
            email: primaryAdminAuthEmail,
            password,
          }),
        });

        if (supabaseAuthResponse.ok) {
          const authPayload = await supabaseAuthResponse.json() as { user?: { email?: string } };
          const authenticatedEmail = authPayload.user?.email?.trim().toLowerCase();

          if (authenticatedEmail === primaryAdminAuthEmail) {
            await storage.ensureSystemUser();
            const adminUser = await storage.getUserByUsername("admin");

            if (!adminUser || adminUser.isActive !== 1) {
              return res.status(403).json({ error: "Yönetici hesabı aktif değil" });
            }

            (req.session as { userId?: number }).userId = adminUser.id;
            return res.json(
              authResponse(
                { ...adminUser, role: "super_admin", isActive: 1 },
                primaryAdminEmail || primaryAdminAuthEmail,
              ),
            );
          }
        }
      } catch (error) {
        console.error("Supabase admin auth fallback failed:", error);
      }
    }

    return res.status(401).json({ error: "Kullanıcı adı veya şifre hatalı" });
  });

  app.post("/api/seller/register", async (req,res) => {
    const email=String(req.body?.email||"").trim().toLowerCase();
    const password=String(req.body?.password||"");
    const confirmPassword=String(req.body?.confirmPassword||"");
    const firstName=String(req.body?.firstName||"").trim();
    const lastName=String(req.body?.lastName||"").trim();
    const companyName=String(req.body?.companyName||"").trim();
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length>254 || password.length<10 || firstName.length<2 || lastName.length<2 || companyName.length<2) {
      return res.status(400).json({error:"Geçerli firma, ad, soyad, e-posta ve en az 10 karakterli şifre girin"});
    }
    if (password!==confirmPassword) return res.status(400).json({error:"Şifre ve şifre tekrarı eşleşmiyor"});
    const found=(await storage.getUserByUsername(email))||(await storage.getUserByEmail(email));
    if(found)return res.status(409).json({error:"Bu e-posta adresi kullanımda. Satıcı hesabınız için farklı bir e-posta kullanın."});
    try {
      const user=await storage.createUser({username:email,password:hashPassword(password),role:"b2b_seller",appAccess:"seller",isActive:1,companyName,firstName,lastName,email,companyCategory:"Diğer",taxNumber:null,taxOffice:null,taxVerified:0,applicationStatus:"pending",mustChangePassword:0});
      (req.session as {userId?:number}).userId=user.id;
      return res.status(201).json({id:user.id,role:"b2b_seller",email,companyName});
    } catch(error) {console.error("Seller registration failed:",error);return res.status(500).json({error:"Satıcı hesabı oluşturulamadı"});}
  });
  app.post("/api/seller/login", loginRateLimit, async (req,res) => {
    const email=String(req.body?.email||"").trim().toLowerCase();
    const password=String(req.body?.password||"");
    const user=(await storage.getUserByUsername(email))||(await storage.getUserByEmail(email));
    if(!user||!verifyPassword(password,user.password)||user.role!=="b2b_seller"||user.isActive!==1) return res.status(401).json({error:"Satıcı e-posta adresi veya şifre hatalı"});
    // Replace the previous seller session instead of changing its user ID in
    // place; prevents session fixation and races with concurrent supplier tabs.
    try{
      await new Promise<void>((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
      (req.session as {userId?:number}).userId=user.id;
      await new Promise<void>((resolve,reject)=>req.session.save(error=>error?reject(error):resolve()));
    }catch(error){
      console.error("Seller session creation failed",error);
      return res.status(503).json({error:"Satıcı oturumu oluşturulamadı. Tekrar giriş yapın."});
    }
    res.setHeader("Cache-Control","private, no-store");
    return res.json(authResponse(user));
  });

  app.post("/api/b2b/login", loginRateLimit, async (req, res) => {
    const identifier =
      typeof req.body?.username === "string"
        ? req.body.username.trim().toLowerCase()
        : typeof req.body?.email === "string"
          ? req.body.email.trim().toLowerCase()
          : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!identifier || !password) {
      return res.status(400).json({ error: "E-posta ve şifre gerekli" });
    }

    const user =
      (await storage.getUserByUsername(identifier)) ||
      (await storage.getUserByEmail(identifier));

    if (!user || !verifyPassword(password, user.password)) {
      return res.status(401).json({ error: "E-posta veya şifre hatalı" });
    }

    if (user.isActive !== 1) {
      const message =
        user.applicationStatus === "rejected"
          ? "Başvurunuz onaylanmadı"
          : "Hesabınız yönetici onayı bekliyor";
      return res.status(403).json({ error: message });
    }

    if (user.role !== "b2b_customer") {
      return res.status(403).json({ error: "Bu hesap B2B web sitesi için yetkili değil" });
    }

    // Do not re-use the previous browser session when switching accounts.
    try {
      await new Promise<void>((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
      (req.session as {userId?:number}).userId=user.id;
      (req.session as any).b2bAuthVersion=Number(user.b2bAuthVersion)||0;
    } catch(error) {
      console.error("B2B session regeneration failed",error);
      return res.status(503).json({error:"Giriş oturumu oluşturulamadı. Tekrar deneyin."});
    }

    if (user.mustChangePassword === 1) {
      // Invalidate the emailed temporary password at the first successful
      // login, then issue a setup-only proof tied to the rotated password hash.
      const replacementHash=hashPassword(randomBytes(32).toString("hex"));
      const changed=await storage.updateUser(user.id,{password:replacementHash});
      if(!changed)return res.status(503).json({error:"Geçici şifre oturumu açılamadı."});
      const proof=passwordSetupProof(changed.password,mobileAuthSecret());
      (req.session as any).b2bPasswordSetupProof=proof;
      const payload = authResponse(user);
      return res.json({
        ...payload,
        token: issueMobileAuthToken(user.id,proof,Number(user.b2bAuthVersion)||0),
        mustChangePassword: true,
        user: { ...payload.user, mustChangePassword: true },
      });
    }

    const payload = authResponse(user);
    return res.json({
      ...payload,
      mustChangePassword: false,
      user: { ...payload.user, mustChangePassword: false },
    });
  });

  app.post("/api/b2b/forgot-password", async (req, res) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";

    // Hesap var/yok bilgisini dışarı sızdırmamak için her durumda aynı yanıt kullanılır.
    const genericMessage =
      "Hesap uygunsa yeni tek kullanımlık şifre e-posta adresinize gönderildi.";

    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.json({ ok: true, message: genericMessage });
    }

    const user =
      (await storage.getUserByUsername(email)) ||
      (await storage.getUserByEmail(email));

    if (
      !user ||
      user.role !== "b2b_customer" ||
      user.isActive !== 1 ||
      user.applicationStatus !== "approved" ||
      !user.email
    ) {
      return res.json({ ok: true, message: genericMessage });
    }

    const temporaryPassword = generateTemporaryPassword();

    try {
      await sendTemporaryPasswordEmail({
        to: user.email,
        firstName: user.firstName,
        companyName: user.companyName,
        temporaryPassword,
        reason: "reset",
      });

      await storage.updateUser(user.id, {
        password: hashPassword(temporaryPassword),
        mustChangePassword: 1,
        credentialsSentAt: new Date(),
      });

      return res.json({ ok: true, message: genericMessage });
    } catch (error) {
      console.error("B2B forgot-password email failed:", error);
      return res.status(503).json({
        error: "Şifre yenileme e-postası şu anda gönderilemedi. Lütfen daha sonra tekrar deneyin.",
      });
    }
  });

  app.post("/api/b2b/change-initial-password", async (req, res) => {
    const userId = sessionUserId(req);
    if (!userId) {
      return res.status(401).json({ error: "Oturum bulunamadı. Tek kullanımlık şifreyi yeniden isteyin." });
    }

    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const passwordAgain = typeof req.body?.passwordAgain === "string" ? req.body.passwordAgain : "";

    if (password.length < 8) {
      return res.status(400).json({ error: "Yeni şifre en az 8 karakter olmalı" });
    }
    if (password !== passwordAgain) {
      return res.status(400).json({ error: "Şifreler eşleşmiyor" });
    }

    const user = await storage.getUser(userId);
    if (!user || user.role !== "b2b_customer" || user.isActive !== 1) {
      return res.status(403).json({ error: "Bu işlem için geçerli B2B hesabı bulunamadı" });
    }
    if (user.mustChangePassword !== 1) {
      return res.status(409).json({ error: "İlk giriş şifre oluşturma işlemi zaten tamamlanmış" });
    }
    const actualProof=bearerPasswordSetupProof(req)||(req.session as any).b2bPasswordSetupProof||"";
    if(!validPasswordSetupProof(actualProof,user.password,mobileAuthSecret())) {
      return res.status(403).json({
        error:"Yeni şifre belirlemek için e-postanıza gönderilen geçici şifreyle tekrar giriş yapın.",
      });
    }

    await storage.updateUser(user.id, {
      password: hashPassword(password),
      mustChangePassword: 0,
    });
    delete (req.session as any).b2bPasswordSetupProof;

    return res.json({ ok: true });
  });

  app.post("/api/b2b/tax-verify", async (req, res) => {
    const taxNumber =
      typeof req.body?.taxNumber === "string"
        ? req.body.taxNumber.replace(/\D/g, "").slice(0, 10)
        : "";

    if (!/^\d{10}$/.test(taxNumber)) {
      return res.status(400).json({ error: "Vergi numarası 10 haneli olmalıdır" });
    }

    try {
      const result = await lookupTaxpayer(taxNumber);
      if (!result.structurallyValid) {
        return res.status(400).json({
          valid: false,
          verified: false,
          error: "Vergi numarası geçersiz",
        });
      }
      if (!result.serviceConfigured) {
        return res.status(503).json({
          valid: true,
          verified: false,
          error: "Vergi dairesi otomatik sorgulama servisine şu anda ulaşılamıyor",
        });
      }
      if (!result.verified || !result.taxOffice) {
        return res.status(422).json({
          valid: true,
          verified: false,
          error: "Vergi numarası için vergi dairesi doğrulanamadı",
        });
      }

      return res.json({
        valid: true,
        verified: true,
        taxNumber,
        taxOffice: result.taxOffice,
        companyName: result.companyName,
        serviceConfigured: true,
        message: "Vergi bilgileri doğrulandı",
      });
    } catch (error) {
      console.error("B2B tax verification failed:", error);
      return res.status(502).json({
        error: "Vergi dairesi otomatik sorgulanamadı. Lütfen tekrar deneyin.",
      });
    }
  });

  app.post("/api/b2b/register", async (req, res) => {
    const companyName = typeof req.body?.companyName === "string" ? req.body.companyName.trim() : "";
    const firstName = typeof req.body?.firstName === "string" ? req.body.firstName.trim() : "";
    const lastName = typeof req.body?.lastName === "string" ? req.body.lastName.trim() : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const companyCategory = typeof req.body?.companyCategory === "string" ? req.body.companyCategory.trim() : "";
    const rawPhone = typeof req.body?.phone === "string" ? req.body.phone.trim() : "";
    const phoneDigits = rawPhone.replace(/\D/g, "").replace(/^90(?=5\d{9}$)/, "").replace(/^0(?=5\d{9}$)/, "");
    const phone = /^5\d{9}$/.test(phoneDigits) ? "+90" + phoneDigits : "";
    const whatsAppConsent=req.body?.whatsappMarketingOptIn===true;
    const whatsAppApprovalOptIn=req.body?.whatsappApprovalOptIn===true;
    const whatsAppSource=req.body?.whatsappSignupSource==="mobile"?"mobile_signup":"web_signup";
    const taxNumber = typeof req.body?.taxNumber === "string" ? req.body.taxNumber.replace(/\D/g, "").slice(0, 10) : "";

    if (companyName.length < 2) {
      return res.status(400).json({ error: "Firma ismi zorunludur" });
    }
    if (firstName.length < 2 || lastName.length < 2) {
      return res.status(400).json({ error: "İsim ve soy isim zorunludur" });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: "Geçerli bir e-posta adresi girin" });
    }
    if (!phone) return res.status(400).json({ error: "Geçerli cep telefonu numarası zorunludur" });
    if (!(B2B_COMPANY_CATEGORIES as readonly string[]).includes(companyCategory)) {
      return res.status(400).json({ error: "Geçerli bir firma kategorisi seçin" });
    }
    if (!isValidVknChecksum(taxNumber)) {
      return res.status(400).json({ error: "Vergi numarası geçersiz" });
    }

    const existing = (await storage.getUserByUsername(email)) || (await storage.getUserByEmail(email));
    const reapplication = existing?.role === "b2b_customer"
      && existing.applicationStatus === "rejected"
      && existing.isActive === 0 && existing.taxNumber === taxNumber
      ? existing : null;
    if (existing && !reapplication) {
      return res.status(409).json({ error: "Bu e-postaya ait bekleyen/onaylı başvuru var veya bilgiler önceki reddedilen başvuruyla eşleşmiyor." });
    }

    const allUsers = await storage.listUsers();
    if (allUsers.some((user) => user.taxNumber === taxNumber && user.id !== reapplication?.id)) {
      return res.status(409).json({ error: "Bu vergi numarası farklı bir hesaba kayıtlı. Destek ekibiyle iletişime geçin." });
    }

    let taxLookup: TaxLookupResult = {
      structurallyValid: true,
      verified: false,
      taxOffice: null,
      companyName: null,
      serviceConfigured: false,
    };

    try {
      taxLookup = await lookupTaxpayer(taxNumber);
    } catch (error) {
      // Vergi sorgu servisi başvuruyu engellemez; VKN kontrol basamağı
      // backend tarafında zaten doğrulanmıştır.
      console.error("Registration tax lookup failed:", error);
    }

    try {
      // Reuse a rejected, inactive record; never duplicate or auto-approve.
      if (reapplication) {
        const user = await storage.updateUser(reapplication.id, {
          username: email, email,
          password: hashPassword(randomBytes(32).toString("hex")),
          companyName: taxLookup.companyName || companyName,
          firstName, lastName, companyCategory, taxNumber, phone,
          taxOffice: taxLookup.taxOffice || null,
          taxVerified: taxLookup.verified && taxLookup.taxOffice ? 1 : 0,
          isActive: 0, applicationStatus: "pending", mustChangePassword: 0,
          approvedAt: null, credentialsSentAt: null,
        });
        if (!user) return res.status(404).json({ error: "Önceki başvuru bulunamadı." });
        // Preserve the original rejection in audit history, but mark it
        // resolved by a new application (no duplicate applicant accounts).
        try {
          await ensureB2BRejectionTable();
          await pool?.query(`UPDATE b2b_application_rejection_history SET reapplied_at=NOW()
            WHERE id=(SELECT id FROM b2b_application_rejection_history
              WHERE user_id=$1 AND reapplied_at IS NULL ORDER BY rejected_at DESC,id DESC LIMIT 1)`,[user.id]);
        } catch(error) { console.error("B2B reapplication rejection history update failed",error); }
        let marketingConsentSaved=false;
        try {
          await saveMarketingConsent(user.id,whatsAppConsent,whatsAppSource);
          marketingConsentSaved=true;
        } catch(error) { console.error("Marketing reapplication consent save failed",error); }
        await saveApprovalWhatsAppConsent(user.id,whatsAppApprovalOptIn,whatsAppSource)
          .catch(error=>console.error("Approval WhatsApp reapplication consent save",error));
        if(marketingConsentSaved&&whatsAppConsent) {
          await queueMarketingWelcome(user.id).catch(error=>console.error("Marketing welcome queue",error));
        }
        void sendBusinessPushToSuperAdmins(makeBusinessApplicationAlert({kind:"b2b_customer",id:user.id,companyName:user.companyName,reapplied:true}))
          .catch(error => console.error("Business B2B reapplication push", error));
        return res.status(201).json({
          id: user.id, username: user.username, status: "pending", reapplied: true,
          enrollmentToken: await createMobileSignupEnrollment(user.id).catch(error=>{console.error("Mobile signup push enrollment",error);return null;}),
          taxVerified: user.taxVerified === 1, taxOffice: user.taxOffice,
          message: "Yeniden başvurunuz alındı. Yönetici onayından sonra tek kullanımlık şifreniz e-posta ile gönderilecektir.",
        });
      }
      const user = await storage.createUser({
        username: email,
        password: hashPassword(randomBytes(32).toString("hex")),
        role: "b2b_customer",
        appAccess: "b2b",
        isActive: 0,
        companyName: taxLookup.companyName || companyName,
        firstName,
        lastName,
        email,
        phone,
        companyCategory,
        taxNumber,
        taxOffice: taxLookup.taxOffice || null,
        taxVerified: taxLookup.verified && taxLookup.taxOffice ? 1 : 0,
        applicationStatus: "pending",
        mustChangePassword: 0,
      });

      let marketingConsentSaved=false;
      try {
        await saveMarketingConsent(user.id,whatsAppConsent,whatsAppSource);
        marketingConsentSaved=true;
      } catch(error) { console.error("Marketing signup consent save failed",error); }
      await saveApprovalWhatsAppConsent(user.id,whatsAppApprovalOptIn,whatsAppSource)
        .catch(error=>console.error("Approval WhatsApp signup consent save",error));
      if(marketingConsentSaved&&whatsAppConsent) {
        await queueMarketingWelcome(user.id).catch(error=>console.error("Marketing welcome queue",error));
      }
      void sendBusinessPushToSuperAdmins(makeBusinessApplicationAlert({kind:"b2b_customer",id:user.id,companyName:user.companyName}))
        .catch(error => console.error("Business B2B application push", error));
      return res.status(201).json({
        id: user.id,
        username: user.username,
        status: "pending",
        enrollmentToken: await createMobileSignupEnrollment(user.id).catch(error=>{console.error("Mobile signup push enrollment",error);return null;}),
        taxVerified: user.taxVerified === 1,
        taxOffice: user.taxOffice,
        message: "Başvurunuz alındı. Yönetici onayından sonra tek kullanımlık şifreniz e-posta adresinize gönderilecektir.",
      });
    } catch (error) {
      console.error("B2B registration failed:", error);
      return res.status(500).json({ error: "Başvuru oluşturulamadı" });
    }
  });

  const businessReviewCompany = "Çalışkan Business - Apple İnceleme";
  const businessReviewEmail = (value: unknown) =>
    typeof value === "string" && value.trim().length <= 254 &&
    /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim().toLowerCase())
      ? value.trim().toLowerCase() : null;

  // A password is shown only in the one-time authenticated admin response.
  // The reviewer is intentionally NOT a real administrator or a B2B customer.
  app.get("/api/admin/apple-review-accounts", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      const users = await storage.listUsers();
      const b2b = users.find(u => u.role === "b2b_customer" && u.companyName === "Çalışkan B2B - Apple İnceleme");
      const business = users.find(u => u.role === "business_reviewer" && u.appAccess === "business" && u.companyName === businessReviewCompany);
      const safe = (u: typeof users[number] | undefined) => u
        ? { exists: true, email: u.email || u.username, active: u.isActive === 1 }
        : { exists: false, email: null, active: false };
      return res.json({ b2b: safe(b2b), business: safe(business) });
    } catch (error) {
      console.error("Apple review account status failed:", error);
      return res.status(503).json({ error: "İnceleme hesapları kontrol edilemedi." });
    }
  });

  app.post("/api/admin/business-review-account", requireAdmin, async (req, res) => {
    const email = businessReviewEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "Geçerli bir inceleme e-posta adresi girin." });
    try {
      const existing = (await storage.getUserByUsername(email)) || (await storage.getUserByEmail(email));
      if (existing) return res.status(409).json({ error: "Bu e-posta zaten kullanılıyor. Mevcut kullanıcı hesabı değiştirilmedi." });
      const password = randomBytes(24).toString("base64url");
      const reviewer = await storage.createUser({
        username: email, password: hashPassword(password),
        role: "business_reviewer", appAccess: "business", isActive: 1,
        companyName: businessReviewCompany, firstName: "Apple", lastName: "Review",
        email, companyCategory: "Diğer", taxNumber: null, taxOffice: null,
        taxVerified: 0, applicationStatus: "approved", mustChangePassword: 0,
        approvedAt: new Date(), credentialsSentAt: null,
      });
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(201).json({ id: reviewer.id, email, password,
        message: "Business inceleme hesabı oluşturuldu. Şifre yalnızca bir kez görüntülenir." });
    } catch (error) {
      console.error("Business reviewer account creation failed:", error);
      return res.status(500).json({ error: "Business inceleme hesabı oluşturulamadı." });
    }
  });

  app.post("/api/admin/business-review-account/reset-password", requireAdmin, async (req, res) => {
    const email = businessReviewEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "Geçerli bir hesap e-postası girin." });
    try {
      const user = (await storage.getUserByEmail(email)) || (await storage.getUserByUsername(email));
      if (!user || user.role !== "business_reviewer" || user.appAccess !== "business" ||
          user.companyName !== businessReviewCompany) {
        return res.status(404).json({ error: "Bu adreste Business inceleme hesabı bulunamadı." });
      }
      const password = randomBytes(24).toString("base64url");
      await storage.updateUser(user.id, {
        password: hashPassword(password), mustChangePassword: 0,
        isActive: 1, applicationStatus: "approved",
      });
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ email, password, message: "Business inceleme şifresi yenilendi." });
    } catch (error) {
      console.error("Business reviewer password reset failed:", error);
      return res.status(500).json({ error: "Business inceleme şifresi yenilenemedi." });
    }
  });

  // Dedicated identity provider for the Business mobile reviewer.
  // Deliberately does NOT create an admin web session.
  app.post("/api/business-review/login", loginRateLimit, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const email = businessReviewEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!email || !password || password.length > 1024)
      return res.status(401).json({ error: "E-posta veya şifre hatalı." });
    try {
      const user = (await storage.getUserByUsername(email)) || (await storage.getUserByEmail(email));
      if (!user || user.role !== "business_reviewer" || user.appAccess !== "business" ||
          user.companyName !== businessReviewCompany || user.isActive !== 1 ||
          user.mustChangePassword === 1 || !verifyPassword(password, user.password)) {
        return res.status(401).json({ error: "E-posta veya şifre hatalı." });
      }
      return res.json(authResponse(user));
    } catch (error) {
      console.error("Business reviewer sign-in failed:", error);
      return res.status(503).json({ error: "İnceleme girişi geçici olarak kullanılamıyor." });
    }
  });

  // A dedicated customer-only reviewer account, created by an authenticated
  // administrator. No tax number, payment card, or privileged account access.
  app.post("/api/admin/b2b-review-account", requireAdmin, async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (email.length > 254 || email.includes(" ") || email.split("@").length !== 2 || !email.split("@")[1].includes(".")) {
      return res.status(400).json({ error: "Geçerli bir inceleme e-posta adresi girin." });
    }
    try {
      const existing = (await storage.getUserByUsername(email)) || (await storage.getUserByEmail(email));
      if (existing) {
        return res.status(409).json({
          error: "Bu e-posta adresi zaten kayıtlı. Başka bir inceleme adresi seçin; mevcut hesabın şifresi değiştirilmedi.",
        });
      }

      const password = randomBytes(24).toString("base64url");
      const reviewer = await storage.createUser({
        username: email,
        password: hashPassword(password),
        role: "b2b_customer",
        appAccess: "b2b",
        isActive: 1,
        companyName: "Çalışkan B2B - Apple İnceleme",
        firstName: "Apple",
        lastName: "Review",
        email,
        companyCategory: "Diğer",
        taxNumber: null,
        taxOffice: null,
        taxVerified: 0,
        applicationStatus: "approved",
        mustChangePassword: 0,
        approvedAt: new Date(),
        credentialsSentAt: null,
      });
      res.setHeader("Cache-Control", "no-store");
      return res.status(201).json({
        id: reviewer.id,
        email,
        password,
        message: "Apple inceleme hesabı oluşturuldu. Şifre yalnızca bu yanıt içinde gösterilir.",
      });
    } catch (error) {
      console.error("Apple reviewer account creation failed:", error);
      return res.status(500).json({ error: "İnceleme hesabı oluşturulamadı." });
    }
  });

  // Rotate only the dedicated Apple reviewer account, never a regular customer.
  app.post("/api/admin/b2b-review-account/reset-password", requireAdmin, async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email || email.length > 254) return res.status(400).json({ error: "İnceleme hesabı e-postası gerekli" });
    try {
      const user = (await storage.getUserByEmail(email)) || (await storage.getUserByUsername(email));
      if (!user || user.role !== "b2b_customer" ||
          user.companyName !== "Çalışkan B2B - Apple İnceleme" && user.companyName !== googleReviewCompany) {
        return res.status(404).json({ error: "Bu adreste Apple inceleme hesabı bulunamadı." });
      }
      const password = randomBytes(24).toString("base64url");
      await storage.updateUser(user.id, {
        password: hashPassword(password), mustChangePassword: 0,
        isActive: 1, applicationStatus: "approved",
      });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ email, password, message: "İnceleme şifresi yenilendi; önceki şifre artık geçersiz." });
    } catch (error) {
      console.error("Apple reviewer password reset failed:", error);
      return res.status(500).json({ error: "İnceleme hesabı şifresi yenilenemedi." });
    }
  });

  // Separate Google Play inspection identity. Never mutate Apple credentials,
  // ordinary customers, or any admin account.
  const googleReviewCompany = "Çalışkan B2B - Google Play İnceleme";
  const validGoogleReviewEmail = (value: unknown) =>
    typeof value === "string" && value.trim().length <= 254 &&
    /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim().toLowerCase())
      ? value.trim().toLowerCase() : null;

  const requireSuperAdminForReview = async (req: any, res: any) => {
    const id = sessionUserId(req);
    const actor = id ? await storage.getUser(id) : null;
    if (actor?.role !== "super_admin") {
      res.status(403).json({ error: "Google Play inceleme hesabını yalnızca süper yönetici yönetebilir." });
      return false;
    }
    return true;
  };

  app.get("/api/admin/google-play-review-account", requireAdmin, async (req,res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (!await requireSuperAdminForReview(req,res)) return;
    try {
      const users = await storage.listUsers();
      const reviewer = users.find(user =>
        user.role === "b2b_customer" && user.appAccess === "b2b" &&
        user.companyName === googleReviewCompany);
      return res.json(reviewer
        ? { exists:true, email:reviewer.email || reviewer.username, active:reviewer.isActive === 1 }
        : { exists:false, email:null, active:false });
    } catch(error) {
      console.error("Google review account status failed",error);
      return res.status(503).json({error:"Google Play inceleme hesap durumu alınamadı."});
    }
  });

  app.post("/api/admin/google-play-review-account", requireAdmin, async (req,res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (!await requireSuperAdminForReview(req,res)) return;
    const email = validGoogleReviewEmail(req.body?.email);
    if (!email) return res.status(400).json({error:"Geçerli bir inceleme e-posta adresi girin."});
    try {
      const users = await storage.listUsers();
      if(users.some(user=>user.role==="b2b_customer" && user.companyName===googleReviewCompany)){
        return res.status(409).json({error:"Google Play inceleme hesabı zaten var. Şifreyi Yenile seçeneğini kullanın."});
      }
      const existing = (await storage.getUserByUsername(email)) || (await storage.getUserByEmail(email));
      if(existing) return res.status(409).json({error:"Bu e-posta başka bir hesapta kullanılıyor. Farklı adres girin."});
      const password = randomBytes(24).toString("base64url");
      const reviewer = await storage.createUser({
        username:email, email, password:hashPassword(password),
        role:"b2b_customer", appAccess:"b2b", isActive:1,
        companyName:googleReviewCompany, firstName:"Google",lastName:"Play Review",
        companyCategory:"Diğer",taxNumber:null,taxOffice:null,taxVerified:0,
        applicationStatus:"approved",mustChangePassword:0,approvedAt:new Date(),
        credentialsSentAt:null
      });
      return res.status(201).json({
        id:reviewer.id,email,password,
        message:"Google Play inceleme hesabı oluşturuldu. Şifre yalnızca bu yanıtta gösterilir."
      });
    } catch(error) {
      console.error("Google Play review account creation failed",error);
      return res.status(500).json({error:"Google Play inceleme hesabı oluşturulamadı."});
    }
  });

  app.post("/api/admin/google-play-review-account/reset-password", requireAdmin, async (req,res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if(!await requireSuperAdminForReview(req,res))return;
    const email=validGoogleReviewEmail(req.body?.email);
    if(!email)return res.status(400).json({error:"Geçerli bir e-posta adresi girin."});
    try {
      const account=(await storage.getUserByEmail(email)) || (await storage.getUserByUsername(email));
      if(!account || account.role!=="b2b_customer" || account.appAccess!=="b2b" ||
         account.companyName!==googleReviewCompany){
        return res.status(404).json({error:"Bu e-posta için Google Play inceleme hesabı bulunamadı."});
      }
      const password=randomBytes(24).toString("base64url");
      await storage.updateUser(account.id,{
        password:hashPassword(password),mustChangePassword:0,
        isActive:1,applicationStatus:"approved"
      });
      return res.json({email,password,message:"Google Play inceleme şifresi yenilendi. Önceki şifre geçersiz."});
    }catch(error){
      console.error("Google Play review password reset failed",error);
      return res.status(500).json({error:"İnceleme şifresi yenilenemedi."});
    }
  });

  registerB2BAdminCustomerCenter(app, requireAdmin, sessionUserId, dispatchB2BMail, () => b2bMailProvider() !== "none");
  registerB2BCustomerInsights(app, requireB2B, requireAdmin);

  app.get("/api/admin/b2b-applications", requireAdmin, async (_req, res) => {
    const allUsers = await storage.listUsers();
    const applications = allUsers
      .filter((user) => user.role === "b2b_customer" && Boolean(user.applicationStatus) && user.companyName !== "Çalışkan B2B - Apple İnceleme")
      .map(({ password, ...user }) => ({
        ...user,
        isActive: user.isActive === 1,
        taxVerified: user.taxVerified === 1,
        mustChangePassword: user.mustChangePassword === 1,
      }));

    return res.json(applications);
  });

  app.get("/api/admin/b2b-mail/status", requireAdmin, async (_req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const provider = b2bMailProvider();
    const missing: string[] = [];
    if (provider === "none") {
      missing.push("RESEND_API_KEY + B2B_MAIL_FROM veya geçerli Google Gmail OAuth bilgileri");
    }
    return res.json({
      provider, configured: provider !== "none",
      // OAuth Client IDs are public identifiers, but show only an abbreviated
      // prefix to help administrators diagnose a mismatched OAuth project.
      gmailClientIdPrefix: provider === "gmail_api"
        ? (process.env.GOOGLE_GMAIL_CLIENT_ID?.trim().slice(0, 24) || null)
        : null,
      sender: provider === "resend" ? process.env.B2B_MAIL_FROM?.trim()
        : provider.startsWith("gmail") ? process.env.GOOGLE_GMAIL_SENDER?.trim()
        : null,
      verification: latestB2BMailAttempt?.success === true ? "last_send_succeeded"
        : latestB2BMailAttempt?.success === false ? "last_send_failed" : "not_tested_since_restart",
      latestAttempt: latestB2BMailAttempt, missing,
      guidance: provider === "gmail_api"
        ? "Google bağlantısının geçerliliğini Test E-postası Gönder ile doğrulayın. invalid_grant hatasında Gmail OAuth yenileme anahtarını yeniden oluşturun veya Resend'i bağlayın."
        : provider === "resend"
          ? "RESEND_API_KEY ve doğrulanmış bir B2B_MAIL_FROM gönderen alan adı gerekir."
          : "HTTPS üzerinden Resend veya Gmail API tercih edin; Railway SMTP çıkışı engellenebilir.",
    });
  });

  // Admin-only OAuth diagnostic: exercises refresh token exchange without
  // sending mail, storing credentials, or returning access/refresh tokens.
  // Distinguishes revoked/expired refresh grants from invalid client secrets.
  const lastGmailOAuthCheck = new Map<number, number>();
  app.post("/api/admin/b2b-mail/check-gmail-oauth", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = sessionUserId(req);
    if (!id) return res.status(401).json({ error: "Yönetici oturumu gerekli." });
    if (b2bMailProvider() !== "gmail_api") {
      return res.status(409).json({ error: "Aktif e-posta sağlayıcısı Gmail API değil veya Gmail OAuth yapılandırması eksik." });
    }
    if (Date.now() - (lastGmailOAuthCheck.get(id) || 0) < 30_000) {
      return res.status(429).json({ error: "Yeniden kontrol için 30 saniye bekleyin." });
    }
    lastGmailOAuthCheck.set(id, Date.now());
    try {
      // Access token is deliberately discarded and never returned.
      await getGoogleMailAccessToken();
      return res.json({
        ok: true,
        message: "Google OAuth erişim anahtarı yenilendi. Şimdi test e-postası göndererek Gmail gönderimini doğrulayın.",
      });
    } catch (error) {
      const safeMessage = normalizeMailError(error);
      return res.status(503).json({
        ok: false,
        code: "GMAIL_OAUTH_REFRESH_FAILED",
        error: safeMessage,
      });
    }
  });

  // Sends only to the logged-in admin. Never accepts an arbitrary recipient,
  // and never emails customer passwords. Throttled to prevent mailbox abuse.
  const lastMailTest = new Map<number, number>();
  app.post("/api/admin/b2b-mail/test", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const id = sessionUserId(req);
    if (!id) return res.status(401).json({ error: "Yönetici oturumu gerekli." });
    // The super-admin login name is not necessarily a mailbox.
    // Let an authenticated administrator choose the test destination;
    // unlike customer onboarding this message never contains credentials.
    const recipient = typeof req.body?.recipient === "string"
      ? req.body.recipient.trim().toLowerCase() : "";
    if (!recipient || recipient.length > 254
        || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(recipient)) {
      return res.status(400).json({
        error: "Test için geçerli bir alıcı e-posta adresi girin.",
      });
    }
    if (Date.now() - (lastMailTest.get(id) || 0) < 60000)
      return res.status(429).json({ error: "Yeni bir e-posta testi için 60 saniye bekleyin." });
    lastMailTest.set(id, Date.now());
    try {
      await dispatchB2BMail({
        to: recipient,
        subject: "Çalışkan B2B - E-posta Servisi Testi",
        text: "Çalışkan B2B e-posta gönderim testi başarılı. Bu e-postada müşteri şifresi bulunmaz.",
        html: "<p>Çalışkan B2B e-posta gönderim testi başarılı.</p><p>Bu e-postada müşteri şifresi bulunmaz.</p>",
      });
      return res.json({ ok: true, message: "Test gönderimi e-posta sağlayıcısı tarafından kabul edildi. Gelen Kutusu ve Spam klasörünü kontrol edin." });
    } catch (error) {
      return res.status(503).json({
        error: normalizeMailError(error),
        code: "MAIL_DELIVERY_UNAVAILABLE",
      });
    }
  });

  app.post("/api/admin/b2b-applications/:id/approve", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const user = await storage.getUser(id);
    if (!user || user.role !== "b2b_customer") {
      return res.status(404).json({ error: "Başvuru bulunamadı" });
    }
    if (!canApproveB2BApplication(user.applicationStatus, user.isActive, user.taxVerified)) {
      return res.status(409).json({ error: user.applicationStatus === "rejected"
        ? "Reddedilen başvuru, vergi bilgileri tekrar doğrulanmadan onaylanamaz."
        : "Yalnızca bekleyen firma başvuruları onaylanabilir." });
    }
    if (!user.email) {
      return res.status(400).json({ error: "Başvuruda e-posta adresi bulunmuyor" });
    }

    const temporaryPassword = generateTemporaryPassword();
    // Email delivery must succeed before account activation; never expose a
    // customer password to the admin browser when mail is unavailable.
    try {
      await sendTemporaryPasswordEmail({
        to: user.email,
        firstName: user.firstName,
        companyName: user.companyName,
        temporaryPassword,
        reason: "approval",
      });
    } catch (error) {
      console.error("B2B approval email failed:", error);
      return res.status(502).json({
        error: `${user.applicationStatus === "rejected" ? "Başvuru reddedilmiş durumda kaldı." : "Başvuru beklemede bırakıldı."} ${normalizeMailError(error)}`,
        code: "MAIL_DELIVERY_UNAVAILABLE",
        settingsPath: "/ayarlar?tab=email",
      });
    }

    const updated = await storage.updateUser(id, {
      password: hashPassword(temporaryPassword),
      isActive: 1,
      applicationStatus: "approved",
      mustChangePassword: 1,
      approvedAt: new Date(),
      credentialsSentAt: new Date(),
    });
    if (!updated) {
      return res.status(500).json({ error: "E-posta gönderildi fakat hesap etkinleştirilemedi. Yönetici desteği gerekiyor." });
    }
    const whatsAppQueued=await queueApprovalWhatsApp(id).catch(error=>{
      console.error("B2B approval WhatsApp enqueue failed",error);
      return false;
    });
    void notifyB2BEvent(id, "membership_approved", {}, `membership_approved:${id}`)
      .catch(error => console.error("Membership approval notification", error));
    
    const { password, ...safeUser } = updated;
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      ...safeUser,
      isActive: true, taxVerified: safeUser.taxVerified === 1,
      mustChangePassword: true, emailSent: true, whatsAppQueued,
      message: "Başvuru onaylandı. Tek kullanımlık şifre e-postayla gönderildi. İlk girişte yeni şifre zorunludur.",
    });
  });

  // A rejection always includes a human-readable explanation. History and the
  // inactive account transition are committed atomically. Notification failure
  // never silently reinstates an applicant or discards the rejection reason.
  async function deliverB2BRejectionNotice(entry:{
    id:number;userId:number;email:string;firstName?:string|null;companyName?:string|null;reason:string;
  }){
    let emailSent=false;
    let emailError:string|null=null;
    let pushRecorded=false;
    try{
      if(!isValidRejectionRecipient(entry.email))
        throw Error("Alıcı e-posta adresi geçerli değil");
      await dispatchB2BMail({
        to:entry.email,
        ...rejectionEmail({firstName:entry.firstName,companyName:entry.companyName,reason:entry.reason}),
      });
      emailSent=true;
    }catch(error){
      emailError=normalizeMailError(error).slice(0,400);
      console.error("B2B rejection email not delivered",{rejectionId:entry.id,error:emailError});
    }
    await pool?.query(`UPDATE b2b_application_rejection_history
      SET email_attempts=email_attempts+1,email_sent_at=CASE WHEN $2 THEN NOW() ELSE email_sent_at END,
          email_error=CASE WHEN $2 THEN NULL ELSE $3 END
      WHERE id=$1`,[entry.id,emailSent,emailError]).catch(error=>console.error("B2B rejection mail delivery audit",error));

    try{
      const result=await notifyB2BEvent(entry.userId,"membership_rejected",
        {reason:entry.reason},`membership_rejected:${entry.id}`,
        {includeLoggedOut:true,targetPath:"/kayit-ol"});
      // A stored inbox notification counts as recorded even without a push token.
      pushRecorded=result.recorded===true;
      if(pushRecorded)await pool?.query(
        "UPDATE b2b_application_rejection_history SET push_recorded=TRUE WHERE id=$1",
        [entry.id]);
    }catch(error){console.error("B2B rejection push/inbox failed",{rejectionId:entry.id,error});}
    return {emailSent,emailError,pushRecorded};
  }

  app.post("/api/admin/b2b-applications/:id/reject",requireAdmin,async(req,res)=>{
    res.setHeader("Cache-Control","private,no-store");
    const id=Number(req.params.id);
    const reason=normalizeB2BRejectionReason(req.body?.reason);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:"Geçersiz firma numarası"});
    if(!reason)return res.status(400).json({error:"En az 10, en fazla 1000 karakterlik açıklayıcı bir red nedeni yazın."});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const actor=sessionUserId(req)||null;
    try{
      await ensureB2BRejectionTable();
      const transaction=await pool.connect();
      let entry:{id:number;userId:number;email:string;firstName?:string|null;companyName?:string|null;reason:string};
      try{
        await transaction.query("BEGIN");
        const found=await transaction.query(
          "SELECT id,role,is_active,application_status,email,first_name,company_name FROM users WHERE id=$1 FOR UPDATE",
          [id]);
        const user=found.rows[0];
        if(!user||user.role!=="b2b_customer"){
          await transaction.query("ROLLBACK");
          return res.status(404).json({error:"B2B firma başvurusu bulunamadı."});
        }
        if(user.application_status!=="pending"||Number(user.is_active)!==0){
          await transaction.query("ROLLBACK");
          return res.status(409).json({error:"Yalnızca bekleyen, henüz aktif olmayan başvurular reddedilebilir."});
        }
        await transaction.query(
          "UPDATE users SET is_active=0,application_status='rejected',must_change_password=0,password=$2 WHERE id=$1",
          [id,hashPassword(randomBytes(32).toString("hex"))]);
        const saved=await transaction.query(
          `INSERT INTO b2b_application_rejection_history(user_id,admin_id,reason)
           VALUES($1,$2,$3) RETURNING id`,[id,actor,reason]);
        entry={
          id:Number(saved.rows[0].id),userId:id,email:String(user.email||"").trim().toLowerCase(),
          firstName:user.first_name,companyName:user.company_name,reason,
        };
        await transaction.query("COMMIT");
      }catch(error){
        await transaction.query("ROLLBACK").catch(()=>undefined);
        throw error;
      }finally{transaction.release();}
      const delivered=await deliverB2BRejectionNotice(entry);
      return res.json({
        ok:true,applicationStatus:"rejected",reason,reapplicationUrl:B2B_REAPPLICATION_URL,
        ...delivered,
        message:delivered.emailSent
          ?"Başvuru reddedildi. Gerekçeli e-posta gönderildi ve kullanıcı bildirim kaydı oluşturulmaya çalışıldı."
          :"Başvuru gerekçesiyle reddedildi; e-posta gönderilemedi. Bildirimi yeniden gönder butonunu kullanabilirsiniz.",
      });
    }catch(error){
      console.error("B2B rejection failed",error);
      return res.status(500).json({error:"Başvuru reddedilemedi. Tekrar deneyin."});
    }
  });

  app.post("/api/admin/b2b-applications/:id/resend-rejection",requireAdmin,async(req,res)=>{
    res.setHeader("Cache-Control","private,no-store");
    const id=Number(req.params.id);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:"Geçersiz firma numarası"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    try{
      await ensureB2BRejectionTable();
      const result=await pool.query(`SELECT r.id,r.reason,u.id AS user_id,u.email,u.first_name,u.company_name
        FROM b2b_application_rejection_history r JOIN users u ON u.id=r.user_id
        WHERE u.id=$1 AND u.role='b2b_customer' AND u.application_status='rejected'
          AND r.reapplied_at IS NULL ORDER BY r.rejected_at DESC,r.id DESC LIMIT 1`,[id]);
      const item=result.rows[0];
      if(!item)return res.status(409).json({error:"Aktif bir red kaydı bulunamadı."});
      const delivery=await deliverB2BRejectionNotice({
        id:Number(item.id),userId:Number(item.user_id),email:String(item.email||"").trim().toLowerCase(),
        firstName:item.first_name,companyName:item.company_name,reason:String(item.reason),
      });
      return res.json({...delivery,message:delivery.emailSent
        ?"Red nedeni ve yeniden başvuru bağlantısı tekrar e-postayla gönderildi."
        :"E-posta gönderilemedi. E-posta servisini kontrol edin."});
    }catch(error){
      console.error("B2B rejection resend failed",error);
      return res.status(500).json({error:"Red bildirimi yeniden gönderilemedi."});
    }
  });

  // A verified administrator may change a customer's login e-mail and deliver
  // a one-time password to the NEW address in the same audited operation.
  // Never return the password or create a session for the admin.
  app.post("/api/admin/b2b-customers/:id/change-email",requireAdmin,async(req,res)=>{
    res.setHeader("Cache-Control","private,no-store");
    const id=Number(req.params.id);
    const actor=sessionUserId(req);
    const email=normalizedB2BCustomerEmail(req.body?.email);
    const confirmed=req.body?.confirmed===true;
    if(!Number.isSafeInteger(id)||id<1)
      return res.status(400).json({error:"Geçersiz B2B müşteri numarası."});
    if(!actor)return res.status(401).json({error:"Yönetici oturumu gerekiyor."});
    if(!confirmed)return res.status(400).json({error:"E-posta değişikliğini onaylamanız gerekiyor."});
    if(!email)
      return res.status(400).json({error:"Geçerli yeni bir e-posta adresi girin."});
    if(!pool)return res.status(503).json({error:"Veritabanına bağlanılamıyor."});
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const found=await client.query(
        "SELECT id,username,email,role,is_active,application_status,first_name,company_name "+
        "FROM users WHERE id=$1 FOR UPDATE",[id],
      );
      const old=found.rows[0];
      if(old?.role!=="b2b_customer"||old?.company_name==="Çalışkan B2B - Apple İnceleme"){
        await client.query("ROLLBACK");
        return res.status(404).json({error:"B2B müşteri hesabı bulunamadı."});
      }
      if(old.is_active!==1||old.application_status!=="approved"){
        await client.query("ROLLBACK");
        return res.status(409).json({error:"E-posta değişikliği yalnızca onaylanmış, aktif B2B müşterileri için yapılabilir."});
      }
      if(email===String(old.email||old.username||"").trim().toLowerCase()){
        await client.query("ROLLBACK");
        return res.status(409).json({error:"Bu adres zaten hesabın e-postası. Farklı bir e-posta girin."});
      }
      const duplicate=await client.query(
        "SELECT id FROM users WHERE id<>$1 AND (LOWER(username)=$2 OR LOWER(COALESCE(email,''))=$2) LIMIT 1",
        [id,email],
      );
      if(duplicate.rowCount){
        await client.query("ROLLBACK");
        return res.status(409).json({error:"Bu e-posta başka bir kullanıcı hesabında kayıtlı."});
      }
      await client.query(
        "CREATE TABLE IF NOT EXISTS b2b_customer_email_change_audit("+
        "id BIGSERIAL PRIMARY KEY,customer_id INTEGER NOT NULL REFERENCES users(id),"+
        "admin_id INTEGER NOT NULL REFERENCES users(id),old_email TEXT,new_email TEXT NOT NULL,"+
        "password_reset_required BOOLEAN NOT NULL DEFAULT TRUE,"+
        "created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())"
      );
      const temporaryPassword=generateTemporaryPassword();
      // Send while the row is locked. A delivery failure rolls back without
      // changing the customer's current e-mail or valid password.
      await sendTemporaryPasswordEmail({
        to:email,firstName:old.first_name,companyName:old.company_name,
        temporaryPassword,reason:"reset",
      });
      const changed=await client.query(
        "UPDATE users SET email=$2,username=$2,password=$3,must_change_password=1,"+
        "credentials_sent_at=NOW(),b2b_auth_version=b2b_auth_version+1 "+
        "WHERE id=$1 RETURNING id,email,must_change_password,b2b_auth_version",
        [id,email,hashPassword(temporaryPassword)],
      );
      await client.query(
        "INSERT INTO b2b_customer_email_change_audit "+
        "(customer_id,admin_id,old_email,new_email) VALUES($1,$2,$3,$4)",
        [id,actor,old.email||old.username||null,email],
      );
      await client.query("COMMIT");
      return res.json({ok:true,email:changed.rows[0].email,mustChangePassword:true,
        message:"E-posta değiştirildi. Yeni adrese geçici giriş şifresi gönderildi. Kullanıcı ilk girişte yeni şifresini belirleyecek."});
    }catch(error:any){
      await client.query("ROLLBACK").catch(()=>undefined);
      if(error?.code==="23505")
        return res.status(409).json({error:"Bu e-posta zaten başka bir hesapta kullanılıyor."});
      console.error("B2B admin email change failed", {customerId:id,error:normalizeMailError(error)});
      return res.status(502).json({error:"E-posta değiştirilemedi. "+normalizeMailError(error)});
    }finally{client.release();}
  });

  app.post("/api/admin/b2b-applications/:id/resend-password", requireAdmin, async (req, res) => {
    const id = Number(req.params.id);
    const user = await storage.getUser(id);
    if (!user || user.role !== "b2b_customer") {
      return res.status(404).json({ error: "Başvuru bulunamadı" });
    }
    if (user.applicationStatus !== "approved" || user.isActive !== 1 || !user.email || user.mustChangePassword !== 1) {
      return res.status(409).json({ error: "Tek kullanımlık şifre yalnızca henüz ilk şifresini belirlememiş hesaplara yeniden gönderilebilir. Diğer kullanıcılar Şifremi Unuttum akışını kullanmalıdır." });
    }

    const temporaryPassword = generateTemporaryPassword();

    try {
      await sendTemporaryPasswordEmail({
        to: user.email,
        firstName: user.firstName,
        companyName: user.companyName,
        temporaryPassword,
      });

      await storage.updateUser(id, {
        password: hashPassword(temporaryPassword),
        mustChangePassword: 1,
        credentialsSentAt: new Date(),
      });

      return res.json({ ok: true, message: "Yeni tek kullanımlık şifre e-posta ile gönderildi." });
    } catch (error) {
      console.error("B2B temporary password resend failed:", error);
      return res.status(502).json({
        error: normalizeMailError(error),
      });
    }
  });

  app.get("/api/admin/users", requireAdmin, async (_req, res) => {
    const allUsers = await storage.listUsers();
    res.json(allUsers.filter((user) => user.role !== "system").map(({ password, ...user }) => ({ ...user, isActive: user.isActive === 1 })));
  });

  app.post("/api/admin/users", requireAdmin, async (req, res) => {
    try {
      const payload = insertUserSchema.parse({
        username: req.body?.username,
        password: req.body?.password,
        role: req.body?.role || "staff",
        appAccess: req.body?.appAccess || "business",
        isActive: req.body?.isActive === false ? 0 : 1,
      });
      const user = await storage.createUser({ ...payload, password: hashPassword(payload.password) });
      const { password, ...safeUser } = user;
      res.status(201).json({ ...safeUser, isActive: safeUser.isActive === 1 });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Validation failed", details: error.errors });
      res.status(500).json({ error: "Kullanıcı oluşturulamadı" });
    }
  });

  app.patch("/api/admin/users/:id", requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const data = insertUserSchema.partial().parse({
        ...(req.body?.username !== undefined ? { username: req.body.username } : {}),
        ...(req.body?.password !== undefined ? { password: req.body.password } : {}),
        ...(req.body?.role !== undefined ? { role: req.body.role } : {}),
        ...(req.body?.appAccess !== undefined ? { appAccess: req.body.appAccess } : {}),
        ...(req.body?.isActive !== undefined ? { isActive: req.body.isActive ? 1 : 0 } : {}),
      });
      if (typeof data.password === "string") data.password = hashPassword(data.password);
      const user = await storage.updateUser(id, data);
      if (!user) return res.status(404).json({ error: "Kullanıcı bulunamadı" });
      const { password, ...safeUser } = user;
      res.json({ ...safeUser, isActive: safeUser.isActive === 1 });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Validation failed", details: error.errors });
      res.status(500).json({ error: "Kullanıcı güncellenemedi" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((error) => {
      if (error) {
        return res.status(500).json({ error: "Oturum kapatılamadı" });
      }
      res.clearCookie("connect.sid");
      res.status(204).send();
    });
  });

  app.post("/api/ai/chat", requireStaff, async (req, res) => {
    if (!openai) {
      return res.status(503).json({ error: "Yapay zeka servisi yapılandırılmamış" });
    }

    try {
      const { messages } = aiChatSchema.parse(req.body);
      const completion = await openai.chat.completions.create({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content: "Sen Çalışkan Group RMA Paneli için Türkçe konuşan bir operasyon asistanısın. İade, değişim, servis, müşteri ve ürün kayıtları hakkında kısa, net ve uygulanabilir yanıtlar ver. Bilmediğin verileri uydurma.",
          },
          ...messages,
        ],
      });

      const content = completion.choices[0]?.message?.content?.trim();
      if (!content) return res.status(502).json({ error: "Yapay zeka boş yanıt döndürdü" });
      return res.json({ message: content });
    } catch (error) {
      console.error("AI chat error:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Geçersiz mesaj formatı", details: error.errors });
      }
      return res.status(502).json({ error: "Yapay zeka servisine ulaşılamadı" });
    }
  });

  registerProductAIRoutes(app, requireAdmin);
  await registerAdminPlatformRoutes(app, requireAdmin);
  await registerBusinessWidgetLive(app, requireAdmin, sessionUserId).catch(error=>console.error('Widget live setup failed',error));
  registerB2BFulfillmentRoutes(app,requireAdmin,sessionUserId,dispatchB2BMail);
  await registerB2BTimedCampaignRoutes(app, requireAdmin);
  // Only active users explicitly assigned to a Dükkan store can sign in here.
  // This does not grant access to the general Çalışkan Admin panel.
  registerDukkanStaffPasswordRoutes(app,pool,sessionUserId,hashPassword);
  app.post("/api/dukkan/login", loginRateLimit, async (req, res) => {
    const username=String(req.body?.username||"").trim();
    const password=String(req.body?.password||"");
    if(!username||username.length>254||!password||password.length>1024)
      return res.status(400).json({error:"Kullanıcı adı ve şifre gerekli"});
    try {
      const person=(await storage.getUserByUsername(username))||(await storage.getUserByEmail(username));
      if(isDukkanSetupCode(password)){
        if(!pool||!person||person.isActive!==1||!(await validDukkanSetupCode(pool,person.id,password)))
          return res.status(401).json({error:"Geçici kod geçersiz veya süresi dolmuş."});
        res.setHeader("Cache-Control","no-store");
        return res.json({requiresPasswordSetup:true,username:person.username});
      }
      if(!person||person.isActive!==1||person.mustChangePassword===1||!verifyPassword(password,person.password))
        return res.status(401).json({error:"Giriş bilgileri geçersiz veya hesap etkin değil"});
      if(!pool)return res.status(503).json({error:"Mağaza veritabanına erişilemiyor"});
      const memberships=await pool.query(
        "SELECT s.id,s.name,m.role FROM dukkan_stores s JOIN dukkan_members m ON m.store_id=s.id WHERE m.user_id=$1 ORDER BY s.id",
        [person.id]
      );
      if(!memberships.rowCount)return res.status(403).json({error:"Bu hesaba Çalışkan Dükkan mağazası atanmamış. Yöneticiye başvurun."});
      await new Promise<void>((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
      (req.session as {userId?:number}).userId=person.id;
      await new Promise<void>((resolve,reject)=>req.session.save(error=>error?reject(error):resolve()));
      res.setHeader("Cache-Control","no-store");
      res.json({ok:true,token:issueMobileAuthToken(Number(person.id)),stores:memberships.rows,user:{id:person.id,username:person.username}});
    }catch(error){
      console.error("Dükkan login failed",error instanceof Error?error.message:"unknown");
      res.status(503).json({error:"Giriş hizmeti şu anda kullanılamıyor"});
    }
  });

  // Establish a normal browser session *inside* the native WebView, using the
  // already-authenticated native bearer token. No token is put in any URL.
  // Store membership is rechecked at the time the web workspace is opened.
  app.post("/api/dukkan/mobile-web-session", async (req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    if(!req.is("application/json"))
      return res.status(415).json({error:"Geçersiz oturum isteği"});
    const token=typeof req.body?.token==="string"?req.body.token:"";
    const storeId=Number(req.body?.storeId);
    const allowedTabs=new Set(["overview","sales","purchases","products","stock",
      "orders","instruments","banks","parties","suppliers","reports","settings"]);
    const tab=allowedTabs.has(req.body?.tab)?req.body.tab:"overview";
    if(token.length<20||token.length>1500||!Number.isSafeInteger(storeId)||storeId<=0)
      return res.status(400).json({error:"Geçersiz mağaza oturumu"});
    const uid=verifiedMobileTokenUserId(token);
    if(!uid)return res.status(401).json({error:"Mobil oturum süresi doldu; yeniden giriş yapın"});
    try{
      const person=await storage.getUser(uid);
      if(!person||person.isActive!==1||person.mustChangePassword===1)
        return res.status(403).json({error:"Kullanıcı etkin değil"});
      if(!pool)return res.status(503).json({error:"Mağaza veritabanına erişilemiyor"});
      const member=await pool.query(
        "SELECT 1 FROM dukkan_members WHERE store_id=$1 AND user_id=$2 LIMIT 1",[storeId,uid]);
      if(!member.rowCount)return res.status(403).json({error:"Bu mağazaya erişiminiz yok"});
      await new Promise<void>((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
      (req.session as {userId?:number}).userId=uid;
      await new Promise<void>((resolve,reject)=>req.session.save(error=>error?reject(error):resolve()));
      return res.redirect(303,"/dukkan?storeId="+storeId+"&tab="+encodeURIComponent(tab));
    }catch(error){
      console.error("Dükkan mobil web oturumu:",error instanceof Error?error.message:"unknown");
      return res.status(503).json({error:"Web çalışma alanı oturumu açılamadı"});
    }
  });

  // Granting global super_admin access is intentionally distinct from ordinary
  // store membership assignment. Only an ACTIVE existing global super_admin can
  // create another super_admin. Store managers and normal admins cannot call this.
  // Check the intended super-manager username before exposing the create action.
  // Only currently authenticated platform super_admin accounts may enumerate matches.
  app.get("/api/dukkan/admin/super-managers/username-status", requireMarketplaceSuperAdmin, async (req,res) => {
    res.setHeader("Cache-Control","no-store");
    const parsed=z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9._@-]+$/).safeParse(req.query.username);
    if(!parsed.success)return res.status(400).json({error:"Kullanıcı adı 4–64 karakter olmalı; harf, rakam, nokta, @, alt çizgi veya tire kullanılabilir."});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı kurulamadı"});
    try{
      const found=await pool.query(
        "SELECT 1 FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(COALESCE(email,''))=LOWER($1) LIMIT 1",
        [parsed.data]
      );
      return res.json({available:found.rowCount===0});
    }catch(error:any){
      console.error("Dükkan username availability failed",error?.code||"unknown");
      return res.status(500).json({error:"Kullanıcı adı şu anda doğrulanamadı"});
    }
  });

  app.post("/api/dukkan/admin/super-managers", requireMarketplaceSuperAdmin, async (req,res) => {
    const input=z.object({
      storeId:z.coerce.number().int().positive(),
      username:z.string().trim().min(4).max(64).regex(/^[a-zA-Z0-9._@-]+$/,"Kullanıcı adında geçersiz karakter"),
      password:z.string().min(12).max(128)
        .refine(value=>/[a-z]/.test(value)&&/[A-Z]/.test(value)&&/[0-9]/.test(value)&&/[^A-Za-z0-9]/.test(value),
          "Şifre en az bir büyük, küçük, rakam ve özel karakter içermeli")
    }).safeParse(req.body);
    if(!input.success)return res.status(400).json({error:"Kullanıcı adı veya güçlü şifre koşulları sağlanmadı (en az 12 karakter)."});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı kurulamadı"});
    const creator=sessionUserId(req);
    if(!creator)return res.status(401).json({error:"Oturum geçersiz"});
    const {storeId,username,password}=input.data;
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const store=await client.query("SELECT id FROM dukkan_stores WHERE id=$1 FOR UPDATE",[storeId]);
      if(!store.rowCount){
        await client.query("ROLLBACK");
        return res.status(404).json({error:"Mağaza bulunamadı"});
      }
      const existing=await client.query("SELECT id FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(COALESCE(email,''))=LOWER($1) LIMIT 1",[username]);
      if(existing.rowCount){
        await client.query("ROLLBACK");
        return res.status(409).json({error:"Kullanıcı adı veya e-posta kullanımda"});
      }
      const created=await client.query(
        "INSERT INTO users(username,password,role,app_access,is_active,must_change_password) VALUES($1,$2,'super_admin','business',1,0) RETURNING id,username,role",
        [username,hashPassword(password)]
      );
      const person=created.rows[0];
      await client.query("INSERT INTO dukkan_members(store_id,user_id,role) VALUES($1,$2,'owner')",[storeId,person.id]);
      await client.query(`CREATE TABLE IF NOT EXISTS dukkan_privilege_audit (
        id BIGSERIAL PRIMARY KEY,
        granted_by INTEGER NOT NULL REFERENCES users(id),
        granted_to INTEGER NOT NULL REFERENCES users(id),
        store_id BIGINT NOT NULL REFERENCES dukkan_stores(id),
        permission TEXT NOT NULL,
        granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await client.query("INSERT INTO dukkan_privilege_audit(granted_by,granted_to,store_id,permission) VALUES($1,$2,$3,'super_admin')",[creator,person.id,storeId]);
      await client.query("COMMIT");
      res.setHeader("Cache-Control","no-store");
      return res.status(201).json({id:person.id,username:person.username,role:person.role,storeId});
    }catch(error:any){
      await client.query("ROLLBACK").catch(()=>{});
      if(error?.code==="23505")return res.status(409).json({error:"Bu kullanıcı adı zaten kayıtlı"});
      console.error("Privileged Dükkan account creation failed",error?.code||"unknown");
      return res.status(500).json({error:"Süper yönetici oluşturulamadı"});
    }finally{client.release();}
  });

  registerDukkanRoutes(app, sessionUserId, {provider:b2bMailProvider,send:dispatchB2BMail});
  registerB2BNotificationCenter(app, requireAdmin, requireB2B);
  registerB2BAbandonedCartRoutes(app, requireAdmin, requireB2B);
  registerCartWhatsAppRoutes(app, requireAdmin);
  registerProductReportRoutes(app, requireAdmin);
  registerB2BStockAlertRoutes(app, requireB2B);
  registerB2BStockAlertAdmin(app, requireAdmin, requireMarketplaceSuperAdmin, sessionUserId);
  registerB2BFavoriteRoutes(app, requireB2B);
  registerB2BLocationAdmin(app, requireAdmin, requireB2B);
  registerB2BBankPaymentApproval(app, requireAdmin, sessionUserId);
  registerB2BShortageRoutes(app, requireB2B, sessionUserId, requireAdmin);
  registerB2BLedgerRoutes(app, requireB2B);
  registerB2BLedgerImportRoutes(app, requireB2B);
  registerB2BLedgerAdvancedRoutes(app, requireB2B);
  // Administrative supplier onboarding: creates a dedicated seller login and a
  // pending marketplace profile atomically. Company verification remains mandatory.
  app.post("/api/admin/marketplace/suppliers",requireMarketplaceSuperAdmin,async(req,res)=>{
    const details=z.object({
      verificationStatus:z.enum(["verified","unverified"]).default("unverified"),
      companyName:z.string().trim().min(2).max(180),
      firstName:z.string().trim().min(2).max(80),
      lastName:z.string().trim().min(2).max(80),
      email:z.string().trim().email().max(254).transform(v=>v.toLowerCase()),
      phone:z.string().trim().min(10).max(25),
      taxNumber:z.union([z.literal(""),z.string().trim().regex(/^[0-9]{10,11}$/)]).default(""),
      taxOffice:z.string().trim().max(140).default(""),
      companyType:z.enum(["","sahis","limited","anonim","kooperatif","diger"]).default(""),
      iban:z.string().trim().transform(normalizeOptionalSupplierIban)
        .refine(isOptionalSupplierIbanValid, "IBAN biçimi geçersiz.").default(""),
      description:z.string().trim().max(600).default("")
    }).strict().safeParse(req.body);
    if(!details.success){
      const fields=details.error.flatten().fieldErrors;
      const issues=Object.fromEntries(
        Object.keys(fields).map(field=>[field,[supplierOnboardingFieldError(field)]])
      );
      const firstField=Object.keys(issues)[0];
      return res.status(400).json({
        error:firstField ? supplierOnboardingFieldError(firstField) : "Firma ve yetkili bilgilerini kontrol edin.",
        issues,
      });
    }
    const actor=sessionUserId(req);
    if(!actor||!pool)return res.status(503).json({error:"Veritabanı bağlantısı kullanılamıyor"});
    try{await ensureMarketplaceSchema();}catch(error){
      console.error("Marketplace onboarding schema not ready",error);
      return res.status(503).json({error:"Pazaryeri veritabanı henüz hazır değil"});
    }
    const data=details.data;
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const duplicate=await client.query(
        "SELECT id FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(COALESCE(email,''))=LOWER($1) LIMIT 1",
        [data.email]
      );
      if(duplicate.rowCount){
        await client.query("ROLLBACK");
        return res.status(409).json({error:"Bu e-posta adresiyle daha önce hesap oluşturulmuş."});
      }
      if(data.taxNumber){
        const duplicateTax=await client.query(
          "SELECT id FROM mp_suppliers WHERE tax_number=$1 LIMIT 1",[data.taxNumber]
        );
        if(duplicateTax.rowCount){
          await client.query("ROLLBACK");
          return res.status(409).json({error:"Bu vergi numarasıyla kayıtlı bir tedarikçi zaten mevcut."});
        }
      }
      const verified=data.verificationStatus==="verified";
      const temporaryPassword=randomBytes(24).toString("base64url");
      const user=await client.query(`INSERT INTO users
        (username,password,role,app_access,is_active,company_name,first_name,last_name,
          email,company_category,application_status,must_change_password)
        VALUES($1,$2,'b2b_seller','seller',1,$3,$4,$5,$1,'Diğer','pending',0)
        RETURNING id`,
        [data.email,hashPassword(temporaryPassword),data.companyName,data.firstName,data.lastName]
      );
      const userId=Number(user.rows[0].id);
      const base=data.companyName.toLocaleLowerCase("tr-TR")
        .replace(/ı/g,"i").replace(/ğ/g,"g").replace(/ü/g,"u")
        .replace(/ş/g,"s").replace(/ö/g,"o").replace(/ç/g,"c")
        .normalize("NFKD").replace(/[\u0300-\u036f]/g,"")
        .replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,65)||"tedarikci";
      const slug=base+"-"+userId;
      const supplier=await client.query(`INSERT INTO mp_suppliers
        (owner_user_id,slug,company_name,tax_number,tax_office,contact_name,contact_phone,
          contact_email,company_type,iban,description,status,admin_created,admin_verified,admin_verified_at,reviewed_at,review_note)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE,$13,
          CASE WHEN $13 THEN NOW() ELSE NULL END,CASE WHEN $13 THEN NOW() ELSE NULL END,
          CASE WHEN $13 THEN 'Yönetici tarafından manuel doğrulandı' ELSE '' END)
        RETURNING id,status`,
        [userId,slug,data.companyName,data.taxNumber,data.taxOffice,
          data.firstName+" "+data.lastName,data.phone,data.email,data.companyType,data.iban,data.description,verified?"approved":"pending",verified]
      );
      await client.query(
        "INSERT INTO mp_audit_log(actor_user_id,action,entity_id,notes) VALUES($1,$2,$3,$4)",
        [actor,"supplier_created_by_admin",supplier.rows[0].id,verified?"Manuel tedarikçi kaydı; yönetici doğruladı":"Manuel tedarikçi kaydı; belge doğrulaması bekliyor"]
      );
      await client.query("COMMIT");
      res.setHeader("Cache-Control","private, no-store");
      return res.status(201).json({
        supplierId:Number(supplier.rows[0].id),userId,slug,status:verified?"approved":"pending",
        admin_verified:verified,
        email:data.email,temporaryPassword,
        message:verified
          ?"Tedarikçi yönetici tarafından doğrulandı. Mağaza aktif; yeni ürünler doğrudan satışa açılabilir."
          :"Tedarikçi hesabı doğrulanmamış oluşturuldu. Satış için belge ve yönetici onayı gerekli."
      });
    }catch(error){
      await client.query("ROLLBACK").catch(()=>undefined);
      if((error as {code?:string}).code==="23505")
        return res.status(409).json({error:"Bu e-posta veya firma bilgisiyle zaten kayıt mevcut."});
      console.error("Admin supplier onboarding failed",error);
      return res.status(500).json({error:"Tedarikçi hesabı oluşturulamadı. Lütfen yeniden deneyin."});
    }finally{client.release();}
  });

  // New sign-in password for one supplier. It is returned once and stored only as a hash.
  app.post("/api/admin/marketplace/suppliers/:id/reset-password",requireMarketplaceSuperAdmin,async(req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    const supplierId=Number(req.params.id),actor=sessionUserId(req);
    if(!Number.isSafeInteger(supplierId)||supplierId<1)return res.status(400).json({error:"Geçersiz tedarikçi"});
    if(!pool||!actor)return res.status(503).json({error:"Veritabanı bağlantısı kullanılamıyor"});
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      const password=generateSupplierPassword();
      // Role is part of the condition, so this can never change an administrator or customer login.
      const changed=await client.query(
        `UPDATE users u SET password=$1,must_change_password=0 FROM mp_suppliers s
         WHERE s.id=$2 AND u.id=s.owner_user_id AND u.role='b2b_seller'
         RETURNING u.username,u.email`,[hashPassword(password),supplierId]);
      if(!changed.rows[0]){
        await client.query("ROLLBACK");
        return res.status(404).json({error:"Bu tedarikçiye ait giriş hesabı bulunamadı."});
      }
      await client.query("INSERT INTO mp_audit_log(actor_user_id,action,entity_id,notes) VALUES($1,$2,$3,$4)",
        [actor,"supplier_password_reset",supplierId,"Yönetici tedarikçi şifresini yeniledi"]);
      await client.query("COMMIT");
      return res.json({email:changed.rows[0].email||changed.rows[0].username,password});
    }catch(error){
      await client.query("ROLLBACK").catch(()=>undefined);
      console.error("Supplier password reset failed:",error instanceof Error?error.message:"unknown");
      return res.status(500).json({error:"Şifre yenilenemedi. Tekrar deneyin."});
    }finally{client.release();}
  });

  registerBusinessAiProductRoutes(app, sessionUserId);
  registerMarketplaceRoutes(app, requireMarketplaceSuperAdmin, requireB2B, sessionUserId, requireSeller, requireMarketplaceParticipant);
  void ensureMarketplaceSchema().catch(error => console.error("Marketplace schema migration failed:",error));
  registerMarketplaceMediaRoutes(app, requireSeller, sessionUserId);
  registerMarketplaceVideoUploadRoutes(app, requireSeller);
  registerMarketplaceCartRoutes(app, requireB2B, requireSeller);

  // Only recorded, confirmed collections are shown here. These are gross
  // receivables awaiting manual supplier reconciliation; NOT completed payouts.
  app.get("/api/admin/marketplace/supplier-payment-ledger", requireAdmin, async (_req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    try {
      await ensureSupplierSalesLedger();
      const report = await pool.query(`
        SELECT l.order_id, l.order_number, l.supplier_id, s.company_name,
               l.gross_amount, l.currency, l.payment_method,
               l.settlement_status, l.recorded_at, o.payment_status
        FROM b2b_supplier_sales_ledger l
        JOIN mp_suppliers s ON s.id=l.supplier_id
        JOIN b2b_orders o ON o.id=l.order_id
        WHERE o.payment_status IN ('SUCCESS','bank_confirmed')
        ORDER BY l.recorded_at DESC
        LIMIT 250`
      );
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ rows: report.rows, note: "Brüt tahsilat kayıtlarıdır; tedarikçiye ödeme veya mutabakat tamamlandı anlamına gelmez." });
    } catch (error) {
      console.error("Supplier payment ledger:", error);
      return res.status(500).json({ error: "Tedarikçi ödeme kayıtları alınamadı" });
    }
  });

  app.get("/api/marketplace/seller/payment-ledger", requireSeller, async (_req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    try {
      await ensureSupplierSalesLedger();
      const user = (res.locals as any).b2bUser;
      const report = await pool.query(`
        SELECT l.order_number, l.gross_amount, l.currency, l.payment_method,
               l.settlement_status, l.recorded_at
        FROM b2b_supplier_sales_ledger l
        JOIN mp_suppliers s ON s.id=l.supplier_id AND s.owner_user_id=$1
        JOIN b2b_orders o ON o.id=l.order_id
        WHERE o.payment_status IN ('SUCCESS','bank_confirmed')
        ORDER BY l.recorded_at DESC
        LIMIT 200`, [user.id]
      );
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ rows: report.rows, note: "Brüt satış kayıtlarıdır; tedarikçiye ödeme veya mutabakat tamamlandı anlamına gelmez." });
    } catch (error) {
      console.error("Seller payment ledger:", error);
      return res.status(500).json({ error: "Satış tahsilat kayıtları alınamadı" });
    }
  });

  registerB2BInvoiceDocumentRoutes(app, requireAdmin, requireB2B);
  startB2BInvoiceSync();
  startB2BInvoiceMails({ provider: b2bMailProvider, send: dispatchB2BMail });
  registerEdmRoutes(app, requireAdmin);
  registerOfficialDraftRoutes(app, requireAdmin, pool);
  void ensureB2BNotificationTables().catch(error => console.error("B2B notifications init failed:", error));

  // Load encoded product images only when an image is actually displayed.
  // The mobile catalog requests lightweight URLs instead of megabytes of base64.
  app.get("/api/b2b/product-image/:id", async (req, res) => {
    if (!pool) return res.status(404).end();
    const imageIndex = req.query.index == null ? -1 : Number(req.query.index);
    if (!Number.isInteger(imageIndex) || imageIndex < -1 || imageIndex > 25) {
      return res.status(400).end();
    }
    try {
      await ensurePrivateProductSchema();
      const viewerId = await canViewB2BPrices(req) ? sessionUserId(req) ?? null : null;
      const result = imageIndex < 0
        ? await pool.query(
            `SELECT image_data AS asset FROM b2b_products
             WHERE id::text = $1 AND is_active IS DISTINCT FROM FALSE
               AND (assigned_customer_id IS NULL OR assigned_customer_id=$2) LIMIT 1`,
            [String(req.params.id),viewerId],
          )
        : await pool.query(
            `SELECT images ->> $2::int AS asset FROM b2b_products
             WHERE id::text = $1 AND is_active IS DISTINCT FROM FALSE
               AND (assigned_customer_id IS NULL OR assigned_customer_id=$3) LIMIT 1`,
            [String(req.params.id), imageIndex,viewerId],
          );
      const asset = result.rows[0]?.asset;
      if (typeof asset !== "string") return res.status(404).end();

      const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-zA-Z0-9+/=]+)$/s.exec(asset);
      if (!match) return res.status(404).end();

      res.setHeader("Content-Type", match[1]);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Vary", "Cookie, Authorization, X-Owner-User-Id");
      return res.send(Buffer.from(match[2], "base64"));
    } catch (error) {
      console.error("B2B product image load failed:", error);
      return res.status(500).end();
    }
  });

  let mobileCatalogTagSchema: Promise<void> | null = null;
  app.get("/api/b2b/products", async (req, res) => {
    // Catalog pricing depends on the requester; never reuse a stale/guest ETag.
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Vary", "Authorization, X-Owner-User-Id");
    if (!pool) return res.json([]);

    try {
      // Older installations may not yet have the tag column. Apply once per
      // process instead of materializing entire base64 product rows as JSON.
      if (!mobileCatalogTagSchema) {
        mobileCatalogTagSchema = pool.query(
          "ALTER TABLE b2b_products ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]",
        ).then(() => {}).catch(error => { mobileCatalogTagSchema = null; throw error; });
      }
      await mobileCatalogTagSchema;
      await ensurePrivateProductSchema();
      const priceVisible = await canViewB2BPrices(req);
      const viewerId=priceVisible ? sessionUserId(req)??null : null;
      const compact = req.query.mobile === "1" || req.query.compact === "1";
      // Web catalog grids need only a thumbnail; keep the full gallery in the
      // single-product endpoint. Avoid sending megabytes of base64 to browsers.
      // Keep the default legacy response unchanged for existing consumers.
      const imagesSql = compact
        ? `
          CASE
            WHEN p.assigned_customer_id IS NOT NULL THEN image_data
            WHEN image_data LIKE 'data:image/%' THEN
              '/api/b2b/product-image/' || p.id::text || '?v=' ||
              EXTRACT(EPOCH FROM p.updated_at)::bigint::text
            ELSE image_data
          END AS image_data,
          CASE
            WHEN jsonb_typeof(images) = 'array' AND jsonb_array_length(images) > 0 THEN
              jsonb_build_array(
                CASE
                  WHEN p.assigned_customer_id IS NOT NULL THEN images ->> 0
                  WHEN LEFT(images ->> 0, 11) = 'data:image/' THEN
                    '/api/b2b/product-image/' || p.id::text || '?index=0&v=' ||
                    EXTRACT(EPOCH FROM p.updated_at)::bigint::text
                  ELSE images ->> 0
                END
              )
            ELSE '[]'::jsonb
          END AS images
        `
        : `image_data, images`;

      const result = await pool.query(`
        SELECT
          p.id,
          p.sku,
          p.name,
          p.category,
          ${B2B_EFFECTIVE_PRICE_SQL} AS price,
          ${B2B_ORIGINAL_PRICE_SQL} AS original_price,
          timed.id::text AS timed_campaign_id,
          timed.title AS timed_campaign_title,
          timed.ends_at AS timed_campaign_end_at,
          p.stock,
          p.allow_backorder,
          p.min_order_qty,
          p.units_per_box,
          ${imagesSql},
          p.barcode,
          p.collection_name,
          p.tags,
          p.manual_category_assignments,
          p.created_at
        FROM b2b_products p
        ${B2B_TIMED_CAMPAIGN_JOIN}
        WHERE p.is_active IS DISTINCT FROM FALSE
          AND (p.assigned_customer_id IS NULL OR p.assigned_customer_id=$1)
        ORDER BY p.created_at DESC
      `,[viewerId]);
      const arrivals=await recentSaleArrivals(pool,result.rows.map(row=>row.id));
      return res.json(
        result.rows.map((row) => ({
          ...row,
          new_arrival_at:arrivals.get(String(row.id))??null,
          price: priceVisible ? row.price : null,
          original_price: priceVisible ? row.original_price : null,
        })),
      );
    } catch (error: any) {
      if (error?.code === "42P01") {
        return res.json([]);
      }
      console.error("Error fetching B2B products:", error);
      return res.status(500).json({ error: "B2B ürünleri alınamadı" });
    }
  });

  // Resolve an actual product barcode across both company and approved supplier catalogs.
  // Do not return a price or an unapproved marketplace item in this public lookup.
  app.get("/api/b2b/products/by-barcode/:code", async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Ürün veritabanına ulaşılamadı" });
    const code = String(req.params.code || "").trim();
    if (!/^[A-Za-z0-9-]{4,60}$/.test(code)) {
      return res.status(400).json({ error: "Geçersiz barkod" });
    }
    const values = expandScanLookupValues(code).filter(value => /^[A-Za-z0-9-]{4,60}$/.test(value));
    if (!values.length) return res.status(400).json({ error: "Geçersiz barkod" });
    const digits = values.filter(value => /^\d+$/.test(value));
    try {
      await ensurePrivateProductSchema();
      const viewerId=await canViewB2BPrices(req) ? sessionUserId(req)??null : null;
      // Company products have priority when an old supplier barcode is duplicated.
      const own = await pool.query(
        `SELECT id::text AS id, name, barcode
         FROM b2b_products
         WHERE is_active IS DISTINCT FROM FALSE
           AND (assigned_customer_id IS NULL OR assigned_customer_id=$3)
           AND (TRIM(COALESCE(barcode,'')) = ANY($1::text[])
             OR (cardinality($2::text[]) > 0
                 AND regexp_replace(COALESCE(barcode,''), '[^0-9]', '', 'g') = ANY($2::text[])))
         ORDER BY created_at DESC LIMIT 1`,
        [values,digits,viewerId],
      );
      if (own.rows[0]) {
        res.setHeader("Cache-Control", "no-store");
        return res.json({ ...own.rows[0], marketplace: false });
      }

      await ensureMarketplaceSchema();
      const supplier = await pool.query(
        `SELECT ('mp-' || p.id::text) AS id,
           v.content->>'name' AS name,
           v.content->>'barcode' AS barcode,
           s.slug AS seller_slug
         FROM mp_products p
         JOIN mp_suppliers s ON s.id=p.supplier_id AND s.status='approved'
         JOIN mp_product_versions v
           ON v.product_id=p.id AND v.is_live=TRUE AND v.status='approved'
         WHERE p.is_enabled=TRUE
           AND (TRIM(COALESCE(v.content->>'barcode','')) = ANY($1::text[])
             OR (cardinality($2::text[]) > 0
                 AND regexp_replace(COALESCE(v.content->>'barcode',''), '[^0-9]', '', 'g') = ANY($2::text[])))
         ORDER BY p.id DESC LIMIT 1`,
        [values,digits],
      );
      if (!supplier.rows[0]) return res.status(404).json({error:"Bu barkodla eşleşen satıştaki ürün bulunamadı."});
      res.setHeader("Cache-Control", "no-store");
      return res.json({ ...supplier.rows[0], marketplace:true });
    } catch(error) {
      console.error("Unified B2B barcode lookup failed:",error);
      return res.status(500).json({error:"Barkod sorgulaması tamamlanamadı."});
    }
  });

  app.get("/api/b2b/products/:id", async (req, res) => {
    if (!pool) return res.status(404).json({ error: "Ürün bulunamadı" });

    try {
      await ensurePrivateProductSchema();
      const priceVisible = await canViewB2BPrices(req);
      const viewerId=priceVisible ? sessionUserId(req)??null : null;
      const result = await pool.query(`
        SELECT
          p.id,
          p.sku,
          p.name,
          p.brand,
          p.category,
          p.description,
          ${B2B_EFFECTIVE_PRICE_SQL} AS price,
          ${B2B_ORIGINAL_PRICE_SQL} AS original_price,
          timed.id::text AS timed_campaign_id,
          timed.title AS timed_campaign_title,
          timed.ends_at AS timed_campaign_end_at,
          p.stock,
          p.allow_backorder,
          p.min_order_qty,
          p.units_per_box,
          p.image_data,
          p.images,
          p.barcode,
          p.collection_name,
          p.manual_category_assignments,
          p.features,
          p.variants,
          p.created_at
        FROM b2b_products p
        ${B2B_TIMED_CAMPAIGN_JOIN}
        WHERE p.id::text = $1
          AND p.is_active IS DISTINCT FROM FALSE
          AND (p.assigned_customer_id IS NULL OR p.assigned_customer_id=$2)
        LIMIT 1
      `, [String(req.params.id),viewerId]);

      if (!result.rows[0]) {
        return res.status(404).json({ error: "Ürün bulunamadı" });
      }

      const arrivals=await recentSaleArrivals(pool,[result.rows[0].id]);
      return res.json({
        ...result.rows[0],
        new_arrival_at:arrivals.get(String(result.rows[0].id))??null,
        price: priceVisible ? result.rows[0].price : null,
        original_price: priceVisible ? result.rows[0].original_price : null,
      });
    } catch (error: any) {
      if (error?.code === "42P01") {
        return res.status(404).json({ error: "Ürün bulunamadı" });
      }
      console.error("Error fetching B2B product:", error);
      return res.status(500).json({ error: "B2B ürünü alınamadı" });
    }
  });

  app.post("/api/uploads", requireStaff, async (req, res) => {
    try {
      const dataUrl = req.body?.dataUrl;
      if (typeof dataUrl !== "string") {
        return res.status(400).json({ error: "Görsel verisi bulunamadı" });
      }

      const url = await saveImageDataUrl(dataUrl);
      res.status(201).json({ url });
    } catch (error) {
      console.error("Error uploading image:", error);
      const message = error instanceof Error ? error.message : "Görsel yüklenemedi";
      res.status(error instanceof Error && message.includes("Geçersiz") ? 400 : 500).json({ error: message });
    }
  });


  app.get("/api/b2b/account/whatsapp-approval", requireB2B, async (_req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{return res.json(await readApprovalWhatsAppPreference(res.locals.b2bUser.id));}
    catch(e){console.error("Approval preference read",e);return res.status(503).json({error:"WhatsApp onay izni alınamadı."});}
  });
  app.patch("/api/b2b/account/whatsapp-approval", requireB2B, async (req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    if(!req.is("application/json")||typeof req.body?.optedIn!=="boolean")return res.status(400).json({error:"Geçerli bildirim tercihi gerekli."});
    try{
      const result=await updateApprovalWhatsAppPreference(res.locals.b2bUser.id,req.body.optedIn,req.body.source==="mobile_settings"?"mobile_settings":"web_settings");
      if(!result)return res.status(403).json({error:"Aktif ve onaylı B2B hesabı gerekiyor."});
      if("invalidPhone" in result)return res.status(409).json({error:"İzin vermek için geçerli kayıtlı cep telefonu gerekli. Destek hattına başvurun."});
      return res.json(result);
    }catch(e){console.error("Approval preference update",e);return res.status(503).json({error:"WhatsApp onay izni kaydedilemedi."});}
  });

  app.get("/api/b2b/account/whatsapp-marketing", requireB2B, async (_req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{return res.json(await readMarketingPreference(res.locals.b2bUser.id));}
    catch(e){console.error("Marketing preference read",e);return res.status(503).json({error:"WhatsApp bildirim tercihi alınamadı."});}
  });
  app.patch("/api/b2b/account/whatsapp-marketing", requireB2B, async (req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    if(!req.is("application/json")||typeof req.body?.optedIn!=="boolean")return res.status(400).json({error:"Geçerli bildirim tercihi gerekli."});
    try{
      const source=req.body?.source==="mobile_settings"?"mobile_settings":"web_settings";
      const result=await updateMarketingPreference(res.locals.b2bUser.id,req.body.optedIn,source);
      if(!result)return res.status(403).json({error:"Aktif ve onaylı B2B hesabı gerekiyor."});
      if("invalidPhone" in result)return res.status(409).json({error:"İzin vermek için geçerli kayıtlı cep telefonu gerekli. Destek hattına başvurun."});
      return res.json(result);
    }catch(e){console.error("Marketing preference update",e);return res.status(503).json({error:"WhatsApp bildirim tercihi kaydedilemedi."});}
  });

  app.get("/api/b2b/account", requireB2B, async (_req, res) => {
    const user = (res.locals as any).b2bUser;
    return res.json({
      id: user.id,
      email: user.email || user.username,
      companyName: user.companyName,
      firstName: user.firstName,
      lastName: user.lastName,
      companyCategory: user.companyCategory,
      taxNumber: user.taxNumber,
      taxOffice: user.taxOffice,
      taxVerified: user.taxVerified === 1,
    });
  });

  app.patch("/api/b2b/account", requireB2B, async (req, res) => {
    const user = (res.locals as any).b2bUser;
    const clean = (value: unknown, max = 180) =>
      typeof value === "string" ? value.trim().slice(0, max) : "";

    const updated = await storage.updateUser(user.id, {
      companyName: clean(req.body?.companyName, 240) || user.companyName,
      firstName: clean(req.body?.firstName, 120) || user.firstName,
      lastName: clean(req.body?.lastName, 120) || user.lastName,
      companyCategory: clean(req.body?.companyCategory, 180) || user.companyCategory,
    });

    if (!updated) return res.status(404).json({ error: "Hesap bulunamadı" });

    return res.json({
      id: updated.id,
      email: updated.email || updated.username,
      companyName: updated.companyName,
      firstName: updated.firstName,
      lastName: updated.lastName,
      companyCategory: updated.companyCategory,
      taxNumber: updated.taxNumber,
      taxOffice: updated.taxOffice,
      taxVerified: updated.taxVerified === 1,
    });
  });

  app.get("/api/b2b/addresses", requireB2B, async (_req, res) => {
    if (!pool) return res.json([]);
    const user = (res.locals as any).b2bUser;
    const result = await pool.query(
      `SELECT id, title, recipient, phone, city, district, address_line, postal_code, is_default, created_at
       FROM b2b_addresses
       WHERE user_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [user.id],
    );
    return res.json(result.rows);
  });

  app.post("/api/b2b/addresses", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const value = (input: unknown, max: number) =>
      typeof input === "string" ? input.trim().slice(0, max) : "";

    const title = value(req.body?.title, 100);
    const recipient = value(req.body?.recipient, 160);
    const phone = value(req.body?.phone, 40);
    const city = value(req.body?.city, 100);
    const district = value(req.body?.district, 100);
    const addressLine = value(req.body?.addressLine, 700);
    const postalCode = value(req.body?.postalCode, 20);

    if (!title || !addressLine) {
      return res.status(400).json({ error: "Adres başlığı ve açık adres zorunludur" });
    }

    const existing = await pool.query(
      "SELECT COUNT(*)::int AS count FROM b2b_addresses WHERE user_id = $1",
      [user.id],
    );
    const makeDefault = Number(existing.rows[0]?.count || 0) === 0;

    const result = await pool.query(
      `INSERT INTO b2b_addresses
        (user_id, title, recipient, phone, city, district, address_line, postal_code, is_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [user.id, title, recipient || null, phone || null, city || null, district || null, addressLine, postalCode || null, makeDefault],
    );
    return res.status(201).json(result.rows[0]);
  });

  app.patch("/api/b2b/addresses/:id", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Geçersiz adres" });

    const value = (input: unknown, max: number) =>
      typeof input === "string" ? input.trim().slice(0, max) : "";

    const title = value(req.body?.title, 100);
    const recipient = value(req.body?.recipient, 160);
    const phone = value(req.body?.phone, 40);
    const city = value(req.body?.city, 100);
    const district = value(req.body?.district, 100);
    const addressLine = value(req.body?.addressLine, 700);
    const postalCode = value(req.body?.postalCode, 20);

    if (!title || !addressLine) {
      return res.status(400).json({ error: "Adres başlığı ve açık adres zorunludur" });
    }

    const result = await pool.query(
      `UPDATE b2b_addresses
       SET title = $3,
           recipient = $4,
           phone = $5,
           city = $6,
           district = $7,
           address_line = $8,
           postal_code = $9
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [
        id,
        user.id,
        title,
        recipient || null,
        phone || null,
        city || null,
        district || null,
        addressLine,
        postalCode || null,
      ],
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Adres bulunamadı" });
    }

    return res.json(result.rows[0]);
  });

  app.delete("/api/b2b/addresses/:id", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Geçersiz adres" });

    const result = await pool.query(
      "DELETE FROM b2b_addresses WHERE id = $1 AND user_id = $2 RETURNING id, is_default",
      [id, user.id],
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Adres bulunamadı" });

    if (result.rows[0].is_default) {
      await pool.query(
        `UPDATE b2b_addresses SET is_default = TRUE
         WHERE id = (
           SELECT id FROM b2b_addresses WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1
         )`,
        [user.id],
      );
    }

    return res.json({ ok: true });
  });

  app.get("/api/b2b/checkout/preview", requireB2B, async (req, res) => {
    try {
      const quantity = cleanOrderQuantity(req.query.qty);
      const product = await checkoutProduct(req.query.productId, quantity, true, Number((res.locals as any).b2bUser.id));
      const totalUnits = quantity * product.unitsPerBox;
      const total = Number((product.price * totalUnits).toFixed(2));

      return res.json({
        product,
        quantity,
        totalUnits,
        total,
        currency: "TRY",
        supplierPaymentEnabled: !product.supplierId || process.env.B2B_SUPPLIER_CHECKOUT_ENABLED === "true",
        supplierPaymentNotice: product.supplierId && process.env.B2B_SUPPLIER_CHECKOUT_ENABLED !== "true" ? "Onaylı tedarikçi tahsilatı yönetici tarafından henüz etkinleştirilmedi." : null,
        iyzicoConfigured: await isIyzicoConfigured(),
      });
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Ödeme özeti hazırlanamadı",
      });
    }
  });

  app.post("/api/b2b/checkout/preview", requireB2B, async (req, res) => {
    try {
      const cart = await checkoutItems(req.body?.items, true, Number((res.locals as any).b2bUser.id));
      return res.json({
        items: cart.items.map((entry) => ({
          product: entry.product,
          quantity: entry.quantity,
          totalUnits: entry.totalUnits,
          total: entry.total,
        })),
        total: cart.total,
        itemCount: cart.itemCount,
        boxCount: cart.boxCount,
        currency: "TRY",
        supplierPaymentEnabled: !cart.items.some(entry => Boolean(entry.product.supplierId)) || process.env.B2B_SUPPLIER_CHECKOUT_ENABLED === "true",
        supplierPaymentNotice: cart.items.some(entry => Boolean(entry.product.supplierId)) && process.env.B2B_SUPPLIER_CHECKOUT_ENABLED !== "true" ? "Onaylı tedarikçi tahsilatı yönetici tarafından henüz etkinleştirilmedi." : null,
        iyzicoConfigured: await isIyzicoConfigured(),
      });
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Ödeme özeti hazırlanamadı",
      });
    }
  });

  app.post("/api/b2b/payments/iyzico/installments", requireB2B, async (req, res) => {
    if (!(await isIyzicoConfigured())) {
      return res.status(503).json({ error: "iyzico canlı bağlantısı henüz etkin değil" });
    }

    const binNumber = String(req.body?.binNumber || "")
      .replace(/\D/g, "")
      .slice(0, 8);
    if (!/^\d{8}$/.test(binNumber)) {
      return res.status(400).json({ error: "Kartın ilk 8 hanesini girin" });
    }

    try {
      const rawItems = Array.isArray(req.body?.items)
        ? req.body.items
        : [{ productId: req.body?.productId, quantity: req.body?.quantity }];
      // Calculating installment options is informational; it must not charge
      // or bypass the supplier-payment authorization enforced at submission.
      const checkout = await checkoutItems(rawItems, true, Number((res.locals as any).b2bUser.id));
      const result = await retrieveIyzicoInstallments(checkout.total, binNumber);
      const detail = Array.isArray(result.installmentDetails)
        ? result.installmentDetails[0]
        : undefined;

      if (!detail || !Array.isArray(detail.installmentPrices)) {
        return res.status(404).json({
          error: "Bu kart için iyzico taksit bilgisi bulunamadı",
        });
      }

      const options = detail.installmentPrices
        .map((item) => {
          const installmentNumber = Number(item.installmentNumber);
          const installmentPrice = Number(item.installmentPrice);
          const totalPrice = Number(item.totalPrice);
          const commissionRate =
            checkout.total > 0
              ? Number((((totalPrice / checkout.total) - 1) * 100).toFixed(2))
              : 0;

          return {
            installmentNumber,
            installmentPrice: Number(installmentPrice.toFixed(2)),
            totalPrice: Number(totalPrice.toFixed(2)),
            commissionRate,
          };
        })
        .filter(
          (item) =>
            [1, 2, 3, 6, 9, 12].includes(item.installmentNumber) &&
            Number.isFinite(item.installmentPrice) &&
            item.installmentPrice > 0 &&
            Number.isFinite(item.totalPrice) &&
            item.totalPrice > 0,
        )
        .sort((a, b) => a.installmentNumber - b.installmentNumber);

      if (!options.length) {
        return res.status(404).json({
          error: "Bu kart için kullanılabilir taksit seçeneği bulunamadı",
        });
      }

      return res.json({
        binNumber,
        price: checkout.total,
        bankName: detail.bankName || "",
        bankCode: detail.bankCode || null,
        cardType: detail.cardType || "",
        cardAssociation: detail.cardAssociation || "",
        cardFamilyName: detail.cardFamilyName || "",
        commercial: Number(detail.commercial || 0),
        force3ds: Number(detail.force3ds || 0),
        options,
      });
    } catch (error) {
      return res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : "iyzico taksit seçenekleri alınamadı",
      });
    }
  });

  app.post("/api/b2b/payments/iyzico/3ds/initialize", requireB2B, async (req, res) => {
    if(req.body?.checkoutContext?.salesAgreementAccepted!==true || req.body?.checkoutContext?.salesAgreementVersion!==SALES_AGREEMENT_VERSION)
      return res.status(400).json({error:"Güncel Mesafeli Satış Sözleşmesini okuyup onaylamanız gerekir. Gerekirse uygulamayı güncelleyin."});
    if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(String((res.locals as any).b2bUser?.email||"").trim()))
      return res.status(400).json({error:"Sözleşme gönderimi için hesabınızda geçerli bir e-posta adresi bulunmalıdır."});

    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    if (!(await isIyzicoConfigured())) {
      return res.status(503).json({ error: "iyzico canlı bağlantısı henüz etkin değil" });
    }

    const user = (res.locals as any).b2bUser;
    const taxNumber = String(user.taxNumber || "").replace(/\D/g, "").slice(0, 50);
    if (taxNumber.length < 5) {
      return res.status(400).json({
        error: "Kartlı ödeme için firma vergi numarası hesap bilgilerinde bulunmalıdır",
      });
    }

    const savedCardId = Number(req.body?.savedCardId || 0);
    let savedCard: { card_user_key: string; card_token: string; last4: string } | null = null;
    if (savedCardId) {
      if (!Number.isSafeInteger(savedCardId) || savedCardId <= 0) {
        return res.status(400).json({ error: "Geçersiz kayıtlı kart seçimi" });
      }
      const found = await pool.query(
        `SELECT card_user_key, card_token, last4 FROM b2b_payment_methods
         WHERE id=$1 AND user_id=$2 LIMIT 1`,
        [savedCardId, user.id],
      );
      if (!found.rows[0]?.card_user_key || !found.rows[0]?.card_token) {
        return res.status(404).json({ error: "Kayıtlı kart bulunamadı" });
      }
      try {
        savedCard = {
          card_user_key: decryptStoredCardToken(found.rows[0].card_user_key),
          card_token: decryptStoredCardToken(found.rows[0].card_token),
          last4: String(found.rows[0].last4 || ""),
        };
        if (!savedCard.card_user_key || !savedCard.card_token) throw new Error();
      } catch {
        return res.status(503).json({ error: "Kayıtlı kart güvenle açılamadı" });
      }
    }
    const saveCardRequested = !savedCard && req.body?.saveCard === true;
    const card = !savedCard && req.body?.card && typeof req.body.card === "object"
      ? req.body.card as Record<string, unknown>
      : {};
    const cardHolderName = String(card.cardHolderName || "").trim().slice(0, 100);
    const cardNumber = String(card.cardNumber || "").replace(/\D/g, "").slice(0, 19);
    const expireMonth = String(card.expireMonth || "").replace(/\D/g, "").padStart(2, "0").slice(0, 2);
    let expireYear = String(card.expireYear || "").replace(/\D/g, "").slice(0, 4);
    const cvc = String(card.cvc || "").replace(/\D/g, "").slice(0, 4);
    const installment = Number.parseInt(String(req.body?.installment || "1"), 10);

    if (expireYear.length === 4) expireYear = expireYear.slice(-2);
    if (!savedCard && cardHolderName.length < 2) {
      return res.status(400).json({ error: "Kart üzerindeki isim soyisim zorunludur" });
    }
    if (!savedCard && !isValidPaymentCardNumber(cardNumber)) {
      return res.status(400).json({
        error: "Kart numarası eksik veya geçersiz. Lütfen kart üzerindeki numarayı kontrol edin.",
      });
    }
    if (!savedCard && (!/^(0[1-9]|1[0-2])$/.test(expireMonth) || !/^\d{2}$/.test(expireYear))) {
      return res.status(400).json({ error: "Kart son kullanım tarihi geçersiz" });
    }
    if (!savedCard && !/^\d{3,4}$/.test(cvc)) {
      return res.status(400).json({ error: "CVV bilgisi geçersiz" });
    }
    if (![1, 2, 3, 6, 9, 12].includes(installment) || (savedCard && installment !== 1)) {
      return res.status(400).json({ error: "Geçersiz taksit seçeneği" });
    }

    let checkout: Awaited<ReturnType<typeof checkoutItems>>;
    let address: any;
    let shipping: ShippingSelection;

    try {
      const rawItems = Array.isArray(req.body?.items)
        ? req.body.items
        : [{ productId: req.body?.productId, quantity: req.body?.quantity }];
      checkout = await checkoutItems(rawItems, false, Number((res.locals as any).b2bUser.id));
      address = await checkoutAddress(user.id, req.body?.addressId);
      shipping = checkoutShipping(req.body?.shipping);
      await assertCheckoutVisibility("card",shipping);
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Sipariş bilgileri geçersiz",
      });
    }

    let installmentTotal = checkout.total;
    let installmentRate = 0;
    try {
      // Registered cards have no PAN/BIN in our database: do not guess installments.
      const installmentInfo = savedCard ? null : await retrieveIyzicoInstallments(
        checkout.total,
        cardNumber.slice(0, 8),
      );
      const detail = Array.isArray(installmentInfo?.installmentDetails)
        ? installmentInfo!.installmentDetails![0]
        : undefined;
      const selected = detail?.installmentPrices?.find(
        (item) => Number(item.installmentNumber) === installment,
      );

      if (!selected && !savedCard) {
        return res.status(400).json({
          error: "Seçilen taksit bu kart için iyzico tarafından desteklenmiyor",
        });
      }

      installmentTotal = savedCard ? checkout.total : Number(Number(selected?.totalPrice).toFixed(2));
      if (!Number.isFinite(installmentTotal) || installmentTotal <= 0) {
        throw new Error("iyzico geçerli taksit toplamı döndürmedi");
      }
      installmentRate = Number(
        (((installmentTotal / checkout.total) - 1) * 100).toFixed(2),
      );
    } catch (error) {
      return res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : "Taksit bilgisi iyzico üzerinden doğrulanamadı",
      });
    }

    const city = String(address.city || "").trim();
    const postalCode = String(address.postal_code || "").trim();
    const addressText = String(address.address_line || "").trim();
    if (!city || !postalCode || !addressText) {
      return res.status(400).json({
        error: "Kartlı ödeme için teslimat adresinde şehir, posta kodu ve açık adres zorunludur",
      });
    }

    const orderNumber = newB2BOrderNumber();
    const total = checkout.total;
    const email = String(user.email || user.username || "").trim();
    const firstName = String(user.firstName || user.companyName || "Müşteri").trim().slice(0, 120);
    const lastName = String(user.lastName || "Yetkili").trim().slice(0, 120);
    const contactName = String(address.recipient || `${firstName} ${lastName}`).trim().slice(0, 180);
    const gsm = String(address.phone || "").trim();
    const callbackBase = String(process.env.B2B_PUBLIC_URL || "https://b2b.ecalisgan.com").replace(/\/$/, "");
    const isCartCheckout = Array.isArray(req.body?.items) && req.body.items.length > 0;
    const requestedMobileReturnUrl =
      typeof req.body?.mobileReturnUrl === "string"
        ? req.body.mobileReturnUrl.trim().slice(0, 500)
        : "";
    const mobileReturnUrl =
      /^(caliskanb2b|caliskanb2b-dev):\/\/payment-result(?:\?|$)/i.test(requestedMobileReturnUrl)
        ? requestedMobileReturnUrl
        : "";
    const callbackQuery = new URLSearchParams({
      order: orderNumber,
    });
    if (isCartCheckout) callbackQuery.set("cart", "1");
    if (mobileReturnUrl) callbackQuery.set("mobileReturnUrl", mobileReturnUrl);
    const callbackUrl =
      `${callbackBase}/api/b2b/payments/iyzico/3ds/callback?${callbackQuery.toString()}`;

    const orderItems = checkout.items.map((entry) => ({
      productId: entry.product.id,
      sku: entry.product.sku,
      name: entry.product.name,
      quantity: entry.quantity,
      unitsPerBox: entry.product.unitsPerBox,
      totalUnits: entry.totalUnits,
      unitPrice: entry.product.price,
      total: entry.total,
      image: entry.product.image,
      ...(entry.product.supplierId ? {
        supplierId:entry.product.supplierId,sellerName:entry.product.sellerName,
        sellerSlug:entry.product.sellerSlug,marketplaceRevisionId:entry.product.marketplaceRevisionId,
      } : {}),
    }));
    const { billingDetails, shippingAddress, checkoutTrace } = buildOrderSnapshots(
      user,
      address,
      shipping,
      req.body?.checkoutContext,
    );

    const created = await pool.query(
      `INSERT INTO b2b_orders (
        order_no, order_number, customer_email, status, item_count, total_amount,
        payment_method, payment_provider, payment_status,
        shipping_method, shipping_details, user_id, items,
        billing_details, shipping_address, checkout_trace, save_card_requested
      )
      VALUES ($1,$1,$2,'payment_pending',$3,$4,'card','iyzico_3ds','initializing',$5,$6::jsonb,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12)
      RETURNING id`,
      [
        orderNumber,
        email,
        checkout.itemCount,
        installmentTotal,
        shipping.method,
        JSON.stringify(shipping.details),
        user.id,
        JSON.stringify(orderItems),
        JSON.stringify(billingDetails),
        JSON.stringify(shippingAddress),
        JSON.stringify(checkoutTrace),
        saveCardRequested,
      ],
    );
    const orderId = created.rows[0]?.id;

    try {
      const payment = await initializeIyzico3DS({
        locale: "tr",
        conversationId: orderNumber,
        price: total,
        paidPrice: installmentTotal,
        currency: "TRY",
        installment,
        paymentChannel: mobileReturnUrl ? "MOBILE" : "WEB",
        basketId: orderNumber,
        paymentGroup: "PRODUCT",
        callbackUrl,
        paymentCard: savedCard
          ? { cardUserKey: savedCard.card_user_key, cardToken: savedCard.card_token }
          : {
              cardHolderName, cardNumber, expireYear, expireMonth, cvc,
              registerCard: saveCardRequested ? 1 : 0,
            },
        buyer: {
          id: String(user.id),
          name: firstName,
          surname: lastName,
          identityNumber: taxNumber,
          email,
          ...(gsm ? { gsmNumber: gsm } : {}),
          registrationAddress: addressText,
          city,
          country: "Turkey",
          zipCode: postalCode,
          ip: requestIp(req),
        },
        shippingAddress: {
          address: shipping.method === "pickup" ? shipping.details.address : addressText,
          zipCode: shipping.method === "pickup" ? "34218" : postalCode,
          contactName,
          city: shipping.method === "pickup" ? "İstanbul" : city,
          country: "Turkey",
        },
        billingAddress: {
          address: addressText,
          zipCode: postalCode,
          contactName,
          city,
          country: "Turkey",
        },
        basketItems: checkout.items.map((entry) => ({
          id: entry.product.id,
          price: entry.total,
          name: `${entry.product.name} · ${entry.quantity} koli · ${entry.totalUnits} adet`.slice(0, 500),
          category1: entry.product.category || "Genel",
          itemType: "PHYSICAL",
        })),
      });

      if (!payment.paymentId || !payment.threeDSHtmlContent) {
        throw new Error("3D Secure doğrulama ekranı oluşturulamadı");
      }

      await pool.query(
        `UPDATE b2b_orders
         SET payment_id = $2,
             payment_status = '3ds_pending'
         WHERE id = $1`,
        [orderId, payment.paymentId],
      );

      return res.json({
        orderNumber,
        paymentId: payment.paymentId,
        paidPrice: installmentTotal,
        installment,
        installmentRate,
        threeDSHtmlContent: payment.threeDSHtmlContent,
        threeDSHtml: Buffer.from(payment.threeDSHtmlContent, "base64").toString("utf8"),
      });
    } catch (error) {
      const providerMessage =
        error instanceof Error ? error.message : "Kartlı ödeme başlatılamadı";

      console.error("iyzico 3DS initialize failed", {
        order: orderNumber,
        cardBin: cardNumber.slice(0, 8),
        cardLength: cardNumber.length,
        installment,
        paidPrice: installmentTotal,
        message: providerMessage,
      });

      await pool.query(
        `UPDATE b2b_orders
         SET status = 'payment_failed',
             payment_status = 'initialize_failed'
         WHERE id = $1`,
        [orderId],
      );

      const friendlyMessage = /kart num/i.test(providerMessage)
        ? "Kart numarası iyzico tarafından geçersiz bulundu. Kart numarasını kontrol edip tekrar deneyin."
        : providerMessage;

      return res.status(502).json({
        error: friendlyMessage,
      });
    }
  });

  app.post("/api/b2b/payments/iyzico/3ds/callback", async (req, res) => {
    if (!pool) return res.status(503).send("Database unavailable");

    const redirectBase = String(process.env.B2B_PUBLIC_URL || "https://b2b.ecalisgan.com").replace(/\/$/, "");
    const cartQuery = String(req.query?.cart || "") === "1" ? "&cart=1" : "";
    const rawMobileReturnUrl = String(req.query?.mobileReturnUrl || "").trim();
    const mobileReturnUrl =
      /^(caliskanb2b|caliskanb2b-dev):\/\/payment-result(?:\?|$)/i.test(rawMobileReturnUrl)
        ? rawMobileReturnUrl
        : "";
    const mobileResultUrl = (result: "success" | "failed", orderNumber?: string, stockReview?: boolean) => {
      if (!mobileReturnUrl) return "";
      const separator = mobileReturnUrl.includes("?") ? "&" : "?";
      const params = new URLSearchParams({ result });
      if (orderNumber) params.set("order", orderNumber);
      if (stockReview) params.set("stock", "review");
      return `${mobileReturnUrl}${separator}${params.toString()}`;
    };
    const topRedirect = (url: string) => {
      const target = JSON.stringify(url);
      return res
        .status(200)
        .type("html")
        .send(`<!doctype html>
<html lang="tr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script>
(function () {
  var target = ${target};
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "caliskan-b2b-payment-result", url: target }, "*");
    }
  } catch (_) {}

  try {
    if (window.top && window.top !== window) {
      window.top.location.replace(target);
      return;
    }
  } catch (_) {}

  window.location.replace(target);
})();
</script>
</body>
</html>`);
    };
    const callbackOrder = String(req.query?.order || "").trim();
    let paymentId = String(req.body?.paymentId || "").trim();
    let conversationId =
      String(req.body?.conversationId || "").trim() || callbackOrder;
    const conversationData = String(req.body?.conversationData || "").trim();
    const callbackStatus = String(req.body?.status || "").toLowerCase();
    const mdStatus = String(req.body?.mdStatus || "").trim();

    if ((!paymentId || !conversationId) && callbackOrder) {
      const stored = await pool.query(
        `SELECT order_number, payment_id
         FROM b2b_orders
         WHERE order_number = $1
         LIMIT 1`,
        [callbackOrder],
      ).catch(() => ({ rows: [] as any[] }));
      const row = stored.rows[0];
      if (!conversationId && row?.order_number) {
        conversationId = String(row.order_number);
      }
      if (!paymentId && row?.payment_id) {
        paymentId = String(row.payment_id);
      }
    }

    console.info("iyzico 3DS callback received", {
      order: conversationId || callbackOrder || null,
      hasPaymentId: Boolean(paymentId),
      hasConversationData: Boolean(conversationData),
      status: callbackStatus || null,
      mdStatus: mdStatus || null,
    });

    if (!paymentId || !conversationId) {
      if (conversationId) {
        await pool.query(
          `UPDATE b2b_orders
           SET status = 'payment_failed', payment_status = '3ds_callback_incomplete'
           WHERE order_number = $1`,
          [conversationId],
        ).catch(() => undefined);
      }
      return topRedirect(
        mobileResultUrl("failed", conversationId || callbackOrder) ||
          `${redirectBase}/odeme?result=failed&order=${encodeURIComponent(conversationId || callbackOrder)}${cartQuery}`,
      );
    }

    if (callbackStatus !== "success" || mdStatus !== "1") {
      const paymentStatus = "3ds_failed_md_" + (mdStatus || "unknown");
      await pool.query(
        `UPDATE b2b_orders
         SET status = 'payment_failed',
             payment_status = $2
         WHERE order_number = $1`,
        [conversationId, paymentStatus],
      ).catch(() => undefined);

      console.warn("iyzico 3DS bank verification failed", {
        order: conversationId,
        callbackStatus: callbackStatus || null,
        mdStatus: mdStatus || null,
      });

      return topRedirect(
        mobileResultUrl("failed", conversationId) ||
          `${redirectBase}/odeme?result=failed&reason=3ds&mdStatus=${encodeURIComponent(mdStatus || "unknown")}&order=${encodeURIComponent(conversationId)}${cartQuery}`,
      );
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const orderResult = await client.query(
        `SELECT id, user_id, total_amount, order_number, payment_status, items, save_card_requested
         FROM b2b_orders
         WHERE order_number = $1 AND payment_id = $2
         LIMIT 1
         FOR UPDATE`,
        [conversationId, paymentId],
      );
      const order = orderResult.rows[0];

      if (!order) {
        await client.query("ROLLBACK");
        return topRedirect(
          mobileResultUrl("failed", conversationId) ||
            `${redirectBase}/odeme?result=failed`,
        );
      }

      if (order.payment_status === "SUCCESS") {
        await client.query("COMMIT");
        return topRedirect(
          mobileResultUrl("success", order.order_number) ||
            `${redirectBase}/odeme?result=success&order=${encodeURIComponent(order.order_number)}${cartQuery}`,
        );
      }

      const payment = await completeIyzico3DS({
        locale: "tr",
        paymentId,
        conversationId,
        ...(conversationData ? { conversationData } : {}),
      });

      const success =
        payment.status === "success" &&
        Number(payment.fraudStatus ?? 1) !== -1;

      if (!success) {
        console.warn("iyzico 3DS auth rejected", {
          order: order.order_number,
          status: payment.status || null,
          fraudStatus: payment.fraudStatus ?? null,
          errorCode: payment.errorCode || null,
          errorMessage: payment.errorMessage || null,
          callbackStatus: callbackStatus || null,
          mdStatus: mdStatus || null,
        });
        await client.query(
          `UPDATE b2b_orders
           SET status = 'payment_failed',
               payment_status = 'FAILURE'
           WHERE id = $1`,
          [order.id],
        );
        await client.query("COMMIT");
        return topRedirect(
          mobileResultUrl("failed", order.order_number) ||
            `${redirectBase}/odeme?result=failed&order=${encodeURIComponent(order.order_number)}${cartQuery}`,
        );
      }

      const items = Array.isArray(order.items) ? order.items : [];
      await recordVerifiedSupplierSales(client, order.id, String(order.order_number), "card", items);
      let stockReview = false;
      for (const entry of items) {
        const productId = String(entry?.productId || "").trim();
        const totalUnits = Math.max(
          0,
          cleanOrderQuantity(entry?.totalUnits) ||
            cleanOrderQuantity(entry?.quantity) *
              Math.max(1, cleanOrderQuantity(entry?.unitsPerBox) || 1),
        );
        if (!productId || totalUnits <= 0) continue;

        const stockOk = isMarketplaceLine(entry)
          ? await deductMarketplaceStock(client,entry)
          : Boolean((await client.query(
            `UPDATE b2b_products SET stock=stock-$2,updated_at=NOW()
             WHERE id::text=$1 AND stock >= $2 RETURNING stock`,
            [productId,totalUnits]
          )).rows[0]);
        if (!stockOk) stockReview = true;
      }

      await client.query(
        `UPDATE b2b_orders
         SET status = $2,
             payment_status = 'SUCCESS',
             payment_id = $3,
             checkout_trace = COALESCE(checkout_trace, '{}'::jsonb) || $4::jsonb
         WHERE id = $1`,
        [order.id, stockReview ? "paid_stock_review" : "paid", payment.paymentId || paymentId, installmentTrace(payment)],
      );
      await client.query("COMMIT");

      // Payment authorization, not a client redirect, is the single source of truth.
      // Only masked metadata + encrypted provider tokens are retained.
      if (order.save_card_requested && order.user_id && payment.cardUserKey && payment.cardToken) {
        try {
          const encryptedUserKey = encryptStoredCardToken(String(payment.cardUserKey));
          const encryptedToken = encryptStoredCardToken(String(payment.cardToken));
          const hash = createHash("sha256").update(String(payment.cardToken)).digest("hex");
          const last4 = String(payment.lastFourDigits || "").replace(/\D/g, "").slice(-4);
          if (/^\d{4}$/.test(last4)) {
            await pool.query(
              `INSERT INTO b2b_payment_methods
                 (user_id, provider, brand, last4, card_user_key, card_token, card_token_hash, is_default)
               VALUES ($1, 'iyzico', $2, $3, $4, $5, $6, TRUE)
               ON CONFLICT (user_id, card_token_hash) WHERE card_token_hash IS NOT NULL
               DO UPDATE SET brand=EXCLUDED.brand, last4=EXCLUDED.last4`,
              [order.user_id, String(payment.cardAssociation || "Kart").slice(0, 35),
               last4, encryptedUserKey, encryptedToken, hash],
            );
          }
        } catch (error) {
          console.error("iyzico stored-card save failed", error instanceof Error ? error.message : "unknown");
        }
      }

      if(order.user_id){
        void removePurchasedMarketplaceCartItems(Number(order.user_id),order.items)
          .catch(e=>console.error("Supplier cart cleanup",e));
      }
      void notifyVerifiedSupplierOrder(String(order.order_number),order.items,stockReview)
        .catch(e=>console.error("Verified supplier notification",e));

      void sendBusinessPushToSuperAdmins({
        title: "Yeni sipariş",
        body: `${order.order_number} · Kart ödemesi başarılı`,
        data: { type: "order", orderNumber: order.order_number },
      }).catch(error => console.error("Business event push failed:", error));
      if (order.user_id) void notifyB2BEvent(Number(order.user_id),"order_created", {
        orderNumber: String(order.order_number),
        amount: Number(order.total_amount||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"}),
      },`order_created:${order.order_number}`).catch(e=>console.error("Card order notification",e));


      return topRedirect(
        mobileResultUrl("success", order.order_number, stockReview) ||
          `${redirectBase}/odeme?result=success&order=${encodeURIComponent(order.order_number)}${cartQuery}${stockReview ? "&stock=review" : ""}`,
      );
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error("iyzico 3DS callback failed:", error instanceof Error ? error.message : "unknown");
      return topRedirect(
        mobileResultUrl("failed", conversationId) ||
          `${redirectBase}/odeme?result=failed&order=${encodeURIComponent(conversationId)}${cartQuery}`,
      );
    } finally {
      client.release();
    }
  });

  app.post("/api/b2b/payments/iyzico/initialize", requireB2B, async (req, res) => {
    if(req.body?.checkoutContext?.salesAgreementAccepted!==true || req.body?.checkoutContext?.salesAgreementVersion!==SALES_AGREEMENT_VERSION)
      return res.status(400).json({error:"Güncel Mesafeli Satış Sözleşmesini okuyup onaylamanız gerekir. Gerekirse uygulamayı güncelleyin."});
    if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(String((res.locals as any).b2bUser?.email||"").trim()))
      return res.status(400).json({error:"Sözleşme gönderimi için hesabınızda geçerli bir e-posta adresi bulunmalıdır."});

    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    if (!(await isIyzicoConfigured())) {
      return res.status(503).json({
        error: "iyzico canlı bağlantısı henüz API anahtarlarıyla etkinleştirilmedi",
      });
    }

    const user = (res.locals as any).b2bUser;
    const identityNumber = String(user.taxNumber || "")
      .replace(/\D/g, "")
      .slice(0, 50);

    if (identityNumber.length < 5) {
      return res.status(400).json({
        error: "Kartlı ödeme için firma vergi numarası hesap bilgilerinde bulunmalıdır",
      });
    }

    let checkout: Awaited<ReturnType<typeof checkoutItems>>;
    let address: any;
    let shipping: ShippingSelection;

    try {
      const rawItems = Array.isArray(req.body?.items)
        ? req.body.items
        : [{ productId: req.body?.productId, quantity: req.body?.quantity }];
      checkout = await checkoutItems(rawItems, false, Number((res.locals as any).b2bUser.id));
      address = await checkoutAddress(user.id, req.body?.addressId);
      shipping = checkoutShipping(req.body?.shipping);
      await assertCheckoutVisibility("card",shipping);
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Sipariş bilgileri geçersiz",
      });
    }

    const city = String(address.city || "").trim();
    const postalCode = String(address.postal_code || "").trim();
    if (!city || !postalCode) {
      return res.status(400).json({
        error: "iyzico ödemesi için teslimat adresinde şehir ve posta kodu bulunmalıdır",
      });
    }

    const orderNumber = newB2BOrderNumber();
    const total = checkout.total;
    const email = String(user.email || user.username || "").trim();
    const firstName = String(user.firstName || user.companyName || "Müşteri").trim().slice(0, 120);
    const lastName = String(user.lastName || "Yetkili").trim().slice(0, 120);
    const contactName = String(address.recipient || `${firstName} ${lastName}`).trim().slice(0, 180);
    const callbackBase = String(process.env.B2B_PUBLIC_URL || "https://b2b.ecalisgan.com").replace(/\/$/, "");
    const isCartCheckout = Array.isArray(req.body?.items) && req.body.items.length > 0;
    const requestedMobileReturnUrl =
      typeof req.body?.mobileReturnUrl === "string"
        ? req.body.mobileReturnUrl.trim().slice(0, 500)
        : "";
    const mobileReturnUrl =
      /^(caliskanb2b|caliskanb2b-dev):\/\/payment-result(?:\?|$)/i.test(requestedMobileReturnUrl)
        ? requestedMobileReturnUrl
        : "";
    const callbackQuery = new URLSearchParams();
    if (isCartCheckout) callbackQuery.set("cart", "1");
    if (mobileReturnUrl) callbackQuery.set("mobileReturnUrl", mobileReturnUrl);
    const callbackSuffix = callbackQuery.toString() ? `?${callbackQuery.toString()}` : "";
    const callbackUrl = `${callbackBase}/api/b2b/payments/iyzico/callback${callbackSuffix}`;
    const addressText = String(address.address_line || "").trim();
    const gsm = String(address.phone || "").trim();
    const orderItems = checkout.items.map((entry) => ({
      productId: entry.product.id,
      sku: entry.product.sku,
      name: entry.product.name,
      quantity: entry.quantity,
      unitsPerBox: entry.product.unitsPerBox,
      totalUnits: entry.totalUnits,
      unitPrice: entry.product.price,
      total: entry.total,
      image: entry.product.image,
      ...(entry.product.supplierId ? {
        supplierId:entry.product.supplierId,sellerName:entry.product.sellerName,
        sellerSlug:entry.product.sellerSlug,marketplaceRevisionId:entry.product.marketplaceRevisionId,
      } : {}),
    }));
    const { billingDetails, shippingAddress, checkoutTrace } = buildOrderSnapshots(
      user,
      address,
      shipping,
      req.body?.checkoutContext,
    );

    const created = await pool.query(
      `INSERT INTO b2b_orders (
        order_no, order_number, customer_email, status, item_count, total_amount,
        payment_method, payment_provider, payment_status,
        shipping_method, shipping_details, user_id, items,
        billing_details, shipping_address, checkout_trace, save_card_requested
      )
      VALUES ($1,$1,$2,'payment_pending',$3,$4,'card','iyzico','initializing',$5,$6::jsonb,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12)
      RETURNING id, order_number`,
      [
        orderNumber,
        email,
        checkout.itemCount,
        total,
        shipping.method,
        JSON.stringify(shipping.details),
        user.id,
        JSON.stringify(orderItems),
        JSON.stringify(billingDetails),
        JSON.stringify(shippingAddress),
        JSON.stringify(checkoutTrace),
        req.body?.saveCard === true,
      ],
    );

    const orderId = created.rows[0]?.id;

    try {
      const iyzico = await initializeIyzicoCheckout({
        locale: "tr",
        conversationId: orderNumber,
        price: total,
        paidPrice: total,
        currency: "TRY",
        basketId: orderNumber,
        paymentGroup: "PRODUCT",
        callbackUrl,
        enabledInstallments: [1, 2, 3, 6, 9, 12],
        buyer: {
          id: String(user.id),
          name: firstName,
          surname: lastName,
          identityNumber,
          email,
          ...(gsm ? { gsmNumber: gsm } : {}),
          registrationAddress: addressText,
          city,
          country: "Turkey",
          zipCode: postalCode,
          ip: requestIp(req),
        },
        shippingAddress: {
          address:
            shipping.method === "pickup"
              ? shipping.details.address
              : addressText,
          zipCode: shipping.method === "pickup" ? "34218" : postalCode,
          contactName,
          city: shipping.method === "pickup" ? "İstanbul" : city,
          country: "Turkey",
        },
        billingAddress: {
          address: addressText,
          zipCode: postalCode,
          contactName,
          city,
          country: "Turkey",
        },
        basketItems: checkout.items.map((entry) => ({
          id: entry.product.id,
          price: entry.total,
          name: `${entry.product.name} · ${entry.quantity} koli · ${entry.totalUnits} adet`.slice(0, 500),
          category1: entry.product.category || "Genel",
          itemType: "PHYSICAL",
        })),
      });

      if (!iyzico.token || !iyzico.paymentPageUrl) {
        throw new Error("iyzico ödeme sayfası oluşturulamadı");
      }

      await pool.query(
        `UPDATE b2b_orders
         SET payment_token = $2,
             payment_status = 'initialized'
         WHERE id = $1`,
        [orderId, iyzico.token],
      );

      return res.json({
        orderNumber,
        paymentPageUrl: iyzico.paymentPageUrl,
        tokenExpireTime: iyzico.tokenExpireTime || null,
      });
    } catch (error) {
      await pool.query(
        `UPDATE b2b_orders
         SET status = 'payment_failed',
             payment_status = 'initialize_failed'
         WHERE id = $1`,
        [orderId],
      );

      console.error("iyzico checkout initialize failed:", error);
      return res.status(502).json({
        error: error instanceof Error ? error.message : "iyzico ödeme başlatılamadı",
      });
    }
  });

  app.post("/api/b2b/payments/iyzico/callback", async (req, res) => {
    if (!pool) return res.status(503).send("Database unavailable");

    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    const redirectBase = String(process.env.B2B_PUBLIC_URL || "https://b2b.ecalisgan.com").replace(/\/$/, "");
    const cartQuery = String(req.query?.cart || "") === "1" ? "&cart=1" : "";
    const rawMobileReturnUrl = String(req.query?.mobileReturnUrl || "").trim();
    const mobileReturnUrl =
      /^(caliskanb2b|caliskanb2b-dev):\/\/payment-result(?:\?|$)/i.test(rawMobileReturnUrl)
        ? rawMobileReturnUrl
        : "";
    const mobileResultUrl = (
      result: "success" | "failed",
      orderNumber?: string,
      stockReview?: boolean,
    ) => {
      if (!mobileReturnUrl) return "";
      const separator = mobileReturnUrl.includes("?") ? "&" : "?";
      const params = new URLSearchParams({ result });
      if (orderNumber) params.set("order", orderNumber);
      if (stockReview) params.set("stock", "review");
      return `${mobileReturnUrl}${separator}${params.toString()}`;
    };

    if (!token) {
      const mobileUrl = mobileResultUrl("failed");
      return res.redirect(303, mobileUrl || `${redirectBase}/odeme?result=failed`);
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const orderResult = await client.query(
        `SELECT id, user_id, total_amount, order_number, payment_status, items, save_card_requested
         FROM b2b_orders
         WHERE payment_token = $1
         LIMIT 1
         FOR UPDATE`,
        [token],
      );

      const order = orderResult.rows[0];
      if (!order) {
        await client.query("ROLLBACK");
        const mobileUrl = mobileResultUrl("failed");
        return res.redirect(303, mobileUrl || `${redirectBase}/odeme?result=failed`);
      }

      if (order.payment_status === "SUCCESS") {
        await client.query("COMMIT");
        const mobileUrl = mobileResultUrl("success", order.order_number);
        return res.redirect(
          303,
          mobileUrl || `${redirectBase}/odeme?result=success&order=${encodeURIComponent(order.order_number)}${cartQuery}`,
        );
      }

      const payment = await retrieveIyzicoCheckout(token);
      const persistCardWhenPaid = async () => {
        if (!pool) return;
        if (!order.save_card_requested || !order.user_id || !payment.cardUserKey || !payment.cardToken) return;
        try {
          const last4 = String(payment.lastFourDigits || "").replace(/\D/g, "").slice(-4);
          if (!/^\d{4}$/.test(last4)) return;
          await pool.query(
            `INSERT INTO b2b_payment_methods
               (user_id, provider, brand, last4, card_user_key, card_token, card_token_hash, is_default)
             VALUES ($1, 'iyzico', $2, $3, $4, $5, $6, TRUE)
             ON CONFLICT (user_id, card_token_hash) WHERE card_token_hash IS NOT NULL
             DO UPDATE SET last4=EXCLUDED.last4, brand=EXCLUDED.brand`,
            [order.user_id, String(payment.cardAssociation || "Kart").slice(0, 35),
             last4, encryptStoredCardToken(String(payment.cardUserKey)),
             encryptStoredCardToken(String(payment.cardToken)),
             createHash("sha256").update(String(payment.cardToken)).digest("hex")],
          );
        } catch (error) {
          console.error("CheckoutForm card storage failed:", error instanceof Error ? error.message : "unknown");
        }
      };
      const success =
        payment.status === "success" &&
        String(payment.paymentStatus || "").toUpperCase() === "SUCCESS";

      let stockReview = false;
      if (success) {
        const items = Array.isArray(order.items) ? order.items : [];
        await recordVerifiedSupplierSales(client, order.id, String(order.order_number), "card", items);
        for (const entry of items) {
          const productId = String(entry?.productId || "").trim();
          const boxQuantity = Math.max(0, cleanOrderQuantity(entry?.quantity));
          const unitsPerBox = Math.max(1, cleanOrderQuantity(entry?.unitsPerBox) || 1);
          const totalUnits = Math.max(
            0,
            cleanOrderQuantity(entry?.totalUnits) || boxQuantity * unitsPerBox,
          );
          if (!productId || boxQuantity <= 0 || totalUnits <= 0) continue;

          const stockOk = isMarketplaceLine(entry)
            ? await deductMarketplaceStock(client,entry)
            : Boolean((await client.query(
              `UPDATE b2b_products SET stock=stock-$2,updated_at=NOW()
               WHERE id::text=$1 AND stock >= $2 RETURNING stock`,
              [productId,totalUnits]
            )).rows[0]);

          if (!stockOk) stockReview = true;
        }

        await client.query(
          `UPDATE b2b_orders
           SET status = CASE WHEN $6::boolean THEN 'paid_stock_review' ELSE 'paid' END,
               payment_status = 'SUCCESS',
               payment_id = $2,
               card_last4 = $3,
               card_association = $4,
               total_amount = COALESCE(NULLIF($5::numeric, 0), total_amount),
               checkout_trace = COALESCE(checkout_trace, '{}'::jsonb) ||
                 jsonb_build_object('completedAt', NOW(), 'result', 'SUCCESS') || $7::jsonb
           WHERE id = $1`,
          [
            order.id,
            payment.paymentId || null,
            payment.lastFourDigits || null,
            payment.cardAssociation || null,
            Number(payment.paidPrice || payment.price || 0),
            stockReview,
            installmentTrace(payment),
          ],
        );
      } else {
        await client.query(
          `UPDATE b2b_orders
           SET status = 'payment_failed',
               payment_status = 'FAILURE',
               payment_id = $2,
               card_last4 = $3,
               card_association = $4,
               checkout_trace = COALESCE(checkout_trace, '{}'::jsonb) ||
                 jsonb_build_object('completedAt', NOW(), 'result', 'FAILURE')
           WHERE id = $1`,
          [
            order.id,
            payment.paymentId || null,
            payment.lastFourDigits || null,
            payment.cardAssociation || null,
          ],
        );
      }

      await client.query("COMMIT");

      if (success) {
        await persistCardWhenPaid();
        if(order.user_id)void removePurchasedMarketplaceCartItems(Number(order.user_id),order.items)
          .catch(e=>console.error("Supplier cart cleanup",e));
        void notifyVerifiedSupplierOrder(String(order.order_number),order.items,stockReview)
          .catch(e=>console.error("Supplier payment notification",e));
        if(stockReview&&order.user_id)void notifyB2BEvent(Number(order.user_id),"order_created",{
          orderNumber:String(order.order_number),
          amount:Number(order.total_amount||0).toLocaleString("tr-TR",{style:"currency",currency:"TRY"}),
        },`order_created:${order.order_number}`).catch(e=>console.error("Stock review order notification",e));
        void sendBusinessPushToSuperAdmins({
          title: "Yeni sipariş",
          body: `${order.order_number} · Kart ödemesi başarılı${stockReview ? " · Stok kontrolü gerekli" : ""}`,
          data: { type: "order", orderNumber: order.order_number },
        }).catch(error => console.error("Business event push failed:", error));
      }

      const mobileUrl = mobileResultUrl(
        success ? "success" : "failed",
        order.order_number,
        success && stockReview,
      );
      return res.redirect(
        303,
        mobileUrl ||
          (success
            ? `${redirectBase}/odeme?result=success&order=${encodeURIComponent(order.order_number)}${cartQuery}${stockReview ? "&stock=review" : ""}`
            : `${redirectBase}/odeme?result=failed&order=${encodeURIComponent(order.order_number)}${cartQuery}`),
      );
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error("iyzico callback failed:", error);
      const mobileUrl = mobileResultUrl("failed");
      return res.redirect(303, mobileUrl || `${redirectBase}/odeme?result=failed`);
    } finally {
      client.release();
    }
  });

  // Allocate the matching bank description BEFORE creating the order.
  app.post("/api/b2b/payments/bank-transfer/preview-code", requireB2B, async (_req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    try {
      const bank = await bankTransferSettings();
      if (!bank.enabled || !bank.iban || !bank.bankName || !bank.accountHolder) {
        return res.status(503).json({ error: "Havale/EFT ödeme yöntemi yapılandırılmadı" });
      }
      const user = (res.locals as any).b2bUser;
      return res.status(201).json(await reserveB2BBankReference(Number(user.id)));
    } catch (error) {
      console.error("Bank reference reservation:", error);
      return res.status(500).json({ error: "Havale kodu hazırlanamadı. Tekrar deneyin." });
    }
  });

  app.post("/api/b2b/payments/bank-transfer", requireB2B, async (req, res) => {
    if(req.body?.checkoutContext?.salesAgreementAccepted!==true || req.body?.checkoutContext?.salesAgreementVersion!==SALES_AGREEMENT_VERSION)
      return res.status(400).json({error:"Güncel Mesafeli Satış Sözleşmesini okuyup onaylamanız gerekir. Gerekirse uygulamayı güncelleyin."});
    if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(String((res.locals as any).b2bUser?.email||"").trim()))
      return res.status(400).json({error:"Sözleşme gönderimi için hesabınızda geçerli bir e-posta adresi bulunmalıdır."});

    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const bank = await bankTransferSettings();

    if (!bank.enabled || !bank.iban || !bank.bankName || !bank.accountHolder) {
      return res.status(503).json({ error: "Havale/EFT ödeme yöntemi henüz yapılandırılmadı" });
    }
    const reservationId = req.body?.reservationId;
    // Safe retry after a lost response: one reservation always maps to one order.
    if (reservationId !== undefined) {
      try {
        const previous = await findB2BBankReferenceOrder(Number(user.id), reservationId);
        if (previous) {
          return res.status(200).json({
            orderNumber: previous.order_number,
            total: Number(previous.total_amount),
            bankTransfer: bank,
            transferCode: previous.transfer_code,
            transferDescription: previous.transfer_code,
          });
        }
      } catch (error) {
        console.error("Checking bank reference:", error);
        return res.status(503).json({ error: "Havale kodu kontrol edilemedi" });
      }
    }

    let checkout: Awaited<ReturnType<typeof checkoutItems>>;
    let address: any;
    let shipping: ShippingSelection;
    try {
      const rawItems = Array.isArray(req.body?.items)
        ? req.body.items
        : [{ productId: req.body?.productId, quantity: req.body?.quantity }];
      checkout = await checkoutItems(rawItems, false, Number((res.locals as any).b2bUser.id));
      address = await checkoutAddress(user.id, req.body?.addressId);
      shipping = checkoutShipping(req.body?.shipping);
      await assertCheckoutVisibility("bank_transfer",shipping);
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : "Sipariş bilgileri geçersiz",
      });
    }

    // EFT discount is calculated exclusively from the validated server-side total.
    const subtotalCents = Math.round(checkout.total * 100);
    const discountCents = Math.round(subtotalCents * 4 / 100);
    const subtotal = subtotalCents / 100;
    const discountAmount = discountCents / 100;
    const total = (subtotalCents - discountCents) / 100;
    const email = String(user.email || user.username || "").trim();
    const orderItems = checkout.items.map((entry) => ({
      productId: entry.product.id,
      sku: entry.product.sku,
      name: entry.product.name,
      quantity: entry.quantity,
      unitsPerBox: entry.product.unitsPerBox,
      totalUnits: entry.totalUnits,
      unitPrice: entry.product.price,
      total: entry.total,
      image: entry.product.image,
      ...(entry.product.supplierId ? {
        supplierId:entry.product.supplierId,sellerName:entry.product.sellerName,
        sellerSlug:entry.product.sellerSlug,marketplaceRevisionId:entry.product.marketplaceRevisionId,
      } : {}),
    }));
    const { billingDetails, shippingAddress, checkoutTrace } = buildOrderSnapshots(
      user, address, shipping, req.body?.checkoutContext,
    );

    let orderNumber = "";
    let transferCode = "";
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (reservationId !== undefined) {
        await ensureB2BBankReferenceTable();
        const reference = await lockB2BBankReference(client, Number(user.id), reservationId);
        transferCode = reference.code;
        if (reference.existingOrderNumber) {
          const prior = await client.query(
            "SELECT order_number,total_amount FROM b2b_orders WHERE order_number=$1 AND user_id=$2 AND payment_method='bank_transfer'",
            [reference.existingOrderNumber,user.id],
          );
          if (!prior.rows[0]) throw new BankReferenceError(409, "Kod başka bir işlemde kullanılmış");
          await client.query("COMMIT");
          return res.status(200).json({
            orderNumber: prior.rows[0].order_number,
            total: Number(prior.rows[0].total_amount),
            bankTransfer: bank, transferCode, transferDescription: transferCode,
          });
        }
      } else {
        // Preserve compatibility with the existing web checkout.
        transferCode = await newBankTransferCode();
      }
      orderNumber = newB2BOrderNumber();
      await client.query(
        `INSERT INTO b2b_orders (
          order_no, order_number, customer_email, status, item_count, total_amount,
          payment_method, payment_provider, payment_status, transfer_code,
          shipping_method, shipping_details, user_id, items,
          billing_details, shipping_address, checkout_trace
        )
        VALUES ($1,$1,$2,'awaiting_bank_transfer',$3,$4,'bank_transfer','manual_eft','pending',$5,$6,$7::jsonb,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb)`,
        [
          orderNumber, email, checkout.itemCount, total, transferCode, shipping.method,
          JSON.stringify(shipping.details), user.id, JSON.stringify(orderItems),
          JSON.stringify(billingDetails), JSON.stringify(shippingAddress),
          JSON.stringify({...checkoutTrace,bankTransferCode:transferCode,bankTransferDiscount:{rate:4,subtotal,discountAmount,total}}),
        ],
      );
      if (reservationId !== undefined) {
        await bindB2BBankReference(client, Number(user.id), reservationId, orderNumber);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      console.error("Bank order creation:", error);
      return res.status(error instanceof BankReferenceError ? error.status : 500).json({
        error: error instanceof BankReferenceError ? error.message : "Havale siparişi kaydedilemedi",
      });
    } finally { client.release(); }

    // A placed EFT order now lives in order history; remove only its selected
    // supplier cart lines, but do NOT mark it paid or alert suppliers yet.
    void removePurchasedMarketplaceCartItems(Number(user.id),orderItems)
      .catch(e=>console.error("Pending EFT cart cleanup",e));
    void sendBusinessPushToSuperAdmins({
      title: "Yeni sipariş",
      body: `${orderNumber} · ${Number(total).toLocaleString("tr-TR")} ₺ · Havale/EFT`,
      data: { type: "order", orderNumber },
    }).catch(error => console.error("Business event push failed:", error));
    void notifyB2BEvent(user.id, "order_created", {
      orderNumber, amount: Number(total).toLocaleString("tr-TR",{style:"currency",currency:"TRY"}),
    }, `order_created:${orderNumber}`).catch(error => console.error("Bank order notification",error));
    return res.status(201).json({
      orderNumber,total,subtotal,discountAmount,discountRate:4,bankTransfer:bank,transferCode,transferDescription:transferCode,
    });
  });

  app.post("/api/b2b/payments/bank-transfer/:orderNumber/confirm", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const orderNumber = String(req.params.orderNumber || "").trim().slice(0, 80);

    const result = await pool.query(
      `UPDATE b2b_orders
       SET status = 'awaiting_bank_confirmation',
           payment_status = 'customer_reported_paid'
       WHERE order_number = $1
         AND user_id = $2
         AND payment_method = 'bank_transfer'
         AND payment_status = 'pending'
       RETURNING id, order_number, status, payment_status`,
      [orderNumber, user.id],
    );

    if (!result.rows[0]) {
      // The customer may retry after a lost response: return the previous status
      // without issuing a second payment notification.
      const existing = await pool.query(
        `SELECT id,order_number,status,payment_status FROM b2b_orders
         WHERE order_number=$1 AND user_id=$2 AND payment_method='bank_transfer'
           AND payment_status='customer_reported_paid' LIMIT 1`,
        [orderNumber,user.id],
      );
      if (existing.rows[0]) return res.json(existing.rows[0]);
      return res.status(404).json({ error: "Havale/EFT siparişi bulunamadı" });
    }

    void sendBusinessPushToSuperAdmins({
      title: "Havale bildirimi",
      body: `${result.rows[0].order_number} için müşteri ödeme yaptığını bildirdi.`,
      data: { type: "order", orderNumber: result.rows[0].order_number },
    }).catch(error => console.error("Business event push failed:", error));

    return res.json(result.rows[0]);
  });

  app.get("/api/b2b/payment-methods", requireB2B, async (_req, res) => {
    if (!pool) return res.json([]);
    const user = (res.locals as any).b2bUser;
    const result = await pool.query(
      `SELECT id, provider, brand, last4, holder_name, is_default, created_at
       FROM b2b_payment_methods
       WHERE user_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [user.id],
    );
    return res.json(result.rows);
  });

  app.delete("/api/b2b/payment-methods/:id", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: "Geçersiz kart" });
    const result = await pool.query(
      "SELECT card_user_key, card_token FROM b2b_payment_methods WHERE id=$1 AND user_id=$2",
      [id, user.id],
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Kayıtlı kart bulunamadı" });
    try {
      await deleteIyzicoStoredCard(
        decryptStoredCardToken(result.rows[0].card_user_key),
        decryptStoredCardToken(result.rows[0].card_token),
      );
      await pool.query("DELETE FROM b2b_payment_methods WHERE id=$1 AND user_id=$2", [id, user.id]);
      return res.json({ success: true });
    } catch {
      return res.status(502).json({ error: "Kart iyzico üzerinden silinemedi; lütfen tekrar deneyin" });
    }
  });

  // Optional Meta Conversions API; never sends customer information without an
  // explicit web consent signal and a paid order validated for this account.
  const recentMetaPurchaseEvents=new Map<string,number>();
  app.post("/api/b2b/meta/purchase",requireB2B,async(req,res)=>{
    if(req.body?.consent!==true)return res.status(400).json({error:"Reklam ölçüm izni gerekli"});
    const orderNumber=String(req.body?.orderNumber||"").trim();
    if(!/^[A-Za-z0-9_-]{4,75}$/.test(orderNumber))return res.status(400).json({error:"Geçersiz sipariş numarası"});
    const token=process.env.META_CONVERSIONS_ACCESS_TOKEN||"";
    if(!token)return res.json({configured:false,sent:false});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    try{
      const stored=await pool.query("SELECT value FROM platform_settings WHERE key='b2b_meta_tracking' LIMIT 1");
      const config=JSON.parse(String(stored.rows[0]?.value||"{}"));
      if(config.enabled===false)return res.json({configured:false,sent:false});
      const pixelId=typeof config.pixelId==="string"&&/^[0-9]{10,20}$/.test(config.pixelId)?config.pixelId:CALISKAN_META_PIXEL_ID;
      const b2bUser=(res.locals as any).b2bUser;
      const email=String(b2bUser?.email||b2bUser?.username||"").trim().toLowerCase();
      if(!email.includes("@"))return res.status(403).json({error:"E-posta doğrulanamadı"});
      const results=await pool.query(
        `SELECT order_number,total_amount,item_count FROM b2b_orders
         WHERE order_number=$1 AND LOWER(COALESCE(customer_email,''))=$2
           AND status IN ('paid','paid_stock_review')
           AND created_at>=NOW()-INTERVAL '7 days' LIMIT 1`,[orderNumber,email]);
      const order=results.rows[0];
      if(!order)return res.status(404).json({error:"Doğrulanmış ödeme bulunamadı"});
      const amount=Number(order.total_amount);
      if(!Number.isFinite(amount)||amount<=0)return res.status(422).json({error:"Sipariş tutarı geçersiz"});
      const uniqueId=pixelId+":"+orderNumber;
      if(recentMetaPurchaseEvents.get(uniqueId)&&Date.now()-recentMetaPurchaseEvents.get(uniqueId)!<600000)
        return res.json({configured:true,sent:true,deduplicated:true});
      const userAgent=String(req.headers["user-agent"]||"").slice(0,500);
      const event={
        event_name:"Purchase",event_time:Math.floor(Date.now()/1000),
        event_id:"b2b-paid-"+orderNumber,action_source:"website",
        event_source_url:"https://b2b.ecalisgan.com/odeme",
        user_data:{em:[createHash("sha256").update(email).digest("hex")],
          ...(userAgent?{client_user_agent:userAgent}:{})},
        custom_data:{currency:"TRY",value:amount,num_items:Number(order.item_count)||1,
          order_id:orderNumber}
      };
      const testCode=process.env.META_TEST_EVENT_CODE;
      const response=await fetch(`https://graph.facebook.com/v25.0/${pixelId}/events`,{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
        body:JSON.stringify({data:[event],...(testCode?{test_event_code:testCode}:{})}),
        signal:AbortSignal.timeout(9000)
      });
      if(!response.ok){
        console.error("Meta CAPI HTTP",response.status);
        return res.status(502).json({error:"Meta dönüşüm API'si isteği reddetti",configured:true,sent:false});
      }
      recentMetaPurchaseEvents.set(uniqueId,Date.now());
      if(recentMetaPurchaseEvents.size>2000){
        for(const [k,v] of recentMetaPurchaseEvents)if(Date.now()-v>600000)recentMetaPurchaseEvents.delete(k);
      }
      return res.json({configured:true,sent:true});
    }catch(error){
      console.error("Meta CAPI bağlantı/validasyon hatası",error instanceof Error?error.message:"bilinmeyen");
      return res.status(502).json({error:"Meta dönüşüm API'si bağlantısı kurulamadı"});
    }
  });

  app.get("/api/b2b/my-orders", requireB2B, async (_req, res) => {
    if (!pool) return res.json([]);
    try{await ensureB2BFulfillmentSchema();}catch{return res.status(503).json({error:"Sipariş durumu geçici olarak alınamıyor."});}
    res.setHeader("Cache-Control","private, no-store");
    const user = (res.locals as any).b2bUser;
    const email = String(user.email || user.username || "").toLowerCase();
    const result = await pool.query(
      `SELECT id, order_number, customer_email, status, item_count, total_amount,
              payment_method, payment_status, shipping_method, shipping_details,
              card_last4, card_association, cancel_requested_at, created_at, fulfillment_status, fulfillment_updated_at
       FROM b2b_orders
       WHERE LOWER(COALESCE(customer_email, '')) = $1
         AND COALESCE(status, '') <> 'payment_failed'
         AND COALESCE(payment_status, '') NOT IN ('FAILURE','initialize_failed')
         AND COALESCE(payment_status, '') NOT LIKE '3ds_failed%'
       ORDER BY created_at DESC`,
      [email],
    );
    return res.json(result.rows.map(customerOrderStatus));
  });

  app.get("/api/b2b/my-orders/:id", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const email = String(user.email || user.username || "").toLowerCase();
    const id = String(req.params.id || "").trim();

    const result = await pool.query(
      `SELECT *
       FROM b2b_orders
       WHERE id::text = $1
         AND LOWER(COALESCE(customer_email, '')) = $2
         AND COALESCE(status, '') <> 'payment_failed'
         AND COALESCE(payment_status, '') NOT IN ('FAILURE','initialize_failed')
         AND COALESCE(payment_status, '') NOT LIKE '3ds_failed%'
       LIMIT 1`,
      [id, email],
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Sipariş bulunamadı" });
    }

    return res.json(customerOrderStatus(await hydrateB2BOrderDetail(result.rows[0])));
  });

  app.post("/api/b2b/my-orders/:id/cancel", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    try{await ensureB2BFulfillmentSchema();}catch{return res.status(503).json({error:"Sipariş durumu geçici olarak alınamıyor."});}
    const user = (res.locals as any).b2bUser;
    const email = String(user.email || user.username || "").toLowerCase();
    const id = String(req.params.id || "").trim();

    const result = await pool.query(
      `UPDATE b2b_orders
       SET status = 'cancel_requested',
           cancel_requested_at = NOW()
       WHERE id::text = $1
         AND LOWER(COALESCE(customer_email, '')) = $2
         AND status IN ('paid','paid_stock_review')
         AND COALESCE(fulfillment_status,'') NOT IN ('shipped','cancelled')
         AND cancel_requested_at IS NULL
       RETURNING id, order_number, status, cancel_requested_at`,
      [id, email],
    );

    if (!result.rows[0]) {
      return res.status(409).json({
        error: "Bu sipariş için iptal talebi oluşturulamıyor veya talep zaten mevcut",
      });
    }

    await pool.query(
      `INSERT INTO b2b_support_tickets (user_id, subject, message)
       VALUES ($1,$2,$3)`,
      [
        user.id,
        `Sipariş iptal talebi · ${result.rows[0].order_number}`,
        `Müşteri ${result.rows[0].order_number} numaralı sipariş için iptal talebi oluşturdu.`,
      ],
    ).catch(() => undefined);

    void sendBusinessPushToSuperAdmins({
      title: "Sipariş iptal talebi",
      body: `${result.rows[0].order_number} için müşteri iptal talebi oluşturdu.`,
      data: { type: "support", orderNumber: result.rows[0].order_number },
    }).catch(error => console.error("Business event push failed:", error));

    return res.json(result.rows[0]);
  });

  app.get("/api/b2b/my-returns", requireB2B, async (_req, res) => {
    if (!pool) return res.json([]);
    const user = (res.locals as any).b2bUser;
    const result = await pool.query(
      `SELECT id, order_number, status, reason, created_at
       FROM b2b_returns
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [user.id],
    );
    return res.json(result.rows);
  });

  app.get("/api/b2b/my-invoices", requireB2B, async (_req, res) => {
    if (!pool) return res.json([]);
    const user = (res.locals as any).b2bUser;
    const result = await pool.query(
      `SELECT id, invoice_number, order_number, total_amount, download_url, created_at, source
       FROM b2b_invoices
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [user.id],
    );
    return res.json(result.rows);
  });

  app.get("/api/b2b/support",requireB2B,async(_req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    if(!pool)return res.status(503).json({error:"Destek kayıtlarına ulaşılamıyor"});
    const user=(res.locals as any).b2bUser;
    try{
      const result=await pool.query(`
        SELECT t.id,t.subject,t.message,t.status,t.created_at,
          COALESCE(t.updated_at,t.created_at) AS updated_at,
          (SELECT COUNT(*)::int FROM b2b_support_messages m WHERE m.ticket_id=t.id) AS reply_count,
          COALESCE((SELECT m.message FROM b2b_support_messages m
            WHERE m.ticket_id=t.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1),t.message) AS last_message
        FROM b2b_support_tickets t
        WHERE t.user_id=$1 AND t.status NOT IN ('closed','resolved','done')
        ORDER BY COALESCE(t.updated_at,t.created_at) DESC,t.id DESC LIMIT 100
      `,[user.id]);
      return res.json(result.rows);
    }catch(error){
      console.error("Customer support list failed:",error);
      return res.status(503).json({error:"Destek kayıtları alınamadı"});
    }
  });

  app.get("/api/b2b/support/:id",requireB2B,async(req,res)=>{
    res.setHeader("Cache-Control","private, no-store");
    const ticketId=Number(req.params.id);
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const user=(res.locals as any).b2bUser;
    try{
      const ticket=await pool.query(`SELECT id,subject,message,status,created_at,
        COALESCE(updated_at,created_at) AS updated_at
        FROM b2b_support_tickets WHERE id=$1 AND user_id=$2 AND status NOT IN ('closed','resolved','done')`,[ticketId,user.id]);
      if(!ticket.rows[0])return res.status(404).json({error:"Talep bulunamadı"});
      const messages=await pool.query(`SELECT m.id,m.ticket_id,m.sender_role,m.message,m.created_at,
          a.id AS attachment_id,a.file_name AS attachment_name,
          a.mime_type AS attachment_mime,a.file_size AS attachment_size
        FROM b2b_support_messages m
        LEFT JOIN b2b_support_attachments a ON a.id=m.attachment_id
        WHERE m.ticket_id=$1 ORDER BY m.created_at,m.id`,[ticketId]);
      return res.json({ticket:ticket.rows[0],messages:messages.rows});
    }catch(error){
      console.error("Customer support detail failed:",error);
      return res.status(503).json({error:"Destek konuşması açılamadı"});
    }
  });

  app.post("/api/b2b/support/:id/attachments",requireB2B,
    (req,res)=>{void createSupportAttachment(req,res,"customer");});
  app.get("/api/b2b/support/:id/attachments/:fileId",requireB2B,
    (req,res)=>{void serveSupportAttachment(req,res,"customer").catch(()=>res.status(503).end());});

  app.post("/api/b2b/support/:id/messages",requireB2B,async(req,res)=>{
    const ticketId=Number(req.params.id);
    const message=typeof req.body?.message==="string"?req.body.message.trim():"";
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    if(message.length<2||message.length>4000)return res.status(400).json({error:"Mesaj 2-4000 karakter arasında olmalı"});
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const user=(res.locals as any).b2bUser;
    try{
      const ticket=await pool.query(
        "SELECT id FROM b2b_support_tickets WHERE id=$1 AND user_id=$2 AND status NOT IN ('closed','resolved','done')",
        [ticketId,user.id],
      );
      if(!ticket.rows[0])return res.status(404).json({error:"Talep bulunamadı"});
      const reply=await pool.query(`
        INSERT INTO b2b_support_messages(ticket_id,sender_user_id,sender_role,message)
        SELECT id,$2,'customer',$3 FROM b2b_support_tickets
        WHERE id=$1 AND user_id=$2 AND status NOT IN ('closed','resolved','done')
        RETURNING id,ticket_id,sender_role,message,created_at
      `,[ticketId,user.id,message]);
      if(!reply.rows[0])return res.status(409).json({error:"Bu görüşme sonlandırılmış, mesaj gönderilemez"});
      await pool.query("UPDATE b2b_support_tickets SET status='open',updated_at=NOW() WHERE id=$1 AND status NOT IN ('closed','resolved','done')",[ticketId]);
      const displayName=String(user.companyName||[user.firstName,user.lastName].filter(Boolean).join(" ")||user.email||"Müşteri").trim().slice(0,100);
      void sendBusinessPushToSuperAdmins({
        title:"Destek yanıtı · "+displayName,
        body:message.slice(0,180),
        data:{type:"support",ticketId,companyName:displayName}
      }).catch(error=>console.error("Customer support reply push failed:",error));
      return res.status(201).json(reply.rows[0]);
    }catch(error){
      console.error("Customer support reply failed:",error);
      return res.status(503).json({error:"Mesaj gönderilemedi"});
    }
  });

  // Customer may finish their own conversation; the retained history moves
  // to the existing super-admin archive and cannot receive further replies.
  app.patch("/api/b2b/support/:id/close",requireB2B,async(req,res)=>{
    if(!pool)return res.status(503).json({error:"Veritabanı bağlantısı yok"});
    const user=(res.locals as any).b2bUser;
    const ticketId=Number(req.params.id);
    if(!Number.isSafeInteger(ticketId)||ticketId<1)return res.status(400).json({error:"Geçersiz talep"});
    try{
      const closed=await pool.query(`
        UPDATE b2b_support_tickets SET status='closed',updated_at=NOW()
        WHERE id=$1 AND user_id=$2 AND status NOT IN ('closed','resolved','done')
        RETURNING id,subject
      `,[ticketId,user.id]);
      if(!closed.rows[0])return res.status(409).json({error:"Görüşme bulunamadı veya zaten sonlandırılmış"});
      const displayName=String(user.companyName||[user.firstName,user.lastName].filter(Boolean).join(" ")||user.email||"Müşteri").trim().slice(0,100);
      void sendBusinessPushToSuperAdmins({
        title:"Destek görüşmesi sonlandırıldı · "+displayName,
        body:String(closed.rows[0].subject||"Destek görüşmesi").slice(0,180),
        data:{type:"support",ticketId,companyName:displayName,status:"closed"}
      }).catch(error=>console.error("Customer support closure push failed:",error));
      return res.json({id:ticketId,status:"closed",message:"Destek görüşmesi sonlandırıldı"});
    }catch(error){
      console.error("Customer support close failed:",error);
      return res.status(503).json({error:"Görüşme sonlandırılamadı"});
    }
  });

  app.post("/api/b2b/support", requireB2B, async (req, res) => {
    if (!pool) return res.status(503).json({ error: "Veritabanı bağlantısı yok" });
    const user = (res.locals as any).b2bUser;
    const subject = typeof req.body?.subject === "string" ? req.body.subject.trim().slice(0, 180) : "";
    const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 4000) : "";

    if (subject.length < 2 || message.length < 3) {
      return res.status(400).json({ error: "Konu ve mesaj alanlarını doldurun" });
    }

    // Lock by customer ID to prevent parallel mobile/web submissions from
    // creating two conversations. Never silently close existing requests.
    const client=await pool.connect();
    let ticket:any;
    try{
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1::int,$2::int)",[43610,Number(user.id)]);
      const existing=await client.query(`
        SELECT id,subject,status FROM b2b_support_tickets
        WHERE user_id=$1 AND status NOT IN ('closed','resolved','done')
        ORDER BY created_at DESC,id DESC LIMIT 1
      `,[user.id]);
      if(existing.rows[0]){
        await client.query("ROLLBACK");
        return res.status(409).json({
          error:"Devam eden bir destek görüşmeniz var. Yeni talep için önce mevcut sohbeti sonlandırın.",
          activeTicketId:existing.rows[0].id
        });
      }
      const result=await client.query(`
        INSERT INTO b2b_support_tickets (user_id, subject, message)
        VALUES ($1,$2,$3)
        RETURNING id,subject,message,status,created_at
      `,[user.id,subject,message]);
      ticket=result.rows[0];
      await client.query("COMMIT");
    }catch(error){
      await client.query("ROLLBACK").catch(()=>undefined);
      console.error("Support ticket create failed:",error);
      return res.status(503).json({error:"Destek talebi oluşturulamadı"});
    }finally{
      client.release();
    }
    const displayName=String(user.companyName||[user.firstName,user.lastName].filter(Boolean).join(" ")||user.email||"Müşteri").trim().slice(0,100);
    void sendBusinessPushToSuperAdmins({
      title:"Yeni destek talebi · "+displayName,
      body:message.slice(0,180),
      data:{type:"support",ticketId:ticket.id,companyName:displayName,subject}
    }).catch(error=>console.error("Business support push failed:",error));
    return res.status(201).json(ticket);
  });

  app.post("/api/b2b/change-password", requireB2B, async (req, res) => {
    const user = (res.locals as any).b2bUser;
    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
    const newPasswordAgain = typeof req.body?.newPasswordAgain === "string" ? req.body.newPasswordAgain : "";

    if (!verifyPassword(currentPassword, user.password)) {
      return res.status(401).json({ error: "Mevcut şifreniz hatalı" });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: "Yeni şifre en az 8 karakter olmalıdır" });
    }
    if (newPassword !== newPasswordAgain) {
      return res.status(400).json({ error: "Yeni şifreler eşleşmiyor" });
    }

    await storage.updateUser(user.id, {
      password: hashPassword(newPassword),
      mustChangePassword: 0,
    });

    return res.json({ ok: true });
  });

  app.delete("/api/b2b/account", requireB2B, async (req, res) => {
    const user = (res.locals as any).b2bUser;
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!verifyPassword(password, user.password)) {
      return res.status(401).json({ error: "Hesabı silmek için mevcut şifrenizi doğru girin" });
    }
    if (!pool) {
      return res.status(503).json({ error: "Veritabanı şu anda kullanılamıyor" });
    }

    // Keep transactionally required invoices and purchase history intact.
    // Remove profile PII and optional delivery/payment preferences atomically.
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("DELETE FROM b2b_addresses WHERE user_id = $1", [user.id]);
      await connection.query("DELETE FROM b2b_payment_methods WHERE user_id = $1", [user.id]);
      await connection.query(
        `UPDATE users
         SET username = $2, password = $3, email = NULL, is_active = 0,
             first_name = NULL, last_name = NULL, company_name = NULL,
             company_category = NULL, tax_number = NULL, tax_office = NULL,
             tax_verified = 0, application_status = 'deleted',
             must_change_password = 0, approved_at = NULL, credentials_sent_at = NULL
         WHERE id = $1 AND role = 'b2b_customer'`,
        [user.id, `deleted-${user.id}-${Date.now()}`, hashPassword(randomBytes(32).toString("hex"))],
      );
      await connection.query("COMMIT");
    } catch (error) {
      await connection.query("ROLLBACK");
      console.error("B2B account deletion failed:", error);
      return res.status(500).json({ error: "Hesabınız silinemedi, lütfen tekrar deneyin" });
    } finally {
      connection.release();
    }

    req.session.destroy(() => undefined);
    res.clearCookie("connect.sid");
    return res.json({ ok: true });
  });

  app.use("/api", requireStaff);

  app.get("/api/customers", async (_req, res) => {
    try {
      const customers = await storage.getCustomers();
      res.json(customers);
    } catch (error) {
      console.error("Error fetching customers:", error);
      res.status(500).json({ error: "Failed to fetch customers" });
    }
  });

  app.get("/api/customers/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const customer = await storage.getCustomer(id);
      if (!customer) {
        return res.status(404).json({ error: "Customer not found" });
      }
      res.json(customer);
    } catch (error) {
      console.error("Error fetching customer:", error);
      res.status(500).json({ error: "Failed to fetch customer" });
    }
  });

  app.post("/api/customers", async (req, res) => {
    try {
      const validatedData = insertCustomerSchema.parse(req.body);
      const customer = await storage.createCustomer(validatedData);
      res.status(201).json(customer);
    } catch (error) {
      console.error("Error creating customer:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Failed to create customer" });
    }
  });

  app.patch("/api/customers/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const validatedData = insertCustomerSchema.partial().parse(req.body);
      const customer = await storage.updateCustomer(id, validatedData);
      if (!customer) {
        return res.status(404).json({ error: "Müşteri bulunamadı" });
      }
      res.json(customer);
    } catch (error) {
      console.error("Error updating customer:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Müşteri güncellenemedi" });
    }
  });

  app.delete("/api/customers/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const result = await storage.deleteCustomer(id);
      if (!result.ok) {
        return res.status(409).json({ error: result.error });
      }
      res.status(200).json({ message: "Müşteri silindi" });
    } catch (error) {
      console.error("Error deleting customer:", error);
      res.status(500).json({ error: "Müşteri silinemedi" });
    }
  });

  app.get("/api/warehouses", async (_req, res) => {
    try {
      res.json(await storage.getWarehouses());
    } catch (error) {
      console.error("Error fetching warehouses:", error);
      res.status(500).json({ error: "Depolar alınamadı" });
    }
  });

  app.post("/api/warehouses", async (req, res) => {
    try {
      const data = insertWarehouseSchema.parse(req.body);
      res.status(201).json(await storage.createWarehouse(data));
    } catch (error) {
      console.error("Error creating warehouse:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Depo oluşturulamadı" });
    }
  });

  app.patch("/api/warehouses/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const data = insertWarehouseSchema.partial().parse(req.body);
      const warehouse = await storage.updateWarehouse(id, data);
      if (!warehouse) return res.status(404).json({ error: "Depo bulunamadı" });
      res.json(warehouse);
    } catch (error) {
      console.error("Error updating warehouse:", error);
      res.status(500).json({ error: "Depo güncellenemedi" });
    }
  });

  app.delete("/api/warehouses/:id", async (req, res) => {
    try {
      const result = await storage.deleteWarehouse(parseInt(req.params.id));
      if (!result.ok) return res.status(409).json({ error: result.error });
      res.json({ message: "Depo silindi" });
    } catch (error) {
      console.error("Error deleting warehouse:", error);
      res.status(500).json({ error: "Depo silinemedi" });
    }
  });

  app.get("/api/suppliers", async (_req, res) => {
    try {
      res.json(await storage.getSuppliers());
    } catch (error) {
      console.error("Error fetching suppliers:", error);
      res.status(500).json({ error: "Tedarikçiler alınamadı" });
    }
  });

  app.post("/api/suppliers", async (req, res) => {
    try {
      const data = insertSupplierSchema.parse(req.body);
      res.status(201).json(await storage.createSupplier(data));
    } catch (error) {
      console.error("Error creating supplier:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Tedarikçi oluşturulamadı" });
    }
  });

  app.patch("/api/suppliers/:id", async (req, res) => {
    try {
      const supplier = await storage.updateSupplier(parseInt(req.params.id), insertSupplierSchema.partial().parse(req.body));
      if (!supplier) return res.status(404).json({ error: "Tedarikçi bulunamadı" });
      res.json(supplier);
    } catch (error) {
      console.error("Error updating supplier:", error);
      res.status(500).json({ error: "Tedarikçi güncellenemedi" });
    }
  });

  app.delete("/api/suppliers/:id", async (req, res) => {
    try {
      const result = await storage.deleteSupplier(parseInt(req.params.id));
      if (!result.ok) return res.status(409).json({ error: result.error });
      res.json({ message: "Tedarikçi silindi" });
    } catch (error) {
      console.error("Error deleting supplier:", error);
      res.status(500).json({ error: "Tedarikçi silinemedi" });
    }
  });

  app.get("/api/invoices", async (_req, res) => {
    try {
      res.json(await storage.getInvoices());
    } catch (error) {
      console.error("Error fetching invoices:", error);
      res.status(500).json({ error: "Faturalar alınamadı" });
    }
  });

  app.post("/api/invoices", async (req, res) => {
    try {
      const data = insertInvoiceSchema.parse({
        ...req.body,
        invoiceDate: req.body.invoiceDate ? new Date(req.body.invoiceDate) : new Date(),
        customerId: req.body.customerId || undefined,
      });
      res.status(201).json(await storage.createInvoice(data));
    } catch (error) {
      console.error("Error creating invoice:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Fatura oluşturulamadı" });
    }
  });

  app.patch("/api/invoices/:id", async (req, res) => {
    try {
      const payload: Record<string, unknown> = { ...req.body };
      if (payload.invoiceDate) payload.invoiceDate = new Date(payload.invoiceDate as string);
      const invoice = await storage.updateInvoice(parseInt(req.params.id), insertInvoiceSchema.partial().parse(payload));
      if (!invoice) return res.status(404).json({ error: "Fatura bulunamadı" });
      res.json(invoice);
    } catch (error) {
      console.error("Error updating invoice:", error);
      res.status(500).json({ error: "Fatura güncellenemedi" });
    }
  });

  app.delete("/api/invoices/:id", async (req, res) => {
    try {
      const result = await storage.deleteInvoice(parseInt(req.params.id));
      if (!result.ok) return res.status(409).json({ error: result.error });
      res.json({ message: "Fatura silindi" });
    } catch (error) {
      console.error("Error deleting invoice:", error);
      res.status(500).json({ error: "Fatura silinemedi" });
    }
  });

  app.get("/api/tickets", async (_req, res) => {
    try {
      const tickets = await storage.getTickets();
      res.json(tickets);
    } catch (error) {
      console.error("Error fetching tickets:", error);
      res.status(500).json({ error: "Failed to fetch tickets" });
    }
  });

  app.get("/api/tickets/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const ticket = await storage.getTicket(id);
      if (!ticket) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      res.json(ticket);
    } catch (error) {
      console.error("Error fetching ticket:", error);
      res.status(500).json({ error: "Failed to fetch ticket" });
    }
  });

  const createTicketWithProductsSchema = z.object({
    receiptNumber: z.string().optional(),
    customerName: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().email().optional().or(z.literal("")),
    address: z.string().optional(),
    products: z.array(
      z.object({
        name: z.string().optional(),
        serialNumber: z.string().optional(),
        brand: z.string().optional(),
        model: z.string().optional(),
        category: z.enum(["iade", "degisim", "servis"]).optional(),
        description: z.string().optional(),
        quantity: z.number().int().optional(),
        imageUrl: z.string().optional(),
        barcode: z.string().optional(),
        faultReason: z.string().optional(),
        supplierId: z.number().int().optional(),
        invoiceId: z.number().int().optional(),
        invoiceNumber: z.string().optional(),
      })
    ).optional(),
  });

  app.post("/api/tickets", async (req, res) => {
    try {
      if (!dbReady) {
        try {
          await storage.ensureSystemUser();
          dbReady = true;
        } catch {
          return res.status(503).json({ error: "Veritabanı henüz hazır değil. Lütfen birkaç saniye sonra tekrar deneyin." });
        }
      }

      const validatedData = createTicketWithProductsSchema.parse(req.body);

      const customer = await storage.findOrCreateCustomer({
        name: validatedData.customerName || "Bilinmeyen",
        phone: validatedData.phone || "-",
        email: validatedData.email || undefined,
        address: validatedData.address || undefined,
      });

      const ticket = await storage.createTicket({
        customerId: customer.id,
        receiptNumber: validatedData.receiptNumber || undefined,
      });

      const products = validatedData.products || [];
      const userId = sessionUserId(req);
      for (const productData of products) {
        let imageUrl: string | undefined;
        try {
          imageUrl = await persistProductImageUrl(productData.imageUrl);
        } catch (imageError) {
          console.error("Error persisting product image:", imageError);
          return res.status(400).json({
            error: imageError instanceof Error ? imageError.message : "Ürün görseli kaydedilemedi",
          });
        }

        let invoiceId = productData.invoiceId;
        if (!invoiceId && productData.invoiceNumber) {
          const invoice = await storage.findOrCreateInvoice({
            invoiceNumber: productData.invoiceNumber,
            customerId: customer.id,
          });
          invoiceId = invoice?.id;
        }

        const product = await storage.createProduct({
          ticketId: ticket.id,
          name: productData.name || "Bilinmeyen",
          serialNumber: productData.serialNumber || undefined,
          brand: productData.brand || "Bilinmeyen",
          model: productData.model || undefined,
          category: productData.category || "servis",
          description: productData.description || undefined,
          status: "beklemede",
          quantity: productData.quantity || 1,
          imageUrl,
          barcode: productData.barcode || undefined,
          faultReason: productData.faultReason || undefined,
          supplierId: productData.supplierId || undefined,
          invoiceId: invoiceId || undefined,
          location: "rma_depo",
        });

        await storage.createStatusHistory({
          productId: product.id,
          status: "beklemede",
          notes: "Kayıt oluşturuldu — ürün teslim alındı",
        });

        await storage.receiveProductIntoRma(product.id, userId);
      }

      const fullTicket = await storage.getTicket(ticket.id);
      res.status(201).json(fullTicket);
    } catch (error) {
      console.error("Error creating ticket:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Failed to create ticket" });
    }
  });

  app.delete("/api/tickets/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const ticket = await storage.getTicket(id);
      if (!ticket) {
        return res.status(404).json({ error: "Ticket not found" });
      }
      await storage.deleteTicket(id);
      res.status(200).json({ message: "Ticket deleted successfully" });
    } catch (error) {
      console.error("Error deleting ticket:", error);
      res.status(500).json({ error: "Failed to delete ticket" });
    }
  });

  app.get("/api/products", async (_req, res) => {
    try {
      const products = await storage.getProducts();
      res.json(products);
    } catch (error) {
      console.error("Error fetching products:", error);
      res.status(500).json({ error: "Failed to fetch products" });
    }
  });

  app.get("/api/products/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const product = await storage.getProduct(id);
      if (!product) {
        return res.status(404).json({ error: "Product not found" });
      }
      res.json(product);
    } catch (error) {
      console.error("Error fetching product:", error);
      res.status(500).json({ error: "Failed to fetch product" });
    }
  });

  const updateProductStatusSchema = z.object({
    status: z.string().min(1),
  });

  app.patch("/api/products/:id/status", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { status } = updateProductStatusSchema.parse(req.body);

      const product = await storage.getProduct(id);
      if (!product) {
        return res.status(404).json({ error: "Product not found" });
      }

      await storage.updateProductStatus(id, status);

      const updatedProduct = await storage.getProduct(id);
      res.json(updatedProduct);
    } catch (error) {
      console.error("Error updating product status:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Failed to update product status" });
    }
  });

  const updateProductLinksSchema = z.object({
    barcode: z.string().optional(),
    faultReason: z.string().optional(),
    warehouseId: z.number().int().nullable().optional(),
    supplierId: z.number().int().nullable().optional(),
    invoiceId: z.number().int().nullable().optional(),
    invoiceNumber: z.string().optional(),
    location: z.string().optional(),
  });

  app.patch("/api/products/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const data = updateProductLinksSchema.parse(req.body);
      const existing = await storage.getProduct(id);
      if (!existing) {
        return res.status(404).json({ error: "Product not found" });
      }

      let invoiceId = data.invoiceId;
      if (data.invoiceNumber) {
        const invoice = await storage.findOrCreateInvoice({
          invoiceNumber: data.invoiceNumber,
          customerId: existing.ticket?.customerId,
        });
        invoiceId = invoice?.id ?? invoiceId;
      }

      const updated = await storage.updateProduct(id, {
        barcode: data.barcode,
        faultReason: data.faultReason,
        warehouseId: data.warehouseId === null ? undefined : data.warehouseId,
        supplierId: data.supplierId === null ? undefined : data.supplierId,
        invoiceId: invoiceId === null ? undefined : invoiceId,
        location: data.location,
      }, { userId: sessionUserId(req) });

      res.json(await storage.getProduct(updated?.id || id));
    } catch (error) {
      console.error("Error updating product:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: "Validation failed", details: error.errors });
      }
      res.status(500).json({ error: "Ürün güncellenemedi" });
    }
  });

  app.get("/api/stats/dashboard", async (_req, res) => {
    try {
      const stats = await storage.getDashboardStats();
      res.json(stats);
    } catch (error) {
      console.error("Error fetching dashboard stats:", error);
      res.status(500).json({ error: "Failed to fetch dashboard stats" });
    }
  });

  app.get("/api/stats", async (_req, res) => {
    try {
      const stats = await storage.getStatistics();
      res.json(stats);
    } catch (error) {
      console.error("Error fetching statistics:", error);
      res.status(500).json({ error: "Failed to fetch statistics" });
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
