import type { Metadata } from "next";
import Link from "next/link";
import { FileList } from "@/components/files/file-list";
import { requireAdmin } from "@/lib/auth";
import { toListItems } from "@/lib/files/list";
import type { FileRow } from "@/lib/files/shared";
import { formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Trash" };

export default async function Trash() {
  const { supabase } = await requireAdmin();
  const { data, count, error } = await supabase
    .from("files")
    .select("*", { count: "exact" })
    .not("trashed_at", "is", null)
    .order("trashed_at", { ascending: false })
    .limit(200);
  const items = await toListItems((data ?? []) as FileRow[], (tag) => `/tycho/files?tags=${encodeURIComponent(tag)}`);

  return (
    <div className="space-y-6">
      <Link href="/tycho/files" className="text-sm text-muted hover:text-fg">
        ← Files
      </Link>
      <h1 className="text-2xl font-semibold">Trash</h1>
      <p className="text-sm text-muted">
        {formatNumber(count ?? 0)} {count === 1 ? "file" : "files"}. Nothing here is permanently deleted yet.
        {(count ?? 0) > items.length && ` Showing the ${items.length} most recent.`}
      </p>
      {error && <p className="text-sm text-danger">{error.message}</p>}
      {!error && items.length === 0 && <div className="card p-10 text-center text-sm text-muted">The trash is empty.</div>}
      <FileList items={items} collections={[]} trash />
    </div>
  );
}
