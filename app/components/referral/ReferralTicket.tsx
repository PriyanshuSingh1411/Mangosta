import Image from "next/image";
import { formatRupees } from "@/app/data/referralTypes";
import { TICKET_COLORS, TICKET_HEIGHT, TICKET_PATH, TICKET_WIDTH } from "./ticketShape";

type ReferralTicketProps = {
  /** The referral code (null while it is still being created). */
  code: string | null;
  friendDiscount: number;
  className?: string;
};

/**
 * The MANGOSTA referral ticket: lime paper, notched corners, serrated
 * edges, the mongoose mark and the friend's offer + code. Sizes itself to
 * its container's width (text scales with it).
 */
export default function ReferralTicket({ code, friendDiscount, className = "" }: ReferralTicketProps) {
  const amount = formatRupees(friendDiscount);

  return (
    <div
      className={`relative aspect-[200/290] w-full select-none [container-type:inline-size] ${className}`}
      style={{ color: TICKET_COLORS.ink }}
    >
      <svg
        viewBox={`0 0 ${TICKET_WIDTH} ${TICKET_HEIGHT}`}
        className="absolute inset-0 h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="ticket-paper" cx="38%" cy="28%" r="85%">
            <stop offset="0%" stopColor="#d9ff94" />
            <stop offset="55%" stopColor={TICKET_COLORS.paper} />
            <stop offset="100%" stopColor={TICKET_COLORS.paperShade} />
          </radialGradient>
          <pattern id="ticket-grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(10,10,10,0.05)" strokeWidth="0.6" />
          </pattern>
        </defs>
        <path d={TICKET_PATH} fill="url(#ticket-paper)" />
        <path d={TICKET_PATH} fill="url(#ticket-grid)" />
        {/* tear line */}
        <line
          x1="20"
          x2="180"
          y1="186"
          y2="186"
          stroke="rgba(10,10,10,0.35)"
          strokeWidth="0.9"
          strokeDasharray="3 3"
        />
      </svg>

      {/* top row */}
      <div className="absolute left-[9%] right-[9%] top-[6.5%] flex items-center justify-between font-mono text-[3.6cqw] font-medium uppercase tracking-[0.18em]">
        <span>Mangosta</span>
        <span>{amount} off</span>
      </div>

      {/* art */}
      <div className="absolute left-[8%] right-[8%] top-[13%] flex h-[47%] items-center justify-center">
        <Image
          src="/images/mark-black.png"
          alt=""
          width={958}
          height={557}
          draggable={false}
          className="relative h-auto w-[88%]"
          priority
        />
      </div>

      {/* message */}
      <div className="absolute inset-x-[8%] top-[67.5%] text-center">
        <p className="font-mono text-[3.4cqw] uppercase tracking-[0.24em]" style={{ color: TICKET_COLORS.inkSoft }}>
          Mangosta ticket
        </p>
        <p className="mt-[1.8cqw] font-display text-[7.6cqw] font-black leading-[1.02] tracking-[-0.02em]">
          Hey friend, {amount} off
          <br />
          your first order.
        </p>
        <p
          className="mx-auto mt-[3.2cqw] inline-flex items-center gap-[2cqw] rounded-full px-[4cqw] py-[1.6cqw] font-mono text-[4.4cqw] font-medium tracking-[0.12em]"
          style={{ background: TICKET_COLORS.ink, color: TICKET_COLORS.paper }}
        >
          <span className="opacity-70">CODE</span>
          <span>{code ?? "••••••••"}</span>
        </p>
      </div>
    </div>
  );
}
