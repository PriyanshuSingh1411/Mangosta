"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_REFERRAL_SETTINGS,
  fillReferralTemplate,
  formatRupees,
  REFERRAL_STATUS_LABELS,
  REFERRAL_STATUSES,
  TEMPLATE_HELP,
  type ReferralSettings,
  type ReferralStatus,
} from "@/app/data/referralTypes";
import { adminButtonClass, adminInputClass } from "../useStoreConfig";

type HistoryEntry = { at: string; status: string; note: string; by: "system" | "admin" };

type ReferralRow = {
  id: string;
  code: string;
  referrerId: string;
  referrerEmail: string;
  referrerName: string;
  friendEmail: string;
  friendName: string;
  orderId: string;
  orderSubtotal: number;
  orderTotal: number;
  friendDiscount: number;
  status: ReferralStatus;
  createdAt: string;
  deliveredAt?: string;
  releaseAt?: string;
  rewardAmount?: number;
  rewardCode?: string;
  rewardStatus?: "active" | "used" | "revoked" | "expired";
  rewardUsedOrderId?: string;
  flags: string[];
  rejectReason?: string;
  returnState: "none" | "open" | "partial" | "full";
  history: HistoryEntry[];
};

type ReferrerRow = {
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
};

type Overview = {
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
  referrals: ReferralRow[];
  referrers: ReferrerRow[];
};

type Tab = "overview" | "referrals" | "referrers" | "settings";

type PendingAction =
  | { kind: "reject" | "revoke"; referral: ReferralRow }
  | { kind: "block"; referrer: ReferrerRow }
  | null;

const STATUS_TONE: Record<ReferralStatus, string> = {
  pending: "border-line-strong text-bone-dim",
  delivered: "border-line-strong text-bone",
  approval: "border-mango text-mango",
  rewarded: "border-mango/50 bg-mango/10 text-mango",
  capped: "border-line-strong text-stone",
  rejected: "border-line text-stone-dark",
  cancelled: "border-line text-stone-dark",
};

