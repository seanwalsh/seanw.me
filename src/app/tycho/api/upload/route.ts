import type { NextRequest } from "next/server";
import { handleUpload } from "@/features/files";

export const dynamic = "force-dynamic";

export function POST(request: NextRequest) {
  return handleUpload(request);
}
