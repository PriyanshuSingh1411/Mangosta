// Refer & Earn: settings, labels and small helpers shared by the server,
// the Refer & Earn page and Admin → Referrals. No database code here.

export interface ReferralSettings {
  /** Program on / off. Off: no new referrals (earned rewards still work). */
  enabled: boolean;
  /** Reward coupon the referrer gets for each successful referral (₹). */
  referrerReward: number;
  /** Discount the friend gets on their first order (₹). */
  friendDiscount: number;
  /** Friend's minimum order value for the discount (₹, 0 = none). */
  friendMinOrder: number;
  /** Most a referrer can earn in total (₹, 0 = no limit). */
  maxEarnings: number;
  /** Days after delivery before the reward is released (return window). */
  holdDays: number;
  /** Days a reward coupon stays valid (0 = never expires). */
  rewardValidityDays: number;
  /** Minimum order value to use a reward coupon (₹, 0 = none). */
  rewardMinOrder: number;
  /** Off: every referral waits for the admin's approval. */
  autoApprove: boolean;
  /** Text sent with the share link. Placeholders: see TEMPLATE_HELP. */
  shareMessage: string;
  /** "How it works" / terms on the Refer & Earn page, one point per line. */
  terms: string;
}

export const REWARD_CODE_PREFIX = "RWD-";

export const DEFAULT_REFERRAL_SETTINGS: ReferralSettings = {
  enabled: true,
  referrerReward: 50,
  friendDiscount: 50,
  friendMinOrder: 0,
  maxEarnings: 4000,
  holdDays: 7,
  rewardValidityDays: 90,
  rewardMinOrder: 0,
  autoApprove: true,
  shareMessage:
    "Hey! Here's {friendDiscount} off your first MANGOSTA order. Use my code {code} at checkout or tap {link}",
  terms: [
    "Share your ticket with friends who haven't shopped on MANGOSTA before.",
    "Your friend gets {friendDiscount} off their first order{friendMinOrderText} with your code.",
    "You get a {reward} reward coupon once their order is delivered and the {holdDays}-day return window is over.",
    "You can collect up to {maxEarnings} in referral rewards.",
    "Reward coupons are valid for {validityDays} days, one per order, and can't be exchanged for cash.",
    "Cancelled or returned orders don't count. MANGOSTA may hold or cancel rewards that look like misuse, such as self-referrals or duplicate accounts.",
  ].join("\n"),
};

export const TEMPLATE_HELP =
  "{name} {code} {link} {reward} {friendDiscount} {maxEarnings} {holdDays} {validityDays} {friendMinOrderText}";

export type ReferralStatus =
  | "pending"
  | "delivered"
  | "approval"
  | "rewarded"
  | "capped"
  | "rejected"
  | "cancelled";

export const REFERRAL_STATUSES: ReferralStatus[] = [
  "pending",
  "delivered",
  "approval",
  "rewarded",
  "capped",
  "rejected",
  "cancelled",
];

/** Admin wording. */
export const REFERRAL_STATUS_LABELS: Record<ReferralStatus, string> = {
  pending: "ORDER PLACED",
  delivered: "IN RETURN WINDOW",
  approval: "NEEDS APPROVAL",
  rewarded: "REWARDED",
  capped: "LIMIT REACHED",
  rejected: "REJECTED",
  cancelled: "CANCELLED",
};

/** Customer wording (Refer & Earn page). */
export const REFERRAL_CUSTOMER_LABELS: Record<ReferralStatus, string> = {
  pending: "Order placed",
  delivered: "Delivered",
  approval: "Under review",
  rewarded: "Reward earned",
  capped: "Limit reached",
  rejected: "Not eligible",
  cancelled: "Order cancelled",
};

// ------------------------------------------------------------------
// helpers
// ------------------------------------------------------------------

/** ₹50, ₹4,000, ₹49.50 */
export function formatRupees(value: number): string {
  const amount = Number(value) || 0;
  const whole = Math.abs(amount - Math.round(amount)) < 0.005;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(amount);
}

