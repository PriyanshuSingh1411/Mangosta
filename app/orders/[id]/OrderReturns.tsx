"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useProducts } from "@/app/lib/useProducts";
import { formatPrice, getProductSizes, isVariantAvailable } from "@/app/data/productTypes";
import { parseRefundTo, REFUND_TIME_TEXT } from "@/app/data/refundDetails";
import type { RefundTo } from "@/app/data/refundDetails";
import {
  RETURN_SHIPPING_TEXT,
  RETURN_STATUS_LABELS,
  returnDaysLeft,
} from "@/app/data/storeTypes";
import type {
  ReturnRequest,
  ReturnRequestType,
  ReturnsPolicy,
} from "@/app/data/storeTypes";

type ReturnableOrder = {
  id: string;
  createdAt: string;
  status: string;
  deliveredAt?: string;
  paymentMethod?: string;
  lines: {
    lineId: string;
    productId: string;
    productName: string;
    size: string;
    color: string;
    quantity: number;
  }[];
};

type Selection = Record<string, { quantity: number; exchangeSize: string; exchangeColor: string }>;

/** Return / exchange requests for one order (customer side). */
export default function OrderReturns({
  order,
  onRequestsChange,
}: {
  order: ReturnableOrder;
  /** Lets the order page show the return / exchange step in its STATUS. */
  onRequestsChange?: (requests: ReturnRequest[]) => void;
}) {
  const [policy, setPolicy] = useState<ReturnsPolicy | null>(null);
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    return fetch("/api/returns", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!data) return;
        const forThisOrder: ReturnRequest[] = (
          Array.isArray(data.requests) ? data.requests : []
        ).filter((request: ReturnRequest) => request.orderId === order.id);
        setPolicy(data.policy);
        setRequests(forThisOrder);
        onRequestsChange?.(forThisOrder);
      })
      .catch(() => undefined); // the section simply stays hidden
  }, [order.id, onRequestsChange]);

  useEffect(() => {
    load();
  }, [load]);

  // Units per line already in an active / completed request.
  const used = useMemo(() => {
    const map = new Map<string, number>();
    for (const request of requests) {
      if (request.status === "rejected") continue;
      for (const item of request.items) {
        map.set(item.lineId, (map.get(item.lineId) ?? 0) + item.quantity);
      }
    }
    return map;
  }, [requests]);

  if (!policy) return null;

  const daysLeft = returnDaysLeft(order, policy);
  const returnable = order.lines.filter((line) => line.quantity - (used.get(line.lineId) ?? 0) > 0);
  const canRequest = daysLeft !== null && returnable.length > 0 && (policy.allowReturns || policy.allowExchanges);

  if (requests.length === 0 && !canRequest) return null;

  return (
    <section className="print-hidden mt-8 border border-line bg-charcoal">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-5 sm:px-7">
        <p className="label-technical">RETURNS &amp; EXCHANGES</p>
        {canRequest && (
          <p className="text-xs text-stone">
            {daysLeft} day{daysLeft === 1 ? "" : "s"} left to request
          </p>
        )}
      </div>

      <div className="px-5 py-6 sm:px-7">
        {requests.length > 0 && (
          <ul className="mb-6 flex flex-col gap-4">
            {requests.map((request) => (
              <li key={request.id} className="border border-line-strong p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-bone">
                    {request.type === "exchange" ? "Exchange" : "Return"}{" "}
                    <span className="font-mono text-xs text-stone">{request.id}</span>
                  </p>
                  <span
                    className={`font-mono text-[10px] tracking-[0.14em] ${
                      request.status === "rejected"
                        ? "text-red-500"
                        : request.status === "completed"
                          ? "text-orange-400"
                          : "text-mango"
                    }`}
                  >
                    {RETURN_STATUS_LABELS[request.status]}
                  </span>
                </div>
                <ul className="mt-2 text-xs text-stone">
                  {request.items.map((item) => (
                    <li key={item.lineId}>
                      {item.productName} — {[item.color, item.size].filter(Boolean).join(" / ")} × {item.quantity}
                      {request.type === "exchange" && (
                        <span className="text-bone-dim">
                          {" "}→ {[item.exchangeColor, item.exchangeSize].filter(Boolean).join(" / ")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {/* Refunds marked done before amounts were saved show no figure. */}
                {request.type === "return" &&
                  request.status !== "rejected" &&
                  request.refund &&
                  !(request.status === "completed" && typeof request.refundedAmount !== "number") && (
                  <p className="mt-2 text-xs text-bone-dim">
                    {request.status === "completed" ? "Refunded" : "Refund"}:{" "}
                    <span className="font-medium text-bone">
                      {formatPrice(
                        request.status === "completed" && typeof request.refundedAmount === "number"
                          ? request.refundedAmount
                          : request.refund.total
                      )}
                    </span>
                    {request.refund.shipping > 0 && (
                      <span className="text-stone"> (incl. {formatPrice(request.refund.shipping)} shipping)</span>
                    )}
                  </p>
                )}
                {request.type === "return" && request.refundTo && request.status !== "rejected" && (
                  <p className="mt-1 text-xs text-stone [overflow-wrap:anywhere]">
                    {request.status === "completed" ? "Sent to" : "Will be sent to"}{" "}
                    {request.refundTo.method === "upi"
                      ? `UPI ${request.refundTo.upiId}`
                      : `bank account ${request.refundTo.accountNumber}`}
                    {request.status !== "completed" && ` within ${REFUND_TIME_TEXT} of us receiving the item`}
                  </p>
                )}
                {request.adminNote && (
                  <p className="mt-3 border-t border-line pt-3 text-xs text-bone-dim">
                    <span className="text-stone">MANGOSTA:</span> {request.adminNote}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        {canRequest && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="w-full border border-line-strong py-3.5 text-xs font-medium tracking-[0.16em] text-bone transition-colors hover:border-bone sm:w-auto sm:px-8"
          >
            REQUEST {policy.allowReturns && policy.allowExchanges ? "RETURN / EXCHANGE" : policy.allowExchanges ? "EXCHANGE" : "RETURN"}
          </button>
        )}

        {canRequest && open && (
          <ReturnForm
            orderId={order.id}
            cashOnDelivery={order.paymentMethod === "cod"}
            policy={policy}
            lines={returnable.map((line) => ({
              ...line,
              available: line.quantity - (used.get(line.lineId) ?? 0),
            }))}
            onCancel={() => setOpen(false)}
            onDone={() => {
              setOpen(false);
              void load();
            }}
          />
        )}

        {policy.policyText && (
          <p className="mt-5 text-[11px] leading-relaxed text-stone">{policy.policyText}</p>
        )}
        {canRequest && (
          <p className="mt-2 text-[11px] leading-relaxed text-stone">{RETURN_SHIPPING_TEXT[policy.returnShipping]}</p>
        )}
      </div>
    </section>
  );
}

function ReturnForm({
  orderId,
  cashOnDelivery,
  policy,
  lines,
  onCancel,
  onDone,
}: {
  orderId: string;
  /** COD orders: ask where to send the refund. */
  cashOnDelivery: boolean;
  policy: ReturnsPolicy;
  lines: (ReturnableOrder["lines"][number] & { available: number })[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const { products, isLoading } = useProducts();
  const [type, setType] = useState<ReturnRequestType>(policy.allowReturns ? "return" : "exchange");
  const [selection, setSelection] = useState<Selection>({});
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [refundMethod, setRefundMethod] = useState<RefundTo["method"]>("upi");
  const [upiId, setUpiId] = useState("");
  const [bank, setBank] = useState({ accountName: "", accountNumber: "", ifsc: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleLine = (line: (typeof lines)[number]) => {
    setSelection((current) => {
      const next = { ...current };
      if (next[line.lineId]) delete next[line.lineId];
      else next[line.lineId] = { quantity: 1, exchangeSize: line.size, exchangeColor: line.color };
      return next;
    });
  };

  const change = (lineId: string, values: Partial<Selection[string]>) =>
    setSelection((current) => ({ ...current, [lineId]: { ...current[lineId], ...values } }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const items = Object.entries(selection).map(([lineId, value]) => ({ lineId, ...value }));
    if (items.length === 0) {
      setError("Select at least one item.");
      return;
    }
    if (!reason) {
      setError("Please choose a reason.");
      return;
    }
    if (type === "exchange") {
      const unchanged = items.find((item) => {
        const line = lines.find((candidate) => candidate.lineId === item.lineId);
        return line && line.size === item.exchangeSize && line.color === item.exchangeColor;
      });
      if (unchanged) {
        setError("Choose the new size or colour you want.");
        return;
      }
      const soldOut = items.find((item) => {
        const line = lines.find((candidate) => candidate.lineId === item.lineId);
        const product = line && products.find((candidate) => candidate.id === line.productId);
        return product && !isVariantAvailable(product, item.exchangeColor, item.exchangeSize);
      });
      if (soldOut) {
        setError("The size or colour you chose is sold out. Please choose another one.");
        return;
      }
    }

    let refundTo: RefundTo | undefined;
    if (type === "return" && cashOnDelivery) {
      const parsed = parseRefundTo(refundMethod === "upi" ? { method: "upi", upiId } : { method: "bank", ...bank });
      if ("error" in parsed) {
        setError(parsed.error);
        return;
      }
      refundTo = parsed.refundTo;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, type, reason, note, refundTo, items }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Couldn't send your request.");
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send your request.");
    } finally {
      setSaving(false);
    }
  };

  const select = "border border-line-strong bg-void px-2.5 py-2 text-xs text-bone focus:border-bone focus:outline-none";

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      {policy.allowReturns && policy.allowExchanges && (
        <div className="inline-flex w-fit border border-line-strong" role="group" aria-label="Request type">
          {(["return", "exchange"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setType(option)}
              aria-pressed={type === option}
              className={`px-5 py-2.5 text-[10px] font-medium uppercase tracking-[0.18em] ${
                type === option ? "bg-bone text-void" : "text-stone hover:text-bone"
              }`}
            >
              {option === "return" ? "Return (refund)" : "Exchange"}
            </button>
          ))}
        </div>
      )}

      <fieldset>
        <legend className="label-technical mb-3">WHICH ITEMS?</legend>
        <ul className="flex flex-col gap-3">
          {lines.map((line) => {
            const chosen = selection[line.lineId];
            const product = products.find((candidate) => candidate.id === line.productId);
            const sizes = product ? getProductSizes(product) : [line.size];
            const colors = product && product.colors.length > 0 ? product.colors.map((c) => c.name) : [line.color];
            const sameAsBought =
              chosen !== undefined && chosen.exchangeSize === line.size && chosen.exchangeColor === line.color;

            return (
              <li key={line.lineId} className="border border-line-strong p-3">
                <label className="flex items-start gap-3 text-sm text-bone">
                  <input
                    type="checkbox"
                    checked={Boolean(chosen)}
                    onChange={() => toggleLine(line)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[color:var(--color-mango)]"
                  />
                  <span>
                    {line.productName}
                    <span className="block text-xs text-stone">
                      {[line.color, line.size].filter(Boolean).join(" / ")} · bought {line.quantity}
                    </span>
                  </span>
                </label>

                {chosen && line.available > 1 && (
                  <label className="mt-3 flex items-center gap-2 pl-7 text-xs text-stone">
                    How many?
                    <select
                      value={chosen.quantity}
                      onChange={(e) => change(line.lineId, { quantity: Number(e.target.value) })}
                      className={select}
                    >
                      {Array.from({ length: line.available }, (_, i) => i + 1).map((qty) => (
                        <option key={qty} value={qty}>{qty}</option>
                      ))}
                    </select>
                  </label>
                )}

                {chosen && type === "exchange" && (
                  <div className="mt-4 border-t border-line pl-7 pt-4">
                    <p className="label-technical mb-3 !text-mango">EXCHANGE IT FOR</p>
                    {sizes.length < 2 && colors.length < 2 ? (
                      <p className="text-xs text-stone">
                        {isLoading ? "Loading options…" : "This item has no other size or colour to exchange it for."}
                      </p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3 text-xs text-stone">
                        {colors.length > 1 && (
                          <label className="flex items-center gap-2">
                            Colour
                            <select
                              value={chosen.exchangeColor}
                              onChange={(e) => change(line.lineId, { exchangeColor: e.target.value })}
                              className={select}
                            >
                              {colors.map((color) => (
                                <option key={color} value={color}>
                                  {color}
                                  {color === line.color ? " (same colour)" : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {sizes.length > 1 && (
                          <label className="flex items-center gap-2">
                            Size
                            <select
                              // The size they already have isn't a choice in the same colour.
                              value={sameAsBought ? "" : chosen.exchangeSize}
                              onChange={(e) => change(line.lineId, { exchangeSize: e.target.value })}
                              className={select}
                            >
                              <option value="" disabled>Choose new size</option>
                              {sizes.map((size) => {
                                const bought = size === line.size && chosen.exchangeColor === line.color;
                                const soldOut = product
                                  ? !isVariantAvailable(product, chosen.exchangeColor, size)
                                  : false;
                                return (
                                  <option
                                    key={size}
                                    value={size}
                                    // Sold-out sizes can't be picked (the one already shown stays selectable)
                                    disabled={bought || (soldOut && size !== chosen.exchangeSize)}
                                  >
                                    {size}
                                    {bought ? " (what you have)" : soldOut ? " (sold out)" : ""}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span className="label-technical">REASON</span>
        <select value={reason} onChange={(e) => setReason(e.target.value)} className={`${select} py-3 text-sm`}>
          <option value="">Choose a reason</option>
          {policy.reasons.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </label>

      {type === "return" &&
        (cashOnDelivery ? (
          <fieldset className="flex flex-col gap-4">
            <legend className="label-technical mb-3">WHERE SHOULD WE SEND YOUR REFUND?</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-bone">
              {(["upi", "bank"] as const).map((method) => (
                <label key={method} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="refund-method"
                    checked={refundMethod === method}
                    onChange={() => setRefundMethod(method)}
                    className="h-4 w-4 accent-[color:var(--color-mango)]"
                  />
                  {method === "upi" ? "UPI" : "Bank account"}
                </label>
              ))}
            </div>
            {refundMethod === "upi" ? (
              <RefundInput label="UPI ID" value={upiId} onChange={setUpiId} placeholder="name@okaxis" />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <RefundInput
                  label="ACCOUNT HOLDER'S NAME"
                  value={bank.accountName}
                  onChange={(accountName) => setBank({ ...bank, accountName })}
                />
                <RefundInput
                  label="ACCOUNT NUMBER"
                  value={bank.accountNumber}
                  onChange={(accountNumber) => setBank({ ...bank, accountNumber })}
                  numeric
                />
                <RefundInput
                  label="IFSC CODE"
                  value={bank.ifsc}
                  onChange={(ifsc) => setBank({ ...bank, ifsc })}
                  placeholder="HDFC0001234"
                />
              </div>
            )}
            <p className="text-[11px] leading-relaxed text-stone">
              We&apos;ll pay your refund here within {REFUND_TIME_TEXT} of receiving the item. We never ask for your
              UPI PIN, card number or OTP.
            </p>
          </fieldset>
        ) : (
          <p className="text-xs leading-relaxed text-stone">
            Your refund goes back to your original payment method within {REFUND_TIME_TEXT} of us receiving the item.
          </p>
        ))}

      <label className="flex flex-col gap-1.5">
        <span className="label-technical">ANYTHING ELSE? (OPTIONAL)</span>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          maxLength={1000}
          className="border border-line-strong bg-transparent px-3.5 py-2.5 text-sm text-bone focus:border-bone focus:outline-none"
        />
      </label>

      {error && <p role="alert" className="text-xs text-mango">{error}</p>}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={saving}
          className="bg-bone px-6 py-3.5 text-xs font-medium tracking-[0.16em] text-void transition-colors hover:bg-mango disabled:opacity-50"
        >
          {saving ? "SENDING…" : "SEND REQUEST"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="border border-line-strong px-6 py-3.5 text-xs tracking-[0.16em] text-bone-dim hover:border-bone hover:text-bone"
        >
          CANCEL
        </button>
      </div>
    </form>
  );
}

function RefundInput({
  label,
  value,
  onChange,
  placeholder,
  numeric = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  numeric?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="label-technical">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        inputMode={numeric ? "numeric" : undefined}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={100}
        className="w-full border border-line-strong bg-transparent px-3.5 py-2.5 text-sm text-bone focus:border-bone focus:outline-none"
      />
    </label>
  );
}
