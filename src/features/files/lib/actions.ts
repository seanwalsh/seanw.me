"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { SHOW_HIDDEN_COOKIE } from "@/features/files/lib/hidden";
import { FILES_VIEW_COOKIE } from "@/features/files/lib/view";
import { processImage, type ProcessedImage } from "@/features/files/lib/image";
import { processComic, processEpub } from "@/features/files/lib/archive";
import { HEAD_BYTES, processAdobe, TAIL_BYTES } from "@/features/files/lib/adobe";
import { processOffice } from "@/features/files/lib/office";
import { processPdf } from "@/features/files/lib/pdf";
import { processRaw, type RawInfo } from "@/features/files/lib/raw";
import { processVideo } from "@/features/files/lib/video";
import {
  abortMultipart,
  completeMultipart,
  deleteObject,
  getObject,
  getRange,
  objectSize,
  presignPart,
  presignUpload,
  presignDownload,
  presignView,
  putObject,
  startMultipart,
} from "@/features/files/lib/s3";
import {
  ADOBE_PREVIEW,
  COVER_FROM_ZIP,
  HASH_PATTERN,
  isImage,
  isRaw,
  isVideo,
  OFFICE_ZIP,
  originalKey,
  PROCESS_BYTES,
  thumbKey,
  titleFromFilename,
  typeOfName,
  uploadProblem,
  type FileRow,
  type FilesView,
} from "@/features/files/lib/shared";
import { bufferSource, s3Source, type ZipSource } from "@/features/files/lib/zip";
import { parseTags } from "@/lib/tags";

type Supabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];
export type UploadInfo = { hash: string; filename: string; size: number };
export type Batch = { tags: string; collectionIds: string[]; hidden?: boolean };

const refresh = () => revalidatePath("/tycho/files", "layout");

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

async function applyBatch(supabase: Supabase, id: string, batch: Batch) {
  const tags = parseTags(batch.tags);
  if (tags.length) check((await supabase.rpc("add_file_tags", { p_ids: [id], p_tags: tags })).error);
  if (batch.hidden) check((await supabase.from("files").update({ hidden: true }).eq("id", id)).error);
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
export type PrepareResult =
  | { status: "upload"; url: string; contentType: string }
  | { status: "multipart"; uploadId: string } | { status: "duplicate" } | { status: "error"; error: string };

/** Step 1: either hand back a URL to PUT the file to, or apply the batch to the copy we already have. */
export async function prepareUpload(info: UploadInfo, batch: Batch): Promise<PrepareResult> {
  const { supabase } = await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return { status: "error", error: "Bad file hash" };
  const type = typeOfName(info.filename);
  const problem = uploadProblem(info.filename, info.size);
  if (!type || problem) return { status: "error", error: problem ?? "Unsupported file type" };

  try {
    const existing = await supabase
      .from("files")
      .select("id, original_filename, other_filenames")
      .eq("hash", info.hash)
      .maybeSingle();
    check(existing.error);
    if (existing.data) {
      // Keep the name it came in under this time, so searching for it finds the file.
      const name = info.filename.slice(-255);
      const others: string[] = existing.data.other_filenames ?? [];
      if (name !== existing.data.original_filename && !others.includes(name)) {
        const other_filenames = [...others, name].slice(-50);
        check((await supabase.from("files").update({ other_filenames }).eq("id", existing.data.id)).error);
      }
      // Uploading something again also takes it back out of the trash.
      check((await supabase.from("files").update({ trashed_at: null }).eq("id", existing.data.id)).error);
      await applyBatch(supabase, existing.data.id, batch);
      refresh();
      return { status: "duplicate" };
    }
    const key = originalKey(info.hash, info.filename);
    if (info.size > PROCESS_BYTES) return { status: "multipart", uploadId: await startMultipart(key, type.mime) };
    const url = await presignUpload(key, type.mime, info.size);
    return { status: "upload", url, contentType: type.mime };
  } catch (e) {
    console.error("prepareUpload", e);
    return { status: "error", error: "Couldn't start the upload" };
  }
}

export async function getPartUrl(info: UploadInfo, uploadId: string, partNumber: number): Promise<string> {
  await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) throw new Error("Bad file hash");
  return presignPart(originalKey(info.hash, info.filename), uploadId, partNumber);
}

