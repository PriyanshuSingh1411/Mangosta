import type { Metadata } from "next";
import Link from "next/link";
import Navigation from "@/app/components/Navigation";
import Footer from "@/app/components/Footer";
import ReferralTicket from "@/app/components/referral/ReferralTicket";
import { findReferralCode, getReferralSettings } from "@/app/lib/dataStore";
import { formatRupees, normalizeReferralCode } from "@/app/data/referralTypes";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };

async function loadInvite(rawCode: string) {
  const code = normalizeReferralCode(decodeURIComponent(rawCode || ""));
  try {
    const [referral, settings] = await Promise.all([findReferralCode(code), getReferralSettings()]);
    return {
      code,
      referral,
      settings,
      active: Boolean(referral && !referral.blocked && settings.enabled),
    };
  } catch (error) {
    console.error("Invite page: could not load the referral code.", error);
    return { code, referral: null, settings: null, active: false };
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const invite = await loadInvite(code);
  const name = invite.referral?.firstName;
  const amount = invite.settings ? formatRupees(invite.settings.friendDiscount) : "";
  const title = name ? `${name} sent you a MANGOSTA ticket` : "Your MANGOSTA ticket";
  const description =
    invite.active && amount
      ? `Get ${amount} off your first MANGOSTA order with code ${invite.code}.`
      : "Premium streetwear for the generation that refuses to blend in.";

  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description },
    twitter: { title, description },
  };
}

export default async function InvitePage({ params }: Props) {
  const { code } = await params;
  const invite = await loadInvite(code);
  const settings = invite.settings;
  const name = invite.referral?.firstName;

  return (
    <>
      <Navigation />
      <main id="main-content" className="min-h-screen overflow-x-clip bg-void pb-24 pt-24 sm:pt-28">
        <section className="refer-glow">
          <div className="mx-auto grid max-w-5xl items-center gap-12 px-5 py-10 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:py-16">
            <div className="text-center lg:text-left">
              <p className="label-technical">MANGOSTA / INVITE</p>
              {invite.active && settings ? (
                <>
                  <h1 className="mt-4 type-title text-bone">
                    {name ? `${name.toUpperCase()} SENT YOU A TICKET.` : "YOU GOT A TICKET."}
                  </h1>
                  <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-stone lg:mx-0">
                    Get <span className="text-bone">{formatRupees(settings.friendDiscount)} off</span> your first
                    MANGOSTA order
                    {settings.friendMinOrder > 0 ? ` of ${formatRupees(settings.friendMinOrder)} or more` : ""}. Sign
                    up with this browser and the code is applied for you at checkout — or type{" "}
                    <span className="font-mono text-mango">{invite.code}</span> yourself.
                  </p>
                  <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
                    <Link
                      href="/shop"
                      className="bg-bone px-8 py-4 text-xs font-medium tracking-[0.2em] text-void transition-colors hover:bg-mango"
                    >
                      START SHOPPING
                    </Link>
                    <Link
                      href="/refer"
                      className="border border-line-strong px-8 py-4 text-xs tracking-[0.2em] text-bone transition-colors hover:border-bone"
                    >
                      REFER &amp; EARN
                    </Link>
                  </div>
                  <p className="mt-6 text-[11px] text-stone-dark">
                    For new customers&apos; first order only. One code per order.
                  </p>
                </>
              ) : (
                <>
                  <h1 className="mt-4 type-title text-bone">THIS INVITE ISN&apos;T ACTIVE.</h1>
                  <p className="mx-auto mt-5 max-w-md text-sm leading-relaxed text-stone lg:mx-0">
                    The referral code {invite.code ? <span className="font-mono text-bone">{invite.code}</span> : null}{" "}
                    can&apos;t be used right now. You can still explore the latest drop.
                  </p>
                  <div className="mt-8 flex justify-center lg:justify-start">
                    <Link
                      href="/shop"
                      className="bg-bone px-8 py-4 text-xs font-medium tracking-[0.2em] text-void transition-colors hover:bg-mango"
                    >
                      SHOP MANGOSTA
                    </Link>
                  </div>
                </>
              )}
            </div>

            <div className="mx-auto w-[68vw] max-w-[300px] -rotate-[5deg] drop-shadow-[0_24px_40px_rgba(0,0,0,0.45)]">
              <div className={invite.active ? "" : "opacity-50 grayscale"}>
                <ReferralTicket
                  code={invite.active ? invite.code : null}
                  friendDiscount={settings?.friendDiscount ?? 50}
                />
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
