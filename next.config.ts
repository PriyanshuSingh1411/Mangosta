import type { NextConfig } from "next";

// Sent with every page and API response.
const securityHeaders = [
  // Other websites can't show this site inside a frame (clickjacking).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  // Browsers must not guess file types.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites only see the domain a visitor came from, not the full page.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The store never uses these.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Always HTTPS (browsers ignore this on http://localhost).
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    // Cloudinary resizes the photos (see app/lib/imageLoader.ts).
    loader: "custom",
    loaderFile: "./app/lib/imageLoader.ts",
    // Few sizes, so Cloudinary creates (and counts) fewer versions.
    deviceSizes: [640, 828, 1200, 1920],
    imageSizes: [64, 128, 256, 384],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
