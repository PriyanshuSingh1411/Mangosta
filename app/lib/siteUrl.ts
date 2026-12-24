/** The store's own address. Update it here if the domain ever changes. */
const STORE_URL = "https://www.mangosta.in";

/**
 * The site's absolute address, for links in emails, page metadata, the
 * sitemap and robots.txt: NEXT_PUBLIC_SITE_URL if set, otherwise Vercel's
 * production address. Vercel's free *.vercel.app address is never used, so
 * Google and customers always see the store's own domain. No database
 * import, so any file can use it.
 */
export function getSiteUrl(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`,
  ];

  for (const candidate of candidates) {
    const address = String(candidate ?? "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\/[^/]+/.test(address) || /^https?:\/\/[^/]+\.vercel\.app$/i.test(address)) continue;
    // mangosta.in forwards to www.mangosta.in: use the final address.
    return address.toLowerCase() === "https://mangosta.in" ? STORE_URL : address;
  }

  return STORE_URL;
}
