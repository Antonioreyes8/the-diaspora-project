import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketingList, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ orderId: string }> }) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	const { orderId } = await context.params;
	if (!uuidPattern.test(orderId)) return ticketingResponse({ error: "Invalid order ID" }, 400);
	return proxyTicketingList(request, `/api/internal/admin/orders/${orderId}/capacity-refund-candidates`, "capacityCandidates");
}
