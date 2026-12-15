import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { formatNumber, shortDisplay } from "@/lib/format";
import { getStats, RANGES, type RangeKey } from "@/features/links/lib/stats";
import { Analytics } from "@/features/links/components/analytics";
import { RangePicker } from "@/features/links/components/range-picker";
import { Stat } from "@/features/links/components/stat";

/** Click analytics for every link: range picker, headline numbers, chart, breakdowns and top links. */
export async function LinksOverview({
  range,
  basePath,
  params,
}: {
  range: RangeKey;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  const { supabase } = await requireAdmin();
  const [stats, all, active] = await Promise.all([
    getStats(range),
    supabase.from("links").select("id", { count: "exact", head: true }),
    supabase.from("links").select("id", { count: "exact", head: true }).eq("archived", false),
  ]);
  const totalLinks = all.count ?? 0;
  if (totalLinks === 0) return null;

  return (
    <section aria-label="Analytics" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Analytics</h2>
        <RangePicker current={range} basePath={basePath} params={params} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Clicks" value={formatNumber(stats.total)} hint={RANGES[range].label} />
        <Stat label="QR scans" value={formatNumber(stats.qr)} hint={RANGES[range].label} />
        <Stat label="Active links" value={formatNumber(active.count ?? 0)} hint={`${formatNumber(totalLinks)} total`} />
        <Stat label="Bot visits filtered" value={formatNumber(stats.bots)} hint="Link previews and crawlers" />
      </div>

      <Analytics stats={stats} />

      <section className="card p-5">
        <h3 className="text-sm font-semibold">Top links</h3>
        {stats.top_links.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No clicks in this range.</p>
        ) : (
          <ol className="mt-3 divide-y divide-border">
            {stats.top_links.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                <Link href={`/tycho/links/${l.id}`} className="min-w-0 hover:underline">
                  <span className="block truncate font-medium">{l.title || shortDisplay(l.slug)}</span>
                  <span className="block truncate font-mono text-xs text-accent">{shortDisplay(l.slug)}</span>
                </Link>
                <span className="tabular-nums text-muted">{formatNumber(l.clicks)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </section>
  );
}
