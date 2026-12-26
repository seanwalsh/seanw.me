import "server-only";
import { cookies } from "next/headers";
import type { FilesView } from "@/features/files/lib/shared";

export const FILES_VIEW_COOKIE = "files_view";

/** List or grid. A per-browser setting, list unless switched. */
export async function filesView(): Promise<FilesView> {
  return (await cookies()).get(FILES_VIEW_COOKIE)?.value === "grid" ? "grid" : "list";
}
