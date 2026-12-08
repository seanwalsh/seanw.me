"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { processImage } from "@/lib/files/image";
import { deleteObject, getObject, presignUpload, putObject } from "@/lib/files/s3";
import { HASH_PATTERN, IMAGE_TYPES, MAX_BYTES, originalKey, thumbKey, titleFromFilename } from "@/lib/files/shared";
import { parseTags } from "@/lib/tags";

type Supabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];
export type UploadInfo = { hash: string; filename: string; type: string; size: number };
export type Batch = { tags: string; collectionId: string };

const refresh = () => revalidatePath("/tycho/files", "layout");

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

async function applyBatch(supabase: Supabase, id: string, batch: Batch) {
  const tags = parseTags(batch.tags);
  if (tags.length) check((await supabase.rpc("add_file_tags", { p_ids: [id], p_tags: tags })).error);
  if (batch.collectionId) {
    check(
      (await supabase
        .from("collection_files")
        .upsert({ collection_id: batch.collectionId, file_id: id }, { ignoreDuplicates: true })).error,
    );
  }
}

// Upload errors are returned, not thrown: Next hides thrown messages in production.
export type PrepareResult = { status: "upload"; url: string } | { status: "duplicate" } | { status: "error"; error: string };

/** Step 1: either hand back a URL to PUT the file to, or apply the batch to the copy we already have. */
export async function prepareUpload(info: UploadInfo, batch: Batch): Promise<PrepareResult> {
  const { supabase } = await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return { status: "error", error: "Bad file hash" };
  if (!(info.type in IMAGE_TYPES)) return { status: "error", error: "Only JPEG, PNG, WebP, GIF and AVIF images" };
  if (!(info.size > 0 && info.size <= MAX_BYTES)) return { status: "error", error: "Images must be 50 MB or smaller" };

  try {
    const existing = await supabase.from("files").select("id").eq("hash", info.hash).maybeSingle();
    check(existing.error);
    if (existing.data) {
      // Uploading something again also takes it back out of the trash.
      check((await supabase.from("files").update({ trashed_at: null }).eq("id", existing.data.id)).error);
      await applyBatch(supabase, existing.data.id, batch);
      refresh();
      return { status: "duplicate" };
    }
    return { status: "upload", url: await presignUpload(originalKey(info.hash, info.filename), info.type, info.size) };
  } catch (e) {
    console.error("prepareUpload", e);
    return { status: "error", error: "Couldn't start the upload" };
  }
}

/** Step 2, after the PUT: verify the bytes, make thumbnails and record the file. */
export async function finalizeUpload(info: UploadInfo, batch: Batch): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return { error: "Bad file hash" };
  const key = originalKey(info.hash, info.filename);

  try {
    const data = await getObject(key);
    if (createHash("sha256").update(data).digest("hex") !== info.hash) {
      await deleteObject(key);
      return { error: "The upload was corrupted. Try again." };
    }

    const image = await processImage(data).catch(() => null);
    if (!image) {
      await deleteObject(key);
      return { error: "That file isn't a readable image" };
    }

    await Promise.all([
      putObject(thumbKey(info.hash, "sm"), image.thumbSm, "image/webp"),
      putObject(thumbKey(info.hash, "md"), image.thumbMd, "image/webp"),
    ]);

    const { data: row, error } = await supabase
      .from("files")
      .insert({
        hash: info.hash,
        original_filename: info.filename.slice(-255),
        title: titleFromFilename(info.filename).slice(0, 200),
        mime_type: image.mimeType,
        size_bytes: data.length,
        width: image.width,
        height: image.height,
        taken_at: image.takenAt,
        metadata: image.metadata,
      })
      .select("id")
      .single();
    check(error);
    await applyBatch(supabase, row!.id, batch);
    refresh();
    return {};
  } catch (e) {
    console.error("finalizeUpload", e);
    return { error: "Couldn't process the upload" };
  }
}

export async function setTrashed(ids: string[], trashed: boolean) {
  const { supabase } = await requireAdmin();
  check((await supabase.from("files").update({ trashed_at: trashed ? new Date().toISOString() : null }).in("id", ids)).error);
  refresh();
}

export async function addTags(ids: string[], raw: string) {
  const { supabase } = await requireAdmin();
  const tags = parseTags(raw);
  if (tags.length) check((await supabase.rpc("add_file_tags", { p_ids: ids, p_tags: tags })).error);
  refresh();
}

export async function saveFile(id: string, form: FormData) {
  const { supabase } = await requireAdmin();
  const title = String(form.get("title") ?? "").trim().slice(0, 200);
  check(
    (await supabase
      .from("files")
      .update({ ...(title ? { title } : {}), tags: parseTags(String(form.get("tags") ?? "")) })
      .eq("id", id)).error,
  );
  refresh();
}

export async function addToCollection(ids: string[], collectionId: string) {
  const { supabase } = await requireAdmin();
  check(
    (await supabase.from("collection_files").upsert(
      ids.map((file_id) => ({ collection_id: collectionId, file_id })),
      { ignoreDuplicates: true },
    )).error,
  );
  refresh();
}

export async function removeFromCollection(ids: string[], collectionId: string) {
  const { supabase } = await requireAdmin();
  check((await supabase.from("collection_files").delete().eq("collection_id", collectionId).in("file_id", ids)).error);
  refresh();
}

export async function createCollection(form: FormData) {
  const { supabase } = await requireAdmin();
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  if (!name) return;
  const { error } = await supabase.from("collections").insert({ name });
  if (error && error.code !== "23505") check(error); // already exists: nothing to do
  refresh();
}

/** Removes the collection only; its files stay in the library. */
export async function deleteCollection(id: string) {
  const { supabase } = await requireAdmin();
  check((await supabase.from("collections").delete().eq("id", id)).error);
  refresh();
}
