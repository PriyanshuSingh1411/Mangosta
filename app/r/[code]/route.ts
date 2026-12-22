import { NextRequest, NextResponse } from "next/server";
import { findReferralCode, getReferralSettings } from "@/app/lib/dataStore";
import {
  normalizeReferralCode,
  REFERRAL_LINK_COOKIE,
  REFERRAL_LINK_COOKIE_DAYS,
} from "@/app/data/referralTypes";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ code: string }> };

/**
 * GET /r/{code} — the link inside a shared referral ticket. Remembers the
 * code in this browser for 30 days (so the friend's sign-up and checkout
 * pick it up) and shows the invite page.
 */
export async function GET(req: NextRequest, { params }: Context) {
  const { code: rawCode } = await params;
  const code = normalizeReferralCode(decodeURIComponent(rawCode || ""));
  const target = new URL(code ? `/invite/${encodeURIComponent(code)}` : "/refer", req.url);
  const response = NextResponse.redirect(target);

  if (!code) return response;

  try {
    const [referral, settings] = await Promise.all([findReferralCode(code), getReferralSettings()]);

    if (referral && !referral.blocked && settings.enabled) {
      response.cookies.set(REFERRAL_LINK_COOKIE, referral.code, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: REFERRAL_LINK_COOKIE_DAYS * 24 * 60 * 60,
      });
    }
  } catch (error) {
    // The invite page still opens; the friend can type the code at checkout.
    console.error("GET /r/[code]: could not check the referral code.", error);
  }

  return response;
}
