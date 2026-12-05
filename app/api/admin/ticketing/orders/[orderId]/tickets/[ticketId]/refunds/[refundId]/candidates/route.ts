import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketingList, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ orderId: string; ticketId: string; refundId: string }> }) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	const { orderId, ticketId, refundId } = await context.params;
	if (![orderId, ticketId, refundId].every((id) => uuidPattern.test(id))) {
		return ticketingResponse({ error: "Invalid refund search" }, 400);
	}
	return proxyTicketingList(request,
		`/api/internal/admin/orders/${orderId}/tickets/${ticketId}/refunds/${refundId}/candidates`, "capacityCandidates");
}
