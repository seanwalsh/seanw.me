import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/action-button";
import { requireAdmin } from "@/lib/auth";
import { presignView } from "@/lib/files/s3";
import { formatBytes, IMAGE_TYPES, originalKey, thumbKey, type Collection, type FileRow } from "@/lib/files/shared";
import { formatDate } from "@/lib/format";
import { addToCollection, removeFromCollection, saveFile, setTrashed } from "../actions";

export const metadata: Metadata = { title: "File" };

export default async function FileDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();

  const [{ data: file }, collectionRows, memberRows] = await Promise.all([
    supabase.from("files").select("*").eq("id", id).maybeSingle<FileRow>(),
    supabase.from("collections").select("id, name").order("name"),
    supabase.from("collection_files").select("collection_id").eq("file_id", id),
  ]);
  if (!file) notFound();

  const collections = (collectionRows.data ?? []) as Collection[];
  const memberOf = new Set((memberRows.data ?? []).map((m) => m.collection_id as string));
  const key = originalKey(file.hash, file.original_filename);
  const [preview, view, download] = await Promise.all([
    presignView(thumbKey(file.hash, "md")),
    presignView(key),
    presignView(key, file.original_filename),
  ]);

  const details: [string, string][] = [
    ["Original filename", file.original_filename],
    ["Type", IMAGE_TYPES[file.mime_type] ?? file.mime_type],
    ["Size", formatBytes(file.size_bytes)],
    ["Dimensions", `${file.width} × ${file.height}`],
    ["Added", formatDate(file.created_at, true)],
    ...Object.entries(file.metadata).map(([k, v]): [string, string] => [k, String(v)]),
  ];

  return (
    <div className="space-y-6">
      <Link href={file.trashed_at ? "/tycho/files/trash" : "/tycho/files"} className="text-sm text-muted hover:text-fg">
        ← {file.trashed_at ? "Trash" : "Files"}
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="min-w-0 break-words text-2xl font-semibold">{file.title}</h1>
        <div className="flex gap-2">
          <a href={download} className="btn-secondary">
            Download
          </a>
          <ActionButton
            action={setTrashed.bind(null, [file.id], !file.trashed_at)}
            className={file.trashed_at ? "btn-secondary" : "btn-danger"}
          >
            {file.trashed_at ? "Restore" : "Move to trash"}
          </ActionButton>
        </div>
      </div>

      {file.trashed_at && (
        <p role="status" className="card px-4 py-3 text-sm">
          This file is in the trash.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <a href={view} target="_blank" rel="noreferrer" className="card flex items-start justify-center self-start p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, already a thumbnail */}
          <img src={preview} alt={file.title} className="max-h-[70vh] max-w-full rounded-md" />
        </a>

        <div className="space-y-6">
          <form key={`${file.title}|${file.tags.join()}`} action={saveFile.bind(null, file.id)} className="card space-y-4 p-4">
            <div>
              <label htmlFor="title" className="label">
                Title
              </label>
              <input id="title" name="title" defaultValue={file.title} required maxLength={200} className="input" />
            </div>
            <div>
              <label htmlFor="tags" className="label">
                Tags
              </label>
              <input id="tags" name="tags" defaultValue={file.tags.join(", ")} autoComplete="off" className="input" />
              <p className="hint">Separate tags with commas.</p>
            </div>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </form>

          <section className="card space-y-3 p-4">
            <h2 className="text-sm font-semibold">Collections</h2>
            {collections.length === 0 && (
              <Link href="/tycho/files/collections" className="text-sm text-accent hover:underline">
                Create a collection
              </Link>
            )}
            <ul className="flex flex-wrap gap-2">
              {collections.map((c) => {
                const on = memberOf.has(c.id);
                const toggle = on ? removeFromCollection : addToCollection;
                return (
                  <li key={c.id}>
                    <ActionButton action={toggle.bind(null, [file.id], c.id)} className={on ? "btn-primary" : "btn-secondary"}>
                      {on ? "✓" : "+"} {c.name}
                    </ActionButton>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card p-4">
            <h2 className="mb-2 text-sm font-semibold">Details</h2>
            <dl className="space-y-1.5 text-sm">
              {details.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4">
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 break-words text-right">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
