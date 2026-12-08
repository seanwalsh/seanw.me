import type { Metadata } from "next";
import Link from "next/link";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { requireAdmin } from "@/lib/auth";
import { createCollection, deleteCollection } from "../actions";

export const metadata: Metadata = { title: "Collections" };

export default async function Collections() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("collection_summaries");
  const collections = (data ?? []) as { id: string; name: string; file_count: number }[];

  return (
    <div className="space-y-6">
      <Link href="/tycho/files" className="text-sm text-muted hover:text-fg">
        ← Files
      </Link>
      <h1 className="text-2xl font-semibold">Collections</h1>

      <form action={createCollection} className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label htmlFor="name" className="label">
            New collection
          </label>
          <input id="name" name="name" required maxLength={100} className="input" autoComplete="off" />
        </div>
        <button type="submit" className="btn-primary">
          Create
        </button>
      </form>

      {error && <p className="text-sm text-danger">{error.message}</p>}
      {!error && collections.length === 0 && <div className="card p-10 text-center text-sm text-muted">No collections yet.</div>}
      <ul className="space-y-2">
        {collections.map((c) => {
          const n = Number(c.file_count);
          return (
            <li key={c.id} className="card flex items-center justify-between gap-4 p-4">
              <Link href={`/tycho/files?collection=${c.id}`} className="min-w-0 flex-1 hover:underline">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="text-xs text-muted">
                  {n} {n === 1 ? "file" : "files"}
                </span>
              </Link>
              <ConfirmAction
                action={deleteCollection.bind(null, c.id)}
                label="Delete"
                confirmLabel="Delete collection, keep files"
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
