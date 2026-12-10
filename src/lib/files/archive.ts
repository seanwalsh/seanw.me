import path from "node:path";
import type yauzl from "yauzl";
import { coverThumbnails } from "@/lib/files/thumbs";
import { openZip, type OpenZip, type ZipSource } from "@/lib/files/zip";

const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_XML_BYTES = 2 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);
const natural = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

export type Cover = {
  thumbSm: Buffer;
  thumbMd: Buffer;
  /** Facts worth showing on the detail page. */
  metadata: Record<string, string | number>;
};

/** Makes thumbnails from the first of these entries that decodes as an image. */
async function firstDecodable(zip: OpenZip, candidates: yauzl.Entry[]) {
  for (const entry of candidates.slice(0, 3)) {
    const bytes = await zip.read(entry, MAX_IMAGE_BYTES);
    if (!bytes) continue;
    try {
      return await coverThumbnails(bytes);
    } catch {
      // not an image after all: try the next page
    }
  }
  return null;
}

/** A comic book archive: the first page is the cover, and the page count is the number of images. */
export async function processCbz(source: ZipSource): Promise<Cover> {
  const zip = await openZip(source);
  try {
    const pages = zip.entries
      .filter((e) => {
        const name = e.fileName;
        return !name.endsWith("/") && !name.startsWith("__MACOSX/") && !path.basename(name).startsWith(".") && IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase());
      })
      .sort((a, b) => natural.compare(a.fileName, b.fileName));
    if (!pages.length) throw new Error("No pages found");
    const thumbs = await firstDecodable(zip, pages);
    if (!thumbs) throw new Error("The first pages aren't readable images");
    return { ...thumbs, metadata: { Pages: pages.length } };
  } finally {
    zip.close();
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, dec, hex, name) =>
    dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (ENTITIES[name] ?? m),
  );

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3]);
  return out;
}

/** The OPF paths are relative to the OPF file and may be URL-encoded. */
function resolve(opfPath: string, href: string): string {
  let clean = href.split("#")[0];
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // keep it as written
  }
  return path.posix.normalize(path.posix.join(path.posix.dirname(opfPath), clean));
}

/** An EPUB: the cover image named by its package file, and the author. */
export async function processEpub(source: ZipSource): Promise<Cover> {
  const zip = await openZip(source);
  try {
    const byName = new Map(zip.entries.map((e) => [e.fileName, e]));
    const byLower = new Map(zip.entries.map((e) => [e.fileName.toLowerCase(), e]));
    const find = (name: string) => byName.get(name) ?? byLower.get(name.toLowerCase());
    const text = async (name: string) => {
      const entry = find(name);
      return entry ? ((await zip.read(entry, MAX_XML_BYTES))?.toString("utf8") ?? null) : null;
    };

    const container = await text("META-INF/container.xml");
    const opfPath = container?.match(/<rootfile\b[^>]*>/i)?.[0] && attributes(container.match(/<rootfile\b[^>]*>/i)![0])["full-path"];
    const opf = opfPath ? await text(opfPath) : null;
    if (!opfPath || !opf) throw new Error("Not a readable EPUB");

    const items = [...opf.matchAll(/<(?:\w+:)?item\b[^>]*>/gi)].map((m) => attributes(m[0]));
    const metas = [...opf.matchAll(/<(?:\w+:)?meta\b[^>]*>/gi)].map((m) => attributes(m[0]));
    const images = items.filter((i) => i["media-type"]?.startsWith("image/") && i.href);
    const coverId = metas.find((m) => m.name === "cover")?.content;
    const ordered = [
      images.find((i) => i.properties?.split(/\s+/).includes("cover-image")),
      images.find((i) => coverId && i.id === coverId),
      images.find((i) => /cover/i.test(`${i.id} ${i.href}`)),
      ...images,
    ].filter((i): i is Record<string, string> => !!i);

    const candidates = [...new Set(ordered.map((i) => resolve(opfPath, i.href)))]
      .map(find)
      .filter((e): e is yauzl.Entry => !!e);
    const thumbs = await firstDecodable(zip, candidates);
    if (!thumbs) throw new Error("No cover image found");

    const author = opf.match(/<dc:creator\b[^>]*>([\s\S]*?)<\/dc:creator>/i)?.[1];
    const clean = author ? decode(author.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim().slice(0, 200) : "";
    return { ...thumbs, metadata: clean ? { Author: clean } : {} };
  } finally {
    zip.close();
  }
}
