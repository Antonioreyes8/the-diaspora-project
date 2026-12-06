import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
import { POST } from "@/app/api/admin/ticketing/orders/[orderId]/capacity-refund-reconciliation/route";

const orderId = "00000000-0000-4000-8000-000000000001";
const refundId = "00000000-0000-4000-8000-000000000002";
const actorId = "00000000-0000-4000-8000-000000000003";
const token = "test-only-token-with-at-least-32-characters";
const context = { params: Promise.resolve({ orderId }) };
const fetchMock = vi.fn();

function request(origin: string, body: unknown = { refundId, stripeRefundId: "re_one", actorId: "forged" }) {
	return new Request("https://main.example/api/admin/reconcile", {
		method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
	});
}

describe("admin capacity refund reconciliation proxy", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		vi.stubEnv("TICKETING_ADMIN_API_TOKEN", token);
		vi.stubGlobal("fetch", fetchMock);
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true, user: { id: actorId } });
		fetchMock.mockResolvedValue(Response.json({ result: "updated" }));
	});
	afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

	it("requires an admin, same origin and valid identifiers", async () => {
		mocks.requireSuperAdmin.mockResolvedValueOnce({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await POST(request("https://main.example"), context)).status).toBe(403);
		expect((await POST(request("https://attacker.example"), context)).status).toBe(403);
		expect((await POST(request("https://main.example", { refundId, stripeRefundId: "bad" }), context)).status).toBe(400);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("uses the authenticated actor, not a client-supplied actor", async () => {
		const result = await POST(request("https://main.example"), context);
		expect(await result.json()).toEqual({ result: "updated" });
		const [url, options] = fetchMock.mock.calls[0];
		expect(url.toString()).toBe(`https://ticketing.example/ticketing/api/internal/admin/orders/${orderId}/capacity-refund-reconciliation`);
		expect(options.headers.Authorization).toBe(`Bearer ${token}`);
		expect(JSON.parse(options.body)).toEqual({ refundId, stripeRefundId: "re_one", actorId });
	});

	it("does not claim success for an ambiguous upstream response", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		fetchMock.mockResolvedValue(Response.json({ result: "unexpected" }));
		expect((await POST(request("https://main.example"), context)).status).toBe(503);
	});
});
