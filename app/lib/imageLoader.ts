/**
 * Image sizes for the storefront. Photos on Cloudinary are resized,
 * compressed and sent in the best format for the browser (AVIF / WebP) by
 * Cloudinary itself. Every other address is used exactly as it is.
 *
 * The default export is the next/image loader (see next.config.ts).
 */

const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

/** Adds a Cloudinary transformation; null when the image can't have one. */
function transformCloudinary(src: string, transformation: string): string | null {
  const match = CLOUDINARY_UPLOAD.exec(src);
  // Vector / animated files and signed links must stay as they are.
  if (!match || /\.(svg|gif)(?:$|\?)/i.test(src) || match[2].startsWith("s--")) return null;
  return `${match[1]}${transformation}/${match[2]}`;
}

/** c_limit only ever makes a photo smaller, never larger than the original. */
export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }): string {
  return transformCloudinary(src, `f_auto,q_auto,c_limit,w_${width}`) ?? src;
}

const FULL_WIDTH_SIZES = [640, 828, 1200, 1920, 2560];

/** srcSet for a full-width <img>; undefined when only the original exists. */
export function fullWidthSrcSet(src: string): string | undefined {
  if (!transformCloudinary(src, "f_auto")) return undefined;
  return FULL_WIDTH_SIZES.map((width) => `${imageLoader({ src, width })} ${width}w`).join(", ");
}

/**
 * A product photo for link previews (WhatsApp, Instagram, …): 1200 × 630
 * JPG with the whole garment visible, padded with a matching background.
 */
export function sharePreviewImage(src: string): { url: string; width?: number; height?: number } {
  const url = transformCloudinary(src, "c_pad,b_auto,w_1200,h_630,f_jpg,q_auto");
  return url ? { url, width: 1200, height: 630 } : { url: src };
}
