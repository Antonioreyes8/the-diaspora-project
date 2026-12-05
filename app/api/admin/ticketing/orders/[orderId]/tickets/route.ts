import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketingList, ticketingResponse, uuidPattern } from "@/lib/admin/ticketing";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ orderId: string }> }) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;

	const { orderId } = await context.params;
	if (!uuidPattern.test(orderId)) return ticketingResponse({ error: "Invalid order ID" }, 400);
	const result = await proxyTicketingList(request, `/api/internal/admin/orders/${orderId}/tickets`, "tickets");
	if (!result.ok) return result;

	const body: unknown = await result.json();
	if (
		typeof body !== "object" || body === null || !("tickets" in body) ||
		!Array.isArray(body.tickets) || !("nextCursor" in body) ||
		(body.nextCursor !== null && typeof body.nextCursor !== "string") ||
		!body.tickets.every((ticket: unknown) =>
			typeof ticket === "object" && ticket !== null && "project_id" in ticket &&
			typeof ticket.project_id === "number" && Number.isSafeInteger(ticket.project_id))
	) {
		console.error("Ticketing admin service returned invalid ticket data");
		return ticketingResponse({ error: "Could not load ticketing records" }, 503);
	}

	const eventIds: number[] = [...new Set(body.tickets.map((ticket) => ticket.project_id))];
	if (eventIds.length === 0) return ticketingResponse({ tickets: [], nextCursor: body.nextCursor });

	const { data: events, error } = await getSupabaseAdmin()
		.from("projects")
		.select("id, title")
		.in("id", eventIds);
	if (error || !events) {
		console.error("Could not load ticket event names", error);
		return ticketingResponse({ error: "Could not load ticket event names" }, 503);
	}
	const eventTitles = new Map(events.map((event) => [event.id, event.title]));
	return ticketingResponse({
		tickets: body.tickets.map((ticket) => ({
			...ticket,
			event_title: eventTitles.get(ticket.project_id) ?? null,
		})),
		nextCursor: body.nextCursor,
	});
}
