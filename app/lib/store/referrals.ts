import "server-only";

import { randomBytes } from "crypto";
import type { ClientSession, Filter } from "mongodb";
import { getDb, isDuplicateKeyError, omitMongoId } from "./core";
import { getCheckoutSettings } from "./checkout";
import {
  DEFAULT_REFERRAL_SETTINGS,
  formatRupees,
  maskFriendName,
  normalizeReferralCode,
  normalizeReferralSettings,
  REWARD_CODE_PREFIX,
  type ReferralSettings,
  type ReferralStatus,
} from "@/app/data/referralTypes";

// Refer & Earn.
//
//   1. A signed-in customer creates their referral code (Refer & Earn page).
//   2. A friend uses it at checkout (typed, from the coupon list, or added
//      automatically when they signed up through the share link) and gets
//      `friendDiscount` off their FIRST order.
//   3. The order is recorded as a referral ("pending"). Cancelled / RTO →
//      "cancelled". Delivered → "delivered", released after `holdDays`
//      (the return window).
//   4. Released: the referrer gets a personal reward coupon worth
//      `referrerReward` (up to `maxEarnings` in total). Needs admin approval
//      when auto-approve is off or the referral was flagged (same mobile /
//      address as the referrer). A fully returned order is rejected.
//
// Collections:
//   referralCodes    one per customer (_id = the code)
//   referrals        one per referred order (_id = id)
//   referralRewards  one per reward coupon (_id = id, code unique)
//   referralSettings the admin settings (_id = "default")
//   referralLocks    short per-referrer locks while a reward is issued

// ============================================================
// Types
// ============================================================

export interface ReferralCode {
  code: string;
  userId: string;
  email: string;
  firstName: string;
  createdAt: string;
  blocked: boolean;
  blockedReason?: string;
}

export interface ReferralHistoryEntry {
  at: string;
  status: ReferralStatus | "note";
  note: string;
  by: "system" | "admin";
}

export interface Referral {
  id: string;
  code: string;
  referrerId: string;
  referrerEmail: string;
  referrerName: string;
  friendId: string;
  friendEmail: string;
  friendName: string;
  orderId: string;
  orderSubtotal: number;
  orderTotal: number;
  friendDiscount: number;
  status: ReferralStatus;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string;
  releaseAt?: string;
  rewardAmount?: number;
  rewardId?: string;
  rewardCode?: string;
  /** Possible misuse found when the order was placed (needs approval). */
  flags: string[];
  rejectReason?: string;
  history: ReferralHistoryEntry[];
}

export type ReferralRewardStatus = "active" | "used" | "revoked";

export interface ReferralReward {
  id: string;
  code: string;
  userId: string;
  email: string;
  amount: number;
  minOrderValue: number;
  status: ReferralRewardStatus;
  referralId: string;
  friendName: string;
  createdAt: string;
  /** "" = never expires. */
  expiresAt: string;
  usedAt?: string;
  usedOrderId?: string;
  revokedReason?: string;
}

type CodeDocument = ReferralCode & { _id: string };
type ReferralDocument = Referral & { _id: string };
type RewardDocument = ReferralReward & { _id: string };
type SettingsDocument = ReferralSettings & { _id: "default"; updatedAt?: string };
type LockDocument = { _id: string; expiresAt: Date };

/** The signed-in customer at checkout (same shape as CouponCustomer). */
export interface ReferralCustomer {
  userId?: string;
  email: string;
}

/**
 * A referral / reward code the customer can't use. The message is shown
 * to the customer; coupons.ts turns it into a CouponError.
 */
export class ReferralCouponError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReferralCouponError";
  }
}

/** An admin action that isn't allowed (message shown in the admin). */
export class ReferralActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReferralActionError";
  }
}

const DAY_MS = 86_400_000;
const REWARD_MARKER = "referral-reward:";

// ============================================================
// Collections + indexes
// ============================================================

async function collections() {
  const db = await getDb();
  return {
    codes: db.collection<CodeDocument>("referralCodes"),
    referrals: db.collection<ReferralDocument>("referrals"),
    rewards: db.collection<RewardDocument>("referralRewards"),
    settings: db.collection<SettingsDocument>("referralSettings"),
    locks: db.collection<LockDocument>("referralLocks"),
    users: db.collection("users"),
    orders: db.collection("orders"),
  };
}

let indexesReady: Promise<void> | null = null;

/**
 * Creates the collections and indexes once per server. Called before any
 * transaction can touch them (index creation can't run inside one).
 */
export function ensureReferralIndexes(): Promise<void> {
  if (!indexesReady) {
    indexesReady = (async () => {
      const { codes, referrals, rewards, locks } = await collections();
      await Promise.all([
        codes.createIndex({ userId: 1 }, { unique: true }),
        referrals.createIndex({ orderId: 1 }, { unique: true }),
        referrals.createIndex({ referrerId: 1, createdAt: -1 }),
        referrals.createIndex({ friendId: 1 }),
        referrals.createIndex({ status: 1, releaseAt: 1 }),
        rewards.createIndex({ code: 1 }, { unique: true }),
        rewards.createIndex({ userId: 1, createdAt: -1 }),
        locks.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      ]);
    })().catch((error) => {
      indexesReady = null;
      throw error;
    });
  }
  return indexesReady;
}

// ============================================================
// Settings
// ============================================================

export async function getReferralSettings(): Promise<ReferralSettings> {
  const { settings } = await collections();
  const document = await settings.findOne({ _id: "default" });
  return document ? normalizeReferralSettings(omitMongoId(document)) : { ...DEFAULT_REFERRAL_SETTINGS };
}

