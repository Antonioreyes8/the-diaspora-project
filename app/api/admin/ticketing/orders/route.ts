import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketingList, ticketingResponse } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function GET(request: Request) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	const filter = new URL(request.url).searchParams.get("attention");
	if (filter !== null && filter !== "capacity" && filter !== "email") {
		return ticketingResponse({ error: "Invalid filter" }, 400);
	}
	const path = filter ? `/api/internal/admin/orders?attention=${filter}` : "/api/internal/admin/orders";
	return proxyTicketingList(request, path, "orders", filter ?? undefined);
}
