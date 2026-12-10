import "server-only";
import { cookies } from "next/headers";

export const SHOW_HIDDEN_COOKIE = "show_hidden";

/** Whether hidden files are shown. A per-browser setting, off unless switched on. */
export async function showHidden(): Promise<boolean> {
  return (await cookies()).get(SHOW_HIDDEN_COOKIE)?.value === "1";
}
