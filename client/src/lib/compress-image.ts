type ImageSource = {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
};

async function loadImageSource(file: Blob): Promise<ImageSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, width, height) => {
          ctx.drawImage(bitmap, 0, 0, width, height);
        },
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // already closed
          }
        },
      };
    } catch {
      // iOS HEIC and some Android formats fall back to Image().
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        draw: (ctx, width, height) => {
          ctx.drawImage(img, 0, 0, width, height);
        },
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Bu görsel formatı desteklenmiyor. JPEG veya PNG deneyin."));
    };

    img.src = objectUrl;
  });
}

function encodeProductCanvas(canvas: HTMLCanvasElement): string {
  for (const quality of [0.95, 0.90, 0.85, 0.78, 0.70, 0.60, 0.50]) {
    const result = canvas.toDataURL("image/jpeg", quality);
    if (result.startsWith("data:image/jpeg;base64,") && result.length <= 3_000_000) {
      return result;
    }
  }
  throw new Error("Görsel kalite korunarak 3 MB sınırına indirilemedi.");
}

export async function fileToCompressedDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/") && file.type !== "") {
    throw new Error("Lütfen bir görsel dosyası seçin");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Görsel çok büyük (en fazla 15MB)");
  }

  const source = await loadImageSource(file);
  const maxSize = 1280;
  const scale = Math.min(1, maxSize / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    source.cleanup();
    throw new Error("Görsel işlenemedi");
  }

  try {
    source.draw(ctx, width, height);
    return canvas.toDataURL("image/jpeg", 0.75);
  } finally {
    source.cleanup();
  }
}

const PRODUCT_CANVAS_SIZE = 1600;
const PRODUCT_TARGET_SIZE = 1450;
const PRODUCT_MAX_SOURCE_EDGE = 1800;

type ProductImageNormalization = {
  dataUrl: string;
  changed: boolean;
  contentRatio: number;
  sourceWidth: number;
  sourceHeight: number;
};

/**
 * Creates a clean 1600x1600 product image without adding any overlay text.
 * The detection only removes excessive near-white margins; it never redraws,
 * labels, or invents product details.
 */
function renderProductCanvas(source: ImageSource, force: boolean): ProductImageNormalization {
  if (!source.width || !source.height) throw new Error("Görsel boyutu okunamadı.");

  const renderScale = Math.min(1, PRODUCT_MAX_SOURCE_EDGE / Math.max(source.width, source.height));
  const renderWidth = Math.max(1, Math.round(source.width * renderScale));
  const renderHeight = Math.max(1, Math.round(source.height * renderScale));

  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = renderWidth;
  sourceCanvas.height = renderHeight;
  const sourceContext = sourceCanvas.getContext("2d", {willReadFrequently: true});
  if (!sourceContext) throw new Error("Görsel işlenemedi.");

  sourceContext.fillStyle = "#FFFFFF";
  sourceContext.fillRect(0, 0, renderWidth, renderHeight);
  sourceContext.imageSmoothingEnabled = true;
  sourceContext.imageSmoothingQuality = "high";
  source.draw(sourceContext, renderWidth, renderHeight);

  const pixels = sourceContext.getImageData(0, 0, renderWidth, renderHeight).data;
  let minX = renderWidth;
  let minY = renderHeight;
  let maxX = -1;
  let maxY = -1;

  // A white-card supplier image can contain a very small product in a large
  // white square. Find the visible object while tolerating white background.
  for (let y = 0; y < renderHeight; y += 2) {
    for (let x = 0; x < renderWidth; x += 2) {
      const offset = (y * renderWidth + x) * 4;
      const alpha = pixels[offset + 3];
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      if (alpha < 24 || (red > 246 && green > 246 && blue > 246)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  const hasVisibleObject = maxX >= minX && maxY >= minY;
  const contentWidth = hasVisibleObject ? maxX - minX + 1 : renderWidth;
  const contentHeight = hasVisibleObject ? maxY - minY + 1 : renderHeight;
  const contentRatio = hasVisibleObject
    ? Math.max(contentWidth / renderWidth, contentHeight / renderHeight)
    : 1;

  const needsFit =
    force ||
    source.width !== PRODUCT_CANVAS_SIZE ||
    source.height !== PRODUCT_CANVAS_SIZE ||
    contentRatio < 0.82;

  if (!needsFit) {
    return {
      dataUrl: "",
      changed: false,
      contentRatio,
      sourceWidth: source.width,
      sourceHeight: source.height,
    };
  }

  const padding = hasVisibleObject
    ? Math.max(8, Math.round(Math.max(contentWidth, contentHeight) * 0.06))
    : 0;
  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropRight = Math.min(renderWidth, maxX + 1 + padding);
  const cropBottom = Math.min(renderHeight, maxY + 1 + padding);
  const cropWidth = Math.max(1, cropRight - cropX);
  const cropHeight = Math.max(1, cropBottom - cropY);

  const canvas = document.createElement("canvas");
  canvas.width = PRODUCT_CANVAS_SIZE;
  canvas.height = PRODUCT_CANVAS_SIZE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Görsel işlenemedi.");

  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, PRODUCT_CANVAS_SIZE, PRODUCT_CANVAS_SIZE);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";

  const scale = Math.min(PRODUCT_TARGET_SIZE / cropWidth, PRODUCT_TARGET_SIZE / cropHeight);
  const drawWidth = Math.max(1, Math.round(cropWidth * scale));
  const drawHeight = Math.max(1, Math.round(cropHeight * scale));
  const drawX = Math.round((PRODUCT_CANVAS_SIZE - drawWidth) / 2);
  const drawY = Math.round((PRODUCT_CANVAS_SIZE - drawHeight) / 2);

  context.drawImage(
    sourceCanvas,
    cropX,
    cropY,
    cropWidth,
    cropHeight,
    drawX,
    drawY,
    drawWidth,
    drawHeight,
  );

  return {
    dataUrl: encodeProductCanvas(canvas),
    changed: true,
    contentRatio,
    sourceWidth: source.width,
    sourceHeight: source.height,
  };
}

/** Product uploads are normalized to 1600x1600 and auto-fit inside the white square. */
export async function fileToProductDataUrl(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Ürün görseli JPG, PNG veya WebP olmalıdır.");
  }
  if (file.size > 15 * 1024 * 1024) throw new Error("Görsel en fazla 15 MB olabilir.");

  const source = await loadImageSource(file);
  try {
    return renderProductCanvas(source, true).dataUrl;
  } finally {
    source.cleanup();
  }
}

/** Auto-fits an existing product image only when its object is too small or its canvas is not 1600x1600. */
export async function normalizeProductImageUrl(url: string): Promise<ProductImageNormalization> {
  const value = String(url || "").trim();
  if (!value) throw new Error("Ürün görseli bulunamadı.");

  const response = await fetch(new URL(value, window.location.href).toString(), {
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Ürün görseli okunamadı (" + response.status + ").");

  const source = await loadImageSource(await response.blob());
  try {
    return renderProductCanvas(source, false);
  } finally {
    source.cleanup();
  }
}
