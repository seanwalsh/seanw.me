import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { MAX_BYTES } from "@/lib/files/shared";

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
  const hour = 3_600_000;
  return getSignedUrl(
    s3(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentDisposition: downloadAs
        ? `attachment; filename*=UTF-8''${encodeURIComponent(downloadAs)}`
        : undefined,
    }),
    { expiresIn: 7200, signingDate: new Date(Math.floor(Date.now() / hour) * hour) },
  );
}

export async function getObject(key: string): Promise<Buffer> {
  const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  // Check the size before reading the body into memory.
  if ((res.ContentLength ?? 0) > MAX_BYTES) throw new Error("File is too large");
  return Buffer.from(await res.Body!.transformToByteArray());
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
}

export async function deleteObject(key: string) {
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
