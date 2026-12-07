/**
 * Prepares a photo for upload: resized in the browser and re-encoded as JPEG. Re-encoding drops
 * the camera's metadata (EXIF), including GPS location. Phone rotation is applied first.
 */
export async function preparePhoto(file: File): Promise<{ large: Blob; small: Blob; width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`${file.name}: this browser can't read that image. Try a JPEG or PNG.`);
  }
  const large = await encode(bitmap, 1600, 0.85);
  const small = await encode(bitmap, 480, 0.8);
  bitmap.close();
  return { large: large.blob, small: small.blob, width: large.width, height: large.height };
}

async function encode(bitmap: ImageBitmap, maxEdge: number, quality: number) {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't process the photo");
  ctx.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error("Couldn't process the photo");
  return { blob, width, height };
}
