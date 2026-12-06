import { requireSuperAdmin } from "@/lib/admin/guard";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { ticketingResponse } from "@/lib/admin/ticketing";

export async function POST(request: Request) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return ticketingResponse({ error: "Invalid event request" }, 400);
	}
	if (!Array.isArray(body) || body.length > 500 || !body.every(
		(id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0,
	)) return ticketingResponse({ error: "Invalid event request" }, 400);
	const ids = [...new Set(body)];
	if (!ids.length) return ticketingResponse({ events: [] });
	const { data, error } = await getSupabaseAdmin()
		.from("projects").select("id, title, event_date").in("id", ids);
	if (error || !Array.isArray(data)) {
		console.error("Could not load ticketing event dates", error);
		return ticketingResponse({ error: "Could not load event dates" }, 503);
	}
	return ticketingResponse({ events: data });
}
