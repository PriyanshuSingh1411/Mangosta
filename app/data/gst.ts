// GST: rates, states and invoice amounts. Pure functions, safe for both
// client and server. Prices on the site INCLUDE GST, so the tax is worked
// out backwards from what the customer pays. Money is in paise here.

import type { ProductCategory } from "./productTypes";

export interface GstConfig {
  /** Shows "Inclusive of all taxes" and issues invoices / credit notes. */
  enabled: boolean;
  /** Orders shipped on or after this India date get an invoice (YYYY-MM-DD). */
  startDate: string;
  /** 1–3 letters, e.g. "MG" → MG/26-27/00001 (credit notes MGC/26-27/00001). */
  invoicePrefix: string;
  /** HSN code for products that don't have their own. */
  hsnByCategory: Record<ProductCategory, string>;
}

export const DEFAULT_GST_CONFIG: GstConfig = {
  enabled: false,
  startDate: "",
  invoicePrefix: "MG",
  // Starting points only: the right code depends on knitted / woven, men / women.
  hsnByCategory: {
    "t-shirts": "6109",
    hoodies: "6110",
    pants: "6203",
    jackets: "6201",
    accessories: "6505",
  },
};

/**
 * Clothing: 5% up to ₹2,500 per piece, 18% above (since 22 September 2025).
 * The limit is on the price after discount, without GST.
 */
export const CLOTHING_GST = { limitPaise: 250_000, low: 5, high: 18 } as const;

/** Rates an admin can fix for a product instead of the clothing rule. */
export const FIXED_GST_RATES = [0, 5, 18] as const;

export const INDIA_GST_STATES: Record<string, string> = {
  "Jammu and Kashmir": "01",
  "Himachal Pradesh": "02",
  Punjab: "03",
  Chandigarh: "04",
  Uttarakhand: "05",
  Haryana: "06",
  Delhi: "07",
  Rajasthan: "08",
  "Uttar Pradesh": "09",
  Bihar: "10",
  Sikkim: "11",
  "Arunachal Pradesh": "12",
  Nagaland: "13",
  Manipur: "14",
  Mizoram: "15",
  Tripura: "16",
  Meghalaya: "17",
  Assam: "18",
  "West Bengal": "19",
  Jharkhand: "20",
  Odisha: "21",
  Chhattisgarh: "22",
  "Madhya Pradesh": "23",
  Gujarat: "24",
  "Dadra and Nagar Haveli and Daman and Diu": "26",
  Maharashtra: "27",
  Karnataka: "29",
  Goa: "30",
  Lakshadweep: "31",
  Kerala: "32",
  "Tamil Nadu": "33",
  Puducherry: "34",
  "Andaman and Nicobar Islands": "35",
  Telangana: "36",
  "Andhra Pradesh": "37",
  Ladakh: "38",
};

export function stateNameForCode(code: string): string {
  return Object.entries(INDIA_GST_STATES).find(([, value]) => value === code)?.[0] ?? "";
}

export function stateCodeForName(name: string): string {
  const wanted = String(name || "").trim().toLowerCase();
  return Object.entries(INDIA_GST_STATES).find(([state]) => state.toLowerCase() === wanted)?.[1] ?? "";
}

const GSTIN_CHARACTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Format, state code and check digit of a GSTIN (not whether it is active). */
export function isValidGstin(value: string): boolean {
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)) return false;
  if (!stateNameForCode(value.slice(0, 2))) return false;

  let sum = 0;
  for (let index = 0; index < 14; index += 1) {
    const product = GSTIN_CHARACTERS.indexOf(value[index]) * (index % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARACTERS[(36 - (sum % 36)) % 36] === value[14];
}

/** GST % for one piece sold at this GST-inclusive price (after discount). */
export function gstRateFor(unitPaise: number, fixedRate?: number): number {
  if (typeof fixedRate === "number") return fixedRate;
  return unitPaise / (1 + CLOTHING_GST.low / 100) <= CLOTHING_GST.limitPaise
    ? CLOTHING_GST.low
    : CLOTHING_GST.high;
}

export interface GstAmounts {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
}

/** Splits a GST-inclusive amount; always adds up to it exactly. */
export function splitGst(totalPaise: number, rate: number, interState: boolean): GstAmounts {
  const tax = (totalPaise * rate) / (100 + rate);
  if (interState) {
    const igst = Math.round(tax);
    return { taxable: totalPaise - igst, cgst: 0, sgst: 0, igst, total: totalPaise };
  }
  const half = Math.round(tax / 2);
  return { taxable: totalPaise - 2 * half, cgst: half, sgst: half, igst: 0, total: totalPaise };
}

export function addGst(amounts: GstAmounts[]): GstAmounts {
  return amounts.reduce(
    (sum, item) => ({
      taxable: sum.taxable + item.taxable,
      cgst: sum.cgst + item.cgst,
      sgst: sum.sgst + item.sgst,
      igst: sum.igst + item.igst,
      total: sum.total + item.total,
    }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 }
  );
}

/**
 * Delivery is part of the same sale, so it takes the rate of the goods it
 * comes with; with mixed rates, the rate of the largest part.
 */
export function deliveryGstRate(lines: { rate: number; total: number }[]): number {
  const byRate = new Map<number, number>();
  for (const line of lines) byRate.set(line.rate, (byRate.get(line.rate) ?? 0) + line.total);
  return [...byRate].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? CLOTHING_GST.low;
}

// ------------------------------------------------------------------
// saved documents
// ------------------------------------------------------------------

export interface GstDocumentLine extends GstAmounts {
  /** Order line, or "delivery". */
  lineId: string;
  description: string;
  hsn: string;
  quantity: number;
  /** GST-inclusive price before coupon / reward (paise). */
  gross: number;
  discount: number;
  rate: number;
}

export interface GstDocument {
  id: string;
  kind: "invoice" | "credit-note";
  number: string;
  series: string;
  sequence: number;
  issuedAt: string;
  orderId: string;
  orderDate: string;
  /** Credit notes: the invoice they correct, and why. */
  against?: { number: string; issuedAt: string };
  reason?: string;
  seller: { legalName: string; address: string; gstin: string; stateCode: string; stateName: string; email: string; phone: string };
  buyer: { name: string; address: string; mobile: string };
  placeOfSupply: { code: string; name: string };
  interState: boolean;
  lines: GstDocumentLine[];
  totals: GstAmounts;
}

/** What the order pages need to link to a document. */
export type GstDocumentSummary = Pick<GstDocument, "id" | "kind" | "number" | "issuedAt"> & {
  taxPaise: number;
};

export const documentTax = (amounts: GstAmounts) => amounts.cgst + amounts.sgst + amounts.igst;