/** Gives up on a multipart upload so S3 doesn't keep (and bill for) its parts. */
export async function cancelUpload(info: UploadInfo, uploadId: string) {
  await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return;
  await abortMultipart(originalKey(info.hash, info.filename), uploadId).catch((e) => console.error("cancelUpload", e));
}

async function putThumbnails(hash: string, thumbs: { thumbSm: Buffer; thumbMd: Buffer }) {
  await Promise.all([
    putObject(thumbKey(hash, "sm"), thumbs.thumbSm, "image/webp"),
    putObject(thumbKey(hash, "md"), thumbs.thumbMd, "image/webp"),
  ]);
}

/**
 * Returns the metadata to record. A PDF that can't be rendered is still kept. One whose pages all
 * render blank records `_thumbnail: false`, so the list shows its type instead of a white square.
 */
async function pdfThumbnails(hash: string, source: Buffer | { url: string }): Promise<Record<string, number | boolean>> {
  try {
    const pdf = await processPdf(source);
    if (pdf.thumbs) await putThumbnails(hash, pdf.thumbs);
    return { Pages: pdf.pages, _thumbnail: !!pdf.thumbs };
  } catch (e) {
    console.error("pdfThumbnails", e);
    return {};
  }
}

/** The cover and facts from an EPUB or comic archive. One that can't be read is still kept, without a cover. */
async function archiveCover(hash: string, mime: string, key: string, source: ZipSource): Promise<Record<string, string | number | boolean>> {
  try {
    const kind = COVER_FROM_ZIP[mime as keyof typeof COVER_FROM_ZIP];
    const cover = await (kind === "epub" ? processEpub(source) : processComic(source, key));
    await putThumbnails(hash, cover);
    return { ...cover.metadata, _thumbnail: true };
  } catch (e) {
    console.error("archiveCover", e);
    return {};
  }
}

/**
 * The preview image and facts saved inside a zipped office file. Many have no preview (Word saves one
 * only when asked to), so the facts are recorded either way. One that can't be read is still kept.
 */
async function officeCover(hash: string, source: ZipSource): Promise<Record<string, string | number | boolean>> {
  try {
    const office = await processOffice(source);
    if (office.thumbs) await putThumbnails(hash, office.thumbs);
    return { ...office.metadata, _thumbnail: !!office.thumbs };
  } catch (e) {
    console.error("officeCover", e);
    return {};
  }
}

/**
 * The preview saved inside an Adobe file. A large file isn't loaded whole: only its start and end,
 * where the preview is. Illustrator files are tried as PDFs first, since most are.
 */
async function adobeCover(hash: string, mime: string, key: string, size: number, data: Buffer | null): Promise<Record<string, string | number | boolean>> {
  try {
    if (mime === "application/illustrator") {
      const pdf = await processPdf(data ?? { url: await presignView(key) }).catch(() => null);
      if (pdf?.thumbs) {
        await putThumbnails(hash, pdf.thumbs);
        return { _thumbnail: true };
      }
    }
    const parts = data
      ? [data]
      : await Promise.all([getRange(key, 0, HEAD_BYTES - 1), getRange(key, Math.max(HEAD_BYTES, size - TAIL_BYTES), size - 1)]);
    const adobe = await processAdobe(parts);
    if (adobe.thumbs) await putThumbnails(hash, adobe.thumbs);
    return { ...adobe.metadata, _thumbnail: !!adobe.thumbs };
  } catch (e) {
    console.error("adobeCover", e);
    return {};
  }
}

