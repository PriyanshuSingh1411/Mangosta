import type { Order } from "@/app/lib/dataStore";
import { formatPrice } from "@/app/data/productTypes";
import { REFUND_TIME_TEXT } from "@/app/data/refundDetails";

// Admin → Orders → "Send WhatsApp update": opens the customer's WhatsApp chat
// with a message for the order's current status already typed. Nothing is
// sent until the admin presses send in WhatsApp.

/** "+91 98765 43210", "09876543210" → "919876543210"; "" when not an Indian mobile. */
function whatsAppNumber(mobile: string): string {
  const digits = String(mobile || "").replace(/\D/g, "").replace(/^0+/, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : "";
}

/** The message for the order's current status. */
export function orderWhatsAppMessage(order: Order, siteUrl: string): string {
  const orderUrl = `${siteUrl}/orders/${encodeURIComponent(order.id)}`;
  const name = order.customer.firstName.trim();
  const lines = [`Hi${name ? ` ${name}` : ""},`, ""];

  const payOnDelivery = order.paymentMethod === "cod" && order.paymentStatus !== "paid";
  const payLine = `Please keep ${formatPrice(order.total)} ready to pay on delivery.`;

  if (order.status === "pending") {
    lines.push(`We've received your MANGOSTA order ${order.id} and we're getting it ready.`);
    lines.push(`Total: ${formatPrice(order.total)}${payOnDelivery ? " (cash on delivery)" : ""}`);
    lines.push("", `View your order: ${orderUrl}`);
  } else if (order.status === "shipped") {
    const { courier = "", trackingNumber = "", trackingUrl = "" } = order.shipment ?? {};
    lines.push(`Your MANGOSTA order ${order.id} has been shipped${courier ? ` by ${courier}` : ""}.`);
    if (trackingNumber) lines.push(`Tracking number: ${trackingNumber}`);
    if (payOnDelivery) lines.push(payLine);
    lines.push("", `Track it here: ${trackingUrl || orderUrl}`);
  } else if (order.status === "delivered") {
    lines.push(`Your MANGOSTA order ${order.id} has been delivered. We hope you love it!`);
    lines.push("", `Leave a review: ${orderUrl}#review`);
  } else {
    lines.push(
      order.returnedToSender
        ? `Your MANGOSTA order ${order.id} couldn't be delivered and came back to us, so it has been cancelled.`
        : `Your MANGOSTA order ${order.id} has been cancelled.`
    );
    if (order.paymentStatus === "paid") {
      lines.push(`Your payment will be refunded to your original payment method within ${REFUND_TIME_TEXT}.`);
    }
    lines.push("", `Shop again: ${siteUrl}/shop`);
  }

  lines.push("", "Team MANGOSTA");
  return lines.join("\n");
}

/** Link that opens the chat, or "" when the order has no valid mobile number. */
export function orderWhatsAppLink(order: Order, siteUrl: string): string {
  const number = whatsAppNumber(order.customer.mobile);
  if (!number) return "";
  return `https://wa.me/${number}?text=${encodeURIComponent(orderWhatsAppMessage(order, siteUrl))}`;
}
