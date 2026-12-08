"use client";

import { useState, useTransition } from "react";
import { generatePdfThumbnail } from "@/app/tycho/(admin)/files/actions";

export function PdfThumbnailButton({ id }: { id: string }) {
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <div className="text-center">
      <button
        type="button"
        className="btn-secondary"
        disabled={pending}
        onClick={() => start(async () => setError((await generatePdfThumbnail(id)).error))}
      >
        {pending ? "Generating…" : "Generate thumbnail"}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