/**
 * A poster frame, the duration and the picture size of a video. ffmpeg reads it from S3 through a
 * presigned URL, seeking with range requests, so even a large video is never downloaded. One that
 * can't be read is still kept, without a thumbnail.
 */
async function videoCover(hash: string, key: string): Promise<{ metadata: Record<string, string | boolean>; width: number | null; height: number | null }> {
  try {
    const video = await processVideo(await presignView(key));
    if (video.thumbs) await putThumbnails(hash, video.thumbs);
    return { metadata: { ...video.metadata, _thumbnail: !!video.thumbs }, width: video.width, height: video.height };
  } catch (e) {
    console.error("videoCover", e);
    return { metadata: {}, width: null, height: null };
  }
}

/** A raw photo's thumbnail, from the JPEG preview inside it, and its EXIF. One that can't be read is still kept. */
async function rawCover(hash: string, source: ZipSource): Promise<RawInfo & { found: boolean }> {
  try {
    const raw = await processRaw(source);
    if (raw.thumbs) await putThumbnails(hash, raw.thumbs);
    return { ...raw, found: true };
  } catch (e) {
    console.error("rawCover", e);
    return { thumbs: null, width: null, height: null, takenAt: null, metadata: {}, found: false };
  }
}

/** Makes a file's thumbnails again: for files added before thumbnails existed, or with a bad one. */
export async function generateThumbnail(id: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  try {
    const { data: file, error } = await supabase
      .from("files")
      .select("hash, original_filename, mime_type, size_bytes, metadata")
      .eq("id", id)
      .single();
    check(error);
    const key = originalKey(file!.hash, file!.original_filename);
    let found: Record<string, string | number | boolean>;
    if (isImage(file!.mime_type)) {
      // Images are 50 MB at most, so always small enough to load.
      await putThumbnails(file!.hash, await processImage(await getObject(key)));
      found = {};
    } else if (file!.mime_type === "application/pdf") {
      const source = file!.size_bytes <= PROCESS_BYTES ? await getObject(key) : { url: await presignView(key) };
      found = await pdfThumbnails(file!.hash, source);
      if (!found.Pages) return { error: "Couldn't render this PDF. The server log has the reason." };
      if (!found._thumbnail) {
        // Still recorded, so the blank square goes away.
        check((await supabase.from("files").update({ metadata: { ...file!.metadata, ...found } }).eq("id", id)).error);
        refresh();
        return { error: "The first pages of this PDF all render blank, so it has no thumbnail." };
      }
    } else if (file!.mime_type in COVER_FROM_ZIP) {
      found = await archiveCover(file!.hash, file!.mime_type, key, s3Source(key, file!.size_bytes));
      if (!found._thumbnail) return { error: "Couldn't find a cover in this file. It may not be a zip. The server log has the reason." };
    } else if (OFFICE_ZIP.has(file!.mime_type)) {
      found = await officeCover(file!.hash, s3Source(key, file!.size_bytes));
      if (!("_thumbnail" in found)) return { error: "Couldn't read this file. It may be damaged. The server log has the reason." };
      if (!found._thumbnail) {
        check((await supabase.from("files").update({ metadata: { ...file!.metadata, ...found } }).eq("id", id)).error);
        refresh();
        return { error: "This file has no preview saved inside it. In Word, turn on “Save thumbnail” when saving." };
      }
    } else if (isRaw(file!.mime_type)) {
      const raw = await rawCover(file!.hash, s3Source(key, file!.size_bytes));
      if (!raw.found) return { error: "Couldn't read this raw file. The server log has the reason." };
      const update = {
        metadata: { ...file!.metadata, ...raw.metadata, _thumbnail: !!raw.thumbs, _thumbAt: Date.now() },
        ...(raw.width ? { width: raw.width, height: raw.height } : {}),
        ...(raw.takenAt ? { taken_at: raw.takenAt } : {}),
      };
      check((await supabase.from("files").update(update).eq("id", id)).error);
      refresh();
      return raw.thumbs ? {} : { error: "This raw file has no preview inside it that can be read." };
    } else if (isVideo(file!.mime_type)) {
      const video = await videoCover(file!.hash, key);
      if (!video.metadata._thumbnail) return { error: "Couldn't take a frame from this video. The server log has the reason." };
      const size = video.width ? { width: video.width, height: video.height } : {};
      check((await supabase.from("files").update({ metadata: { ...file!.metadata, ...video.metadata, _thumbAt: Date.now() }, ...size }).eq("id", id)).error);
      refresh();
      return {};
    } else if (ADOBE_PREVIEW.has(file!.mime_type)) {
      const data = file!.size_bytes <= PROCESS_BYTES ? await getObject(key) : null;
      found = await adobeCover(file!.hash, file!.mime_type, key, file!.size_bytes, data);
      if (!("_thumbnail" in found)) return { error: "Couldn't read this file. The server log has the reason." };
      if (!found._thumbnail) {
        check((await supabase.from("files").update({ metadata: { ...file!.metadata, ...found } }).eq("id", id)).error);
        refresh();
        return { error: "This file has no preview saved inside it." };
      }
    } else {
      return { error: "This type has no thumbnails" };
    }
    // `_thumbAt` changes the thumbnail's URL, so browsers drop their cached copy.
    check((await supabase.from("files").update({ metadata: { ...file!.metadata, ...found, _thumbAt: Date.now() } }).eq("id", id)).error);
    refresh();
    return {};
  } catch (e) {
    console.error("generateThumbnail", e);
    return { error: "Couldn't generate the thumbnail" };
  }
}

