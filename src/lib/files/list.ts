import "server-only";
import type { ListItem } from "@/components/files/file-list";
import { presignView } from "@/lib/files/s3";
import { formatBytes, IMAGE_TYPES, thumbKey, type FileRow } from "@/lib/files/shared";
import { formatDate } from "@/lib/format";

export function toListItems(rows: FileRow[], tagHref: (tag: string) => string): Promise<ListItem[]> {
  return Promise.all(
    rows.map(async (f) => ({
      id: f.id,
      title: f.title,
      originalFilename: f.original_filename,
      type: IMAGE_TYPES[f.mime_type] ?? f.mime_type,
      size: formatBytes(f.size_bytes),
      dimensions: `${f.width} × ${f.height}`,
      added: formatDate(f.created_at),
      tags: f.tags.map((name) => ({ name, href: tagHref(name) })),
      thumbUrl: await presignView(thumbKey(f.hash, "sm")),
    })),
  );
}
