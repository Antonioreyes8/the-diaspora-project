import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));
import { POST } from "@/app/api/admin/ticketing/orders/[orderId]/sold-out-notification-retry/route";

const orderId = "00000000-0000-4000-8000-000000000001";
const attemptId = "00000000-0000-4000-8000-000000000002";
const actorId = "00000000-0000-4000-8000-000000000003";
const token = "test-only-token-with-at-least-32-characters";
const context = { params: Promise.resolve({ orderId }) };
const fetchMock = vi.fn();

function request(origin: string) {
	return new Request("https://main.example/api/retry", {
		method: "POST", headers: { origin, "content-type": "application/json" },
		body: JSON.stringify({ attemptId, actorId: "forged" }),
	});
}

describe("sold-out notification retry proxy", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		vi.stubEnv("TICKETING_ADMIN_API_TOKEN", token);
		vi.stubGlobal("fetch", fetchMock);
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true, user: { id: actorId } });
		fetchMock.mockResolvedValue(Response.json({ result: "accepted" }));
	});
	afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

	it("requires an admin and rejects cross-origin requests", async () => {
		mocks.requireSuperAdmin.mockResolvedValueOnce({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await POST(request("https://main.example"), context)).status).toBe(403);
		expect((await POST(request("https://attacker.example"), context)).status).toBe(403);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("forwards the authenticated actor, not the supplied actor", async () => {
		expect(await (await POST(request("https://main.example"), context)).json()).toEqual({ result: "accepted" });
		const [url, options] = fetchMock.mock.calls[0];
		expect(url.toString()).toBe(`https://ticketing.example/api/internal/admin/orders/${orderId}/sold-out-notification-retry`);
		expect(JSON.parse(options.body)).toEqual({ attemptId, actorId });
	});
});
