import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";

// Fonts and decoders pdf.js reads from disk. next.config.ts ships these with the server.
const ASSETS = path.join(process.cwd(), "node_modules/pdfjs-dist");

/**
 * Renders page one of a PDF into the same two thumbnails images get. Given a URL, only the byte
 * ranges that page needs are fetched, so a large PDF is never downloaded whole.
 */
export async function processPdf(source: Buffer | { url: string }): Promise<{ pages: number; thumbSm: Buffer; thumbMd: Buffer }> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    ...("url" in source
      ? { url: source.url, rangeChunkSize: 1024 * 1024, disableAutoFetch: true, disableStream: true }
      : { data: new Uint8Array(source) }), // a copy: pdf.js takes ownership of the array
    standardFontDataUrl: `${ASSETS}/standard_fonts/`,
    cMapUrl: `${ASSETS}/cmaps/`,
    cMapPacked: true,
    wasmUrl: `${ASSETS}/wasm/`,
    isEvalSupported: false,
    // Decoding a scanned page's huge image peaks near 1.7 GB, and the server has 1 GB: the whole
    // invocation dies and the file is never recorded. Larger images are left out of the thumbnail.
    maxImageSize: 8 * 1024 * 1024,
    verbosity: 0,
  });
  // Give up before the web request times out; the file is then kept without a thumbnail.
  const timer = setTimeout(() => void task.destroy(), 20_000);
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1200 / Math.max(size.width, size.height) });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      viewport,
      background: "#ffffff",
    }).promise;
    const png = await canvas.encode("png");
    const [thumbSm, thumbMd] = await Promise.all([
      sharp(png).resize(160, 160, { fit: "cover", position: "top" }).webp({ quality: 75 }).toBuffer(),
      sharp(png).resize(800, 800, { fit: "inside" }).webp({ quality: 80 }).toBuffer(),
    ]);
    return { pages: doc.numPages, thumbSm, thumbMd };
  } finally {
    clearTimeout(timer);
    await task.destroy();
  }
}
