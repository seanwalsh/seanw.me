import { spawn } from "node:child_process";
import { access, chmod, copyFile, constants } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { coverThumbnails } from "@/features/files/lib/thumbs";

type Thumbs = { thumbSm: Buffer; thumbMd: Buffer };
export type VideoInfo = {
  thumbs: Thumbs | null;
  width: number | null;
  height: number | null;
  metadata: Record<string, string>;
};

/** Give up before the web request times out; the file is then kept without a thumbnail. */
const DEADLINE_MS = 20_000;
const MAX_FRAME_BYTES = 30 * 1024 * 1024;

let binary: Promise<string> | null = null;

/**
 * The bundled ffmpeg. A deploy can drop its executable bit, and the code folder is read-only, so a
 * copy in the temp folder is made runnable instead.
 */
function ffmpeg(): Promise<string> {
  binary ??= (async () => {
    const shipped = ffmpegInstaller.path;
    try {
      await access(shipped, constants.X_OK);
      return shipped;
    } catch {
      const copy = path.join(tmpdir(), "ffmpeg");
      await copyFile(shipped, copy);
      await chmod(copy, 0o755);
      return copy;
    }
  })();
  binary.catch(() => (binary = null));
  return binary;
}

function run(args: string[], timeoutMs: number): Promise<{ stdout: Buffer; stderr: string }> {
  return ffmpeg().then(
    (bin) =>
      new Promise((resolve, reject) => {
        const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
        const out: Buffer[] = [];
        let size = 0;
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
        child.stdout.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_FRAME_BYTES) child.kill("SIGKILL");
          else out.push(c);
        });
        child.stderr.on("data", (c: Buffer) => {
          if (stderr.length < 64 * 1024) stderr += c.toString("utf8");
        });
        child.on("error", (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.on("close", () => {
          clearTimeout(timer);
          resolve({ stdout: Buffer.concat(out), stderr });
        });
      }),
  );
}

/** "Duration: 01:02:03.45" → "1:02:03"; under an hour → "2:03". */
function duration(stderr: string): string | null {
  const m = stderr.match(/Duration: (\d+):(\d\d):(\d\d)/);
  if (!m) return null;
  const [h, min, s] = [Number(m[1]), m[2], m[3]];
  return h ? `${h}:${min}:${s}` : `${Number(min)}:${s}`;
}

/** The size of the first video stream, corrected for non-square pixels (DVD and DV MPEG-2). */
function dimensions(stderr: string): { width: number; height: number } | null {
  const line = stderr.split("\n").find((l) => /Stream #.*: Video:/.test(l));
  const m = line?.match(/, (\d{2,5})x(\d{2,5})(?: \[SAR (\d+):(\d+))?/);
  if (!m) return null;
  const sar = m[3] && Number(m[4]) ? Number(m[3]) / Number(m[4]) : 1;
  return { width: Math.round(Number(m[1]) * sar), height: Number(m[2]) };
}

/**
 * A poster frame for a video, read from `input` (a presigned URL or a path): ffmpeg seeks with range
 * requests, so a large file is never downloaded whole. It skips the first seconds, which are often
 * black, and picks the most typical of the next few frames.
 */
export async function processVideo(input: string): Promise<VideoInfo> {
  const deadline = Date.now() + DEADLINE_MS;
  const grab = (seek: number) =>
    run(
      [
        "-hide_banner",
        "-nostdin",
        ...(seek ? ["-ss", String(seek)] : []),
        "-i",
        input,
        "-map",
        "0:v:0",
        "-vf",
        "thumbnail=24,scale='trunc(iw*sar/2)*2':ih,setsar=1,scale='min(1600,iw)':-2",
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-c:v",
        "png",
        "pipe:1",
      ],
      Math.max(1000, deadline - Date.now()),
    );

  // Short clips end before the seek point and give no frame, so try again from the start.
  let result = await grab(3);
  if (!result.stdout.length && Date.now() < deadline) result = await grab(0);

  const size = dimensions(result.stderr);
  const length = duration(result.stderr);
  let thumbs: Thumbs | null = null;
  if (result.stdout.length) {
    thumbs = await coverThumbnails(result.stdout).catch(() => null);
  } else {
    console.error("processVideo: no frame", result.stderr.slice(-2000));
  }
  return {
    thumbs,
    width: size?.width ?? null,
    height: size?.height ?? null,
    metadata: length ? { Duration: length } : {},
  };
}
