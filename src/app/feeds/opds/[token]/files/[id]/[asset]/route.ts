import { originalKey, hasThumbnail, thumbKey } from "@/lib/files/shared";
import { presignView } from "@/lib/files/s3";
import { loadFeed, loadFeedFile } from "@/lib/opds/feed";
import { opdsNotFound, QUIET } from "@/lib/opds/response";

export const dynamic = "force-dynamic";

/** Redirects to a short-lived S3 link, so the bucket stays private and big files never pass through the server. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string; id: string; asset: string }> }) {
  const { token, id, asset } = await params;
  const feed = await loadFeed(token);
  const file = feed && (await loadFeedFile(feed.id, id));
  if (!file) return opdsNotFound();

  let url: string;
  if (asset === "download") url = await presignView(originalKey(file.hash, file.original_filename), file.original_filename);
  else if ((asset === "cover" || asset === "thumbnail") && hasThumbnail(file)) url = await presignView(thumbKey(file.hash, asset === "cover" ? "md" : "sm"));
  else return opdsNotFound();

  return new Response(null, { status: 302, headers: { ...QUIET, Location: url } });
}
