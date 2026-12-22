"use client";

import { useEffect, useState } from "react";
import { formatPrice } from "@/app/data/productTypes";
import type { GstDocumentSummary } from "@/app/data/gst";

/** Links to an order's GST invoice and credit notes (nothing if none). */
export default function GstDocumentLinks({ orderId, status }: { orderId: string; status: string }) {
  const [documents, setDocuments] = useState<GstDocumentSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/orders/${encodeURIComponent(orderId)}/gst-documents`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.documents)) setDocuments(data.documents);
      })
      .catch(() => undefined); // the links simply stay hidden
    return () => {
      cancelled = true;
    };
  }, [orderId, status]);

  if (documents.length === 0) return null;

  return (
    <div className="flex flex-col gap-3 print-hidden">
      {documents.map((document) => (
        <a
          key={document.id}
          href={`/invoice/${encodeURIComponent(document.id)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="block w-full border border-line-strong px-4 py-3 text-center text-xs font-medium tracking-[0.16em] text-bone transition-colors hover:border-bone"
        >
          {document.kind === "invoice" ? "GST INVOICE" : "CREDIT NOTE"}
          <span className="mt-1 block font-mono text-[10px] font-normal tracking-normal text-stone">
            {document.number} · GST {formatPrice(document.taxPaise / 100)}
          </span>
        </a>
      ))}
    </div>
  );
}
