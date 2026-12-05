import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketRefundReconciliation, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ orderId: string; ticketId: string; refundId: string }> }) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	const origin = request.headers.get("origin");
	if (!origin || origin !== new URL(request.url).origin
		|| request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
		return ticketingResponse({ error: "Invalid request origin or content type" }, 403);
	}
	const { orderId, ticketId, refundId } = await context.params;
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return ticketingResponse({ error: "Invalid refund reconciliation" }, 400);
	}
	if (![orderId, ticketId, refundId, guard.user.id].every((id) => uuidPattern.test(id))
		|| typeof body !== "object" || body === null || !("stripeRefundId" in body)
		|| typeof body.stripeRefundId !== "string" || !/^re_[A-Za-z0-9_]+$/.test(body.stripeRefundId)) {
		return ticketingResponse({ error: "Invalid refund reconciliation" }, 400);
	}
	return proxyTicketRefundReconciliation(orderId, ticketId, refundId, {
		stripeRefundId: body.stripeRefundId, actorId: guard.user.id,
	});
}
