"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Navigation from "@/app/components/Navigation";
import EngagementTracker from "@/app/components/EngagementTracker";
import { useAuth } from "@/app/components/AuthProvider";
import { useToast } from "@/app/components/ToastProvider";
import ReferralTicket from "@/app/components/referral/ReferralTicket";
import GrabHand from "@/app/components/referral/GrabHand";
import { createTicketImage } from "@/app/components/referral/ticketImage";
import {
  playButtonClick,
  playPrinting,
  playTearing,
  stopTicketSounds,
  unlockTicketSounds,
} from "@/app/components/referral/ticketSounds";
import {
  DEFAULT_REFERRAL_SETTINGS,
  formatRupees,
  REFERRAL_CUSTOMER_LABELS,
  toPublicReferralProgram,
  type PublicReferralProgram,
  type ReferralStatus,
} from "@/app/data/referralTypes";

type Phase = "loading" | "idle" | "press" | "printing" | "grab" | "pull" | "settle" | "done";

type ReferralData = {
  program: PublicReferralProgram;
  signedIn: boolean;
  firstName?: string;
  code?: string | null;
  blocked?: boolean;
  link?: string | null;
  shareMessage?: string;
  stats?: {
    earned: number;
    maxEarnings: number;
    remaining: number | null;
    successful: number;
    inProgress: number;
    total: number;
  };
  referrals?: {
    id: string;
    friendName: string;
    status: ReferralStatus;
    createdAt: string;
    releaseAt: string;
    rewardAmount: number;
  }[];
  rewards?: {
    code: string;
    amount: number;
    minOrderValue: number;
    status: "active" | "used" | "revoked" | "expired";
    createdAt: string;
    expiresAt: string;
    friendName: string;
  }[];
};

type TicketInfo = { code: string; link: string; shareMessage: string };

const FALLBACK_PROGRAM = toPublicReferralProgram(DEFAULT_REFERRAL_SETTINGS);

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

function PeopleIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" className={className} aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5" strokeLinecap="round" />
      <path d="M15.2 5.2a3 3 0 1 1 1.4 5.6" strokeLinecap="round" />
      <path d="M17.2 13.6c2 .5 3.3 2.2 3.7 4.6" strokeLinecap="round" />
    </svg>
  );
}

function ShareIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 12.5v5.5A2 2 0 0 0 7 20h10a2 2 0 0 0 2-2v-5.5" strokeLinecap="round" />
    </svg>
  );
}

function TapIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2" className={className} aria-hidden="true">
      <path
        d="M12.5 17V7.2a2 2 0 0 1 4 0V15m0-1.2a2 2 0 0 1 4 0V16m0-.8a2 2 0 0 1 4 0V19c0 4.6-3.2 8-7.6 8h-1.2c-2.6 0-4.4-1.2-5.8-3.3l-3.2-5a2 2 0 0 1 3.3-2.3l2.5 3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* The printer + ticket scene                                          */
/* ------------------------------------------------------------------ */

function RingText() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <path id="refer-ring-path" d="M 50 50 m -41 0 a 41 41 0 1 1 82 0 a 41 41 0 1 1 -82 0" />
      </defs>
      <text fontSize="4.6" letterSpacing="2.2" fill="rgba(10,10,10,0.16)" fontFamily="var(--font-mono)">
        <textPath href="#refer-ring-path">
          MANGOSTA · REFER &amp; EARN · MANGOSTA · REFER &amp; EARN ·
        </textPath>
      </text>
    </svg>
  );
}

