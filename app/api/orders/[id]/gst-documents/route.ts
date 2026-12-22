import { NextResponse } from "next/server";
import { isAuthenticated } from "@/app/lib/adminAuth";
import { getCurrentUser } from "@/app/lib/auth/session";
import { getCustomerOrder } from "@/app/lib/dataStore";
import { getOrderGstSummaries, syncGstDocuments } from "@/app/lib/gst";

export const dynamic = "force-dynamic";

/** GET → the order's GST invoice / credit notes (its customer or an admin). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  try {
    if (!(await isAuthenticated())) {
      const user = await getCurrentUser();
      const order = user?.email ? await getCustomerOrder({ userId: user.id, email: user.email }, id) : null;
      if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    await syncGstDocuments(id);
    return NextResponse.json(
      { documents: await getOrderGstSummaries(id) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/orders/[id]/gst-documents error:", error);
    return NextResponse.json({ error: "Unable to load the invoice." }, { status: 500 });
  }
}
