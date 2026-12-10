import { loadFeed, loadFiles } from "@/lib/opds/feed";
import { jsonFeed, OPDS_JSON } from "@/lib/opds/render";
import { opdsNotFound, QUIET } from "@/lib/opds/response";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const feed = await loadFeed(token);
  if (!feed) return opdsNotFound();
  const page = await loadFiles(feed.id, Number(new URL(request.url).searchParams.get("page")));
  return new Response(JSON.stringify(jsonFeed(token, feed, page)), {
    headers: { ...QUIET, "Content-Type": `${OPDS_JSON}; charset=utf-8` },
  });
}