export async function saveReferralSettings(input: unknown): Promise<ReferralSettings> {
  const normalized = normalizeReferralSettings(input);
  const { settings } = await collections();
  await settings.updateOne(
    { _id: "default" },
    { $set: { ...normalized, updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
  return normalized;
}

// ============================================================
// Small helpers
// ============================================================

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(length: number): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function money(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(Math.max(0, number) * 100) / 100 : 0;
}

function normalizeEmail(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

function digitsOnly(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(-10);
}

function addressKey(customer: Record<string, unknown> | undefined): string {
  if (!customer) return "";
  const address = String(customer.address ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const pin = String(customer.postalCode ?? "").replace(/\D/g, "");
  return address && pin ? `${address}|${pin}` : "";
}

function fullName(first: unknown, last: unknown): string {
  return [String(first ?? "").trim(), String(last ?? "").trim()].filter(Boolean).join(" ");
}

function toCode(document: CodeDocument): ReferralCode {
  return {
    code: document.code || document._id,
    userId: String(document.userId),
    email: normalizeEmail(document.email),
    firstName: String(document.firstName ?? ""),
    createdAt: String(document.createdAt ?? ""),
    blocked: document.blocked === true,
    ...(document.blockedReason ? { blockedReason: String(document.blockedReason) } : {}),
  };
}

function toReferral(document: ReferralDocument): Referral {
  const referral = omitMongoId(document) as Referral;
  return {
    ...referral,
    flags: Array.isArray(referral.flags) ? referral.flags : [],
    history: Array.isArray(referral.history) ? referral.history : [],
  };
}

function toReward(document: RewardDocument): ReferralReward {
  return omitMongoId(document) as ReferralReward;
}

/** active / used / revoked, or "expired" for an unused reward past its date. */
export function rewardDisplayStatus(
  reward: Pick<ReferralReward, "status" | "expiresAt">,
  now = new Date()
): ReferralRewardStatus | "expired" {
  if (reward.status !== "active") return reward.status;
  if (reward.expiresAt) {
    const expires = new Date(reward.expiresAt);
    if (!Number.isNaN(expires.getTime()) && now > expires) return "expired";
  }
  return "active";
}

/** Non-cancelled orders of this customer (by account id and by email). */
async function countPreviousOrders(customer: ReferralCustomer, session?: ClientSession): Promise<number> {
  const owner: Record<string, string>[] = [];
  if (customer.userId) owner.push({ userId: customer.userId });
  if (customer.email) owner.push({ "customer.email": normalizeEmail(customer.email) });
  if (owner.length === 0) return 0;
  const { orders } = await collections();
  return orders.countDocuments({ $or: owner, status: { $ne: "cancelled" } }, { session });
}

// ============================================================
// Referral codes
// ============================================================

export async function getReferralCodeForUser(userId: string): Promise<ReferralCode | null> {
  await ensureReferralIndexes();
  const { codes } = await collections();
  const document = await codes.findOne({ userId });
  return document ? toCode(document) : null;
}

export async function findReferralCode(code: string, session?: ClientSession): Promise<ReferralCode | null> {
  const normalized = normalizeReferralCode(code);
  if (!normalized || normalized.startsWith(REWARD_CODE_PREFIX)) return null;
  const { codes } = await collections();
  const document = await codes.findOne({ _id: normalized }, { session });
  return document ? toCode(document) : null;
}

/** True when an admin coupon or a cart-value reward already uses this code. */
async function codeTakenElsewhere(code: string): Promise<boolean> {
  const db = await getDb();
  const coupon = await db
    .collection<{ _id: string; code?: string }>("coupons")
    .findOne({ $or: [{ _id: code }, { code }] }, { projection: { _id: 1 } });
  if (coupon) return true;
  const checkout = await getCheckoutSettings();
  return checkout.progressRewards.some((reward) => reward.couponCode === code);
}

/**
 * The customer's referral code, created the first time (e.g. "RAVI7K2P":
 * up to 5 letters of the first name + 4 random characters).
 */
export async function getOrCreateReferralCode(user: {
  id: string;
  email: string;
  firstName: string;
}): Promise<ReferralCode> {
  await ensureReferralIndexes();
  const { codes } = await collections();

  const existing = await codes.findOne({ userId: user.id });
  if (existing) return toCode(existing);

  const letters = String(user.firstName || "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 5);
  const prefix = letters.length >= 2 ? letters : "MANGO";

  for (let attempt = 0; attempt < 8; attempt++) {
    const code = `${prefix}${randomCode(attempt < 4 ? 4 : 6)}`;
    if (await codeTakenElsewhere(code)) continue;

    const document: CodeDocument = {
      _id: code,
      code,
      userId: user.id,
      email: normalizeEmail(user.email),
      firstName: String(user.firstName || "").trim(),
      createdAt: nowIso(),
      blocked: false,
    };

    try {
      await codes.insertOne(document);
      return toCode(document);
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      // Either the code clashed, or this customer's code was just created
      // by a parallel request (unique userId): use that one.
      const created = await codes.findOne({ userId: user.id });
      if (created) return toCode(created);
    }
  }

  throw new Error("Could not create a unique referral code.");
}

// ============================================================
// Checkout: using a referral code / a reward code
// ============================================================

export interface ReferralCouponResult {
  kind: "friend" | "reward";
  code: string;
  discount: number;
  discountValue: number;
  minOrderValue: number;
  expiresAt: string;
  /** Shown in the checkout coupon list. */
  label: string;
  /** reward kind only */
  rewardId?: string;
}

/**
 * Why this customer can't use the friend's code (ignoring the minimum
 * order), or null when they can.
 */
function friendCodeProblem(
  code: ReferralCode,
  settings: ReferralSettings,
  customer: ReferralCustomer | null,
  previousOrders: number
): string | null {
  if (!settings.enabled) return "The referral program is paused right now.";
  if (code.blocked) return "This referral code is no longer active.";
  if (!customer || (!customer.userId && !customer.email)) return "Please sign in to use a referral code.";
  if (
    (customer.userId && customer.userId === code.userId) ||
    (customer.email && normalizeEmail(customer.email) === code.email)
  ) {
    return "You can't use your own referral code.";
  }
  if (previousOrders > 0) return "Referral codes are only for your first MANGOSTA order.";
  return null;
}

function rewardProblem(reward: ReferralReward, customer: ReferralCustomer | null): string | null {
  if (!customer || (!customer.userId && !customer.email)) return "Please sign in to use your reward.";
  if (customer.userId !== reward.userId) {
    return "This reward code can only be used by the account that earned it.";
  }
  const status = rewardDisplayStatus(reward);
  if (status === "used") return "You've already used this reward.";
  if (status === "revoked") return "This reward is no longer available.";
  if (status === "expired") return "This reward has expired.";
  return null;
}

/**
 * Checks a code at checkout. Returns null when it isn't a referral or
 * reward code at all (so the caller can say "Invalid coupon code."), the
 * discount when it can be used, or throws ReferralCouponError.
 */
export async function checkReferralCoupon(
  rawCode: string,
  subtotal: number,
  customer: ReferralCustomer | null,
  session?: ClientSession
): Promise<ReferralCouponResult | null> {
  const code = normalizeReferralCode(rawCode);
  if (!code) return null;
  if (!session) await ensureReferralIndexes();

  const safeSubtotal = money(subtotal);
  const { rewards } = await collections();

  if (code.startsWith(REWARD_CODE_PREFIX)) {
    const document = await rewards.findOne({ code }, { session });
    if (!document) return null;
    const reward = toReward(document);
    const problem = rewardProblem(reward, customer);
    if (problem) throw new ReferralCouponError(problem);
    if (safeSubtotal < reward.minOrderValue) {
      throw new ReferralCouponError(`This reward needs a minimum order of ${formatRupees(reward.minOrderValue)}.`);
    }
    const discount = Math.min(safeSubtotal, reward.amount);
    if (discount <= 0) throw new ReferralCouponError("This reward does not apply to this order.");
    return {
      kind: "reward",
      code,
      discount,
      discountValue: reward.amount,
      minOrderValue: reward.minOrderValue,
      expiresAt: reward.expiresAt,
      label: "Referral reward",
      rewardId: reward.id,
    };
  }

  const referralCode = await findReferralCode(code, session);
  if (!referralCode) return null;

  const settings = await getReferralSettings();
  const previousOrders = customer ? await countPreviousOrders(customer, session) : 0;
  const problem = friendCodeProblem(referralCode, settings, customer, previousOrders);
  if (problem) throw new ReferralCouponError(problem);

  if (safeSubtotal < settings.friendMinOrder) {
    throw new ReferralCouponError(
      `Referral codes need a minimum order of ${formatRupees(settings.friendMinOrder)}.`
    );
  }

  const discount = Math.min(safeSubtotal, settings.friendDiscount);
  if (discount <= 0) throw new ReferralCouponError("This referral code does not apply to this order.");

  return {
    kind: "friend",
    code,
    discount,
    discountValue: settings.friendDiscount,
    minOrderValue: settings.friendMinOrder,
    expiresAt: "",
    label: referralCode.firstName ? `Referral gift from ${referralCode.firstName}` : "Referral gift",
  };
}

/**
 * Inside the order transaction (see redeemCoupon): re-checks the code and,
 * for a reward, marks it used (conditional update, so it's used once).
 * Returns null when the code isn't a referral / reward code, "" for a
 * friend's code (nothing to give back), or a marker for releaseReferralCoupon.
 */
export async function redeemReferralCoupon(
  rawCode: string,
  subtotal: number,
  expectedDiscount: number,
  customer: ReferralCustomer,
  session?: ClientSession
): Promise<string | null> {
  const result = await checkReferralCoupon(rawCode, subtotal, customer, session);
  if (!result) return null;

  if (Math.abs(result.discount - expectedDiscount) > 0.005) {
    throw new ReferralCouponError(
      "This referral offer changed while you were checking out. Please review your order and try again."
    );
  }

  if (result.kind === "friend") return "";

  const { rewards } = await collections();
  const updated = await rewards.updateOne(
    { _id: result.rewardId as string, status: "active" },
    { $set: { status: "used", usedAt: nowIso() } },
    { session }
  );
  if (updated.modifiedCount !== 1) throw new ReferralCouponError("You've already used this reward.");

  return `${REWARD_MARKER}${result.rewardId}`;
}

/** True for markers returned by redeemReferralCoupon(). */
export function isReferralCouponMarker(value: string): boolean {
  return value.startsWith(REWARD_MARKER);
}

/** Gives back a reward taken by redeemReferralCoupon() (order not placed). */
export async function releaseReferralCoupon(marker: string): Promise<void> {
  if (!isReferralCouponMarker(marker)) return;
  const rewardId = marker.slice(REWARD_MARKER.length);
  try {
    const { rewards } = await collections();
    await rewards.updateOne(
      { _id: rewardId, status: "used" },
      { $set: { status: "active" }, $unset: { usedAt: "", usedOrderId: "" } }
    );
  } catch (error) {
    console.error(`[REFERRAL] Could not give back reward ${rewardId}. Reactivate it in Admin → Referrals.`, error);
  }
}

/** Minimal order fields the referral hooks read. */
export interface ReferralOrderInfo {
  id: string;
  userId?: string;
  couponCode?: string;
  subtotal: number;
  total: number;
  discount?: number;
  customer: {
    email: string;
    firstName: string;
    lastName: string;
    mobile: string;
    address: string;
    postalCode: string;
  };
}

/**
 * Called by placeOrder() right after the order is saved (inside the same
 * transaction when there is one): records a friend's referral, or links a
 * used reward to its order.
 */
export async function recordReferralOrder(order: ReferralOrderInfo, session?: ClientSession): Promise<void> {
  const code = normalizeReferralCode(order.couponCode ?? "");
  if (!code) return;

  const { rewards, referrals, users, orders } = await collections();

  if (code.startsWith(REWARD_CODE_PREFIX)) {
    await rewards.updateOne({ code, status: "used" }, { $set: { usedOrderId: order.id } }, { session });
    return;
  }

  const referralCode = await findReferralCode(code, session);
  if (!referralCode) return;

  // Possible misuse: the friend's order goes to the referrer's own mobile
  // number or address. Recorded as flags; flagged referrals wait for the
  // admin's approval instead of paying out automatically.
  const flags: string[] = [];
  const referrer = await users.findOne(
    { id: referralCode.userId },
    { projection: { _id: 0, mobile: 1, firstName: 1, lastName: 1, email: 1 }, session }
  );
  const orderMobile = digitsOnly(order.customer.mobile);
  if (orderMobile && referrer && digitsOnly(referrer.mobile) === orderMobile) {
    flags.push("Same mobile number as the referrer");
  }
  const orderAddress = addressKey(order.customer as unknown as Record<string, unknown>);
  if (orderAddress) {
    const referrerOrders = await orders
      .find(
        { userId: referralCode.userId },
        { projection: { _id: 0, customer: 1 }, session, limit: 50 }
      )
      .toArray();
    if (referrerOrders.some((item) => addressKey(item.customer as Record<string, unknown>) === orderAddress)) {
      flags.push("Same delivery address as the referrer");
    }
  }

  const now = nowIso();
  const document: ReferralDocument = {
    _id: newId("REF"),
    id: "",
    code,
    referrerId: referralCode.userId,
    referrerEmail: referralCode.email,
    referrerName:
      fullName(referrer?.firstName, referrer?.lastName) || referralCode.firstName || referralCode.email,
    friendId: String(order.userId ?? ""),
    friendEmail: normalizeEmail(order.customer.email),
    friendName: fullName(order.customer.firstName, order.customer.lastName),
    orderId: order.id,
    orderSubtotal: money(order.subtotal),
    orderTotal: money(order.total),
    friendDiscount: money(order.discount),
    status: "pending",
    createdAt: now,
    updatedAt: now,
    flags,
    history: [
      {
        at: now,
        status: "pending",
        note: `Order ${order.id} placed with code ${code}.`,
        by: "system",
      },
    ],
  };
  document.id = document._id;

  await referrals.insertOne(document, { session });
}

// ============================================================
// Order lifecycle hooks (called by orders.ts, never throw)
// ============================================================

/** Order cancelled (before shipping, or returned to us undelivered). */
export async function onReferralOrderCancelled(order: { id: string; couponCode?: string }): Promise<void> {
  try {
    const { referrals, rewards } = await collections();
    const now = nowIso();
    await referrals.updateMany(
      { orderId: order.id, status: { $in: ["pending", "delivered", "approval"] } },
      {
        $set: { status: "cancelled", updatedAt: now },
        $push: { history: { at: now, status: "cancelled", note: "The order was cancelled.", by: "system" } },
      }
    );

    const code = normalizeReferralCode(order.couponCode ?? "");
    if (code.startsWith(REWARD_CODE_PREFIX)) {
      await rewards.updateOne(
        { code, status: "used", $or: [{ usedOrderId: order.id }, { usedOrderId: { $exists: false } }] },
        { $set: { status: "active" }, $unset: { usedAt: "", usedOrderId: "" } }
      );
    }
  } catch (error) {
    console.error(`[REFERRAL] Could not update referrals for cancelled order ${order.id}.`, error);
  }
}

/** Order delivered: starts the hold (return window) before the reward. */
export async function onReferralOrderDelivered(orderId: string, deliveredAt?: string): Promise<void> {
  try {
    const { referrals } = await collections();
    const referral = await referrals.findOne({ orderId, status: "pending" });
    if (!referral) return;

    const settings = await getReferralSettings();
    const delivered = deliveredAt && !Number.isNaN(new Date(deliveredAt).getTime()) ? deliveredAt : nowIso();
    const releaseAt = new Date(new Date(delivered).getTime() + settings.holdDays * DAY_MS).toISOString();
    const now = nowIso();

    await referrals.updateOne(
      { _id: referral._id, status: "pending" },
      {
        $set: { status: "delivered", deliveredAt: delivered, releaseAt, updatedAt: now },
        $push: {
          history: {
            at: now,
            status: "delivered",
            note:
              settings.holdDays > 0
                ? `Delivered. Reward due after the ${settings.holdDays}-day return window.`
                : "Delivered.",
            by: "system",
          },
        },
      }
    );

    await processDueReferrals({ referralId: referral._id });
  } catch (error) {
    console.error(`[REFERRAL] Could not update the referral for delivered order ${orderId}.`, error);
  }
}

// ============================================================
// Releasing rewards
// ============================================================

type ReturnState = "none" | "open" | "partial" | "full";

/** Return requests of the friend's order (exchanges don't count). */
async function orderReturnState(orderId: string): Promise<ReturnState> {
  const db = await getDb();
  const requests = await db
    .collection("returnRequests")
    .find({ orderId, type: "return", status: { $ne: "rejected" } }, { projection: { _id: 0, status: 1, items: 1 } })
    .toArray();
  if (requests.length === 0) return "none";
  if (requests.some((request) => request.status !== "completed")) return "open";

  const order = await db.collection("orders").findOne({ _id: orderId as never }, { projection: { _id: 0, lines: 1 } });
  const ordered = Array.isArray(order?.lines)
    ? order.lines.reduce((sum: number, line: { quantity?: unknown }) => sum + (Number(line.quantity) || 0), 0)
    : 0;
  const returned = requests.reduce(
    (sum, request) =>
      sum +
      (Array.isArray(request.items)
        ? request.items.reduce((inner: number, item: { quantity?: unknown }) => inner + (Number(item.quantity) || 0), 0)
        : 0),
    0
  );
  return ordered > 0 && returned >= ordered ? "full" : "partial";
}

async function withReferrerLock<T>(referrerId: string, work: () => Promise<T>): Promise<T | null> {
  const { locks } = await collections();
  const lockId = `referrer:${referrerId}`;
  const take = () => locks.insertOne({ _id: lockId, expiresAt: new Date(Date.now() + 30_000) });

  try {
    await take();
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    // A lock left by a crashed request expires after 30 seconds.
    const removed = await locks.deleteOne({ _id: lockId, expiresAt: { $lt: new Date() } });
    if (removed.deletedCount !== 1) return null;
    try {
      await take();
    } catch (retryError) {
      if (isDuplicateKeyError(retryError)) return null;
      throw retryError;
    }
  }

  try {
    return await work();
  } finally {
    await locks.deleteOne({ _id: lockId }).catch(() => undefined);
  }
}

/** Total rewards issued to this customer (revoked ones don't count). */
async function earnedSoFar(userId: string): Promise<number> {
  const { rewards } = await collections();
  const result = await rewards
    .aggregate<{ total: number }>([
      { $match: { userId, status: { $ne: "revoked" } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ])
    .toArray();
  return money(result[0]?.total ?? 0);
}

/**
 * Issues the referrer's reward coupon for one referral (delivered or
 * waiting for approval). Respects the max-earnings limit: a referrer at
 * the limit gets "capped" (no reward), close to it gets what is left.
 * Returns false when another request is issuing a reward for the same
 * referrer right now (it will be picked up next time).
 */
async function releaseReward(referralId: string, by: "system" | "admin", note = ""): Promise<boolean> {
  const { referrals, rewards } = await collections();
  const referral = await referrals.findOne({ _id: referralId, status: { $in: ["delivered", "approval"] } });
  if (!referral) return true;

  const outcome = await withReferrerLock(referral.referrerId, async () => {
    const settings = await getReferralSettings();
    const now = new Date();
    const earned = await earnedSoFar(referral.referrerId);
    const remaining = settings.maxEarnings > 0 ? Math.max(0, settings.maxEarnings - earned) : Infinity;
    const amount = money(Math.min(settings.referrerReward, remaining));

    if (amount <= 0) {
      await referrals.updateOne(
        { _id: referral._id, status: referral.status },
        {
          $set: { status: "capped", updatedAt: now.toISOString() },
          $push: {
            history: {
              at: now.toISOString(),
              status: "capped",
              note: `No reward: the referrer already earned the ${formatRupees(settings.maxEarnings)} limit.`,
              by,
            },
          },
        }
      );
      return true;
    }

    const rewardId = `RW-${referral._id}`;
    const rewardCode = `${REWARD_CODE_PREFIX}${randomCode(6)}`;
    const reward: RewardDocument = {
      _id: rewardId,
      id: rewardId,
      code: rewardCode,
      userId: referral.referrerId,
      email: referral.referrerEmail,
      amount,
      minOrderValue: settings.rewardMinOrder,
      status: "active",
      referralId: referral._id,
      friendName: referral.friendName,
      createdAt: now.toISOString(),
      expiresAt:
        settings.rewardValidityDays > 0
          ? new Date(now.getTime() + settings.rewardValidityDays * DAY_MS).toISOString()
          : "",
    };

    let insertedNow = false;
    try {
      await rewards.insertOne(reward);
      insertedNow = true;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }

    const stored = await rewards.findOne({ _id: rewardId });
    if (!stored) return true;

    const claimed = await referrals.updateOne(
      { _id: referral._id, status: { $in: ["delivered", "approval"] } },
      {
        $set: {
          status: "rewarded",
          rewardAmount: stored.amount,
          rewardId,
          rewardCode: stored.code,
          updatedAt: now.toISOString(),
        },
        $push: {
          history: {
            at: now.toISOString(),
            status: "rewarded",
            note: `${formatRupees(stored.amount)} reward ${stored.code} issued.${note ? ` ${note}` : ""}`,
            by,
          },
        },
      }
    );

    if (claimed.modifiedCount !== 1 && insertedNow) {
      // Changed meanwhile (e.g. rejected by the admin): undo this reward.
      await rewards.deleteOne({ _id: rewardId, status: "active" });
    }
    return true;
  });

  return outcome !== null;
}

/**
 * Releases referrals whose hold has ended: fully returned orders are
 * rejected, open returns wait, flagged referrals (or all of them, when
 * auto-approve is off) go to "approval", the rest get their reward.
 * Called by the daily cron, the admin page and the customer's page.
 */
export async function processDueReferrals(
  filter: { referrerId?: string; referralId?: string } = {},
  limit = 50
): Promise<{ released: number; approval: number; rejected: number }> {
  const summary = { released: 0, approval: 0, rejected: 0 };
  await ensureReferralIndexes();
  const { referrals } = await collections();
  const settings = await getReferralSettings();
  const now = nowIso();

  const query: Filter<ReferralDocument> = { status: "delivered", releaseAt: { $lte: now } };
  if (filter.referrerId) query.referrerId = filter.referrerId;
  if (filter.referralId) query._id = filter.referralId;

  const due = await referrals.find(query).sort({ releaseAt: 1 }).limit(limit).toArray();

  for (const referral of due) {
    try {
      const returns = await orderReturnState(referral.orderId);
      if (returns === "open") continue;

      if (returns === "full") {
        await referrals.updateOne(
          { _id: referral._id, status: "delivered" },
          {
            $set: { status: "rejected", rejectReason: "The order was returned.", updatedAt: now },
            $push: { history: { at: now, status: "rejected", note: "The order was returned.", by: "system" } },
          }
        );
        summary.rejected++;
        continue;
      }

      const flags = Array.isArray(referral.flags) ? referral.flags : [];
      if (!settings.autoApprove || flags.length > 0) {
        await referrals.updateOne(
          { _id: referral._id, status: "delivered" },
          {
            $set: { status: "approval", updatedAt: now },
            $push: {
              history: {
                at: now,
                status: "approval",
                note: flags.length > 0 ? `Waiting for approval: ${flags.join("; ")}.` : "Waiting for approval.",
                by: "system",
              },
            },
          }
        );
        summary.approval++;
        continue;
      }

      if (await releaseReward(referral._id, "system")) summary.released++;
    } catch (error) {
      console.error(`[REFERRAL] Could not process referral ${referral._id}.`, error);
    }
  }

  return summary;
}

// ============================================================
// Sign-up through a share link
// ============================================================

/**
 * New account created after opening a share link: remembered as referred
 * by that code, so checkout offers the friend's gift automatically.
 */
export async function attachReferrerToNewUser(
  user: { id: string; email: string },
  rawCode: string
): Promise<void> {
  try {
    const code = await findReferralCode(rawCode);
    if (!code || code.blocked) return;
    if (code.userId === user.id || code.email === normalizeEmail(user.email)) return;
    const { users } = await collections();
    await users.updateOne(
      { id: user.id, referredBy: { $exists: false } },
      { $set: { referredBy: { code: code.code, referrerId: code.userId, at: nowIso() } } }
    );
  } catch (error) {
    console.error("[REFERRAL] Could not link the new account to its referral code.", error);
  }
}

// ============================================================
// Checkout coupon list
// ============================================================

export interface ReferralCouponOffer {
  code: string;
  discountType: "fixed";
  discountValue: number;
  minOrderValue: number;
  maxDiscount: number;
  startsAt: string;
  expiresAt: string;
  label: string;
  /** The friend's gift: applied automatically at checkout. */
  autoApply?: boolean;
}

/**
 * Referral offers for the checkout coupon list: the friend's gift (when
 * the customer signed up through a share link, or opened one) and the
 * customer's own unused reward coupons.
 */
export async function getReferralOffersForCustomer(
  customer: ReferralCustomer & { userId: string },
  linkCode = ""
): Promise<ReferralCouponOffer[]> {
  await ensureReferralIndexes();
  const offers: ReferralCouponOffer[] = [];
  const { users, rewards } = await collections();

  const user = await users.findOne({ id: customer.userId }, { projection: { _id: 0, referredBy: 1 } });
  const giftCode = normalizeReferralCode(
    (user?.referredBy as { code?: string } | undefined)?.code || linkCode
  );

  if (giftCode) {
    const code = await findReferralCode(giftCode);
    if (code) {
      const settings = await getReferralSettings();
      const previousOrders = await countPreviousOrders(customer);
      if (!friendCodeProblem(code, settings, customer, previousOrders)) {
        offers.push({
          code: code.code,
          discountType: "fixed",
          discountValue: settings.friendDiscount,
          minOrderValue: settings.friendMinOrder,
          maxDiscount: 0,
          startsAt: "",
          expiresAt: "",
          label: code.firstName ? `Referral gift from ${code.firstName}` : "Referral gift",
          autoApply: true,
        });
      }
    }
  }

  const now = new Date();
  const owned = await rewards.find({ userId: customer.userId, status: "active" }).sort({ createdAt: 1 }).toArray();
  for (const document of owned) {
    const reward = toReward(document);
    if (rewardDisplayStatus(reward, now) !== "active") continue;
    offers.push({
      code: reward.code,
      discountType: "fixed",
      discountValue: reward.amount,
      minOrderValue: reward.minOrderValue,
      maxDiscount: 0,
      startsAt: "",
      expiresAt: reward.expiresAt,
      label: "Referral reward",
    });
  }

  return offers;
}

// ============================================================
// Customer page (Refer & Earn)
// ============================================================

export interface CustomerReferralSummary {
  code: string | null;
  blocked: boolean;
  stats: {
    earned: number;
    maxEarnings: number;
    remaining: number | null;
    successful: number;
    inProgress: number;
    total: number;
  };
  referrals: {
    id: string;
    friendName: string;
    status: ReferralStatus;
    createdAt: string;
    releaseAt: string;
    rewardAmount: number;
  }[];
  rewards: {
    code: string;
    amount: number;
    minOrderValue: number;
    status: ReferralRewardStatus | "expired";
    createdAt: string;
    expiresAt: string;
    friendName: string;
  }[];
}

export async function getCustomerReferralSummary(userId: string): Promise<CustomerReferralSummary> {
  await ensureReferralIndexes();
  await processDueReferrals({ referrerId: userId }).catch((error) =>
    console.error("[REFERRAL] Could not process due referrals.", error)
  );

  const { codes, referrals, rewards } = await collections();
  const [codeDocument, referralDocuments, rewardDocuments, settings] = await Promise.all([
    codes.findOne({ userId }),
    referrals.find({ referrerId: userId }).sort({ createdAt: -1 }).limit(200).toArray(),
    rewards.find({ userId }).sort({ createdAt: -1 }).limit(200).toArray(),
    getReferralSettings(),
  ]);

  const earned = money(
    rewardDocuments.filter((reward) => reward.status !== "revoked").reduce((sum, reward) => sum + reward.amount, 0)
  );
  const inProgressStatuses: ReferralStatus[] = ["pending", "delivered", "approval"];

  return {
    code: codeDocument ? codeDocument.code || codeDocument._id : null,
    blocked: codeDocument?.blocked === true,
    stats: {
      earned,
      maxEarnings: settings.maxEarnings,
      remaining: settings.maxEarnings > 0 ? Math.max(0, settings.maxEarnings - earned) : null,
      successful: referralDocuments.filter((referral) => referral.status === "rewarded").length,
      inProgress: referralDocuments.filter((referral) => inProgressStatuses.includes(referral.status)).length,
      total: referralDocuments.length,
    },
    referrals: referralDocuments.map((referral) => ({
      id: referral._id,
      friendName: maskFriendName(referral.friendName, referral.friendEmail),
      status: referral.status,
      createdAt: referral.createdAt,
      releaseAt: referral.releaseAt ?? "",
      rewardAmount: money(referral.rewardAmount),
    })),
    rewards: rewardDocuments.map((document) => {
      const reward = toReward(document);
      return {
        code: reward.code,
        amount: reward.amount,
        minOrderValue: reward.minOrderValue,
        status: rewardDisplayStatus(reward),
        createdAt: reward.createdAt,
        expiresAt: reward.expiresAt,
        friendName: maskFriendName(reward.friendName, ""),
      };
    }),
  };
}

// ============================================================
// Admin
// ============================================================

export interface AdminReferralRow extends Referral {
  returnState: ReturnState;
  rewardStatus?: ReferralRewardStatus | "expired";
  rewardUsedOrderId?: string;
}

export interface AdminReferrerRow {
  userId: string;
  code: string;
  name: string;
  email: string;
  blocked: boolean;
  createdAt: string;
  referrals: number;
  successful: number;
  inProgress: number;
  earned: number;
  used: number;
  revenue: number;
}

export interface AdminReferralOverview {
  settings: ReferralSettings;
  stats: {
    codes: number;
    referrals: number;
    pending: number;
    awaitingApproval: number;
    rewarded: number;
    rejected: number;
    cancelled: number;
    capped: number;
    rewardsIssued: number;
    rewardsUsed: number;
    rewardsActive: number;
    friendDiscounts: number;
    referredRevenue: number;
  };
  referrals: AdminReferralRow[];
  referrers: AdminReferrerRow[];
}

export async function getAdminReferralOverview(): Promise<AdminReferralOverview> {
  await ensureReferralIndexes();
  await processDueReferrals({}, 200).catch((error) =>
    console.error("[REFERRAL] Could not process due referrals.", error)
  );

  const { codes, referrals, rewards, users } = await collections();
  const db = await getDb();
  const [settings, codeDocuments, referralDocuments, rewardDocuments] = await Promise.all([
    getReferralSettings(),
    codes.find({}).sort({ createdAt: -1 }).limit(5000).toArray(),
    referrals.find({}).sort({ createdAt: -1 }).limit(2000).toArray(),
    rewards.find({}).limit(10000).toArray(),
  ]);

  const orderIds = referralDocuments.map((referral) => referral.orderId);
  const returnRequests = orderIds.length
    ? await db
        .collection("returnRequests")
        .find(
          { orderId: { $in: orderIds }, type: "return", status: { $ne: "rejected" } },
          { projection: { _id: 0, orderId: 1, status: 1 } }
        )
        .toArray()
    : [];
  const returnsByOrder = new Map<string, string[]>();
  for (const request of returnRequests) {
    const list = returnsByOrder.get(String(request.orderId)) ?? [];
    list.push(String(request.status));
    returnsByOrder.set(String(request.orderId), list);
  }

  const rewardById = new Map(rewardDocuments.map((reward) => [reward._id, toReward(reward)]));
  const now = new Date();

  const rows: AdminReferralRow[] = referralDocuments.map((document) => {
    const referral = toReferral(document);
    const returnStatuses = returnsByOrder.get(referral.orderId) ?? [];
    const reward = referral.rewardId ? rewardById.get(referral.rewardId) : undefined;
    return {
      ...referral,
      returnState:
        returnStatuses.length === 0
          ? "none"
          : returnStatuses.some((status) => status !== "completed")
            ? "open"
            : "partial",
      ...(reward
        ? {
            rewardStatus: rewardDisplayStatus(reward, now),
            ...(reward.usedOrderId ? { rewardUsedOrderId: reward.usedOrderId } : {}),
          }
        : {}),
    };
  });

  const countStatus = (status: ReferralStatus) => rows.filter((row) => row.status === status).length;
  const liveRewards = rewardDocuments.filter((reward) => reward.status !== "revoked");
  const counted = rows.filter((row) => row.status !== "cancelled" && row.status !== "rejected");

  // Referrer names: from the accounts (falls back to the code's first name).
  const userIds = codeDocuments.map((code) => code.userId);
  const accounts = userIds.length
    ? await users
        .find({ id: { $in: userIds } }, { projection: { _id: 0, id: 1, firstName: 1, lastName: 1, email: 1 } })
        .toArray()
    : [];
  const accountById = new Map(accounts.map((account) => [String(account.id), account]));

  const referrers: AdminReferrerRow[] = codeDocuments.map((document) => {
    const code = toCode(document);
    const own = rows.filter((row) => row.referrerId === code.userId);
    const ownRewards = rewardDocuments.filter((reward) => reward.userId === code.userId);
    const account = accountById.get(code.userId);
    return {
      userId: code.userId,
      code: code.code,
      name: fullName(account?.firstName, account?.lastName) || code.firstName || "—",
      email: normalizeEmail(account?.email) || code.email,
      blocked: code.blocked,
      createdAt: code.createdAt,
      referrals: own.length,
      successful: own.filter((row) => row.status === "rewarded").length,
      inProgress: own.filter((row) => ["pending", "delivered", "approval"].includes(row.status)).length,
      earned: money(ownRewards.filter((reward) => reward.status !== "revoked").reduce((sum, reward) => sum + reward.amount, 0)),
      used: money(ownRewards.filter((reward) => reward.status === "used").reduce((sum, reward) => sum + reward.amount, 0)),
      revenue: money(
        own
          .filter((row) => row.status !== "cancelled" && row.status !== "rejected")
          .reduce((sum, row) => sum + row.orderTotal, 0)
      ),
    };
  });

  referrers.sort((a, b) => b.successful - a.successful || b.referrals - a.referrals || b.earned - a.earned);

  return {
    settings,
    stats: {
      codes: codeDocuments.length,
      referrals: rows.length,
      pending: countStatus("pending") + countStatus("delivered"),
      awaitingApproval: countStatus("approval"),
      rewarded: countStatus("rewarded"),
      rejected: countStatus("rejected"),
      cancelled: countStatus("cancelled"),
      capped: countStatus("capped"),
      rewardsIssued: money(liveRewards.reduce((sum, reward) => sum + reward.amount, 0)),
      rewardsUsed: money(
        rewardDocuments.filter((reward) => reward.status === "used").reduce((sum, reward) => sum + reward.amount, 0)
      ),
      rewardsActive: money(
        rewardDocuments
          .filter((reward) => rewardDisplayStatus(toReward(reward), now) === "active")
          .reduce((sum, reward) => sum + reward.amount, 0)
      ),
      friendDiscounts: money(counted.reduce((sum, row) => sum + row.friendDiscount, 0)),
      referredRevenue: money(counted.reduce((sum, row) => sum + row.orderTotal, 0)),
    },
    referrals: rows,
    referrers,
  };
}

export type AdminReferralAction =
  | { action: "approve"; referralId: string; note?: string }
  | { action: "reject"; referralId: string; reason: string }
  | { action: "revoke"; referralId: string; reason: string }
  | { action: "block"; code: string; reason?: string }
  | { action: "unblock"; code: string }
  | { action: "process" };

export async function runAdminReferralAction(input: AdminReferralAction): Promise<string> {
  await ensureReferralIndexes();
  const { referrals, rewards, codes } = await collections();
  const now = nowIso();

  if (input.action === "process") {
    const result = await processDueReferrals({}, 500);
    return `Checked due referrals: ${result.released} rewarded, ${result.approval} waiting for approval, ${result.rejected} rejected.`;
  }

  if (input.action === "block" || input.action === "unblock") {
    const code = normalizeReferralCode(input.code);
    const result = await codes.updateOne(
      { _id: code },
      input.action === "block"
        ? { $set: { blocked: true, blockedReason: String(input.reason ?? "").trim().slice(0, 200) } }
        : { $set: { blocked: false }, $unset: { blockedReason: "" } }
    );
    if (result.matchedCount !== 1) throw new ReferralActionError("Referral code not found.");
    return input.action === "block"
      ? `Code ${code} blocked. It can't be used at checkout any more.`
      : `Code ${code} is active again.`;
  }

  const referral = await referrals.findOne({ _id: input.referralId });
  if (!referral) throw new ReferralActionError("Referral not found.");

  if (input.action === "approve") {
    if (referral.status === "pending") {
      throw new ReferralActionError("The friend's order hasn't been delivered yet. Approve it after delivery.");
    }
    if (referral.status !== "delivered" && referral.status !== "approval") {
      throw new ReferralActionError(`A ${referral.status} referral can't be approved.`);
    }
    const note = String(input.note ?? "").trim().slice(0, 200);
    const done = await releaseReward(referral._id, "admin", note ? `Admin: ${note}` : "Approved by admin.");
    if (!done) throw new ReferralActionError("Another reward for this customer is being issued. Try again in a moment.");
    const updated = await referrals.findOne({ _id: referral._id });
    return updated?.status === "capped"
      ? "Approved, but the customer already reached the max earnings limit, so no reward was issued."
      : `Reward issued (${formatRupees(updated?.rewardAmount ?? 0)}).`;
  }

  const reason = String(input.reason ?? "").trim().slice(0, 200);
  if (!reason) throw new ReferralActionError("Please enter a reason.");

  if (input.action === "reject") {
    if (!["pending", "delivered", "approval", "capped"].includes(referral.status)) {
      throw new ReferralActionError(
        referral.status === "rewarded"
          ? "This referral was already rewarded. Use Revoke reward instead."
          : `A ${referral.status} referral can't be rejected.`
      );
    }
    const result = await referrals.updateOne(
      { _id: referral._id, status: referral.status },
      {
        $set: { status: "rejected", rejectReason: reason, updatedAt: now },
        $push: { history: { at: now, status: "rejected", note: reason, by: "admin" } },
      }
    );
    if (result.modifiedCount !== 1) throw new ReferralActionError("This referral just changed. Refresh and try again.");
    return "Referral rejected. No reward will be issued.";
  }

  // revoke
  if (referral.status !== "rewarded" || !referral.rewardId) {
    throw new ReferralActionError("Only rewarded referrals can have their reward revoked.");
  }
  const reward = await rewards.findOne({ _id: referral.rewardId });
  if (reward && reward.status === "used") {
    throw new ReferralActionError(
      `The reward was already used${reward.usedOrderId ? ` on order ${reward.usedOrderId}` : ""}, so it can't be revoked.`
    );
  }
  if (reward) {
    const revoked = await rewards.updateOne(
      { _id: reward._id, status: "active" },
      { $set: { status: "revoked", revokedReason: reason } }
    );
    if (revoked.modifiedCount !== 1) throw new ReferralActionError("The reward was just used. Refresh and try again.");
  }
  await referrals.updateOne(
    { _id: referral._id },
    {
      $set: { status: "rejected", rejectReason: `Reward revoked: ${reason}`, updatedAt: now },
      $push: { history: { at: now, status: "rejected", note: `Reward revoked: ${reason}`, by: "admin" } },
    }
  );
  return "Reward revoked. The customer can no longer use it.";
}

// ============================================================
// Account deletion
// ============================================================

/**
 * Account deleted: its code is blocked, unused rewards are removed and
 * its name / email are removed from referral records (kept for the
 * shop's statistics).
 */
export async function eraseReferralData(
  userId: string,
  email: string,
  formerId: string,
  session?: ClientSession
): Promise<void> {
  const { codes, referrals, rewards } = await collections();
  const options = { session };
  const normalized = normalizeEmail(email);

  await codes.updateMany(
    { userId },
    { $set: { blocked: true, blockedReason: "Account deleted", userId: formerId, email: "", firstName: "" } },
    options
  );
  await rewards.deleteMany({ userId, status: "active" }, options);
  await rewards.updateMany({ userId }, { $set: { userId: formerId, email: "" } }, options);
  await referrals.updateMany(
    { referrerId: userId },
    { $set: { referrerId: formerId, referrerEmail: "", referrerName: "Deleted account" } },
    options
  );
  // As a friend: the name is also saved on the referrer's reward coupon.
  const asFriend = { $or: [{ friendId: userId }, { friendEmail: normalized }] };
  const friendReferralIds = (await referrals.find(asFriend, { projection: { _id: 1 }, session }).toArray()).map(
    (referral) => referral._id
  );
  await rewards.updateMany(
    { referralId: { $in: friendReferralIds } },
    { $set: { friendName: "Deleted account" } },
    options
  );
  await referrals.updateMany(
    asFriend,
    { $set: { friendId: formerId, friendEmail: "", friendName: "Deleted account" } },
    options
  );
}
