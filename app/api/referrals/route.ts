import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/app/lib/auth/session";
import {
  getCustomerReferralSummary,
  getOrCreateReferralCode,
  getReferralSettings,
} from "@/app/lib/dataStore";
import {
  fillReferralTemplate,
  toPublicReferralProgram,
} from "@/app/data/referralTypes";
import { referralShareLink } from "@/app/lib/referralLink";
import { consumeRateLimits, describeWait, getClientIp } from "@/app/lib/rateLimit";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

/**
 * GET /api/referrals — the Refer & Earn page: the program (amounts, terms)
 * and, when signed in, the customer's code, share link, earnings,
 * referrals and reward coupons.
 */
export async function GET(req: NextRequest) {
  try {
    const settings = await getReferralSettings();
    const program = toPublicReferralProgram(settings);
    const user = await getCurrentUser().catch(() => null);

    if (!user) {
      return NextResponse.json({ program, signedIn: false }, { headers: NO_STORE });
    }

    const summary = await getCustomerReferralSummary(user.id);
    const link = summary.code ? referralShareLink(summary.code, req) : null;

    return NextResponse.json(
      {
        program,
        signedIn: true,
        firstName: user.firstName,
        ...summary,
        link,
        shareMessage:
          summary.code && link
            ? fillReferralTemplate(settings.shareMessage, settings, {
                name: user.firstName,
                code: summary.code,
                link,
              })
            : "",
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    console.error("GET /api/referrals failed:", error);
    return NextResponse.json(
      { error: "We couldn't load Refer & Earn right now. Please try again in a moment." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/referrals — "Tap to create": creates the customer's referral
 * code (or returns the existing one).
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser().catch(() => null);
    if (!user) {
      return NextResponse.json({ error: "Please sign in to create your referral ticket." }, { status: 401 });
    }

    const settings = await getReferralSettings();
    if (!settings.enabled) {
      return NextResponse.json(
        { error: "Refer & Earn is paused right now. Please check back soon." },
        { status: 403 }
      );
    }

    const rate = await consumeRateLimits([
      { key: `referral-code:user:${user.id}`, limit: 20, windowMs: 60 * 60 * 1000 },
      { key: `referral-code:ip:${getClientIp(req)}`, limit: 60, windowMs: 60 * 60 * 1000 },
    ]);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many attempts. Please try again in ${describeWait(rate.retryAfterSeconds)}.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const code = await getOrCreateReferralCode({
      id: user.id,
      email: user.email,
      firstName: user.firstName,
    });

    if (code.blocked) {
      return NextResponse.json(
        { error: "Your referral code is paused. Please contact support for help." },
        { status: 403 }
      );
    }

    const link = referralShareLink(code.code, req);

    return NextResponse.json(
      {
        code: code.code,
        link,
        shareMessage: fillReferralTemplate(settings.shareMessage, settings, {
          name: user.firstName,
          code: code.code,
          link,
        }),
      },
      { status: 201, headers: NO_STORE }
    );
  } catch (error) {
    console.error("POST /api/referrals failed:", error);
    return NextResponse.json(
      { error: "We couldn't create your ticket right now. Please try again in a moment." },
      { status: 500 }
    );
  }
}