/**
 * Step 2, after the upload: record the file, with thumbnails for images and PDFs. Files up to
 * PROCESS_BYTES are downloaded and their hash verified. Larger ones are never loaded whole: S3 checks
 * each part in transit, only the total size is compared, and the browser's hash is trusted.
 */
export async function finalizeUpload(info: UploadInfo, batch: Batch, uploadId?: string): Promise<{ error?: string }> {
  const { supabase } = await requireAdmin();
  if (!HASH_PATTERN.test(info.hash)) return { error: "Bad file hash" };
  const type = typeOfName(info.filename);
  if (!type) return { error: "Unsupported file type" };
  const key = originalKey(info.hash, info.filename);

  try {
    if (uploadId) await completeMultipart(key, uploadId, info.size);
    const size = await objectSize(key);
    const data = size <= PROCESS_BYTES ? await getObject(key) : null;
    if (data && createHash("sha256").update(data).digest("hex") !== info.hash) {
      await deleteObject(key);
      return { error: "The upload was corrupted. Try again." };
    }
    if (uploadProblem(info.filename, size) || (!data && size !== info.size)) {
      await deleteObject(key);
      return { error: "The upload was incomplete or too large. Try again." };
    }

    let image: ProcessedImage | null = null;
    if (type.category === "image") {
      image = data && (await processImage(data).catch(() => null));
      if (!image) {
        await deleteObject(key);
        return { error: "That file isn't a readable image" };
      }
      await putThumbnails(info.hash, image);
    }
    const video = type.category === "video" ? await videoCover(info.hash, key) : null;
    const raw = type.category === "raw" ? await rawCover(info.hash, data ? bufferSource(data) : s3Source(key, size)) : null;
    const coverMetadata = raw
      ? { ...raw.metadata, ...(raw.found ? { _thumbnail: !!raw.thumbs } : {}) }
      : video
      ? video.metadata
      : type.mime === "application/pdf"
        ? await pdfThumbnails(info.hash, data ?? { url: await presignView(key) })
        : type.mime in COVER_FROM_ZIP
          ? await archiveCover(info.hash, type.mime, key, data ? bufferSource(data) : s3Source(key, size))
          : OFFICE_ZIP.has(type.mime)
            ? await officeCover(info.hash, data ? bufferSource(data) : s3Source(key, size))
            : ADOBE_PREVIEW.has(type.mime)
              ? await adobeCover(info.hash, type.mime, key, size, data)
              : {};

    const { data: row, error } = await supabase
      .from("files")
      .insert({
        hash: info.hash,
        original_filename: info.filename.slice(-255),
        title: titleFromFilename(info.filename).slice(0, 200),
        mime_type: image?.mimeType ?? type.mime,
        size_bytes: size,
        width: image?.width ?? video?.width ?? raw?.width ?? null,
        height: image?.height ?? video?.height ?? raw?.height ?? null,
        taken_at: image?.takenAt ?? raw?.takenAt ?? null,
        metadata: image?.metadata ?? coverMetadata,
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

export type DownloadLink = { id: string; filename: string; url: string; size: number; lastModified: string };

/** URLs to download the chosen files from, in the order given. */
export async function downloadLinks(ids: string[]): Promise<DownloadLink[]> {
  const { supabase } = await requireAdmin();
  const wanted = [...new Set(ids)].slice(0, 2000);
  const rows: Pick<FileRow, "id" | "hash" | "original_filename" | "size_bytes" | "created_at">[] = [];
  // In slices, so the list of ids stays well inside a URL's length.
  for (let i = 0; i < wanted.length; i += 200) {
    const { data, error } = await supabase
      .from("files")
      .select("id, hash, original_filename, size_bytes, created_at")
      .in("id", wanted.slice(i, i + 200));
    check(error);
    rows.push(...(data ?? []));
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  return Promise.all(
    wanted
      .map((id) => byId.get(id))
      .filter((r) => !!r)
      .map(async (r) => ({
        id: r.id,
        filename: r.original_filename,
        url: await presignDownload(originalKey(r.hash, r.original_filename), r.original_filename),
        size: r.size_bytes,
        lastModified: r.created_at,
      })),
  );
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
      .update({
        ...(title ? { title } : {}),
        tags: parseTags(String(form.get("tags") ?? "")),
        hidden: form.get("hidden") === "on",
      })
      .eq("id", id)).error,
  );
  refresh();
}

export async function setHidden(ids: string[], hidden: boolean) {
  const { supabase } = await requireAdmin();
  check((await supabase.from("files").update({ hidden }).in("id", ids)).error);
  refresh();
}

/** The setting that shows or hides hidden files. Kept in a cookie, so it is per browser. */
export async function setShowHidden(show: boolean) {
  await requireAdmin();
  (await cookies()).set(SHOW_HIDDEN_COOKIE, show ? "1" : "0", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/tycho",
    maxAge: 60 * 60 * 24 * 365,
  });
  refresh();
}

/** List or grid for the files page. Kept in a cookie, so it is per browser. */
export async function setFilesView(view: FilesView) {
  await requireAdmin();
  (await cookies()).set(FILES_VIEW_COOKIE, view === "grid" ? "grid" : "list", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/tycho",
    maxAge: 60 * 60 * 24 * 365,
  });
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

const newFeedToken = () => randomBytes(32).toString("base64url"); // 43 characters

/** A collection that e-reader apps can read as an OPDS feed through its secret link. */
export async function createFeed(form: FormData) {
  const { supabase } = await requireAdmin();
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  if (!name) return;
  const { error } = await supabase.from("collections").insert({ name, kind: "opds", feed_token: newFeedToken() });
  if (error && error.code !== "23505") check(error); // already exists: nothing to do
  refresh();
}

/** Cuts off every app using the old link. */
export async function regenerateFeedLink(id: string) {
  const { supabase } = await requireAdmin();
  check((await supabase.from("collections").update({ feed_token: newFeedToken() }).eq("id", id).eq("kind", "opds")).error);
  refresh();
}

/** Removes the collection only; its files stay in the library. */
export async function deleteCollection(id: string) {
  const { supabase } = await requireAdmin();
  check((await supabase.from("collections").delete().eq("id", id)).error);
  refresh();
}
