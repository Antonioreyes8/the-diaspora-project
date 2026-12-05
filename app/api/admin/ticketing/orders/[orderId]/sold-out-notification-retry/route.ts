import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxySoldOutNotificationRetry, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";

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
		return ticketingResponse({ error: "Invalid notification retry request" }, 400);
	}
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return ticketingResponse({ error: "Invalid notification retry request" }, 400);
	}
	if (typeof body !== "object" || body === null || !("attemptId" in body)
		|| typeof body.attemptId !== "string" || !uuidPattern.test(body.attemptId)) {
		return ticketingResponse({ error: "Invalid notification retry request" }, 400);
	}
	return proxySoldOutNotificationRetry(orderId, { attemptId: body.attemptId, actorId: guard.user.id });
}
