import { NextResponse } from "next/server";
import { isAuthenticated } from "@/app/lib/adminAuth";
import { getCurrentUser } from "@/app/lib/auth/session";
import { getCustomerOrder } from "@/app/lib/dataStore";
import { getGstDocument } from "@/app/lib/gst";
import type { GstDocument } from "@/app/data/gst";

export const dynamic = "force-dynamic";

/**
 * GET /invoice/{id} → a GST invoice or credit note as a plain A4 page to
 * print or save as PDF. Only for the order's customer and the admin;
 * anyone else gets the same answer as for a missing one.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const document = await getGstDocument(id);

  let allowed = false;
  if (document) {
    allowed = await isAuthenticated();
    if (!allowed) {
      const user = await getCurrentUser();
      allowed = Boolean(
        user?.email && (await getCustomerOrder({ userId: user.id, email: user.email }, document.orderId))
      );
    }
  }

  if (!document || !allowed) {
    return new NextResponse("Invoice not found. Please sign in with the account that placed the order.", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return new NextResponse(render(document), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

const escape = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
const multiline = (value: string) => escape(value).replace(/\n/g, "<br>");
const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
const day = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });

function render(document: GstDocument): string {
  const isInvoice = document.kind === "invoice";
  const title = isInvoice ? "Tax Invoice" : "Credit Note";
  const { seller, buyer, totals, interState } = document;
  const hasDiscount = document.lines.some((line) => line.discount > 0);

  const taxHead = interState ? "<th>IGST</th>" : "<th>CGST</th><th>SGST / UTGST</th>";
  const taxCells = (line: { cgst: number; sgst: number; igst: number }, rate?: number) => {
    const cell = (value: number, percent?: number) =>
      `<td>${money(value)}${percent === undefined ? "" : `<small>${percent}%</small>`}</td>`;
    return interState
      ? cell(line.igst, rate)
      : cell(line.cgst, rate === undefined ? undefined : rate / 2) +
          cell(line.sgst, rate === undefined ? undefined : rate / 2);
  };

  const rows = document.lines
    .map(
      (line, index) => `<tr>
        <td>${index + 1}</td>
        <td class="l">${escape(line.description)}</td>
        <td>${escape(line.hsn)}</td>
        <td>${line.quantity}${line.lineId === "delivery" ? "" : "<small>pcs</small>"}</td>
        ${hasDiscount ? `<td>${money(line.gross)}</td><td>${line.discount > 0 ? `-${money(line.discount)}` : "–"}</td>` : ""}
        <td>${money(line.taxable)}</td>
        ${taxCells(line, line.rate)}
        <td>${money(line.total)}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(`${title} ${document.number.replace(/\//g, "-")}`)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #eee; color: #111; font: 13px/1.5 system-ui, "Segoe UI", Roboto, Arial, sans-serif; }
  main { max-width: 210mm; margin: 24px auto; padding: 12mm; background: #fff; }
  header, .parties { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px 32px; }
  header { border-bottom: 2px solid #111; padding-bottom: 14px; }
  .brand { font-size: 22px; font-weight: 800; letter-spacing: .02em; }
  h1 { margin: 0; font-size: 20px; }
  h2 { margin: 0 0 4px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #666; }
  .parties { margin: 18px 0; }
  .parties > div { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
  .meta { text-align: right; }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { border: 1px solid #bbb; padding: 6px 7px; text-align: right; vertical-align: top; }
  th { background: #f3f3f3; font-size: 11px; }
  .l { text-align: left; }
  small { display: block; color: #666; font-size: 10px; }
  tr { break-inside: avoid; }
  tfoot td { font-weight: 700; }
  .total { margin: 14px 0 0; text-align: right; font-size: 17px; font-weight: 700; }
  footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 24px; margin-top: 26px; font-size: 12px; color: #444; }
  .sign { text-align: right; color: #111; }
  .sign span { display: block; margin-top: 44px; border-top: 1px solid #111; padding-top: 4px; }
  .bar { max-width: 210mm; margin: 24px auto 0; padding: 0 12px; text-align: right; }
  button { border: 0; background: #111; color: #fff; padding: 11px 20px; font: inherit; font-weight: 600; cursor: pointer; }
  @media print { body { background: #fff; } main { margin: 0; padding: 0; max-width: none; } .bar { display: none; } .scroll { overflow: visible; } }
</style>
</head>
<body>
<div class="bar"><button type="button" onclick="window.print()">Print / Save as PDF</button></div>
<main>
  <header>
    <div>
      <div class="brand">MANGOSTA</div>
      <strong>${escape(seller.legalName)}</strong><br>
      ${multiline(seller.address)}<br>
      State: ${escape(seller.stateName)} (${escape(seller.stateCode)})<br>
      <strong>GSTIN: ${escape(seller.gstin)}</strong><br>
      ${escape([seller.email, seller.phone].filter(Boolean).join(" · "))}
    </div>
    <div class="meta">
      <h1>${title}</h1>
      <strong>No. ${escape(document.number)}</strong><br>
      Date: ${day(document.issuedAt)}<br>
      Order: ${escape(document.orderId)}<br>
      Order date: ${day(document.orderDate)}
      ${document.against ? `<br>Against invoice: ${escape(document.against.number)}<br>dated ${day(document.against.issuedAt)}` : ""}
    </div>
  </header>
  <section class="parties">
    <div>
      <h2>${isInvoice ? "Bill to / Ship to" : "Issued to"}</h2>
      <strong>${escape(buyer.name)}</strong><br>
      ${multiline(buyer.address)}
      ${buyer.mobile ? `<br>Mobile: ${escape(buyer.mobile)}` : ""}
    </div>
    <div>
      <h2>Place of supply</h2>
      ${escape(document.placeOfSupply.name)} (${escape(document.placeOfSupply.code)})<br>
      Reverse charge: No
      ${document.reason ? `<br>Reason: ${escape(document.reason)}` : ""}
    </div>
  </section>
  <div class="scroll">
  <table>
    <thead><tr><th>#</th><th class="l">Item</th><th>HSN</th><th>Qty</th>${hasDiscount ? "<th>Price incl. GST</th><th>Discount</th>" : ""}<th>Taxable value</th>${taxHead}<th>Total</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td colspan="${hasDiscount ? 6 : 4}">Total</td><td>${money(totals.taxable)}</td>${taxCells(totals)}<td>${money(totals.total)}</td></tr></tfoot>
  </table>
  </div>
  <p class="total">${isInvoice ? "Invoice total" : "Credit total"}: ₹${money(totals.total)}</p>
  <footer>
    <div>All amounts are in Indian Rupees (₹).<br>Prices on our site include GST.</div>
    <div class="sign">For ${escape(seller.legalName)}<span>Authorised signatory</span></div>
  </footer>
</main>
</body>
</html>`;
}
