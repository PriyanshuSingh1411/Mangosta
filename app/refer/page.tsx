import type { Metadata } from "next";
import ReferEarn from "./ReferEarn";

export const metadata: Metadata = {
  title: "Refer & Earn",
  description: "Print your MANGOSTA ticket, share it with friends and earn a reward for every friend who shops.",
  robots: { index: false, follow: true },
};

export default function ReferPage() {
  return <ReferEarn />;
}
