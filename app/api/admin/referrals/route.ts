import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated } from "@/app/lib/adminAuth";
import {
  getAdminReferralOverview,
  ReferralActionError,
  runAdminReferralAction,
  saveReferralSettings,
  type AdminReferralAction,
} from "@/app/lib/dataStore";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

function unauthorized() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

/** GET /api/admin/referrals — settings, stats, referrals and referrers. */
export async function GET() {
  if (!(await isAuthenticated())) return unauthorized();

  try {
    return NextResponse.json(await getAdminReferralOverview(), { headers: NO_STORE });
  } catch (error) {
    console.error("GET /api/admin/referrals failed:", error);
    return NextResponse.json({ error: "Could not load referrals." }, { status: 500 });
  }
}

/** PUT /api/admin/referrals — saves the program settings. */
export async function PUT(req: NextRequest) {
  if (!(await isAuthenticated())) return unauthorized();

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  }

  try {
    return NextResponse.json({ settings: await saveReferralSettings(body) });
  } catch (error) {
    console.error("PUT /api/admin/referrals failed:", error);
    return NextResponse.json({ error: "Could not save the settings." }, { status: 500 });
  }
}

const ACTIONS = new Set(["approve", "reject", "revoke", "block", "unblock", "process"]);

/**
 * POST /api/admin/referrals — one action:
 *   { action: "approve", referralId, note? }
 *   { action: "reject" | "revoke", referralId, reason }
 *   { action: "block", code, reason? } | { action: "unblock", code }
 *   { action: "process" }   (release referrals whose return window ended)
 */
export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) return unauthorized();

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = typeof body?.action === "string" ? body.action : "";

  if (!body || !ACTIONS.has(action)) {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  const input = {
    action,
    referralId: String(body.referralId ?? ""),
    code: String(body.code ?? ""),
    reason: String(body.reason ?? ""),
    note: String(body.note ?? ""),
  } as AdminReferralAction;

  try {
    const message = await runAdminReferralAction(input);
    return NextResponse.json({ message });
  } catch (error) {
    if (error instanceof ReferralActionError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("POST /api/admin/referrals failed:", error);
    return NextResponse.json({ error: "Could not complete this action." }, { status: 500 });
  }
}
