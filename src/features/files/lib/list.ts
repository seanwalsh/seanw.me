import "server-only";
import type { ListItem } from "@/features/files/components/file-list";
import { presignThumb } from "@/features/files/lib/s3";
import { canHaveThumbnail, formatBytes, hasThumbnail, typeOfMime, type FileRow } from "@/features/files/lib/shared";
import { formatDate } from "@/lib/format";

/** `thumb` picks the 160 px square (list) or the up-to-800 px cover (grid). */
export function toListItems(rows: FileRow[], tagHref: (tag: string) => string, thumb: "sm" | "md" = "sm"): Promise<ListItem[]> {
  return Promise.all(
    rows.map(async (f) => ({
      id: f.id,
      title: f.title,
      originalFilename: f.original_filename,
      type: typeOfMime(f.mime_type)?.label ?? f.mime_type,
      size: formatBytes(f.size_bytes),
      dimensions: f.width ? `${f.width} × ${f.height}` : "",
      added: formatDate(f.created_at),
      tags: f.tags.map((name) => ({ name, href: tagHref(name) })),
      hidden: f.hidden,
      canThumbnail: canHaveThumbnail(f.mime_type),
      thumbUrl: hasThumbnail(f) ? await presignThumb(f, thumb) : null,
    })),
  );
}
