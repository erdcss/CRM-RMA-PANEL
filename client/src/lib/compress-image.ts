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


/** Product uploads always use a 1600 × 1600 canvas, without stretching or cropping. */
export async function fileToProductSquareDataUrl(file: File): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Yalnızca PNG, JPG ve WebP görseller desteklenir.");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Görsel 15 MB sınırını aşıyor.");
  }
  const source = await loadImageSource(file);
  try {
    if (!source.width || !source.height) throw new Error("Görsel boyutu okunamadı.");
    const size = 1600;
    const scale = size / Math.max(source.width, source.height);
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Görsel işlenemedi.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    ctx.translate((size - width) / 2, (size - height) / 2);
    source.draw(ctx, width, height);
    ctx.restore();
    // Prefer high quality while respecting the API's 3 million character data URL limit.
    for (const quality of [0.95, 0.9, 0.85, 0.75, 0.65, 0.5]) {
      const result = canvas.toDataURL("image/jpeg", quality);
      if (result.startsWith("data:image/jpeg;base64,") && result.length <= 3_000_000) {
        return result;
      }
    }
    throw new Error("Görsel 1600 × 1600 piksel olarak kaydedilemedi. Farklı bir görsel deneyin.");
  } finally {
    source.cleanup();
  }
}
