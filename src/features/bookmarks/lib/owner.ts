import "server-only";
import { isAllowedAdmin } from "@/lib/env";
import { adminClient } from "@/lib/supabase/admin";

let cached: string | null = null;

/**
 * The admin's user id. The extension API has no session, so it writes with the secret key
 * and must name the owner itself: the first user ADMIN_EMAILS allows (anyone, if it is unset).
 */
export async function ownerId(): Promise<string> {
  if (cached) return cached;
  const { data, error } = await adminClient().auth.admin.listUsers({ perPage: 200 });
  if (error) throw error;
  const user = data.users.find((u) => isAllowedAdmin(u.email));
  if (!user) throw new Error("No admin user found");
  return (cached = user.id);
}
