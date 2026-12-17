import type { SupabaseClient } from "@supabase/supabase-js";
import { randomSlug } from "@/features/links/lib/slug";

/** Insert a link with a random short code, retrying on the rare collision. */
export async function insertWithRandomSlug(supabase: SupabaseClient, row: Record<string, unknown>) {
  for (let i = 0; i < 5; i++) {
    const result = await supabase
      .from("links")
      .insert({ ...row, slug: randomSlug(i < 3 ? 6 : 8) })
      .select("id, slug")
      .single();
    if (result.error?.code !== "23505") return result;
  }
  return { data: null, error: { message: "Couldn't find a free short code. Try again.", code: "slug" } };
}
