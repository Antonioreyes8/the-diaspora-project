import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
import { POST } from "@/app/api/admin/ticketing/orders/[orderId]/tickets/[ticketId]/refund/route";
import { GET as GETCandidates } from "@/app/api/admin/ticketing/orders/[orderId]/tickets/[ticketId]/refunds/[refundId]/candidates/route";
import { POST as POSTReconcile } from "@/app/api/admin/ticketing/orders/[orderId]/tickets/[ticketId]/refunds/[refundId]/reconciliation/route";

const orderId = "00000000-0000-4000-8000-000000000001";
const ticketId = "00000000-0000-4000-8000-000000000002";
const refundId = "00000000-0000-4000-8000-000000000003";
const actorId = "00000000-0000-4000-8000-000000000004";
const token = "test-only-token-with-at-least-32-characters";
const context = { params: Promise.resolve({ orderId, ticketId }) };
const fetchMock = vi.fn();

function request(origin: string, body: unknown = { refundId, amount: 1250, actorId: "forged" }) {
	return new Request("https://main.example/api/admin/refund", {
		method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
	});
}

describe("admin ticket refund proxy", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		vi.stubEnv("TICKETING_ADMIN_API_TOKEN", token);
		vi.stubGlobal("fetch", fetchMock);
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true, user: { id: actorId } });
		fetchMock.mockResolvedValue(Response.json({ result: "updated" }));
	});
	afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

	it("requires an admin, same origin and valid amount", async () => {
		mocks.requireSuperAdmin.mockResolvedValueOnce({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await POST(request("https://main.example"), context)).status).toBe(403);
		expect((await POST(request("https://attacker.example"), context)).status).toBe(403);
		expect((await POST(request("https://main.example", { refundId, amount: 0 }), context)).status).toBe(400);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("passes the authenticated actor and ticket-scoped request", async () => {
		expect(await (await POST(request("https://main.example"), context)).json()).toEqual({ result: "updated" });
		const [url, options] = fetchMock.mock.calls[0];
		expect(url.toString()).toBe(`https://ticketing.example/api/internal/admin/orders/${orderId}/tickets/${ticketId}/refund`);
		expect(JSON.parse(options.body)).toEqual({ refundId, actorId, amount: 1250 });
	});

	it("protects candidate search and uses the authenticated actor for reconciliation", async () => {
		const recoveryContext = { params: Promise.resolve({ orderId, ticketId, refundId }) };
		mocks.requireSuperAdmin.mockResolvedValueOnce({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await GETCandidates(new Request("https://main.example/search"), recoveryContext)).status).toBe(403);
		fetchMock.mockResolvedValueOnce(Response.json({ refundId, candidates: ["re_one"], nextCursor: null }));
		expect((await GETCandidates(new Request("https://main.example/search"), recoveryContext)).status).toBe(200);
		expect((await POSTReconcile(request("https://attacker.example", { stripeRefundId: "re_one" }), recoveryContext)).status).toBe(403);
		const result = await POSTReconcile(request("https://main.example", { stripeRefundId: "re_one", actorId: "forged" }), recoveryContext);
		expect(result.status).toBe(200);
		const [, options] = fetchMock.mock.calls[1];
		expect(JSON.parse(options.body)).toEqual({ stripeRefundId: "re_one", actorId });
	});
});
