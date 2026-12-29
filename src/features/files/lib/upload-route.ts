import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { cancelUpload, finalizeUpload, getPartUrl, prepareUpload, type Batch, type UploadInfo } from "@/features/files/lib/actions";

/**
 * The uploader's server calls, as one POST route rather than server actions. Next drops the result of
 * a server action that is still running when the page navigates, and its promise never settles, so
 * using the filters mid-upload would hang the uploader. A fetch can also be aborted, so Stop works.
 */
export type UploadRequest =
  | { op: "prepare"; info: UploadInfo; batch: Batch }
  | { op: "part"; info: UploadInfo; uploadId: string; partNumber: number }
  | { op: "cancel"; info: UploadInfo; uploadId: string }
  | { op: "finalize"; info: UploadInfo; batch: Batch; uploadId?: string };

const isString = (v: unknown): v is string => typeof v === "string";

function isInfo(v: unknown): v is UploadInfo {
  const i = v as UploadInfo;
  return !!i && isString(i.hash) && isString(i.filename) && Number.isSafeInteger(i.size);
}

function isBatch(v: unknown): v is Batch {
  const b = v as Batch;
  return !!b && isString(b.tags) && Array.isArray(b.collectionIds) && b.collectionIds.every(isString) && (b.hidden === undefined || typeof b.hidden === "boolean");
}

const bad = () => NextResponse.json({ error: "Bad request" }, { status: 400 });

export async function handleUpload(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as UploadRequest | null;
  if (!body || !isInfo(body.info)) return bad();
  // Each call checks the admin session itself, and redirects to sign-in if it has gone.
  switch (body.op) {
    case "prepare":
      return isBatch(body.batch) ? NextResponse.json(await prepareUpload(body.info, body.batch)) : bad();
    case "part":
      if (!isString(body.uploadId) || !Number.isInteger(body.partNumber) || body.partNumber < 1 || body.partNumber > 10_000) return bad();
      return NextResponse.json({ url: await getPartUrl(body.info, body.uploadId, body.partNumber) });
    case "cancel":
      if (!isString(body.uploadId)) return bad();
      await cancelUpload(body.info, body.uploadId);
      return NextResponse.json({});
    case "finalize":
      if (!isBatch(body.batch) || (body.uploadId !== undefined && !isString(body.uploadId))) return bad();
      return NextResponse.json(await finalizeUpload(body.info, body.batch, body.uploadId));
    default:
      return bad();
  }
}
