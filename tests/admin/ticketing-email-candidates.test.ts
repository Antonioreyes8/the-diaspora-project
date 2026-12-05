import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn(), proxyTicketingList: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
vi.mock("@/lib/admin/ticketing", () => ({
	proxyTicketingList: mocks.proxyTicketingList,
	ticketingResponse: (data: unknown, status = 200) => Response.json(data, { status }),
	uuidPattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
}));

import { GET } from "@/app/api/admin/ticketing/orders/[orderId]/email-candidates/route";

const orderId = "00000000-0000-4000-8000-000000000001";
const request = new Request("https://main.example/api/admin/ticketing/orders/test/email-candidates");
describe("email candidate admin proxy", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true });
		mocks.proxyTicketingList.mockResolvedValue(Response.json({ candidates: [], attemptId: null, nextCursor: null }));
	});

	it("requires an admin before querying the ticketing service", async () => {
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await GET(request, { params: Promise.resolve({ orderId }) })).status).toBe(403);
		expect(mocks.proxyTicketingList).not.toHaveBeenCalled();
	});

	it("proxies a valid order and rejects invalid IDs", async () => {
		await GET(request, { params: Promise.resolve({ orderId }) });
		expect(mocks.proxyTicketingList).toHaveBeenCalledWith(
			request, `/api/internal/admin/orders/${orderId}/email-candidates`, "candidates",
		);
		expect((await GET(request, { params: Promise.resolve({ orderId: "invalid" }) })).status).toBe(400);
	});
});
