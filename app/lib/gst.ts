import "server-only";

import type { Filter } from "mongodb";
import { getStoreDb } from "@/app/lib/db";
import { getOrderById, getOrders, getProducts } from "@/app/lib/dataStore";
import type { Order } from "@/app/lib/dataStore";
import { getAllReturns } from "@/app/lib/returns";
import { getStoreConfig } from "@/app/lib/storeConfig";
import { linePaidPaise } from "@/app/data/refunds";
import type { BusinessDetails, ReturnRequest } from "@/app/data/storeTypes";
import {
  addGst,
  deliveryGstRate,
  documentTax,
  gstRateFor,
  isValidGstin,
  splitGst,
  stateCodeForName,
  stateNameForCode,
} from "@/app/data/gst";
import type { GstConfig, GstDocument, GstDocumentLine, GstDocumentSummary } from "@/app/data/gst";

// GST invoices and credit notes ("gstDocuments" collection).
//   invoice      when an order ships (one per order)
//   credit note  when an invoiced order comes back undelivered, or a
//                return is refunded (one per return)
// A document is a saved copy: later changes to products, prices, HSN codes
// or business details never change it. Numbers run without gaps in each
// financial year (April–March); two unique indexes make sure an order is
// invoiced once and a number is used once.

type GstRecord = GstDocument & { _id: string };

let indexes: Promise<unknown> | null = null;

async function documents() {
  const collection = (await getStoreDb()).collection<GstRecord>("gstDocuments");
  indexes ??= Promise.all([
    collection.createIndex({ series: 1, sequence: 1 }, { unique: true }),
    collection.createIndex({ orderId: 1 }),
    collection.createIndex({ issuedAt: 1 }),
  ]).catch((error) => {
    indexes = null;
    throw error;
  });
  await indexes;
  return collection;
}

function strip(record: GstRecord): GstDocument {
  const copy: Partial<GstRecord> = { ...record };
  delete copy._id;
  return copy as GstDocument;
}

const isDuplicateKey = (error: unknown) => (error as { code?: number } | null)?.code === 11000;
const paise = (rupees: number) => Math.round((Number(rupees) || 0) * 100);

/** India calendar date, YYYY-MM-DD. */
export function indiaDate(value: string | Date): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}

/** "2026-12-22" → "26-27" (financial year April–March). */
function financialYear(date: string): string {
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < 4 ? 1 : 0);
  return `${String(year % 100).padStart(2, "0")}-${String((year + 1) % 100).padStart(2, "0")}`;
}

/** What still has to be filled in before invoices can be issued. */
export function missingForGst(business: BusinessDetails): string[] {
  return [
    !business.legalName && "legal business name",
    !business.address && "business address",
    !isValidGstin(business.gstin) && "a valid GSTIN",
  ].filter((item): item is string => Boolean(item));
}

export async function isGstEnabled(): Promise<boolean> {
  const [config, business] = await Promise.all([getStoreConfig("gst"), getStoreConfig("businessDetails")]);
  return config.enabled && missingForGst(business).length === 0;
}

/** Saves with the next free number, or returns the one already saved. */
async function saveNumbered(
  prefix: string,
  data: Omit<GstDocument, "number" | "series" | "sequence" | "issuedAt">
): Promise<GstDocument> {
  const collection = await documents();

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const existing = await collection.findOne({ _id: data.id });
    if (existing) return strip(existing);

    const issuedAt = new Date().toISOString();
    const series = `${prefix}/${financialYear(indiaDate(issuedAt))}`;
    const last = await collection.findOne({ series }, { sort: { sequence: -1 } });
    const sequence = (last?.sequence ?? 0) + 1;
    const record: GstRecord = {
      _id: data.id,
      ...data,
      series,
      sequence,
      number: `${series}/${String(sequence).padStart(5, "0")}`,
      issuedAt,
    };

    try {
      await collection.insertOne(record);
      return strip(record);
    } catch (error) {
      // Taken by another request a moment ago → look again.
      if (!isDuplicateKey(error)) throw error;
    }
  }
  throw new Error(`Could not get a free GST document number for ${data.id}.`);
}

function shippedOn(order: Order): string {
  return indiaDate(order.shipment?.shippedAt || order.deliveredAt || "");
}

