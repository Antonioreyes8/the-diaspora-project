import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketRefund, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function POST(request: Request, context: { params: Promise<{ orderId: string; ticketId: string }> }) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	const origin = request.headers.get("origin");
	if (!origin || origin !== new URL(request.url).origin
		|| request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
		return ticketingResponse({ error: "Invalid request origin or content type" }, 403);
	}
	const { orderId, ticketId } = await context.params;
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return ticketingResponse({ error: "Invalid refund request" }, 400);
	}
	if (!uuidPattern.test(orderId) || !uuidPattern.test(ticketId) || !uuidPattern.test(guard.user.id)
		|| typeof body !== "object" || body === null || !("refundId" in body)
		|| typeof body.refundId !== "string" || !uuidPattern.test(body.refundId)
		|| !("amount" in body) || typeof body.amount !== "number" || !Number.isSafeInteger(body.amount) || body.amount <= 0) {
		return ticketingResponse({ error: "Invalid refund request" }, 400);
	}
	return proxyTicketRefund(orderId, ticketId, { refundId: body.refundId, amount: body.amount, actorId: guard.user.id });
}
