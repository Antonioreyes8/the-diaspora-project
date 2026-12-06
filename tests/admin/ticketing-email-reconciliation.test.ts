import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));

import { POST } from "@/app/api/admin/ticketing/orders/[orderId]/email-reconciliation/route";

const orderId = "00000000-0000-4000-8000-000000000001";
const attemptId = "00000000-0000-4000-8000-000000000002";
const emailId = "00000000-0000-4000-8000-000000000003";
const actorId = "00000000-0000-4000-8000-000000000004";
const token = "test-only-token-with-at-least-32-characters";
const context = { params: Promise.resolve({ orderId }) };
const fetchMock = vi.fn();

function request(origin: string, body: unknown = { attemptId, emailId, actorId: "forged" }) {
	return new Request("https://main.example/api/admin/reconcile", {
		method: "POST",
		headers: { origin, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
}

describe("admin email reconciliation proxy", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		vi.stubEnv("TICKETING_ADMIN_API_TOKEN", token);
		vi.stubGlobal("fetch", fetchMock);
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true, user: { id: actorId } });
		fetchMock.mockResolvedValue(Response.json({ result: "updated" }));
	});
	afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

	it("requires an admin and rejects cross-origin requests", async () => {
		mocks.requireSuperAdmin.mockResolvedValueOnce({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await POST(request("https://main.example"), context)).status).toBe(403);
		expect((await POST(request("https://attacker.example"), context)).status).toBe(403);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("uses the authenticated actor instead of a client-supplied actor", async () => {
		const result = await POST(request("https://main.example"), context);
		expect(await result.json()).toEqual({ result: "updated" });
		const [url, options] = fetchMock.mock.calls[0];
		expect(url.toString()).toBe(`https://ticketing.example/ticketing/api/internal/admin/orders/${orderId}/email-reconciliation`);
		expect(options.headers.Authorization).toBe(`Bearer ${token}`);
		expect(JSON.parse(options.body)).toEqual({ attemptId, emailId, actorId });
	});

	it("reports an unverified candidate without claiming acceptance", async () => {
		fetchMock.mockResolvedValue(Response.json({ error: "mismatch" }, { status: 422 }));
		const result = await POST(request("https://main.example"), context);
		expect(result.status).toBe(422);
		expect(await result.json()).toEqual({ error: "This email does not verify the attempt." });
	});
});