/** Codes are case / space insensitive: "ravi 7k2p" → "RAVI7K2P". */
export function normalizeReferralCode(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 32);
}

/** "Priya Sharma" → "Priya S." ; no name → "pr***@gmail.com". */
export function maskFriendName(name: string, email: string): string {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length > 0) {
    const first = parts[0];
    const lastInitial = parts.length > 1 ? ` ${parts[parts.length - 1][0].toUpperCase()}.` : "";
    return `${first}${lastInitial}`;
  }
  const [user, domain] = String(email || "").split("@");
  if (user && domain) return `${user.slice(0, 2)}***@${domain}`;
  return "A friend";
}

/** Fills {placeholders} in the share message / terms. */
export function fillReferralTemplate(
  template: string,
  settings: ReferralSettings,
  extra: { name?: string; code?: string; link?: string } = {}
): string {
  const values: Record<string, string> = {
    name: extra.name ?? "",
    code: extra.code ?? "",
    link: extra.link ?? "",
    reward: formatRupees(settings.referrerReward),
    friendDiscount: formatRupees(settings.friendDiscount),
    maxEarnings: settings.maxEarnings > 0 ? formatRupees(settings.maxEarnings) : "unlimited",
    holdDays: String(settings.holdDays),
    validityDays: settings.rewardValidityDays > 0 ? String(settings.rewardValidityDays) : "unlimited",
    friendMinOrderText:
      settings.friendMinOrder > 0 ? ` (minimum order ${formatRupees(settings.friendMinOrder)})` : "",
  };
  return String(template || "").replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key] : match
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function amount(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value);
  if (value === "" || value === null || !Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number * 100) / 100));
}

function whole(value: unknown, fallback: number, min: number, max: number): number {
  const number = Number(value);
  if (value === "" || value === null || !Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function text(value: unknown, fallback: string, max: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.replace(/\r\n/g, "\n").slice(0, max);
  return trimmed.trim() ? trimmed : fallback;
}

/** Every value read or saved goes through here (safe defaults, limits). */
export function normalizeReferralSettings(value: unknown): ReferralSettings {
  const source = isRecord(value) ? value : {};
  const d = DEFAULT_REFERRAL_SETTINGS;
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : d.enabled,
    referrerReward: amount(source.referrerReward, d.referrerReward, 1, 100000),
    friendDiscount: amount(source.friendDiscount, d.friendDiscount, 1, 100000),
    friendMinOrder: amount(source.friendMinOrder, d.friendMinOrder, 0, 1000000),
    maxEarnings: amount(source.maxEarnings, d.maxEarnings, 0, 10000000),
    holdDays: whole(source.holdDays, d.holdDays, 0, 90),
    rewardValidityDays: whole(source.rewardValidityDays, d.rewardValidityDays, 0, 3650),
    rewardMinOrder: amount(source.rewardMinOrder, d.rewardMinOrder, 0, 1000000),
    autoApprove: typeof source.autoApprove === "boolean" ? source.autoApprove : d.autoApprove,
    shareMessage: text(source.shareMessage, d.shareMessage, 500),
    terms: text(source.terms, d.terms, 4000),
  };
}

/** What the Refer & Earn page shows (no admin-only details). */
export interface PublicReferralProgram {
  enabled: boolean;
  referrerReward: number;
  friendDiscount: number;
  friendMinOrder: number;
  maxEarnings: number;
  holdDays: number;
  rewardValidityDays: number;
  terms: string[];
}

export function toPublicReferralProgram(settings: ReferralSettings): PublicReferralProgram {
  return {
    enabled: settings.enabled,
    referrerReward: settings.referrerReward,
    friendDiscount: settings.friendDiscount,
    friendMinOrder: settings.friendMinOrder,
    maxEarnings: settings.maxEarnings,
    holdDays: settings.holdDays,
    rewardValidityDays: settings.rewardValidityDays,
    terms: fillReferralTemplate(settings.terms, settings)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  };
}

export const REFERRAL_LINK_COOKIE = "mangosta_ref";
export const REFERRAL_LINK_COOKIE_DAYS = 30;
