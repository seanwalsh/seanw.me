import "server-only";
import { createWriteStream } from "node:fs";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type Part,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { PROCESS_BYTES, thumbKey, type FileRow } from "@/features/files/lib/shared";

function bucket() {
  const name = process.env.FILES_S3_BUCKET;
  if (!name) throw new Error("Missing environment variable FILES_S3_BUCKET");
  return name;
}

let client: S3Client | null = null;
function s3() {
  // Explicit keys, because Amplify reserves the AWS_ prefix. Without them the SDK's default chain applies.
  const accessKeyId = process.env.FILES_S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.FILES_S3_SECRET_ACCESS_KEY;
  client ??= new S3Client({
    ...(accessKeyId && secretAccessKey ? { credentials: { accessKeyId, secretAccessKey } } : {}),
    region: process.env.FILES_S3_REGION || "us-east-1",
    // Otherwise presigned PUTs carry a checksum of an empty body and S3 rejects the upload.
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
  return client;
}

export function presignUpload(key: string, contentType: string, size: number) {
  return getSignedUrl(
    s3(),
    new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType, ContentLength: size }),
    { expiresIn: 600 },
  );
}

/** Short-lived view URL. Signed from the top of the hour so the browser can cache thumbnails. */
export function presignView(key: string, downloadAs?: string) {
  return sign(key, downloadAs ? `attachment; filename*=UTF-8''${encodeURIComponent(downloadAs)}` : undefined);
}

/**
 * A download URL, signed now and good for 12 hours: a batch of large files can take a long time, and
 * a URL signed from the top of the hour could run out partway.
 */
export function presignDownload(key: string, downloadAs: string) {
  return getSignedUrl(
    s3(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(downloadAs)}`,
    }),
    { expiresIn: 12 * 3600 },
  );
}

/**
 * A thumbnail's view URL. A regenerated thumbnail keeps its key, and its URL would stay the same
 * for the rest of the hour, so the browser would keep showing the old one. `_thumbAt`, recorded
 * when it is regenerated, goes into a signed (and harmless) header so the URL changes with it.
 */
export function presignThumb(file: Pick<FileRow, "hash" | "metadata">, size: "sm" | "md") {
  const at = file.metadata._thumbAt;
  return sign(thumbKey(file.hash, size), at ? `inline; filename="thumb-${size}-${at}.webp"` : undefined);
}

function sign(key: string, disposition?: string) {
  const hour = 3_600_000;
  return getSignedUrl(
    s3(),
    new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentDisposition: disposition }),
    { expiresIn: 7200, signingDate: new Date(Math.floor(Date.now() / hour) * hour) },
  );
}

export async function getObject(key: string): Promise<Buffer> {
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  // Check the size before reading the body into memory.
  if ((res.ContentLength ?? 0) > PROCESS_BYTES) throw new Error("File is too large");
  return Buffer.from(await res.Body!.transformToByteArray());
}

/** Streams an object to disk, for formats that can only be read from a file. Never holds it in memory. */
export async function downloadToFile(key: string, filepath: string) {
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  await pipeline(res.Body as Readable, createWriteStream(filepath));
}

/** Bytes `start` to `end` inclusive. Lets a huge archive be read a piece at a time. */
export async function getRange(key: string, start: number, end: number): Promise<Buffer> {
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key, Range: `bytes=${start}-${end}` }));
  return Buffer.from(await res.Body!.transformToByteArray());
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
}

export async function deleteObject(key: string) {
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

export async function objectSize(key: string): Promise<number> {
  return (await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }))).ContentLength ?? 0;
}

export async function startMultipart(key: string, contentType: string): Promise<string> {
  const res = await s3().send(new CreateMultipartUploadCommand({ Bucket: bucket(), Key: key, ContentType: contentType }));
  return res.UploadId!;
}

export function presignPart(key: string, uploadId: string, partNumber: number) {
  return getSignedUrl(
    s3(),
    new UploadPartCommand({ Bucket: bucket(), Key: key, UploadId: uploadId, PartNumber: partNumber }),
    { expiresIn: 3600 },
  );
}

/** Asks S3 which parts arrived (so the browser needn't read ETags) and joins them if the size is right. */
export async function completeMultipart(key: string, uploadId: string, size: number) {
  const parts: Part[] = [];
  let marker: string | undefined;
  do {
    const page = await s3().send(
      new ListPartsCommand({ Bucket: bucket(), Key: key, UploadId: uploadId, PartNumberMarker: marker }),
    );
    parts.push(...(page.Parts ?? []));
    marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
  } while (marker);

  if (parts.reduce((sum, p) => sum + (p.Size ?? 0), 0) !== size) throw new Error("Parts are missing");
  await s3().send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })) },
    }),
  );
}

export async function abortMultipart(key: string, uploadId: string) {
  await s3().send(new AbortMultipartUploadCommand({ Bucket: bucket(), Key: key, UploadId: uploadId }));
}
