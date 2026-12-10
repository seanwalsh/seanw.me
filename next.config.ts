import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // PDF thumbnails: load these from node_modules, and ship the files pdf.js opens at runtime.
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas", "node-unrar-js"],
  outputFileTracingIncludes: {
    "/tycho/files/**": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/{standard_fonts,cmaps,wasm}/**",
      "./node_modules/@napi-rs/canvas*/**",
      "./node_modules/node-unrar-js/dist/**",
    ],
  },
};

export default nextConfig;
