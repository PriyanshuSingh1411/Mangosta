import { NextResponse } from "next/server";
import { getCurrentUser } from "@/app/lib/auth/session";
import { getOrdersForCustomer } from "@/app/lib/dataStore";
import { getCustomerReferralSummary, getReferralSettings } from "@/app/lib/dataStore";
import { formatRupees } from "@/app/data/referralTypes";
import { getProducts } from "@/app/lib/dataStore";
import { getReviewedProductIds } from "@/app/lib/reviews";
import { getWishlistItems, updateWishlistInventorySnapshot } from "@/app/lib/wishlist";
import { getCustomerTickets } from "@/app/lib/support";
import { getProductSalePrice, LOW_STOCK_THRESHOLD, PUBLIC_STOCK_CAP } from "@/app/data/productTypes";

export const dynamic = "force-dynamic";

export type Notification = {
  id: string;
  type: "wishlist" | "order" | "review" | "support" | "referral";
  title: string;
  body: string;
  href: string;
  createdAt: string;
  priority: "high" | "normal";
};

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ notifications: [] }, { status: 200 });

  const [wishlist, orders, reviewedIds, products, tickets] = await Promise.all([
    getWishlistItems(user.id),
    getOrdersForCustomer({ userId: user.id, email: user.email }, { limit: 12 }),
    getReviewedProductIds(user.id),
    getProducts(),
    getCustomerTickets(user.id),
  ]);

  const notifications: Notification[] = [];
  const productMap = new Map(products.map((product) => [product.id, product]));

  for (const item of wishlist) {
    const product = productMap.get(item.productId);
    if (!product) continue;

    const currentPrice = getProductSalePrice(product);
    const currentStock = Math.max(0, Number(product.inventory) || 0);

    if (item.priceAtSave > 0 && currentPrice < item.priceAtSave) {
      notifications.push({
        id: `price-${item.productId}-${currentPrice}`,
        type: "wishlist",
        title: `${product.name} dropped in price`,
        body: `Now ${new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(currentPrice)} — it was lower on your wishlist snapshot.`,
        href: `/product/${product.slug}`,
        createdAt: item.addedAt,
        priority: "high",
      });
    }

    // Ids carry the stock as shown on the storefront (capped), never the real count.
    const shownStock = Math.min(PUBLIC_STOCK_CAP, currentStock);

    if (item.inventoryAtSave <= 0 && currentStock > 0) {
      notifications.push({
        id: `stock-${item.productId}-${shownStock}`,
        type: "wishlist",
        title: `${product.name} is back in stock`,
        body: "The piece you saved is available again.",
        href: `/product/${product.slug}`,
        createdAt: new Date().toISOString(),
        priority: "high",
      });
    }

    if (currentStock > 0 && currentStock <= LOW_STOCK_THRESHOLD) {
      notifications.push({
        id: `low-${item.productId}-${currentStock}`,
        type: "wishlist",
        title: `${product.name} is almost sold out`,
        body: `Only ${currentStock} ${currentStock === 1 ? "unit" : "units"} left.`,
        href: `/product/${product.slug}`,
        createdAt: new Date().toISOString(),
        priority: "high",
      });
    }

    await updateWishlistInventorySnapshot(user.id, item.productId, currentStock);
  }

  // Already only this customer's 12 most recent orders.
  const customerOrders = orders;
  for (const order of customerOrders) {
    if (order.status === "shipped") {
      notifications.push({
        id: `order-shipped-${order.id}-${order.shipment?.trackingNumber || ""}`,
        type: "order",
        title: `Order ${order.id} has shipped`,
        body: order.shipment?.trackingNumber ? `Tracking: ${order.shipment.trackingNumber}` : "Your order is on the way.",
        href: `/orders/${order.id}`,
        createdAt: order.shipment?.shippedAt || order.createdAt,
        priority: "normal",
      });
    }
    if (order.status === "delivered") {
      notifications.push({
        id: `order-delivered-${order.id}`,
        type: "order",
        title: `Order ${order.id} was delivered`,
        body: "Hope you love your Mangosta pieces.",
        href: `/orders/${order.id}`,
        createdAt: order.deliveredAt || order.createdAt,
        priority: "normal",
      });

      const pendingReview = order.lines.find((line) => !reviewedIds.includes(line.productId));
      if (pendingReview) {
        notifications.push({
          id: `review-${order.id}-${pendingReview.productId}`,
          type: "review",
          title: "You can now review your order",
          body: `Tell us what you think about ${pendingReview.productName}.`,
          href: `/orders/${order.id}`,
          createdAt: order.deliveredAt || order.createdAt,
          priority: "normal",
        });
      }
    }
  }

  for (const ticket of tickets.slice(0, 5)) {
    if (ticket.status !== "resolved") {
      notifications.push({
        id: `support-${ticket.id}-${ticket.updatedAt}`,
        type: "support",
        title: `Support ticket ${ticket.id} is ${ticket.status.replace("_", " ")}`,
        body: ticket.subject,
        href: `/support?ticket=${encodeURIComponent(ticket.id)}`,
        createdAt: ticket.updatedAt,
        priority: "normal",
      });
    }
  }

  // Refer & Earn: rewards earned recently and friends who just used the code.
  try {
    const [referral, referralSettings] = await Promise.all([
      getCustomerReferralSummary(user.id),
      getReferralSettings(),
    ]);
    const now = Date.now();
    const DAY = 86_400_000;

    for (const reward of referral.rewards) {
      if (reward.status !== "active" || now - new Date(reward.createdAt).getTime() > 30 * DAY) continue;
      notifications.push({
        id: `referral-reward-${reward.code}`,
        type: "referral",
        title: `You earned ${formatRupees(reward.amount)} for referring ${reward.friendName}`,
        body: `Use code ${reward.code} on your next order.`,
        href: "/refer",
        createdAt: reward.createdAt,
        priority: "high",
      });
    }

    for (const item of referral.referrals) {
      if (item.status !== "pending" || now - new Date(item.createdAt).getTime() > 14 * DAY) continue;
      notifications.push({
        id: `referral-pending-${item.id}`,
        type: "referral",
        title: `${item.friendName} used your referral code`,
        body: `You'll get ${formatRupees(referralSettings.referrerReward)} once their order is delivered and the return window ends.`,
        href: "/refer",
        createdAt: item.createdAt,
        priority: "normal",
      });
    }
  } catch (error) {
    console.error("GET /api/notifications: referral notifications failed:", error);
  }

  notifications.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return NextResponse.json({ notifications: notifications.slice(0, 30) }, { headers: { "Cache-Control": "no-store" } });
}
