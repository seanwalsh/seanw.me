import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import sharp from "sharp";

// Fonts and decoders pdf.js reads from disk. next.config.ts ships these with the server.
const ASSETS = path.join(process.cwd(), "node_modules/pdfjs-dist");

/**
 * pdf.js needs about 27 bytes per pixel to decode a page image, and the server has 1 GB. Images
 * over the limit are left out of the render. Most pages fit the first limit. Comics often have a
 * single cover scan of 10–15 MP, which renders blank under it, so a blank page is tried again with
 * the second (about 430 MB at the top). A 60 MP scan, which once took 1.7 GB, stays out.
 */
const IMAGE_LIMITS = [8 * 1024 * 1024, 16 * 1024 * 1024];
/** A blank first page is common (a white inside cover); after it, try the next pages. */
const PAGES_TO_TRY = 3;
/** Below this standard deviation in every colour channel, a render is one flat colour. */
const BLANK_STDEV = 2;

type Thumbs = { thumbSm: Buffer; thumbMd: Buffer };
type Source = Buffer | { url: string };

function open(source: Source, maxImageSize: number) {
  // Imported here so the module loads only on the server paths that render PDFs.
  return import("pdfjs-dist/legacy/build/pdf.mjs").then(({ getDocument }) =>
    getDocument({
      ...("url" in source
        ? { url: source.url, rangeChunkSize: 1024 * 1024, disableAutoFetch: true, disableStream: true }
        : { data: new Uint8Array(source) }), // a copy: pdf.js takes ownership of the array
      standardFontDataUrl: `${ASSETS}/standard_fonts/`,
      cMapUrl: `${ASSETS}/cmaps/`,
      cMapPacked: true,
      wasmUrl: `${ASSETS}/wasm/`,
      isEvalSupported: false,
      maxImageSize,
      verbosity: 0,
    }),
  );
}

type PdfDocument = Awaited<Awaited<ReturnType<typeof open>>["promise"]>;

/** Renders one page at 1200 px on its longest side, or null if it comes out one flat colour. */
async function renderPage(doc: PdfDocument, number: number): Promise<Buffer | null> {
  const page = await doc.getPage(number);
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: 1200 / Math.max(size.width, size.height) });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport, background: "#ffffff" }).promise;
  page.cleanup();
  const png = await canvas.encode("png");
  const { channels } = await sharp(png).stats();
  return channels.slice(0, 3).every((c) => c.stdev < BLANK_STDEV) ? null : png;
}

async function thumbnails(png: Buffer): Promise<Thumbs> {
  const [thumbSm, thumbMd] = await Promise.all([
    sharp(png).resize(160, 160, { fit: "cover", position: "top" }).webp({ quality: 75 }).toBuffer(),
    sharp(png).resize(800, 800, { fit: "inside" }).webp({ quality: 80 }).toBuffer(),
  ]);
  return { thumbSm, thumbMd };
}

/**
 * Makes the same two thumbnails images get, from the first page that isn't blank. Given a URL, only
 * the byte ranges those pages need are fetched, so a large PDF is never downloaded whole.
 * `thumbs` is null when every page tried came out blank.
 */
export async function processPdf(source: Source): Promise<{ pages: number; thumbs: Thumbs | null }> {
  // Give up before the web request times out; the file is then kept without a thumbnail.
  const deadline = Date.now() + 20_000;
  let pages = 0;
  for (const [attempt, limit] of IMAGE_LIMITS.entries()) {
    const task = await open(source, limit);
    const timer = setTimeout(() => void task.destroy(), Math.max(0, deadline - Date.now()));
    try {
      const doc = await task.promise;
      pages = doc.numPages;
      // The first limit only gets page 1: a blank page 1 is usually an image over the limit.
      const last = attempt === 0 ? 1 : Math.min(PAGES_TO_TRY, pages);
      for (let n = 1; n <= last; n++) {
        const png = await renderPage(doc, n);
        if (png) return { pages, thumbs: await thumbnails(png) };
      }
    } finally {
      clearTimeout(timer);
      await task.destroy();
    }
  }
  return { pages, thumbs: null };
}
