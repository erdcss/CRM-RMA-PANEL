import { absoluteMediaUrl, type B2BProduct } from './api';
import { addToOrderList, getOrderList } from './b2b-order-list';

export function productImage(product: B2BProduct): string | null {
  const raw = (typeof product.image_data === 'string' && product.image_data.trim() ? product.image_data :
    product.images?.find((value) => typeof value === 'string' && value.trim())) || product.image_url;
  return absoluteMediaUrl(raw) || null;
}

/** Box rules shared by the card and the cart: whole boxes, never below the minimum order. */
export function orderRules(product: B2BProduct) {
  const pack = Math.max(1, Number(product.units_per_box) || 1);
  const minBoxes = Math.max(1, Number(product.min_order_qty) || 1);
  const stock = Math.max(0, Number(product.stock) || 0);
  const canOrder = product.allow_backorder === true || stock >= pack * minBoxes;
  const maxBoxes = product.allow_backorder === true ? Math.max(minBoxes, 10000) : Math.floor(stock / pack);
  return { pack, minBoxes, stock, canOrder, maxBoxes };
}

// The cart is read and written back as a whole, so quick taps on two cards must run one after another.
let addQueue: Promise<unknown> = Promise.resolve();

/** First tap adds the minimum order, each further tap one more box. Returns the boxes in the cart. */
export function quickAddProduct(product: B2BProduct): Promise<number> {
  const task = addQueue.then(() => addOnce(product));
  addQueue = task.catch(() => undefined);
  return task;
}

async function addOnce(product: B2BProduct): Promise<number> {
  const { pack, minBoxes, stock, canOrder, maxBoxes } = orderRules(product);
  if (!canOrder) throw new Error('Bu ürün şu anda stokta yok.');
  const productId = String(product.id);
  const current = (await getOrderList()).find((item) => item.productId === productId)?.boxQuantity || 0;
  if (current >= maxBoxes) throw new Error('Stoktaki tüm koliler zaten sepetinizde.');
  const boxQuantity = Math.min(maxBoxes, Math.max(minBoxes, current + 1));
  await addToOrderList({
    productId, sku: String(product.sku || ''), name: product.name || 'Ürün', image: productImage(product),
    unitPrice: Number(product.price || 0), unitsPerBox: pack, boxQuantity, minOrderQty: minBoxes, stock,
    allowBackorder: product.allow_backorder === true,
    ...(product.marketplace ? {
      marketplaceProductId: Number(product.marketplace_product_id),
      sellerSlug: product.seller_slug,
      sellerName: product.seller_name,
    } : {}),
  });
  return boxQuantity;
}
