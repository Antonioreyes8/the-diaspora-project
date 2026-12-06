import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyCapacityRefundReconciliation, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ orderId: string }> }) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	const origin = request.headers.get("origin");
	if (!origin || origin !== new URL(request.url).origin
		|| request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
		return ticketingResponse({ error: "Invalid request origin or content type" }, 403);
	}
	const { orderId } = await context.params;
	if (!uuidPattern.test(orderId) || !uuidPattern.test(guard.user.id)) {
		return ticketingResponse({ error: "Invalid reconciliation request" }, 400);
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return ticketingResponse({ error: "Invalid reconciliation request" }, 400);
	}
	if (typeof body !== "object" || body === null
		|| ("refundId" in body && (typeof body.refundId !== "string" || !uuidPattern.test(body.refundId)))
		|| !("stripeRefundId" in body) || typeof body.stripeRefundId !== "string" || !/^re_[A-Za-z0-9_]+$/.test(body.stripeRefundId)) {
		return ticketingResponse({ error: "Invalid reconciliation request" }, 400);
	}
	return proxyCapacityRefundReconciliation(orderId, {
		...("refundId" in body && typeof body.refundId === "string" ? { refundId: body.refundId } : {}),
		stripeRefundId: body.stripeRefundId, actorId: guard.user.id,
	});
}
