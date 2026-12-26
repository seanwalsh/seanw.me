"use client";

import { useRef } from "react";

/**
 * "Go to page [n] of 26" and the page-size menu, as one GET form so it works like the links around it.
 * Out-of-range numbers are clamped rather than rejected.
 */
export function PageJump({
  action,
  params,
  page,
  pages,
  perPage,
  perPageOptions,
}: {
  action: string;
  params: Record<string, string | undefined>;
  page: number;
  pages: number;
  perPage: number;
  perPageOptions: readonly number[];
}) {
  const form = useRef<HTMLFormElement>(null);
  const pageInput = useRef<HTMLInputElement>(null);

  return (
    <form
      ref={form}
      action={action}
      // We clamp out-of-range pages ourselves instead of the browser blocking the submit.
      noValidate
      className="flex items-center gap-3"
      onSubmit={() => {
        const el = pageInput.current;
        if (!el) return;
        const n = Math.round(Number(el.value));
        el.value = String(Number.isFinite(n) ? Math.min(Math.max(n, 1), pages) : page);
      }}
    >
      {Object.entries(params).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
      {pages > 1 && (
        <label className="flex items-center gap-2 text-muted">
          Go to page
          <input
            ref={pageInput}
            key={page}
            name="page"
            type="number"
            inputMode="numeric"
            min={1}
            max={pages}
            defaultValue={page}
            className="input w-16 px-2 py-1.5 text-center tabular-nums"
            onFocus={(e) => e.target.select()}
          />
          <span className="whitespace-nowrap">of {pages}</span>
        </label>
      )}
      <label className="flex items-center gap-2 text-muted">
        <span className="sr-only">Files per page</span>
        <select
          name="per"
          defaultValue={perPage}
          className="input w-auto py-1.5"
          onChange={() => {
            // A new page size starts again from page 1.
            if (pageInput.current) pageInput.current.value = "1";
            form.current?.requestSubmit();
          }}
        >
          {perPageOptions.map((n) => (
            <option key={n} value={n}>
              {n} per page
            </option>
          ))}
        </select>
      </label>
      {pages > 1 && (
        <button type="submit" className="btn-secondary py-1.5">
          Go
        </button>
      )}
    </form>
  );
}
