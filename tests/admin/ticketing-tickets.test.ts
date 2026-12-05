import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	requireSuperAdmin: vi.fn(),
	proxyTicketingList: vi.fn(),
	getSupabaseAdmin: vi.fn(),
}));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
vi.mock("@/lib/admin/ticketing", () => ({
	proxyTicketingList: mocks.proxyTicketingList,
	ticketingResponse: (data: unknown, status = 200) => Response.json(data, { status }),
	uuidPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.getSupabaseAdmin }));

import { GET } from "@/app/api/admin/ticketing/orders/[orderId]/tickets/route";

const orderId = "00000000-0000-0000-0000-000000000001";
const request = new Request("https://main.example/api/admin/ticketing/orders/test/tickets");

describe("admin order tickets proxy", () => {
	const inFilter = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true });
		mocks.proxyTicketingList.mockResolvedValue(Response.json({
			tickets: [{ id: "ticket-1", project_id: 3 }, { id: "ticket-2", project_id: 4 }],
			nextCursor: null,
		}));
		inFilter.mockResolvedValue({ data: [{ id: 3, title: "Current event title" }], error: null });
		mocks.getSupabaseAdmin.mockReturnValue({
			from: () => ({ select: () => ({ in: inFilter }) }),
		});
	});

	it("requires an admin before querying either service", async () => {
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await GET(request, { params: Promise.resolve({ orderId }) })).status).toBe(403);
		expect(mocks.proxyTicketingList).not.toHaveBeenCalled();
		expect(mocks.getSupabaseAdmin).not.toHaveBeenCalled();
	});

	it("adds current event titles and clearly marks missing events", async () => {
		const result = await GET(request, { params: Promise.resolve({ orderId }) });
		expect(inFilter).toHaveBeenCalledWith("id", [3, 4]);
		expect(await result.json()).toEqual({
			tickets: [
				{ id: "ticket-1", project_id: 3, event_title: "Current event title" },
				{ id: "ticket-2", project_id: 4, event_title: null },
			],
			nextCursor: null,
		});
	});

	it("surfaces event lookup errors instead of hiding them", async () => {
		inFilter.mockResolvedValue({ data: null, error: { message: "unavailable" } });
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const result = await GET(request, { params: Promise.resolve({ orderId }) });
		expect(result.status).toBe(503);
		expect(await result.json()).toEqual({ error: "Could not load ticket event names" });
		log.mockRestore();
	});
});
