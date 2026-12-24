import { remember } from "@/app/lib/shortCache";
import { NextResponse } from "next/server";
import { isGstEnabled } from "@/app/lib/gst";

export const dynamic = "force-dynamic";

/** GET /api/gst → { enabled }: whether prices are shown as including GST. */
export async function GET() {
  const enabled = await remember("gst-enabled", isGstEnabled).catch(() => false);
  return NextResponse.json({ enabled }, { headers: { "Cache-Control": "no-store" } });
}