async function issueInvoice(order: Order, config: GstConfig, business: BusinessDetails): Promise<GstDocument | null> {
  const existing = await (await documents()).findOne({ _id: `INV-${order.id}` });
  if (existing) return strip(existing);

  const date = shippedOn(order);
  if (
    !config.enabled ||
    missingForGst(business).length > 0 ||
    (order.status !== "shipped" && order.status !== "delivered") ||
    !date ||
    date < config.startDate
  ) {
    return null;
  }

  const sellerCode = business.gstin.slice(0, 2);
  // An address without a known state counts as our own state.
  const placeCode = stateCodeForName(order.customer.state) || sellerCode;
  const interState = placeCode !== sellerCode;

  const products = new Map((await getProducts()).map((product) => [product.id, product]));
  const paid = linePaidPaise(order);

  const lines: GstDocumentLine[] = order.lines.map((line) => {
    const product = products.get(line.productId);
    const gross = paise(line.price) * line.quantity;
    const total = paid.get(line.lineId) ?? gross;
    const rate = gstRateFor(total / Math.max(1, line.quantity), product?.gstRate);
    return {
      lineId: line.lineId,
      description: [line.productName, [line.color, line.size].filter(Boolean).join(" / ")].filter(Boolean).join(" — "),
      hsn: product?.hsnCode || (product ? config.hsnByCategory[product.category] : "") || "",
      quantity: line.quantity,
      gross,
      discount: gross - total,
      rate,
      ...splitGst(total, rate, interState),
    };
  });

  const delivery = paise(order.shipping);
  if (delivery > 0) {
    const rate = deliveryGstRate(lines);
    const main = [...lines].filter((line) => line.rate === rate).sort((a, b) => b.total - a.total)[0];
    lines.push({
      lineId: "delivery",
      description: "Delivery charge",
      hsn: main?.hsn ?? "",
      quantity: 1,
      gross: delivery,
      discount: 0,
      rate,
      ...splitGst(delivery, rate, interState),
    });
  }

  const customer = order.customer;
  return saveNumbered(config.invoicePrefix, {
    id: `INV-${order.id}`,
    kind: "invoice",
    orderId: order.id,
    orderDate: order.createdAt,
    seller: {
      legalName: business.legalName,
      address: business.address,
      gstin: business.gstin,
      stateCode: sellerCode,
      stateName: stateNameForCode(sellerCode),
      email: business.email,
      phone: business.phone,
    },
    buyer: {
      name: `${customer.firstName} ${customer.lastName}`.trim(),
      address: [customer.address, [customer.city, customer.state, customer.postalCode].filter(Boolean).join(", ")]
        .filter(Boolean)
        .join("\n"),
      mobile: customer.mobile,
    },
    placeOfSupply: { code: placeCode, name: stateNameForCode(placeCode) },
    interState,
    lines,
    totals: addGst(lines),
  });
}

function creditNoteFrom(invoice: GstDocument, id: string, reason: string, lines: GstDocumentLine[]) {
  // The credit note keeps the invoice's own series prefix, plus "C".
  return saveNumbered(`${invoice.series.split("/")[0]}C`, {
    id,
    kind: "credit-note",
    orderId: invoice.orderId,
    orderDate: invoice.orderDate,
    against: { number: invoice.number, issuedAt: invoice.issuedAt },
    reason,
    seller: invoice.seller,
    buyer: invoice.buyer,
    placeOfSupply: invoice.placeOfSupply,
    interState: invoice.interState,
    lines,
    totals: addGst(lines),
  });
}

async function creditRefund(invoice: GstDocument, request: ReturnRequest): Promise<void> {
  const refund = request.refundSnapshot;
  if (request.type !== "return" || request.status !== "completed" || !refund) return;

  const wanted = [
    ...refund.items.map((item) => ({ lineId: item.lineId, quantity: item.quantity, total: paise(item.amount) })),
    { lineId: "delivery", quantity: 1, total: paise(refund.shipping) },
  ];
  const lines = wanted.flatMap(({ lineId, quantity, total }) => {
    const original = invoice.lines.find((line) => line.lineId === lineId);
    if (!original || total <= 0) return [];
    // Same rate as on the invoice, even if one piece alone would differ.
    return [{ ...original, quantity, gross: total, discount: 0, ...splitGst(total, original.rate, invoice.interState) }];
  });
  if (lines.length === 0) return;

  await creditNoteFrom(invoice, `CN-${request.id}`, "Goods returned by the customer", lines);
}

/**
 * Issues whatever this order should have and doesn't yet. Safe to call
 * again: nothing is ever issued twice.
 */
async function syncOrder(
  order: Order,
  returns: ReturnRequest[],
  config: GstConfig,
  business: BusinessDetails
): Promise<void> {
  const invoice = await issueInvoice(order, config, business);
  if (!invoice) return;

  if (order.status === "cancelled") {
    await creditNoteFrom(invoice, `CN-${order.id}`, "Order came back undelivered and was cancelled", invoice.lines);
    return;
  }
  for (const request of returns) {
    if (request.orderId === order.id) await creditRefund(invoice, request);
  }
}

/** For one order: after it ships, comes back or a return is refunded. */
export async function syncGstDocuments(orderId: string): Promise<void> {
  const [order, config, business] = await Promise.all([
    getOrderById(orderId),
    getStoreConfig("gst"),
    getStoreConfig("businessDetails"),
  ]);
  if (order) await syncOrder(order, await getAllReturns(), config, business);
}

/** Catches up on anything missed (e.g. a database error while shipping). */
export async function syncAllGstDocuments(): Promise<void> {
  const [config, business] = await Promise.all([getStoreConfig("gst"), getStoreConfig("businessDetails")]);
  if (!config.enabled || missingForGst(business).length > 0) return;

  const [orders, returns] = await Promise.all([getOrders(), getAllReturns()]);
  const invoiced = new Set((await listGstDocuments({ kind: "invoice" })).map((document) => document.orderId));
  const pending = orders
    .filter((order) => invoiced.has(order.id) || (shippedOn(order) && shippedOn(order) >= config.startDate))
    .sort((a, b) => shippedOn(a).localeCompare(shippedOn(b)));
  for (const order of pending) await syncOrder(order, returns, config, business);
}

export async function listGstDocuments(filter: Filter<GstRecord> = {}): Promise<GstDocument[]> {
  const records = await (await documents()).find(filter).sort({ issuedAt: 1 }).toArray();
  return records.map(strip);
}

export async function getGstDocument(id: string): Promise<GstDocument | null> {
  const record = await (await documents()).findOne({ _id: id });
  return record ? strip(record) : null;
}

export async function getOrderGstSummaries(orderId: string): Promise<GstDocumentSummary[]> {
  return (await listGstDocuments({ orderId })).map(({ id, kind, number, issuedAt, totals }) => ({
    id,
    kind,
    number,
    issuedAt,
    taxPaise: documentTax(totals),
  }));
}
