import type { NextConfig } from "next";

// Files read at runtime that tracing can't see: pdf.js's worker and fonts, the canvas and unrar
// binaries, and ffmpeg for video thumbnails. Needed wherever an upload is finished or a thumbnail made.
const THUMBNAIL_FILES = [
  "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
  "./node_modules/pdfjs-dist/{standard_fonts,cmaps,wasm}/**",
  "./node_modules/@napi-rs/canvas*/**",
  "./node_modules/node-unrar-js/dist/**",
  "./node_modules/@ffmpeg-installer/**",
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas", "node-unrar-js", "@ffmpeg-installer/ffmpeg"],
  outputFileTracingIncludes: {
    "/tycho/files/**": THUMBNAIL_FILES,
    "/tycho/api/**": THUMBNAIL_FILES,
  },
};

export default nextConfig;
