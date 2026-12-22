import type { NextRequest } from "next/server";
import { getSiteUrl } from "@/app/lib/siteUrl";

/**
 * The share link for a referral code, e.g. https://mangosta.in/r/RAVI7K2P.
 * Uses the live site address (NEXT_PUBLIC_SITE_URL / Vercel production);
 * when neither is set (local development) it uses the address the page
 * was opened on, so links work while testing.
 */
export function referralShareLink(code: string, req?: NextRequest): string {
  const configured =
    Boolean(process.env.NEXT_PUBLIC_SITE_URL) ||
    Boolean(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const base = configured || !req ? getSiteUrl() : req.nextUrl.origin;
  return `${base.replace(/\/+$/, "")}/r/${encodeURIComponent(code)}`;
}
