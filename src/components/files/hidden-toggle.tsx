"use client";

import { useTransition } from "react";
import { setShowHidden } from "@/app/tycho/(admin)/files/actions";

/** The one setting that shows or hides hidden files everywhere in Files. */
export function HiddenToggle({ shown }: { shown: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={shown}
      disabled={pending}
      className={`btn-ghost ${shown ? "text-fg" : ""}`}
      onClick={() => start(() => setShowHidden(!shown))}
    >
      <span aria-hidden>{shown ? "◉" : "○"}</span> Hidden files: {shown ? "shown" : "hidden"}
    </button>
  );
}
