import { requireSuperAdmin } from "@/lib/admin/guard";
import { proxyTicketingList } from "@/lib/admin/ticketing";

export const runtime = "nodejs";

export async function GET(request: Request) {
	const guard = await requireSuperAdmin();
	if (!guard.authorized) return guard.response;
	return proxyTicketingList(request, "/api/internal/admin/orders?attention=capacity", "orders", "capacity");
}
