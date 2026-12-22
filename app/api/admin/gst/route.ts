import { NextRequest, NextResponse } from "next/server";
import { isAuthenticated } from "@/app/lib/adminAuth";
import { addGst } from "@/app/data/gst";
import type { GstDocument } from "@/app/data/gst";
import { indiaDate, listGstDocuments, missingForGst, syncAllGstDocuments } from "@/app/lib/gst";
import { getStoreConfig } from "@/app/lib/storeConfig";

export const dynamic = "force-dynamic";

function cell(value: unknown): string {
  const text = String(value ?? "");
  // Stop spreadsheet formulas from running ("=SUM(...)" typed as a name).
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One row per document, HSN code and rate. Credit notes are negative. */
function toCsv(documents: GstDocument[]): string {
  const rows: unknown[][] = [
    [
      "Type", "Number", "Date", "Against invoice", "Order", "Customer", "Place of supply", "State code",
      "HSN", "GST %", "Quantity", "Taxable value", "CGST", "SGST", "IGST", "Total",
    ],
  ];

  for (const document of documents) {
    const sign = document.kind === "credit-note" ? -1 : 1;
    const groups = new Map<string, GstDocument["lines"]>();
    for (const line of document.lines) {
      const key = `${line.hsn}|${line.rate}`;
      groups.set(key, [...(groups.get(key) ?? []), line]);
    }
    for (const lines of groups.values()) {
      const sum = addGst(lines);
      const money = (value: number) => ((sign * value) / 100).toFixed(2);
      rows.push([
        document.kind === "invoice" ? "Invoice" : "Credit note",
        document.number,
        indiaDate(document.issuedAt).split("-").reverse().join("-"),
        document.against?.number ?? "",
        document.orderId,
        document.buyer.name,
        document.placeOfSupply.name,
        document.placeOfSupply.code,
        lines[0].hsn,
        lines[0].rate,
        // Delivery isn't a piece of clothing.
        sign * lines.reduce((total, line) => total + (line.lineId === "delivery" ? 0 : line.quantity), 0),
        Number(money(sum.taxable)), Number(money(sum.cgst)), Number(money(sum.sgst)),
        Number(money(sum.igst)), Number(money(sum.total)),
      ]);
    }
  }

  // The BOM makes Excel read it as UTF-8.
  return `\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`;
}

/** GET /api/admin/gst?month=YYYY-MM[&format=csv] → the month's documents and totals. */
export async function GET(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const requested = req.nextUrl.searchParams.get("month") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : indiaDate(new Date()).slice(0, 7);

  try {
    await syncAllGstDocuments();
    const documents = (await listGstDocuments()).filter(
      (document) => indiaDate(document.issuedAt).slice(0, 7) === month
    );

    if (req.nextUrl.searchParams.get("format") === "csv") {
      return new NextResponse(toCsv(documents), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="mangosta-gst-${month}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const invoices = documents.filter((document) => document.kind === "invoice");
    const creditNotes = documents.filter((document) => document.kind === "credit-note");
    return NextResponse.json({
      month,
      missing: missingForGst(await getStoreConfig("businessDetails")),
      invoices: { count: invoices.length, ...addGst(invoices.map((document) => document.totals)) },
      creditNotes: { count: creditNotes.length, ...addGst(creditNotes.map((document) => document.totals)) },
      withoutHsn: documents.filter((document) => document.lines.some((line) => !line.hsn)).length,
      documents: documents
        .map(({ id, kind, number, issuedAt, orderId, totals }) => ({ id, kind, number, issuedAt, orderId, total: totals.total }))
        .reverse(),
    });
  } catch (error) {
    console.error("GET /api/admin/gst error:", error);
    return NextResponse.json({ error: "Unable to load the GST report." }, { status: 500 });
  }
}