function PaperStub() {
  return (
    <svg viewBox="0 0 200 24" preserveAspectRatio="none" className="refer-stub" aria-hidden="true">
      <path
        d="M0 0 H200 V10 A8 8 0 0 0 192 18 L188 18 L186 21 L184 18 L180 21 L178 18 L174 21 L172 18 L168 21 L166 18 L162 21 L160 18 L156 21 L154 18 L150 21 L148 18 L144 21 L142 18 L138 21 L136 18 L132 21 L130 18 L126 21 L124 18 L120 21 L118 18 L114 21 L112 18 L108 21 L106 18 L102 21 L100 18 L96 21 L94 18 L90 21 L88 18 L84 21 L82 18 L78 21 L76 18 L72 21 L70 18 L66 21 L64 18 L60 21 L58 18 L54 21 L52 18 L48 21 L46 18 L42 21 L40 18 L36 21 L34 18 L30 21 L28 18 L24 21 L22 18 L18 21 L16 18 L12 21 L8 18 A8 8 0 0 0 0 10 Z"
        fill="#ffffff"
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function ReferEarn() {
  const router = useRouter();
  const { user, loading: authLoading, openAuth } = useAuth();
  const { toast } = useToast();

  const [data, setData] = useState<ReferralData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [phase, setPhaseState] = useState<Phase>("loading");
  const [entrance, setEntrance] = useState<"animated" | "instant">("animated");
  const [ticket, setTicket] = useState<TicketInfo | null>(null);
  const [ticketFile, setTicketFile] = useState<File | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const phaseRef = useRef<Phase>("loading");
  const runRef = useRef(0);

  const setPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  const program = data?.program ?? FALLBACK_PROGRAM;
  const animating = ["press", "printing", "grab", "pull", "settle"].includes(phase);

  /* ---------------- load the program + this customer's referrals --------------- */

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch("/api/referrals", { cache: "no-store" });
        const json = (await response.json().catch(() => null)) as (ReferralData & { error?: string }) | null;
        if (!response.ok || !json) throw new Error(json?.error || "Could not load Refer & Earn.");
        if (cancelled) return;

        setData(json);
        setLoadError("");

        const busy = ["press", "printing", "grab", "pull", "settle"].includes(phaseRef.current);
        if (busy) return;

        if (json.signedIn && json.code && json.link) {
          setTicket({ code: json.code, link: json.link, shareMessage: json.shareMessage ?? "" });
          if (json.blocked || !json.program.enabled) {
            // Nothing to print while paused: show the ticket with its notice.
            if (phaseRef.current !== "done") {
              setEntrance("instant");
              setPhase("done");
            }
          } else if (phaseRef.current === "loading") {
            // Every visit starts at the button, which prints this same ticket.
            setPhase("idle");
          }
        } else {
          setTicket(null);
          setPhase("idle");
        }
      } catch (error) {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Could not load Refer & Earn.");
        if (phaseRef.current === "loading") setPhase("idle");
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id, reloadKey, setPhase]);

  // Stop a running print sequence when leaving the page.
  useEffect(() => {
    return () => {
      runRef.current += 1;
      stopTicketSounds();
    };
  }, []);

  /* ---------------- shareable image, made once the ticket is ready ------------- */

  useEffect(() => {
    if (phase !== "done" || !ticket) return;
    let cancelled = false;

    const make = async () => {
      try {
        const blob = await createTicketImage({
          code: ticket.code,
          friendDiscount: program.friendDiscount,
          link: ticket.link,
        });
        if (!cancelled && blob) {
          setTicketFile(new File([blob], `mangosta-ticket-${ticket.code}.png`, { type: "image/png" }));
        }
      } catch {
        // Sharing still works with text + link.
      }
    };

    void make();
    return () => {
      cancelled = true;
    };
  }, [phase, ticket, program.friendDiscount]);

  /* ---------------- the print sequence --------------------------------------- */

  // `existing` is the customer's ticket when it is already loaded, so printing
  // it again only replays the animation and doesn't use up the rate limit.
  const printTicket = useCallback(async (existing?: TicketInfo | null) => {
    if (phaseRef.current !== "idle") return;
    const run = ++runRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wait = (ms: number) => sleep(reduced ? 1 : ms);

    setEntrance("animated");
    setPhase("press");
    playButtonClick();

    const request = existing
      ? Promise.resolve(existing)
      : fetch("/api/referrals", { method: "POST" }).then(async (response) => {
          const json = await response.json().catch(() => null);
          if (!response.ok || !json?.code) {
            throw new Error(json?.error || "We couldn't create your ticket right now. Please try again.");
          }
          return json as TicketInfo;
        });
    request.catch(() => undefined);

    await wait(220);
    if (run !== runRef.current) return;
    setPhase("printing");
    if (!reduced) playPrinting();

    let created: TicketInfo;
    try {
      [created] = await Promise.all([request, wait(1800)]);
    } catch (error) {
      if (run !== runRef.current) return;
      stopTicketSounds();
      setPhase("idle");
      toast(error instanceof Error ? error.message : "Something went wrong.", "error");
      return;
    }
    if (run !== runRef.current) return;

    setTicket(created);
    setTicketFile(null);
    setPhase("grab");
    await wait(620);
    if (run !== runRef.current) return;
    setPhase("pull");
    playTearing();
    await wait(600);
    if (run !== runRef.current) return;
    setPhase("settle");
    await wait(1000);
    if (run !== runRef.current) return;
    setPhase("done");
    setReloadKey((key) => key + 1);
  }, [setPhase, toast]);

  const onTap = () => {
    if (phaseRef.current !== "idle" || !program.enabled) return;
    unlockTicketSounds();
    if (!user) {
      openAuth("signin", () => {
        void printTicket();
      });
      return;
    }
    void printTicket(ticket);
  };

  const printAgain = () => {
    if (phaseRef.current !== "done") return;
    unlockTicketSounds();
    setEntrance("animated");
    setPhase("idle");
    window.setTimeout(() => void printTicket(ticket), 450);
  };

  /* ---------------- sharing --------------------------------------------------- */

  const shareText = ticket?.shareMessage || (ticket ? `Use my MANGOSTA code ${ticket.code}: ${ticket.link}` : "");

  const share = async () => {
    if (!ticket) return;
    if (typeof navigator.share === "function") {
      try {
        const withFile =
          ticketFile && typeof navigator.canShare === "function" && navigator.canShare({ files: [ticketFile] });
        if (withFile) {
          await navigator.share({ files: [ticketFile], title: "MANGOSTA ticket", text: shareText });
        } else {
          await navigator.share({
            title: "MANGOSTA ticket",
            text: shareText,
            ...(shareText.includes(ticket.link) ? {} : { url: ticket.link }),
          });
        }
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    setShareOpen(true);
  };

  const copy = async (text: string, what: string) => {
    toast((await copyText(text)) ? `${what} copied` : "Couldn't copy. Please copy it manually.", "success");
  };

  const saveImage = () => {
    if (!ticketFile) {
      toast("The ticket image is still being prepared. Try again in a second.", "info");
      return;
    }
    const url = URL.createObjectURL(ticketFile);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = ticketFile.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  // Escape closes the sheets.
  useEffect(() => {
    if (!shareOpen && !infoOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShareOpen(false);
        setInfoOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shareOpen, infoOpen]);

  const goBack = () => {
    if (window.history.length > 1) router.back();
    else router.push("/account");
  };

  /* ---------------- render ---------------------------------------------------- */

  const blocked = Boolean(data?.blocked) || (!program.enabled && Boolean(ticket));
  const reward = formatRupees(program.referrerReward);
  const gift = formatRupees(program.friendDiscount);
  const sameAmounts = program.referrerReward === program.friendDiscount;
  const stats = data?.stats;
  const referrals = data?.referrals ?? [];
  const rewards = data?.rewards ?? [];
  const showDone = phase === "done";

  return (
    <>
      <EngagementTracker event="page_view" path="/refer" />
      <Navigation />

      <main id="main-content" className="min-h-screen overflow-x-clip bg-void pb-24 pt-20 sm:pt-24">
        {/* ============ hero + printer (the video part) ============ */}
        <section className="refer-glow relative">
          <div className="mx-auto max-w-xl px-5">
            {/* top bar */}
            <div className="flex items-center justify-between py-4">
              <button
                type="button"
                onClick={goBack}
                aria-label="Go back"
                className="-ml-2 flex h-10 w-10 items-center justify-center text-bone transition-colors hover:text-mango"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M19 12H5M11 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <h1 className="text-[15px] font-medium tracking-wide text-bone">Refer &amp; earn</h1>
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                aria-label="How Refer & Earn works"
                className="-mr-2 flex h-10 w-10 items-center justify-center text-bone transition-colors hover:text-mango"
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5.5M12 7.6v.2" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* headline */}
            <div className="mt-6 text-center sm:mt-10">
              <div className="flex items-center justify-center gap-3 text-stone">
                <span className="h-px w-10 bg-line-strong" />
                <PeopleIcon className="h-6 w-6" />
                <span className="h-px w-10 bg-line-strong" />
              </div>
              <p className="mt-3 font-display text-[22px] font-extrabold leading-tight tracking-[-0.01em] text-bone sm:text-[26px]">
                Earn {reward} on every referral
              </p>
              <p className="mt-1.5 text-sm text-stone sm:text-[15px]">
                {!program.enabled
                  ? "Refer & Earn is paused right now. Check back soon."
                  : program.maxEarnings > 0
                    ? `Collect up to ${formatRupees(program.maxEarnings)} in referral rewards`
                    : "No limit on how much you can collect"}
              </p>
            </div>

            {/* printer scene */}
            <div
              className="refer-scene mt-10 sm:mt-14"
              data-phase={phase}
              data-entrance={entrance}
              data-blocked={blocked ? "true" : "false"}
            >
              <div className={`refer-machine ${phase === "printing" ? "is-shaking" : ""}`} aria-hidden={showDone}>
                <span
                  className={`refer-led ${!program.enabled ? "is-off" : phase === "printing" ? "is-blinking" : ""}`}
                />
                <span className="refer-emboss">
                  mangosta
                  <br />
                  tickets
                </span>
                <PaperStub />
                <div className="refer-button-ring">
                  <RingText />
                  <button
                    type="button"
                    onClick={onTap}
                    disabled={phase !== "idle" || !program.enabled}
                    aria-label={program.enabled ? "Tap to create your referral ticket" : "Refer & Earn is paused"}
                    className={`refer-button ${phase === "press" ? "is-pressed" : ""} ${!program.enabled ? "is-paused" : ""}`}
                  >
                    {phase === "idle" && program.enabled && (
                      <>
                        <span className="refer-tap-ripple" />
                        <TapIcon className="refer-tap-icon" />
                      </>
                    )}
                  </button>
                </div>
                <p className="refer-label">{program.enabled ? "TAP TO CREATE" : "PAUSED"}</p>
              </div>
              <span className="refer-slot" aria-hidden="true" />

              <div className="refer-ticket-layer">
                <div className="refer-ticket">
                  <div className="refer-ticket-face">
                    <ReferralTicket code={ticket?.code ?? null} friendDiscount={program.friendDiscount} />
                  </div>
                  <GrabHand className="refer-hand" />
                </div>
              </div>
            </div>

            {/* share */}
            <div className="relative z-10 mx-auto mt-2 flex min-h-[132px] max-w-sm flex-col items-center text-center">
              <div className={`refer-reveal flex flex-col items-center ${showDone ? "is-visible" : ""}`} style={{ transitionDelay: showDone && entrance === "animated" ? "0.25s" : "0s" }}>
                {blocked ? (
                  <p className="max-w-xs text-sm text-stone">
                    {program.enabled
                      ? "Your referral code is paused. Please contact support if you think this is a mistake."
                      : "Refer & Earn is paused right now, so your ticket can't be used for the moment."}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void share()}
                    className="refer-share inline-flex items-center gap-2.5 rounded-full px-9 py-4 font-display text-[17px] font-extrabold tracking-[-0.01em]"
                  >
                    <ShareIcon className="h-5 w-5" />
                    Share ticket
                  </button>
                )}
              </div>
              <p
                className={`refer-reveal mt-4 max-w-[19rem] text-balance text-xs leading-relaxed text-stone ${showDone ? "is-visible" : ""}`}
                style={{ transitionDelay: showDone && entrance === "animated" ? "0.55s" : "0s" }}
              >
                {sameAmounts
                  ? `Both you & your friends earn ${reward} on successful referral`
                  : `Your friend gets ${gift} off their first order. You earn ${reward} on every successful referral.`}
              </p>
              {showDone && ticket && !blocked && (
                <button
                  type="button"
                  onClick={printAgain}
                  className="refer-reveal is-visible mt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-stone-dark transition-colors hover:text-mango"
                  style={{ transitionDelay: entrance === "animated" ? "0.8s" : "0s" }}
                >
                  ↻ Print again
                </button>
              )}
              {phase === "idle" && !animating && (
                <p className="mt-2 text-xs text-stone-dark">
                  {user ? "Tap the button to print your ticket." : "Sign in, then tap the button to print your ticket."}
                </p>
              )}
              {loadError && <p className="mt-3 text-xs text-mango">{loadError}</p>}
            </div>
          </div>
        </section>

        {/* ============ code, earnings, referrals, rewards ============ */}
        <div className="mx-auto mt-10 max-w-3xl space-y-6 px-5 sm:px-8">
          {ticket && stats && (
            <section className="border border-line bg-charcoal p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="label-technical">YOUR CODE</p>
                  <p className="mt-2 font-mono text-2xl tracking-[0.12em] text-mango">{ticket.code}</p>
                  <p className="mt-1 truncate text-xs text-stone">{ticket.link}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copy(ticket.code, "Code")}
                    className="border border-line-strong px-4 py-2.5 text-[10px] tracking-[0.16em] text-bone hover:border-bone"
                  >
                    COPY CODE
                  </button>
                  <button
                    type="button"
                    onClick={() => void copy(ticket.link, "Link")}
                    className="border border-line-strong px-4 py-2.5 text-[10px] tracking-[0.16em] text-bone hover:border-bone"
                  >
                    COPY LINK
                  </button>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-3 gap-3">
                <div className="border border-line p-4">
                  <p className="label-technical">EARNED</p>
                  <p className="mt-2 type-price text-lg text-bone">{formatRupees(stats.earned)}</p>
                  {stats.maxEarnings > 0 && (
                    <>
                      <div className="mt-3 h-1 w-full bg-line">
                        <div
                          className="h-full bg-mango transition-[width] duration-700"
                          style={{ width: `${Math.min(100, (stats.earned / stats.maxEarnings) * 100)}%` }}
                        />
                      </div>
                      <p className="mt-2 text-[10px] text-stone">of {formatRupees(stats.maxEarnings)}</p>
                    </>
                  )}
                </div>
                <div className="border border-line p-4">
                  <p className="label-technical">SUCCESSFUL</p>
                  <p className="mt-2 type-price text-lg text-bone">{stats.successful}</p>
                  <p className="mt-2 text-[10px] text-stone">friends rewarded</p>
                </div>
                <div className="border border-line p-4">
                  <p className="label-technical">IN PROGRESS</p>
                  <p className="mt-2 type-price text-lg text-bone">{stats.inProgress}</p>
                  <p className="mt-2 text-[10px] text-stone">waiting for delivery</p>
                </div>
              </div>
            </section>
          )}

          {rewards.length > 0 && (
            <section className="border border-line bg-charcoal p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="label-technical">YOUR REWARDS</p>
                  <p className="mt-2 text-sm text-stone">Use one reward coupon per order at checkout.</p>
                </div>
                <Link href="/shop" className="text-xs text-stone underline underline-offset-4 hover:text-bone">
                  SHOP NOW
                </Link>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {rewards.map((item) => {
                  const usable = item.status === "active";
                  return (
                    <div
                      key={item.code}
                      className={`flex items-center justify-between gap-3 border px-4 py-4 ${usable ? "border-mango/40 bg-mango/5" : "border-line opacity-70"}`}
                    >
                      <div className="min-w-0">
                        <p className="type-price text-lg text-bone">{formatRupees(item.amount)}</p>
                        <p className="mt-1 font-mono text-xs tracking-[0.1em] text-mango">{item.code}</p>
                        <p className="mt-1 text-[11px] text-stone">
                          {usable
                            ? `${item.expiresAt ? `Valid till ${formatDate(item.expiresAt)}` : "No expiry"}${item.minOrderValue > 0 ? ` · Min order ${formatRupees(item.minOrderValue)}` : ""}`
                            : item.status === "used"
                              ? "Used"
                              : item.status === "expired"
                                ? "Expired"
                                : "Cancelled"}
                          {item.friendName ? ` · for ${item.friendName}` : ""}
                        </p>
                      </div>
                      {usable && (
                        <button
                          type="button"
                          onClick={() => void copy(item.code, "Reward code")}
                          className="shrink-0 border border-line-strong px-3 py-2 text-[10px] tracking-[0.14em] text-bone hover:border-bone"
                        >
                          COPY
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {referrals.length > 0 && (
            <section className="border border-line bg-charcoal p-5 sm:p-6">
              <p className="label-technical">YOUR REFERRALS</p>
              <div className="mt-4 divide-y divide-line">
                {referrals.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-4 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-bone">{item.friendName}</p>
                      <p className="mt-0.5 text-[11px] text-stone">Ordered {formatDate(item.createdAt)}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className={`text-[11px] font-medium uppercase tracking-[0.12em] ${
                          item.status === "rewarded"
                            ? "text-mango"
                            : ["cancelled", "rejected"].includes(item.status)
                              ? "text-stone-dark"
                              : "text-bone-dim"
                        }`}
                      >
                        {item.status === "rewarded" && item.rewardAmount > 0
                          ? `+${formatRupees(item.rewardAmount)} earned`
                          : REFERRAL_CUSTOMER_LABELS[item.status]}
                      </p>
                      {item.status === "delivered" && item.releaseAt && (
                        <p className="mt-0.5 text-[10px] text-stone">Reward on {formatDate(item.releaseAt)}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="border border-line bg-charcoal p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <p className="label-technical">HOW IT WORKS</p>
              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="text-xs text-stone underline underline-offset-4 hover:text-bone"
              >
                TERMS
              </button>
            </div>
            <ol className="mt-5 grid gap-4 sm:grid-cols-3">
              {[
                ["01", "Share your ticket", "Send your code or link to friends who haven't shopped with us yet."],
                ["02", `Friend saves ${gift}`, `They get ${gift} off their first order with your code.`],
                [
                  "03",
                  `You earn ${reward}`,
                  `Once their order is delivered${program.holdDays > 0 ? ` and the ${program.holdDays}-day return window ends` : ""}, a reward coupon is yours.`,
                ],
              ].map(([step, title, body]) => (
                <li key={step} className="border border-line p-4">
                  <p className="font-mono text-xs text-mango">{step}</p>
                  <p className="mt-2 text-sm font-medium text-bone">{title}</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-stone">{body}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </main>

      {/* ============ share sheet (when the phone's share menu isn't available) ============ */}
      {shareOpen && ticket && (
        <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setShareOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Share your ticket"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md border border-line-strong bg-charcoal p-6 sm:p-7"
          >
            <div className="flex items-center justify-between">
              <p className="label-technical">SHARE TICKET</p>
              <button type="button" onClick={() => setShareOpen(false)} className="text-xs text-stone hover:text-bone">
                CLOSE
              </button>
            </div>
            <p className="mt-4 rounded-none border border-line p-3 text-xs leading-relaxed text-bone-dim">{shareText}</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="bg-mango px-4 py-3 text-center text-[11px] font-semibold tracking-[0.14em] text-void"
              >
                WHATSAPP
              </a>
              <button
                type="button"
                onClick={() => void copy(shareText, "Message")}
                className="border border-line-strong px-4 py-3 text-[11px] tracking-[0.14em] text-bone hover:border-bone"
              >
                COPY MESSAGE
              </button>
              <button
                type="button"
                onClick={() => void copy(ticket.link, "Link")}
                className="border border-line-strong px-4 py-3 text-[11px] tracking-[0.14em] text-bone hover:border-bone"
              >
                COPY LINK
              </button>
              <button
                type="button"
                onClick={saveImage}
                className="border border-line-strong px-4 py-3 text-[11px] tracking-[0.14em] text-bone hover:border-bone"
              >
                SAVE IMAGE
              </button>
            </div>
            <a
              href={`mailto:?subject=${encodeURIComponent("A MANGOSTA gift for you")}&body=${encodeURIComponent(shareText)}`}
              className="mt-2 block border border-line-strong px-4 py-3 text-center text-[11px] tracking-[0.14em] text-bone hover:border-bone"
            >
              EMAIL
            </a>
          </div>
        </div>
      )}

      {/* ============ info / terms ============ */}
      {infoOpen && (
        <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setInfoOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="How Refer & Earn works"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[85svh] w-full max-w-lg overflow-y-auto border border-line-strong bg-charcoal p-6 sm:p-8"
          >
            <div className="flex items-center justify-between">
              <p className="label-technical">REFER &amp; EARN · TERMS</p>
              <button type="button" onClick={() => setInfoOpen(false)} className="text-xs text-stone hover:text-bone">
                CLOSE
              </button>
            </div>
            <h2 className="mt-4 type-heading text-bone">How it works</h2>
            <ol className="mt-5 space-y-3">
              {program.terms.map((line, index) => (
                <li key={index} className="flex gap-3 text-sm leading-relaxed text-bone-dim">
                  <span className="font-mono text-xs leading-6 text-mango">{String(index + 1).padStart(2, "0")}</span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
