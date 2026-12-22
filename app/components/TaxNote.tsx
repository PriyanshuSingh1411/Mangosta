"use client";

import { useEffect, useState } from "react";
import { deliveryGstRate, documentTax, addGst, gstRateFor, splitGst } from "@/app/data/gst";
import { linePaidPaise } from "@/app/data/refunds";
import { formatPrice } from "@/app/data/productTypes";

let enabledOnce: Promise<boolean> | null = null;

function loadEnabled(): Promise<boolean> {
  enabledOnce ??= fetch("/api/gst", { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : Promise.reject()))
    .then((data) => data?.enabled === true)
    .catch(() => {
      enabledOnce = null; // try again next time
      return false;
    });
  return enabledOnce;
}

type TaxNoteLine = { lineId: string; price: number; quantity: number; gstRate?: number };

/**
 * "Inclusive of all taxes", once GST is set up in Admin → GST. With lines
 * it also says how much of the total is GST.
 */
export default function TaxNote({
  lines,
  discount = 0,
  shipping = 0,
  className = "",
}: {
  lines?: TaxNoteLine[];
  discount?: number;
  shipping?: number;
  className?: string;
}) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadEnabled().then((value) => {
      if (!cancelled) setEnabled(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;

  return (
    <p className={`text-xs text-stone ${className}`}>
      Inclusive of all taxes
      {lines && lines.length > 0 && ` (includes ${formatPrice(includedTax(lines, discount, shipping) / 100)} GST)`}
    </p>
  );
}

/** Same steps as the invoice (app/lib/gst.ts), for the customer's own total. */
function includedTax(lines: TaxNoteLine[], discount: number, shipping: number): number {
  const paid = linePaidPaise({
    id: "",
    lines: lines.map((line) => ({ ...line, productName: "" })),
    subtotal: 0,
    discount,
    shipping,
  });
  const taxed = lines.map((line) => {
    const total = paid.get(line.lineId) ?? 0;
    const rate = gstRateFor(total / Math.max(1, line.quantity), line.gstRate);
    return { rate, ...splitGst(total, rate, true) };
  });
  const delivery = splitGst(Math.round(shipping * 100), deliveryGstRate(taxed), true);
  return documentTax(addGst([...taxed, delivery]));
}
