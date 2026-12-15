"use client";

import { useState } from "react";

type Props = {
  kind: "pdf" | "audio" | "video";
  src: string;
  title: string;
  /** The thumbnail shown until the preview is asked for. */
  poster: string | null;
  size: string;
};

/**
 * Nothing is fetched from the original until the button is pressed, so editing a title or tags
 * doesn't pull down a file that may be hundreds of megabytes.
 */
export function ClickToPreview({ kind, src, title, poster, size }: Props) {
  const [open, setOpen] = useState(false);
  const noun = kind === "pdf" ? "PDF" : kind;

  if (open) {
    return (
      <div className="w-full space-y-2">
        {kind === "pdf" && <iframe src={src} title={title} className="h-[70vh] w-full rounded-md" />}
        {kind === "audio" && <audio controls autoPlay src={src} className="w-full" />}
        {kind === "video" && <video controls autoPlay src={src} className="max-h-[70vh] w-full rounded-md" />}
        <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>
          Close preview
        </button>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col items-center gap-3">
      {poster && (
        // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, already a thumbnail
        <img src={poster} alt={title} className="max-h-[70vh] max-w-full rounded-md" />
      )}
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Preview {noun} ({size})
      </button>
    </div>
  );
}
