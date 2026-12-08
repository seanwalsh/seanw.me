"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { processImage, type ProcessedImage } from "@/lib/files/image";
import { processPdf } from "@/lib/files/pdf";
import { deleteObject, getObject, presignUpload, putObject } from "@/lib/files/s3";
import { HASH_PATTERN, MAX_BYTES, originalKey, thumbKey, titleFromFilename, typeOfName } from "@/lib/files/shared";
import { parseTags } from "@/lib/tags";

type Supabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];
export type UploadInfo = { hash: string; filename: string; size: number };
export type Batch = { tags: string; collectionIds: string[] };

const refresh = () => revalidatePath("/tycho/files", "layout");

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

async function applyBatch(supabase: Supabase, id: string, batch: Batch) {
  const tags = parseTags(batch.tags);
  if (tags.length) check((await supabase.rpc("add_file_tags", { p_ids: [id], p_tags: tags })).error);
  if (batch.collectionIds.length) {
    check(
      (await supabase.from("collection_files").upsert(
        batch.collectionIds.map((collection_id) => ({ collection_id, file_id: id })),
        { ignoreDuplicates: true },
      )).error,
    );
  }
}

// Upload errors are returned, not thrown: Next hides thrown messages in production.
export type PrepareResult = { status: "upload"; url: string; contentType: string } | { status: "duplicate" } | { status: "error"; error: string };

/** Step 1: either hand back a URL to PUT the file to, or apply the batch to the copy we already have. */
export async function prepareUpload(info: UploadInfo, batch: Batch): Promise<PrepareResult> {
  const { supabase } = await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return { status: "error", error: "Bad file hash" };
  const type = typeOfName(info.filename);
  if (!type) return { status: "error", error: "Unsupported file type" };
  if (!(info.size > 0 && info.size <= MAX_BYTES)) return { status: "error", error: "Files must be 50 MB or smaller" };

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
    const url = await presignUpload(originalKey(info.hash, info.filename), type.mime, info.size);
    return { status: "upload", url, contentType: type.mime };
  } catch (e) {
    console.error("prepareUpload", e);
    return { status: "error", error: "Couldn't start the upload" };
  }
}

async function putThumbnails(hash: string, thumbs: { thumbSm: Buffer; thumbMd: Buffer }) {
  await Promise.all([
    putObject(thumbKey(hash, "sm"), thumbs.thumbSm, "image/webp"),
    putObject(thumbKey(hash, "md"), thumbs.thumbMd, "image/webp"),
  ]);
}

/** Returns the metadata to record. A PDF that can't be rendered is still kept. */
async function pdfThumbnails(hash: string, data: Buffer): Promise<Record<string, number>> {
  try {
    const pdf = await processPdf(data);
    await putThumbnails(hash, pdf);
    return { Pages: pdf.pages };
  } catch (e) {
    console.error("pdfThumbnails", e);
    return {};
  }
}

/** For PDFs added before thumbnails existed, or where rendering failed. */
export async function generatePdfThumbnail(id: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  try {
    const { data: file, error } = await supabase
      .from("files")
      .select("hash, original_filename, mime_type, metadata")
      .eq("id", id)
      .single();
    check(error);
    if (file!.mime_type !== "application/pdf") return { error: "Not a PDF" };
    const found = await pdfThumbnails(file!.hash, await getObject(originalKey(file!.hash, file!.original_filename)));
    if (!found.Pages) return { error: "Couldn't render this PDF. The server log has the reason." };
    check((await supabase.from("files").update({ metadata: { ...file!.metadata, ...found } }).eq("id", id)).error);
    refresh();
    return {};
  } catch (e) {
    console.error("generatePdfThumbnail", e);
    return { error: "Couldn't generate the thumbnail" };
  }
}

/** Step 2, after the PUT: verify the bytes, record the file (with thumbnails for images and PDFs). */
export async function finalizeUpload(info: UploadInfo, batch: Batch): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return { error: "Bad file hash" };
  const type = typeOfName(info.filename);
  if (!type) return { error: "Unsupported file type" };
  const key = originalKey(info.hash, info.filename);

  try {
    const data = await getObject(key);
    if (createHash("sha256").update(data).digest("hex") !== info.hash) {
      await deleteObject(key);
      return { error: "The upload was corrupted. Try again." };
    }

    let image: ProcessedImage | null = null;
    if (type.category === "image") {
      image = await processImage(data).catch(() => null);
      if (!image) {
        await deleteObject(key);
        return { error: "That file isn't a readable image" };
      }
      await putThumbnails(info.hash, image);
    }
    const pdfMetadata = type.mime === "application/pdf" ? await pdfThumbnails(info.hash, data) : {};

    const { data: row, error } = await supabase
      .from("files")
      .insert({
        hash: info.hash,
        original_filename: info.filename.slice(-255),
        title: titleFromFilename(info.filename).slice(0, 200),
        mime_type: image?.mimeType ?? type.mime,
        size_bytes: data.length,
        width: image?.width ?? null,
        height: image?.height ?? null,
        taken_at: image?.takenAt ?? null,
        metadata: image?.metadata ?? pdfMetadata,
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
