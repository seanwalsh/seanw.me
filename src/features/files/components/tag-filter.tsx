"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";

/**
 * The tag filter as one button in the filter bar. Opens a searchable checklist with the ticked
 * tags pinned first; each tick updates `?tags=` straight away and the list stays open.
 */
export function TagFilter({ tags, active }: { tags: string[]; active: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  // Ticks show at once; the URL catches up when the navigation lands.
  const [chosen, setChosen] = useState(active);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();

  const activeKey = active.join(",");
  useEffect(() => setChosen(active), [activeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const apply = (next: string[]) => {
    setChosen(next);
    const sp = new URLSearchParams(params);
    sp.delete("page");
    if (next.length) sp.set("tags", next.join(","));
    else sp.delete("tags");
    const qs = sp.toString();
    start(() => router.push(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false }));
  };
  const toggle = (tag: string) => apply(chosen.includes(tag) ? chosen.filter((t) => t !== tag) : [...chosen, tag]);

  const query = text.trim().toLowerCase().replace(/^#/, "");
  const matches = tags
    .filter((t) => t.includes(query))
    .sort((a, b) => Number(chosen.includes(b)) - Number(chosen.includes(a)) || Number(b.startsWith(query)) - Number(a.startsWith(query)));

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.stopPropagation();
        setOpen(false);
        button.current?.focus();
      }}
    >
      <span className="label" aria-hidden>
        Tags
      </span>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        className={`input flex min-w-32 cursor-pointer items-center justify-between gap-2 text-left ${chosen.length ? "border-accent" : ""}`}
        onClick={() => setOpen(!open)}
      >
        <span>
          <span className="sr-only">Filter by tags: </span>
          {chosen.length ? `${chosen.length} selected` : "Any tag"}
        </span>
        <span aria-hidden className="text-xs text-muted">
          ▾
        </span>
      </button>

      {open && (
        <div id={`${id}-panel`} className="card absolute right-0 z-20 mt-1 w-72 shadow-lg sm:left-0 sm:right-auto">
          <div className="border-b border-border p-2">
            <input
              ref={search}
              type="search"
              aria-label="Search tags"
              placeholder={`Search ${tags.length} tags`}
              className="input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter ticks the top match, so typing a tag and pressing Enter filters by it.
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (matches[0]) toggle(matches[0]);
                  setText("");
                }
              }}
            />
          </div>
          <fieldset className="max-h-72 overflow-y-auto py-1 text-sm">
            <legend className="sr-only">Tags</legend>
            {matches.map((t) => (
              <label key={t} className="flex min-h-8 cursor-pointer items-center gap-2 px-3 py-1 hover:bg-subtle">
                <input type="checkbox" checked={chosen.includes(t)} onChange={() => toggle(t)} />
                <span className="truncate">#{t}</span>
              </label>
            ))}
            {matches.length === 0 && <p className="px-3 py-2 text-muted">No tags match “{text.trim()}”.</p>}
          </fieldset>
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-xs text-muted">
            <span role="status">{pending ? "Updating…" : chosen.length ? `Files with all ${chosen.length} tags` : `${tags.length} tags`}</span>
            {chosen.length > 0 && (
              <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={() => apply([])}>
                Clear
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
