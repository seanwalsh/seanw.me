import sharp from "sharp";

/** The two thumbnails every file gets, made from a cover image. The top is kept when cropping to a square. */
export async function coverThumbnails(image: Buffer): Promise<{ thumbSm: Buffer; thumbMd: Buffer }> {
  // A decoded image can be far larger than the file, so refuse anything that could exhaust memory.
  const base = () => sharp(image, { limitInputPixels: 120_000_000, failOn: "none" }).rotate();
  const [thumbSm, thumbMd] = await Promise.all([
    base().resize(160, 160, { fit: "cover", position: "top" }).webp({ quality: 75 }).toBuffer(),
    base().resize(800, 800, { fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(),
  ]);
  return { thumbSm, thumbMd };
}
