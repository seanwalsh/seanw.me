"use client";

import { CopyButton } from "@/components/primitives/copy-button";

/** A feed's secret link: selects itself when focused, and copies on request. */
export function FeedLink({ url, name }: { url: string; name: string }) {
  return (
    <>
      <input
        readOnly
        aria-label={`Feed link for ${name}`}
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="input min-w-0 flex-1 font-mono text-xs"
      />
      <CopyButton text={url} label="Copy link" />
    </>
  );
}
