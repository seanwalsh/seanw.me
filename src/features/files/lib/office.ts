import path from "node:path";
import { decode } from "@/features/files/lib/archive";
import { coverThumbnails } from "@/features/files/lib/thumbs";
import { openZip, type ZipSource } from "@/features/files/lib/zip";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_XML_BYTES = 2 * 1024 * 1024;

export type OfficeInfo = {
  thumbs: { thumbSm: Buffer; thumbMd: Buffer } | null;
  /** Facts worth showing on the detail page. */
  metadata: Record<string, string | number>;
};

/** The text of the first `<tag>` (any namespace prefix), tags stripped, or "". */
function element(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`, "i"));
  return m ? decode(m[1].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim().slice(0, 200) : "";
}

const count = (value: string | undefined) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/**
 * A zipped office file: Word, Excel and PowerPoint (OOXML), OpenDocument, or iWork. Reads the preview
 * image the app saved inside it, if it saved one, plus the author and page or slide count. Word only
 * saves a preview when "Save thumbnail" is on; OpenDocument and iWork always do.
 */
export async function processOffice(source: ZipSource): Promise<OfficeInfo> {
  const zip = await openZip(source);
  try {
    const byLower = new Map(zip.entries.map((e) => [e.fileName.toLowerCase(), e]));
    const read = async (name: string, max: number) => {
      const entry = byLower.get(name.toLowerCase());
      return entry ? zip.read(entry, max) : null;
    };
    const text = async (name: string) => (await read(name, MAX_XML_BYTES))?.toString("utf8") ?? "";

    const metadata: Record<string, string | number> = {};
    const previews: string[] = [];

    const rels = await text("_rels/.rels");
    if (rels || byLower.has("[content_types].xml")) {
      // OOXML. The package's relationships name the thumbnail part, which may be JPEG, PNG, EMF or WMF.
      const thumbRel = [...rels.matchAll(/<Relationship\b[^>]*>/gi)]
        .map((m) => m[0])
        .find((tag) => /Type\s*=\s*["'][^"']*\/metadata\/thumbnail["']/i.test(tag));
      const target = thumbRel?.match(/Target\s*=\s*["']([^"']+)["']/i)?.[1];
      if (target) previews.push(path.posix.normalize(target.replace(/^\//, "")));
      previews.push("docProps/thumbnail.jpeg", "docProps/thumbnail.png");

      const core = await text("docProps/core.xml");
      const author = element(core, "creator");
      if (author) metadata.Author = author;
      const app = await text("docProps/app.xml");
      const pages = count(element(app, "Pages"));
      const slides = count(element(app, "Slides"));
      if (pages) metadata.Pages = pages;
      if (slides) metadata.Slides = slides;
    } else if (byLower.has("meta.xml") || byLower.has("thumbnails/thumbnail.png")) {
      // OpenDocument.
      previews.push("Thumbnails/thumbnail.png");
      const meta = await text("meta.xml");
      const author = element(meta, "initial-creator") || element(meta, "creator");
      if (author) metadata.Author = author;
      const stats = meta.match(/<meta:document-statistic\b[^>]*>/i)?.[0] ?? "";
      const pages = count(stats.match(/meta:page-count\s*=\s*["'](\d+)["']/i)?.[1]);
      if (pages) metadata.Pages = pages;
    } else {
      // iWork: newer files have preview.jpg at the top, older ones a QuickLook folder.
      previews.push("preview.jpg", "preview-web.jpg", "QuickLook/Thumbnail.jpg", "preview-micro.jpg");
    }

    let thumbs: OfficeInfo["thumbs"] = null;
    for (const name of [...new Set(previews)]) {
      const bytes = await read(name, MAX_IMAGE_BYTES);
      if (!bytes) continue;
      try {
        thumbs = await coverThumbnails(bytes);
        break;
      } catch {
        // EMF/WMF or a broken image: sharp can't read it, so try the next one
      }
    }
    return { thumbs, metadata };
  } finally {
    zip.close();
  }
}
