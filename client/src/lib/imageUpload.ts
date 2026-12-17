export async function compressImageFile(file: File, maxDim = 600): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please select a valid image file (PNG, JPG, WebP, etc.).");
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error("Image file is too large (maximum 15 MB).");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== "string") {
        reject(new Error("Invalid image data."));
        return;
      }
      // Keep SVG as-is
      if (file.type === "image/svg+xml") {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const preserveAlpha = file.type === "image/png" || file.type === "image/webp";
        const outType = preserveAlpha ? "image/png" : "image/jpeg";
        resolve(canvas.toDataURL(outType, 0.82));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