function formatDateTime(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function StatusChip({ status }: { status: ReferralStatus }) {
  return (
    <span className={`inline-block whitespace-nowrap border px-2 py-1 font-mono text-[10px] tracking-[0.08em] ${STATUS_TONE[status]}`}>
      {REFERRAL_STATUS_LABELS[status]}
    </span>
  );
}

function NumberField({
  label,
  hint,
  value,
  onChange,
  prefix,
  suffix,
}: {
  label: string;
  hint: string;
  value: number;
  onChange: (value: number) => void;
  prefix?: string;
  suffix?: string;
}) {
  return (
    <label className="block">
      <span className="label-technical">{label}</span>
      <span className="mt-2 flex items-center border border-line-strong focus-within:border-bone">
        {prefix && <span className="pl-3.5 text-sm text-stone">{prefix}</span>}
        <input
          type="number"
          min={0}
          value={Number.isFinite(value) ? value : 0}
          onChange={(event) => onChange(Number(event.target.value))}
          className="w-full min-w-0 bg-transparent px-3 py-2.5 text-sm text-bone focus:outline-none"
        />
        {suffix && <span className="pr-3.5 text-xs text-stone">{suffix}</span>}
      </span>
      <span className="mt-1.5 block text-[11px] leading-relaxed text-stone">{hint}</span>
    </label>
  );
}

export default function AdminReferralsPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [settings, setSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [statusFilter, setStatusFilter] = useState<ReferralStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirtyState] = useState(false);
  // Read by the loader (after a fetch), so a reload never overwrites
  // settings the admin is still editing.
  const dirtyRef = useRef(false);
  const setDirty = useCallback((value: boolean) => {
    dirtyRef.current = value;
    setDirtyState(value);
  }, []);
  const [pending, setPending] = useState<PendingAction>(null);
  const [reason, setReason] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/admin/referrals", { cache: "no-store" });
        const json = await response.json().catch(() => null);
        if (!response.ok || !json) throw new Error(json?.error || "Could not load referrals.");
        if (cancelled) return;
        setOverview(json as Overview);
        setError("");
        if (!dirtyRef.current) setSettings((json as Overview).settings);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load referrals.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);

  const runAction = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(json?.error || "Could not complete this action.");
      setNotice(json?.message || "Done.");
      setReloadKey((key) => key + 1);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete this action.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const saveSettings = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/referrals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) throw new Error(json?.error || "Could not save the settings.");
      setSettings(json.settings);
      setDirty(false);
      setNotice("Settings saved. The Refer & Earn page and checkout use them right away.");
      setReloadKey((key) => key + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  };

  const update = (changes: Partial<ReferralSettings>) => {
    setSettings((current) => ({ ...current, ...changes }));
    setDirty(true);
    setNotice("");
  };

  const filtered = useMemo(() => {
    const rows = overview?.referrals ?? [];
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!q) return true;
      return [row.code, row.referrerName, row.referrerEmail, row.friendName, row.friendEmail, row.orderId, row.rewardCode ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [overview, statusFilter, query]);

  const confirmPending = async () => {
    if (!pending) return;
    const ok =
      pending.kind === "block"
        ? await runAction({ action: "block", code: pending.referrer.code, reason })
        : await runAction({ action: pending.kind, referralId: pending.referral.id, reason });
    if (ok) {
      setPending(null);
      setReason("");
    }
  };

  const stats = overview?.stats;
  const approvals = (overview?.referrals ?? []).filter((row) => row.status === "approval");

  const tabs: [Tab, string][] = [
    ["overview", "Overview"],
    ["referrals", `Referrals${overview ? ` (${overview.referrals.length})` : ""}`],
    ["referrers", `Referrers${overview ? ` (${overview.referrers.length})` : ""}`],
    ["settings", "Settings"],
  ];

  return (
    <div className="max-w-6xl">
      <p className="label-technical mb-2">MARKETING</p>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-4">
        <h1 className="type-heading text-bone">Refer &amp; Earn</h1>
        <div className="flex items-center gap-3">
          <span
            className={`border px-3 py-1.5 font-mono text-[10px] tracking-[0.12em] ${
              settings.enabled ? "border-mango/50 text-mango" : "border-line-strong text-stone"
            }`}
          >
            {settings.enabled ? "PROGRAM LIVE" : "PROGRAM PAUSED"}
          </span>
          <a
            href="/refer"
            target="_blank"
            rel="noopener noreferrer"
            className="border border-line-strong px-3 py-1.5 text-[10px] tracking-[0.12em] text-bone hover:border-bone"
          >
            VIEW PAGE ↗
          </a>
        </div>
      </div>
      <p className="mb-6 max-w-3xl text-sm leading-relaxed text-stone">
        Customers print a referral ticket on the Refer &amp; Earn page and share it. A friend gets{" "}
        {formatRupees(settings.friendDiscount)} off their first order with the code; the customer gets a{" "}
        {formatRupees(settings.referrerReward)} reward coupon once that order is delivered and the{" "}
        {settings.holdDays}-day return window is over.
      </p>

      <div className="mb-6 flex flex-wrap gap-1 border-b border-line">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-4 py-3 text-xs tracking-[0.12em] transition-colors ${
              tab === key ? "border-mango text-bone" : "border-transparent text-stone hover:text-bone"
            }`}
          >
            {label.toUpperCase()}
          </button>
        ))}
      </div>

      {error && <p className="mb-4 border border-mango/40 bg-mango/5 px-4 py-3 text-sm text-mango">{error}</p>}
      {notice && <p className="mb-4 border border-line-strong px-4 py-3 text-sm text-bone-dim">{notice}</p>}

      {loading && !overview && <p className="text-sm text-stone">Loading…</p>}

      {/* ======================= OVERVIEW ======================= */}
      {tab === "overview" && stats && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ["REFERRALS", String(stats.referrals), `${stats.codes} codes created`],
              ["IN PROGRESS", String(stats.pending), "order placed / return window"],
              ["NEEDS APPROVAL", String(stats.awaitingApproval), "flagged or manual approval"],
              ["REWARDED", String(stats.rewarded), `${stats.capped} at earnings limit`],
              ["REWARDS ISSUED", formatRupees(stats.rewardsIssued), `${formatRupees(stats.rewardsActive)} unused`],
              ["REWARDS USED", formatRupees(stats.rewardsUsed), "redeemed at checkout"],
              ["FRIEND DISCOUNTS", formatRupees(stats.friendDiscounts), "given on first orders"],
              ["REFERRED REVENUE", formatRupees(stats.referredRevenue), `${stats.cancelled} cancelled · ${stats.rejected} rejected`],
            ].map(([label, value, hint]) => (
              <div key={label} className="border border-line bg-charcoal p-4">
                <p className="label-technical">{label}</p>
                <p className="mt-2 type-price text-xl text-bone">{value}</p>
                <p className="mt-1 text-[11px] text-stone">{hint}</p>
              </div>
            ))}
          </div>

          <section className="border border-line-strong bg-charcoal/30 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="label-technical">NEEDS APPROVAL</p>
                <p className="mt-1 text-xs text-stone">
                  Referrals flagged for possible misuse{settings.autoApprove ? "" : " (and every referral, as auto-approve is off)"} wait here after the return window.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void runAction({ action: "process" })}
                className="border border-line-strong px-4 py-2.5 text-[10px] tracking-[0.14em] text-bone hover:border-bone disabled:opacity-50"
              >
                CHECK DUE REWARDS NOW
              </button>
            </div>
            {approvals.length === 0 ? (
              <p className="mt-5 text-sm text-stone">Nothing waiting for approval.</p>
            ) : (
              <div className="mt-4 divide-y divide-line">
                {approvals.map((row) => (
                  <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 text-sm">
                      <p className="text-bone">
                        {row.referrerName} <span className="text-stone">→</span> {row.friendName || row.friendEmail}
                      </p>
                      <p className="mt-0.5 text-[11px] text-stone">
                        {row.orderId} · {formatRupees(row.orderTotal)}
                        {row.flags.length > 0 ? ` · ⚑ ${row.flags.join("; ")}` : ""}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction({ action: "approve", referralId: row.id })}
                        className="bg-bone px-4 py-2 text-[10px] font-medium tracking-[0.14em] text-void hover:bg-mango disabled:opacity-50"
                      >
                        APPROVE
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPending({ kind: "reject", referral: row })}
                        className="border border-line-strong px-4 py-2 text-[10px] tracking-[0.14em] text-bone hover:border-bone disabled:opacity-50"
                      >
                        REJECT
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <p className="label-technical">TOP REFERRERS</p>
              <button type="button" onClick={() => setTab("referrers")} className="text-xs text-stone underline underline-offset-4 hover:text-bone">
                VIEW ALL
              </button>
            </div>
            {(overview?.referrers ?? []).filter((row) => row.referrals > 0).length === 0 ? (
              <p className="border border-line px-5 py-8 text-center text-sm text-stone">No referrals yet.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-3">
                {(overview?.referrers ?? [])
                  .filter((row) => row.referrals > 0)
                  .slice(0, 6)
                  .map((row, index) => (
                    <div key={row.code} className="border border-line bg-charcoal p-4">
                      <p className="font-mono text-[10px] text-mango">#{index + 1} · {row.code}</p>
                      <p className="mt-2 truncate text-sm text-bone">{row.name}</p>
                      <p className="mt-1 text-[11px] text-stone">
                        {row.successful} rewarded · {row.inProgress} in progress · {formatRupees(row.earned)} earned
                      </p>
                    </div>
                  ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ======================= REFERRALS ======================= */}
      {tab === "referrals" && overview && (
        <div>
          <div className="mb-4 flex flex-wrap gap-3">
            <div className="w-full max-w-sm">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search code, name, email, order, reward…"
                aria-label="Search referrals"
                className={adminInputClass}
              />
            </div>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as ReferralStatus | "all")}
              className="border border-line-strong bg-charcoal px-3.5 py-2.5 text-sm text-bone focus:border-bone focus:outline-none"
            >
              <option value="all">All statuses</option>
              {REFERRAL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {REFERRAL_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </div>

          {filtered.length === 0 ? (
            <p className="border border-line px-5 py-10 text-center text-sm text-stone">No referrals found.</p>
          ) : (
            <div className="overflow-x-auto border border-line-strong">
              <table className="w-full min-w-[980px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line-strong text-left text-[11px] text-stone">
                    <th className="px-3 py-2.5 font-normal">Date</th>
                    <th className="px-3 py-2.5 font-normal">Referrer</th>
                    <th className="px-3 py-2.5 font-normal">Friend</th>
                    <th className="px-3 py-2.5 font-normal">Order</th>
                    <th className="px-3 py-2.5 font-normal">Status</th>
                    <th className="px-3 py-2.5 font-normal">Reward</th>
                    <th className="px-3 py-2.5 font-normal">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row) => (
                    <FragmentRow
                      key={row.id}
                      row={row}
                      expanded={expanded === row.id}
                      busy={busy}
                      onToggle={() => setExpanded((current) => (current === row.id ? null : row.id))}
                      onApprove={() => void runAction({ action: "approve", referralId: row.id })}
                      onReject={() => setPending({ kind: "reject", referral: row })}
                      onRevoke={() => setPending({ kind: "revoke", referral: row })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ======================= REFERRERS ======================= */}
      {tab === "referrers" && overview && (
        <div>
          {overview.referrers.length === 0 ? (
            <p className="border border-line px-5 py-10 text-center text-sm text-stone">
              No customer has created a referral ticket yet.
            </p>
          ) : (
            <div className="overflow-x-auto border border-line-strong">
              <table className="w-full min-w-[900px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-line-strong text-left text-[11px] text-stone">
                    <th className="px-3 py-2.5 font-normal">Customer</th>
                    <th className="px-3 py-2.5 font-normal">Code</th>
                    <th className="px-3 py-2.5 text-right font-normal">Referrals</th>
                    <th className="px-3 py-2.5 text-right font-normal">Rewarded</th>
                    <th className="px-3 py-2.5 text-right font-normal">Earned</th>
                    <th className="px-3 py-2.5 text-right font-normal">Used</th>
                    <th className="px-3 py-2.5 text-right font-normal">Revenue</th>
                    <th className="px-3 py-2.5 font-normal">Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {overview.referrers.map((row) => (
                    <tr key={row.code} className="border-b border-line last:border-b-0">
                      <td className="px-3 py-3">
                        <p className="text-bone">{row.name}</p>
                        <p className="text-[11px] text-stone">{row.email || "—"}</p>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-mango">{row.code}</td>
                      <td className="px-3 py-3 text-right text-bone-dim">
                        {row.referrals}
                        {row.inProgress > 0 && <span className="text-[11px] text-stone"> ({row.inProgress} open)</span>}
                      </td>
                      <td className="px-3 py-3 text-right text-bone-dim">{row.successful}</td>
                      <td className="px-3 py-3 text-right type-price text-bone">{formatRupees(row.earned)}</td>
                      <td className="px-3 py-3 text-right text-bone-dim">{formatRupees(row.used)}</td>
                      <td className="px-3 py-3 text-right text-bone-dim">{formatRupees(row.revenue)}</td>
                      <td className="px-3 py-3">
                        <span className={`font-mono text-[10px] ${row.blocked ? "text-stone-dark" : "text-mango"}`}>
                          {row.blocked ? "BLOCKED" : "ACTIVE"}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        {row.blocked ? (
                          <button
                            type="button"
                            disabled={busy || !row.email}
                            onClick={() => void runAction({ action: "unblock", code: row.code })}
                            className="text-[10px] tracking-[0.12em] text-bone underline underline-offset-4 disabled:opacity-40"
                          >
                            UNBLOCK
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setPending({ kind: "block", referrer: row })}
                            className="text-[10px] tracking-[0.12em] text-stone underline underline-offset-4 hover:text-mango disabled:opacity-40"
                          >
                            BLOCK
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ======================= SETTINGS ======================= */}
      {tab === "settings" && (
        <div className="max-w-4xl space-y-8">
          <section className="border border-line-strong bg-charcoal/30 p-5">
            <label className="flex items-center gap-2.5 text-sm text-bone">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(event) => update({ enabled: event.target.checked })}
                className="h-4 w-4 accent-[color:var(--color-mango)]"
              />
              Refer &amp; Earn is live
            </label>
            <p className="mt-2 text-xs text-stone">
              Off: customers can&apos;t print new tickets and referral codes stop working at checkout. Reward coupons
              already earned can still be used.
            </p>
          </section>

          <section>
            <p className="label-technical mb-4">AMOUNTS</p>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <NumberField
                label="REFERRER REWARD"
                prefix="₹"
                value={settings.referrerReward}
                onChange={(value) => update({ referrerReward: value })}
                hint="Reward coupon the customer gets for each successful referral."
              />
              <NumberField
                label="FRIEND DISCOUNT"
                prefix="₹"
                value={settings.friendDiscount}
                onChange={(value) => update({ friendDiscount: value })}
                hint="Off the friend's first order when they use the code."
              />
              <NumberField
                label="MAX EARNINGS PER CUSTOMER"
                prefix="₹"
                value={settings.maxEarnings}
                onChange={(value) => update({ maxEarnings: value })}
                hint="Most one customer can earn in total. 0 = no limit."
              />
              <NumberField
                label="FRIEND MIN. ORDER"
                prefix="₹"
                value={settings.friendMinOrder}
                onChange={(value) => update({ friendMinOrder: value })}
                hint="Minimum first-order value for the friend's discount. 0 = none."
              />
              <NumberField
                label="REWARD MIN. ORDER"
                prefix="₹"
                value={settings.rewardMinOrder}
                onChange={(value) => update({ rewardMinOrder: value })}
                hint="Minimum order value to use a reward coupon. 0 = none."
              />
            </div>
          </section>

          <section>
            <p className="label-technical mb-4">TIMING &amp; APPROVAL</p>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <NumberField
                label="REWARD AFTER DELIVERY"
                suffix="days"
                value={settings.holdDays}
                onChange={(value) => update({ holdDays: value })}
                hint="Wait this long after delivery (your return window) before the reward is released. Returned orders don't earn."
              />
              <NumberField
                label="REWARD VALIDITY"
                suffix="days"
                value={settings.rewardValidityDays}
                onChange={(value) => update({ rewardValidityDays: value })}
                hint="How long a reward coupon can be used. 0 = never expires."
              />
            </div>
            <label className="mt-5 flex items-start gap-2.5 text-sm text-bone-dim">
              <input
                type="checkbox"
                checked={settings.autoApprove}
                onChange={(event) => update({ autoApprove: event.target.checked })}
                className="mt-0.5 h-4 w-4 accent-[color:var(--color-mango)]"
              />
              <span>
                Release rewards automatically
                <span className="mt-0.5 block text-xs text-stone">
                  Off: every referral waits in Needs approval. On: only flagged referrals (same mobile number or
                  delivery address as the referrer) wait for you.
                </span>
              </span>
            </label>
          </section>

          <section>
            <p className="label-technical mb-4">TEXTS</p>
            <label className="block">
              <span className="label-technical">SHARE MESSAGE</span>
              <textarea
                rows={3}
                value={settings.shareMessage}
                onChange={(event) => update({ shareMessage: event.target.value })}
                className={`${adminInputClass} mt-2`}
              />
            </label>
            <p className="mt-2 text-[11px] text-stone">
              Preview:{" "}
              <span className="text-bone-dim">
                {fillReferralTemplate(settings.shareMessage, settings, {
                  name: "Ravi",
                  code: "RAVI7K2P",
                  link: "https://mangosta.in/r/RAVI7K2P",
                })}
              </span>
            </p>

            <label className="mt-6 block">
              <span className="label-technical">HOW IT WORKS / TERMS (ONE POINT PER LINE)</span>
              <textarea
                rows={8}
                value={settings.terms}
                onChange={(event) => update({ terms: event.target.value })}
                className={`${adminInputClass} mt-2 font-mono text-xs leading-relaxed`}
              />
            </label>
            <p className="mt-2 text-[11px] text-stone">
              Placeholders: <span className="font-mono text-bone-dim">{TEMPLATE_HELP}</span>
            </p>
            <ol className="mt-4 space-y-1.5 border border-line p-4 text-xs text-bone-dim">
              {fillReferralTemplate(settings.terms, settings)
                .split("\n")
                .map((line) => line.trim())
                .filter(Boolean)
                .map((line, index) => (
                  <li key={index}>
                    <span className="font-mono text-mango">{String(index + 1).padStart(2, "0")}</span> {line}
                  </li>
                ))}
            </ol>
            <button
              type="button"
              onClick={() => update({ terms: DEFAULT_REFERRAL_SETTINGS.terms, shareMessage: DEFAULT_REFERRAL_SETTINGS.shareMessage })}
              className="mt-3 text-[11px] text-stone underline underline-offset-4 hover:text-bone"
            >
              Reset texts to default
            </button>
          </section>

          <div className="sticky bottom-0 flex items-center gap-4 border-t border-line bg-void/95 py-4 backdrop-blur">
            <button type="button" disabled={saving || !dirty} onClick={() => void saveSettings()} className={adminButtonClass}>
              {saving ? "SAVING…" : "SAVE SETTINGS"}
            </button>
            {dirty && (
              <button
                type="button"
                onClick={() => {
                  if (overview) setSettings(overview.settings);
                  setDirty(false);
                }}
                className="text-xs text-stone underline underline-offset-4 hover:text-bone"
              >
                Discard changes
              </button>
            )}
            {!dirty && <span className="text-xs text-stone">All changes saved.</span>}
          </div>
        </div>
      )}

      {/* ======================= reason dialog ======================= */}
      {pending && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" onClick={() => setPending(null)}>
          <div
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md border border-line-strong bg-charcoal p-6"
          >
            <p className="label-technical">
              {pending.kind === "reject" ? "REJECT REFERRAL" : pending.kind === "revoke" ? "REVOKE REWARD" : "BLOCK CODE"}
            </p>
            <p className="mt-3 text-sm text-bone-dim">
              {pending.kind === "block"
                ? `${pending.referrer.code} (${pending.referrer.name}) will stop working at checkout. Rewards already issued stay.`
                : pending.kind === "reject"
                  ? `No reward will be issued for ${pending.referral.friendName || pending.referral.friendEmail}'s order ${pending.referral.orderId}.`
                  : `Reward ${pending.referral.rewardCode} (${formatRupees(pending.referral.rewardAmount ?? 0)}) will be cancelled, if it hasn't been used.`}
            </p>
            <textarea
              rows={3}
              autoFocus
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={pending.kind === "block" ? "Reason (optional, internal)" : "Reason (shown in the history)"}
              className={`${adminInputClass} mt-4`}
            />
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                disabled={busy || (pending.kind !== "block" && !reason.trim())}
                onClick={() => void confirmPending()}
                className={adminButtonClass}
              >
                {busy ? "WORKING…" : "CONFIRM"}
              </button>
              <button type="button" onClick={() => setPending(null)} className="text-xs text-stone hover:text-bone">
                CANCEL
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-10">
        <button type="button" onClick={reload} className="text-[11px] text-stone underline underline-offset-4 hover:text-bone">
          Refresh data
        </button>
      </div>
    </div>
  );
}

