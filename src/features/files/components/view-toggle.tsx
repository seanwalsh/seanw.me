"use client";

import { useOptimistic, useTransition } from "react";
import { setFilesView } from "@/features/files/lib/actions";
import type { FilesView } from "@/features/files/lib/shared";

const ICONS: Record<FilesView, React.ReactNode> = {
  list: (
    <path d="M3 4h10M3 8h10M3 12h10" />
  ),
  grid: (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
      <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
      <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
    </>
  ),
};

/** List or grid, as a two-button segmented control. Remembered per browser. */
export function ViewToggle({ view }: { view: FilesView }) {
  const [pending, start] = useTransition();
  const [shown, setShown] = useOptimistic(view);

  return (
    <div role="group" aria-label="View" className="inline-flex rounded-lg border border-border bg-card p-0.5" aria-busy={pending}>
      {(["list", "grid"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={shown === v}
          className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm transition ${
            shown === v ? "bg-subtle font-medium text-fg" : "text-muted hover:text-fg"
          }`}
          onClick={() =>
            start(async () => {
              setShown(v);
              await setFilesView(v);
            })
          }
        >
          <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            {ICONS[v]}
          </svg>
          {v === "list" ? "List" : "Grid"}
        </button>
      ))}
    </div>
  );
}
