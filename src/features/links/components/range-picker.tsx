import Link from "next/link";
import { RANGES, type RangeKey } from "@/features/links/lib/stats";

/** Range tabs. `params` are the page's other query params (search, tag, sort...), kept when the range changes. */
export function RangePicker({
  current,
  basePath,
  params = {},
}: {
  current: RangeKey;
  basePath: string;
  params?: Record<string, string | undefined>;
}) {
  const hrefFor = (key: RangeKey) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v && k !== "range" && k !== "page" && k !== "deleted") next.set(k, v);
    next.set("range", key);
    return `${basePath}?${next}`;
  };
  return (
    <nav aria-label="Date range" className="inline-flex rounded-lg border border-border bg-card p-0.5 text-sm">
      {(Object.keys(RANGES) as RangeKey[]).map((key) => (
        <Link
          key={key}
          href={hrefFor(key)}
          aria-current={key === current ? "page" : undefined}
          className={`rounded-md px-2.5 py-1 transition ${
            key === current ? "bg-subtle font-medium text-fg" : "text-muted hover:text-fg"
          }`}
          scroll={false}
        >
          {RANGES[key].label}
        </Link>
      ))}
    </nav>
  );
}
