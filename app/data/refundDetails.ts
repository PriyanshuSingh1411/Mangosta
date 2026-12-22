// Where a cash-on-delivery refund is paid (UPI ID or bank account). Asked
// for when the customer requests a return; shared by the form and server.

export type RefundTo =
  | { method: "upi"; upiId: string }
  | { method: "bank"; accountName: string; accountNumber: string; ifsc: string };

/** Used on the policy pages, order emails and WhatsApp messages. */
export const REFUND_TIME_TEXT = "5–7 working days";

const clean = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

/** The checked, tidied details, or a message for the customer. */
export function parseRefundTo(value: unknown): { refundTo: RefundTo } | { error: string } {
  const source = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;

  if (source.method === "upi") {
    const upiId = clean(source.upiId, 100).replace(/\s+/g, "").toLowerCase();
    // name@bank (an email address has a dot after the @; a UPI ID doesn't)
    if (!/^[a-z0-9._-]{2,}@[a-z][a-z0-9]{1,63}$/.test(upiId)) {
      return { error: "Enter a valid UPI ID, for example name@okaxis." };
    }
    return { refundTo: { method: "upi", upiId } };
  }

  if (source.method === "bank") {
    const accountName = clean(source.accountName, 100).replace(/\s+/g, " ");
    const accountNumber = clean(source.accountNumber, 40).replace(/[\s-]+/g, "");
    const ifsc = clean(source.ifsc, 20).replace(/\s+/g, "").toUpperCase();
    if (accountName.length < 2) return { error: "Enter the account holder's name." };
    if (!/^\d{9,18}$/.test(accountNumber)) return { error: "Enter a valid bank account number (9 to 18 digits)." };
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return { error: "Enter a valid IFSC code, for example HDFC0001234." };
    return { refundTo: { method: "bank", accountName, accountNumber, ifsc } };
  }

  return { error: "Choose how you'd like to get your refund." };
}

/** Mostly hidden: for the customer's order page, and kept after a refund. */
export function maskRefundTo(refundTo: RefundTo): RefundTo {
  if (refundTo.method === "upi") {
    const [name, bank] = refundTo.upiId.split("@");
    return { method: "upi", upiId: `${name.slice(0, 2)}••••@${bank}` };
  }
  return {
    ...refundTo,
    accountNumber: `••••${refundTo.accountNumber.slice(-4)}`,
  };
}
