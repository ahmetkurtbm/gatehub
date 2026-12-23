const MAX_SIDE = 1920;
const MAX_BYTES = 1024 * 1024;

/** Resmi tarayıcıda küçültüp JPG yapar; sunucudaki 1 MB sınırına sığana kadar kaliteyi düşürür. Açılamayan dosyada null döner. */
export async function shrinkImage(file: Blob): Promise<Blob | null> {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d")!;
  // JPG'de saydamlık yoktur; boş yerler siyah değil beyaz olsun.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  let result: Blob | null = null;
  for (const quality of [0.82, 0.65, 0.45]) {
    result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!result || result.size <= MAX_BYTES) break;
  }
  return result;
}
