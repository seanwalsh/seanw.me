import { loadFeed, loadFiles } from "@/lib/opds/feed";
import { atomFeed, jsonFeed, OPDS_JSON } from "@/lib/opds/render";
import { opdsNotFound, QUIET } from "@/lib/opds/response";

export const dynamic = "force-dynamic";

/** OPDS 1.2 by default. A client that asks for application/opds+json gets OPDS 2.0 from the same URL. */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const feed = await loadFeed(token);
  if (!feed) return opdsNotFound();
  const page = await loadFiles(feed.id, Number(new URL(request.url).searchParams.get("page")));

  if (request.headers.get("accept")?.includes(OPDS_JSON)) {
    return new Response(JSON.stringify(jsonFeed(token, feed, page)), {
      headers: { ...QUIET, "Content-Type": OPDS_JSON },
    });
  }
  return new Response(atomFeed(token, feed, page), {
    headers: { ...QUIET, "Content-Type": "application/atom+xml;profile=opds-catalog;kind=acquisition;charset=utf-8" },
  });
}
