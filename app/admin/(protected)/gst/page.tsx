"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatPrice } from "@/app/data/productTypes";
import type { ProductCategory } from "@/app/data/productTypes";
import { PRODUCT_CATEGORIES } from "@/app/data/storeTypes";
import type { GstAmounts, GstConfig } from "@/app/data/gst";
import { adminButtonClass, adminInputClass, useStoreConfig } from "../useStoreConfig";

type Totals = GstAmounts & { count: number };
type Report = {
  month: string;
  missing: string[];
  invoices: Totals;
  creditNotes: Totals;
  withoutHsn: number;
  documents: { id: string; kind: string; number: string; issuedAt: string; orderId: string; total: number }[];
};

const rupees = (paise: number) => formatPrice(paise / 100);
const thisMonth = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).slice(0, 7);

export default function AdminGstPage() {
  const [month, setMonth] = useState(thisMonth);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    return fetch(`/api/admin/gst?month=${month}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || "Failed to load the report.");
        setReport(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load the report."));
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows: [string, (totals: Totals) => string][] = [
    ["Documents", (totals) => String(totals.count)],
    ["Taxable value", (totals) => rupees(totals.taxable)],
    ["CGST", (totals) => rupees(totals.cgst)],
    ["SGST", (totals) => rupees(totals.sgst)],
    ["IGST", (totals) => rupees(totals.igst)],
    ["Total", (totals) => rupees(totals.total)],
  ];

  return (
    <div className="max-w-5xl">
      <p className="label-technical mb-2">SALES</p>
      <h1 className="mb-8 type-heading text-bone">GST</h1>

      <GstSettings missing={report?.missing ?? []} onSaved={() => void load()} />

      <section className="mt-10 border border-line-strong p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <label className="flex flex-col gap-1.5 text-xs text-stone">
            Month
            <input
              type="month"
              value={month}
              max={thisMonth()}
              onChange={(event) => event.target.value && setMonth(event.target.value)}
              className={adminInputClass}
            />
          </label>
          <a href={`/api/admin/gst?month=${month}&format=csv`} className={adminButtonClass}>
            DOWNLOAD FOR CA (CSV)
          </a>
        </div>

        {error && <p role="alert" className="mt-4 text-sm text-mango">{error}</p>}

        {report && (
          <>
            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-stone">
                    <th className="py-2 font-normal" />
                    <th className="py-2 text-right font-normal">Invoices</th>
                    <th className="py-2 text-right font-normal">Credit notes</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([label, value]) => (
                    <tr key={label} className="border-b border-line">
                      <td className="py-2 text-stone">{label}</td>
                      <td className="py-2 text-right font-mono text-bone">{value(report.invoices)}</td>
                      <td className="py-2 text-right font-mono text-bone">{value(report.creditNotes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {report.withoutHsn > 0 && (
              <p className="mt-4 text-xs text-mango">
                {report.withoutHsn} document(s) have an item without an HSN code (its product was deleted before the
                invoice was issued). Tell your CA.
              </p>
            )}

            <ul className="mt-6 flex flex-col gap-2 text-sm">
              {report.documents.map((document) => (
                <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 border border-line px-3 py-2.5">
                  <a
                    href={`/invoice/${encodeURIComponent(document.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs text-bone underline underline-offset-2"
                  >
                    {document.number}
                  </a>
                  <span className="text-xs text-stone">
                    {document.kind === "invoice" ? "Invoice" : "Credit note"} · {document.orderId} ·{" "}
                    {new Date(document.issuedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                  </span>
                  <span className="font-mono text-xs text-bone">{rupees(document.total)}</span>
                </li>
              ))}
              {report.documents.length === 0 && (
                <li className="border border-line px-4 py-8 text-center text-stone">No invoices this month.</li>
              )}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

function GstSettings({ missing, onSaved }: { missing: string[]; onSaved: () => void }) {
  const { value, update, save, loading, saving, error, saved } = useStoreConfig<GstConfig>("gst");

  if (loading || !value) return <p className="text-sm text-stone">{error ?? "Loading…"}</p>;

  return (
    <section className="border border-line-strong bg-charcoal/30 p-5">
      <p className="label-technical mb-2">GST SETTINGS</p>
      <p className="mb-5 max-w-2xl text-xs leading-relaxed text-stone">
        For a regular GST registration (not the composition scheme). Your prices stay the same: GST is counted as already
        included in them. Clothing is 5% up to ₹2,500 per piece after discount (without GST) and 18% above; you can
        change this for a product in its form. Please check the HSN codes and rates with your CA before turning this on.
      </p>

      {missing.length > 0 && (
        <p className="mb-5 border border-mango/50 bg-mango/5 px-4 py-3 text-xs leading-relaxed text-bone-dim">
          First fill in {missing.join(", ")} under{" "}
          <Link href="/admin/settings" className="underline underline-offset-2">Settings → Business &amp; legal</Link>.
        </p>
      )}

      <div className="flex flex-col gap-5">
        <label className="flex items-center gap-2 text-sm text-bone-dim">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(event) => update({ enabled: event.target.checked })}
            className="h-4 w-4 accent-[color:var(--color-mango)]"
          />
          Issue GST invoices and show &ldquo;Inclusive of all taxes&rdquo;
        </label>

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-bone-dim">Invoice orders shipped from</span>
            <input
              type="date"
              value={value.startDate}
              onChange={(event) => update({ startDate: event.target.value })}
              className={adminInputClass}
            />
            <span className="text-[11px] text-stone">Empty = the day you turn it on.</span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-bone-dim">Invoice number starts with (1–3 letters)</span>
            <input
              value={value.invoicePrefix}
              maxLength={3}
              onChange={(event) => update({ invoicePrefix: event.target.value.toUpperCase().replace(/[^A-Z]/g, "") })}
              className={adminInputClass}
            />
            <span className="text-[11px] text-stone">
              e.g. {value.invoicePrefix || "MG"}/26-27/00001. If you already use this series elsewhere, choose other letters.
            </span>
          </label>
        </div>

        <div>
          <p className="mb-3 text-xs text-bone-dim">HSN code by category (when a product has none of its own)</p>
          <div className="grid gap-4 sm:grid-cols-3">
            {PRODUCT_CATEGORIES.map((category: ProductCategory) => (
              <label key={category} className="flex flex-col gap-1.5 text-xs capitalize text-stone">
                {category}
                <input
                  value={value.hsnByCategory[category]}
                  inputMode="numeric"
                  maxLength={8}
                  onChange={(event) =>
                    update({
                      hsnByCategory: { ...value.hsnByCategory, [category]: event.target.value.replace(/\D/g, "") },
                    })
                  }
                  className={adminInputClass}
                />
              </label>
            ))}
          </div>
        </div>

        {error && <p role="alert" className="text-sm text-mango">{error}</p>}
        <div className="flex items-center gap-4">
          <button
            type="button"
            disabled={saving}
            onClick={() => void save().then(onSaved)}
            className={adminButtonClass}
          >
            {saving ? "SAVING…" : "SAVE GST SETTINGS"}
          </button>
          {saved && <span className="text-xs text-mango">Saved.</span>}
        </div>
      </div>
    </section>
  );
}
