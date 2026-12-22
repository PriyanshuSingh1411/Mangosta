import { NextRequest, NextResponse } from "next/server";
import { processDueReferrals } from "@/app/lib/dataStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called once a day by Vercel Cron (see vercel.json): releases referral
 * rewards whose return window has ended. (They are also released whenever
 * the customer opens Refer & Earn or the admin opens Admin → Referrals.)
 * Needs CRON_SECRET, like /api/cron/abandoned-bags.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";

  if (!secret || header !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await processDueReferrals({}, 1000);
  return NextResponse.json(result);
}