function FragmentRow({
  row,
  expanded,
  busy,
  onToggle,
  onApprove,
  onReject,
  onRevoke,
}: {
  row: ReferralRow;
  expanded: boolean;
  busy: boolean;
  onToggle: () => void;
  onApprove: () => void;
  onReject: () => void;
  onRevoke: () => void;
}) {
  const canApprove = row.status === "delivered" || row.status === "approval";
  const canReject = ["pending", "delivered", "approval", "capped"].includes(row.status);
  const canRevoke = row.status === "rewarded" && row.rewardStatus !== "used" && row.rewardStatus !== "revoked";

  return (
    <>
      <tr className="border-b border-line align-top">
        <td className="whitespace-nowrap px-3 py-3 text-xs text-stone">{formatDate(row.createdAt)}</td>
        <td className="px-3 py-3">
          <p className="text-bone">{row.referrerName}</p>
          <p className="text-[11px] text-stone">{row.referrerEmail}</p>
          <p className="font-mono text-[10px] text-mango">{row.code}</p>
        </td>
        <td className="px-3 py-3">
          <p className="text-bone">{row.friendName || "—"}</p>
          <p className="text-[11px] text-stone">{row.friendEmail}</p>
        </td>
        <td className="px-3 py-3">
          <p className="font-mono text-xs text-bone">{row.orderId}</p>
          <p className="text-[11px] text-stone">
            {formatRupees(row.orderTotal)} · −{formatRupees(row.friendDiscount)}
          </p>
          {row.returnState !== "none" && (
            <p className="text-[10px] text-mango">{row.returnState === "open" ? "RETURN OPEN" : "RETURNED (PART)"}</p>
          )}
        </td>
        <td className="px-3 py-3">
          <StatusChip status={row.status} />
          {row.status === "delivered" && row.releaseAt && (
            <p className="mt-1 text-[10px] text-stone">due {formatDate(row.releaseAt)}</p>
          )}
          {row.flags.length > 0 && <p className="mt-1 max-w-[180px] text-[10px] text-mango">⚑ {row.flags.join("; ")}</p>}
        </td>
        <td className="px-3 py-3">
          {row.rewardCode ? (
            <>
              <p className="type-price text-bone">{formatRupees(row.rewardAmount ?? 0)}</p>
              <p className="font-mono text-[10px] text-stone">{row.rewardCode}</p>
              <p className="text-[10px] uppercase text-stone">
                {row.rewardStatus}
                {row.rewardUsedOrderId ? ` · ${row.rewardUsedOrderId}` : ""}
              </p>
            </>
          ) : (
            <span className="text-xs text-stone-dark">—</span>
          )}
        </td>
        <td className="px-3 py-3">
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[10px] tracking-[0.12em]">
            {canApprove && (
              <button type="button" disabled={busy} onClick={onApprove} className="text-mango underline underline-offset-4 disabled:opacity-40">
                {row.status === "delivered" ? "RELEASE NOW" : "APPROVE"}
              </button>
            )}
            {canReject && (
              <button type="button" disabled={busy} onClick={onReject} className="text-bone underline underline-offset-4 disabled:opacity-40">
                REJECT
              </button>
            )}
            {canRevoke && (
              <button type="button" disabled={busy} onClick={onRevoke} className="text-bone underline underline-offset-4 disabled:opacity-40">
                REVOKE
              </button>
            )}
            <button type="button" onClick={onToggle} className="text-stone underline underline-offset-4 hover:text-bone">
              {expanded ? "HIDE" : "HISTORY"}
            </button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-line bg-charcoal/40">
          <td colSpan={7} className="px-5 py-4">
            <ol className="space-y-1.5 text-xs">
              {row.history.map((entry, index) => (
                <li key={index} className="flex flex-wrap gap-x-3 text-bone-dim">
                  <span className="w-40 shrink-0 text-stone">{formatDateTime(entry.at)}</span>
                  <span className="w-28 shrink-0 font-mono text-[10px] uppercase text-mango">
                    {entry.status} · {entry.by}
                  </span>
                  <span>{entry.note}</span>
                </li>
              ))}
            </ol>
            {row.rejectReason && <p className="mt-3 text-xs text-stone">Reason: {row.rejectReason}</p>}
          </td>
        </tr>
      )}
    </>
  );
}
