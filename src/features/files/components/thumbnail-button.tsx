"use client";

import { useState, useTransition } from "react";
import { generateThumbnail } from "@/features/files/lib/actions";

/** Makes the thumbnail, or makes it again when the current one is wrong (say, a blank cover). */
export function ThumbnailButton({ id, exists }: { id: string; exists: boolean }) {
  const [result, setResult] = useState<{ error?: string }>();
  const [pending, start] = useTransition();
  return (
    <div className="text-center">
      <button
        type="button"
        className={exists ? "btn-ghost text-sm" : "btn-secondary"}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setResult(undefined);
            setResult(await generateThumbnail(id));
          })
        }
      >
        {pending ? "Making thumbnail…" : exists ? "Regenerate thumbnail" : "Generate thumbnail"}
      </button>
      {result && (
        <p role={result.error ? "alert" : "status"} className={`mt-2 text-sm ${result.error ? "text-danger" : "text-muted"}`}>
          {result.error ?? "Thumbnail updated."}
        </p>
      )}
    </div>
  );
}
