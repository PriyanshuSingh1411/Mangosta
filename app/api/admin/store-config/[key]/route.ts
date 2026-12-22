import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated } from "@/app/lib/adminAuth";
import { isValidGstin } from "@/app/data/gst";
import { indiaDate, missingForGst } from "@/app/lib/gst";
import {
  getStoreConfig,
  isStoreConfigKey,
  normalizeBusinessDetails,
  normalizeGst,
  saveStoreConfig,
} from "@/app/lib/storeConfig";

type Context = { params: Promise<{ key: string }> };

/** GET /api/admin/store-config/{sizeGuide|delivery|returnsPolicy|emailAutomation|businessDetails|gst} */
export async function GET(_req: NextRequest, { params }: Context) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { key } = await params;
  if (!isStoreConfigKey(key)) {
    return NextResponse.json({ error: "Unknown setting." }, { status: 404 });
  }

  return NextResponse.json(await getStoreConfig(key));
}

export async function PUT(req: NextRequest, { params }: Context) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { key } = await params;
  if (!isStoreConfigKey(key)) {
    return NextResponse.json({ error: "Unknown setting." }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  }

  if (key === "businessDetails") {
    const business = normalizeBusinessDetails(body);
    if (business.gstin && !isValidGstin(business.gstin)) {
      return NextResponse.json(
        { error: "This GSTIN doesn't look right. Check all 15 characters (or leave it empty)." },
        { status: 400 }
      );
    }
    const missing = missingForGst(business);
    if (missing.length > 0 && (await getStoreConfig("gst")).enabled) {
      return NextResponse.json(
        { error: `GST invoices need ${missing.join(", ")}. Fill it in, or turn GST off first in Admin → GST.` },
        { status: 400 }
      );
    }
  }

  if (key === "gst") {
    const gst = normalizeGst(body);
    if (gst.enabled) {
      const missing = missingForGst(await getStoreConfig("businessDetails"));
      if (missing.length > 0) {
        return NextResponse.json(
          { error: `First fill in ${missing.join(", ")} in Settings → Business & legal.` },
          { status: 400 }
        );
      }
      if (!gst.startDate) gst.startDate = indiaDate(new Date());
    }
    return NextResponse.json(await saveStoreConfig("gst", gst));
  }

  return NextResponse.json(await saveStoreConfig(key, body));
}
