"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

/**
 * The "…" in the pager as a button. It opens a grid of the pages it stands for, so any of them
 * is one click away. Opens upward, because the pager sits at the bottom of the page.
 */
export function PageGapMenu({ pages, className }: { pages: { page: number; href: string }[]; className: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const label = `Pages ${pages[0].page}–${pages.at(-1)!.page}`;

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector("a")?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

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
      <button
        ref={button}
        type="button"
        aria-label={`Show ${label.toLowerCase()}`}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        title={label}
        className={`${className} cursor-pointer text-muted hover:bg-subtle hover:text-fg ${open ? "bg-subtle text-fg" : ""}`}
        onClick={() => setOpen(!open)}
      >
        …
      </button>
      {open && (
        <div
          ref={panel}
          id={`${id}-panel`}
          role="group"
          aria-label={label}
          className="card absolute bottom-full left-1/2 z-20 mb-2 w-max max-w-[min(20rem,90vw)] -translate-x-1/2 p-2 shadow-lg"
        >
          <p className="px-1 pb-1.5 text-xs text-muted">{label}</p>
          <ul className="grid max-h-64 grid-cols-6 gap-1 overflow-y-auto">
            {pages.map(({ page, href }) => (
              <li key={page}>
                <Link href={href} className={`${className} btn-ghost w-full`} onClick={() => setOpen(false)}>
                  {page}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
