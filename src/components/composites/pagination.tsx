import Link from "next/link";
import { PageGapMenu } from "@/components/composites/page-gap-menu";
import { PageJump } from "@/components/composites/page-jump";

/** Page numbers to show: first, last, and `around` either side of the current page, with `null` for a gap. */
export function pageWindow(page: number, pages: number, around = 2): (number | null)[] {
  const shown = [...new Set([1, pages, ...Array.from({ length: around * 2 + 1 }, (_, i) => page - around + i)])]
    .filter((p) => p >= 1 && p <= pages)
    .sort((a, b) => a - b);
  const out: (number | null)[] = [];
  for (const p of shown) {
    const prev = out.at(-1);
    // A gap that would hide a single page shows that page instead.
    if (typeof prev === "number" && p - prev === 2) out.push(prev + 1);
    else if (typeof prev === "number" && p - prev > 2) out.push(null);
    out.push(p);
  }
  return out;
}

/** The pages a gap at `i` stands for: everything between its neighbours. */
function gapPages(shown: (number | null)[], i: number): number[] {
  const from = (shown[i - 1] as number) + 1;
  const to = (shown[i + 1] as number) - 1;
  return Array.from({ length: to - from + 1 }, (_, k) => from + k);
}

const box = "inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm tabular-nums";

/**
 * "Showing 51–100 of 1,269", numbered pages with gaps, Go to page and a page-size menu.
 * `href` builds the link for a page; `params` are the other search params, kept by the form
 * (leave out `page` and `per`, which the form sets itself).
 */
export function Pagination({
  page,
  pages,
  total,
  perPage,
  perPageOptions,
  href,
  action,
  params,
  noun = ["item", "items"],
}: {
  page: number;
  pages: number;
  total: number;
  perPage: number;
  perPageOptions: readonly number[];
  href: (page: number) => string;
  action: string;
  params: Record<string, string | undefined>;
  noun?: [string, string];
}) {
  if (total === 0) return null;
  const first = (page - 1) * perPage + 1;
  const last = Math.min(page * perPage, total);
  const fmt = (n: number) => n.toLocaleString("en-US");
  const shown = pageWindow(page, pages);

  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-sm">
      <p className="text-muted">
        Showing <span className="text-fg tabular-nums">{fmt(first)}–{fmt(last)}</span> of {fmt(total)} {total === 1 ? noun[0] : noun[1]}
      </p>

      {pages > 1 && (
        <ul className="flex items-center gap-1">
          <li>
            {page > 1 ? (
              <Link href={href(page - 1)} className={`${box} btn-ghost`} aria-label="Previous page">
                ‹
              </Link>
            ) : (
              <span className={`${box} text-muted/40`} aria-hidden>
                ‹
              </span>
            )}
          </li>
          {shown.map((p, i) =>
            p === null ? (
              <li key={`gap-${i}`}>
                <PageGapMenu className={box} pages={gapPages(shown, i).map((g) => ({ page: g, href: href(g) }))} />
              </li>
            ) : (
              <li key={p}>
                <Link
                  href={href(p)}
                  aria-current={p === page ? "page" : undefined}
                  aria-label={`Page ${p}`}
                  className={`${box} ${p === page ? "border border-accent bg-accent/10 font-semibold text-fg" : "btn-ghost"}`}
                >
                  {p}
                </Link>
              </li>
            ),
          )}
          <li>
            {page < pages ? (
              <Link href={href(page + 1)} className={`${box} btn-ghost`} aria-label="Next page">
                ›
              </Link>
            ) : (
              <span className={`${box} text-muted/40`} aria-hidden>
                ›
              </span>
            )}
          </li>
        </ul>
      )}

      <PageJump action={action} params={params} page={page} pages={pages} perPage={perPage} perPageOptions={perPageOptions} />
    </nav>
  );
}
