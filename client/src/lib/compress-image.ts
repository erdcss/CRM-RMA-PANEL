async function loadImageSource(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, width, height) => {
          ctx.drawImage(bitmap, 0, 0, width, height);
          bitmap.close();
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

/** Product uploads are normalized to 1600 × 1600 without cropping or stretching. */
export async function fileToProductDataUrl(file: File): Promise<string> {
  if (!["image/jpeg","image/png","image/webp"].includes(file.type))
    throw new Error("Ürün görseli JPG, PNG veya WebP olmalıdır.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Görsel en fazla 15 MB olabilir.");
  const source = await loadImageSource(file);
  try {
    if (!source.width || !source.height) throw new Error("Görsel boyutu okunamadı.");
    const scale = 1600 / Math.max(source.width, source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1600;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Görsel işlenemedi.");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0,0,1600,1600);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    ctx.translate((1600 - width) / 2, (1600 - height) / 2);
    source.draw(ctx,width,height);
    ctx.restore();
    for (const quality of [0.95,0.90,0.85,0.75,0.65,0.50]) {
      const result = canvas.toDataURL("image/jpeg",quality);
      if (result.startsWith("data:image/jpeg;base64,") && result.length <= 3_000_000) return result;
    }
    throw new Error("Görsel kalite korunarak 3 MB sınırına indirilemedi.");
  } finally { source.cleanup(); }
}
