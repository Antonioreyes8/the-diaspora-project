import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.requireSuperAdmin }));

import { GET } from "@/app/api/admin/ticketing/orders/route";
import { GET as GETCapacityQueue } from "@/app/api/admin/ticketing/capacity-refunds/route";
import { GET as GETEmailQueue } from "@/app/api/admin/ticketing/email-attention/route";
import { GET as GETHistoricalOrders } from "@/app/api/admin/ticketing/historical-orders/route";
import { proxyTicketingList } from "@/lib/admin/ticketing";
import { GET as GETRefundCandidates } from "@/app/api/admin/ticketing/orders/[orderId]/capacity-refund-candidates/route";

const token = "test-only-token-with-at-least-32-characters";
const fetchMock = vi.fn();

describe("admin ticketing orders proxy", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		vi.stubEnv("TICKETING_ADMIN_API_TOKEN", token);
		vi.stubGlobal("fetch", fetchMock);
		mocks.requireSuperAdmin.mockResolvedValue({ authorized: true });
		fetchMock.mockResolvedValue(Response.json({ orders: [{ id: "order" }], nextCursor: null }));
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("does not contact ticketing for an unauthorized user", async () => {
		mocks.requireSuperAdmin.mockResolvedValue({
			authorized: false,
			response: Response.json({ error: "Forbidden" }, { status: 403 }),
		});
		const result = await GET(new Request("https://main.example/api/admin/ticketing/orders"));
		expect(result.status).toBe(403);
		expect(fetchMock).not.toHaveBeenCalled();
		expect((await GETCapacityQueue(new Request("https://main.example/api/admin/ticketing/capacity-refunds"))).status).toBe(403);
		expect((await GETEmailQueue(new Request("https://main.example/api/admin/ticketing/email-attention"))).status).toBe(403);
		expect((await GETHistoricalOrders(new Request("https://main.example/api/admin/ticketing/historical-orders"))).status).toBe(403);
	});

	it("requires the email attention filter to be confirmed", async () => {
		const request = new Request("https://main.example/api/admin/ticketing/email-attention");
		fetchMock.mockResolvedValueOnce(Response.json({ orders: [], nextCursor: null, filter: "email" }));
		expect((await GETEmailQueue(request)).status).toBe(200);
		expect(fetchMock).toHaveBeenCalledWith(
			new URL("https://ticketing.example/api/internal/admin/orders?attention=email"),
			expect.objectContaining({ cache: "no-store" }),
		);
		fetchMock.mockResolvedValueOnce(Response.json({ orders: [], nextCursor: null }));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		expect((await GETEmailQueue(request)).status).toBe(503);
		log.mockRestore();
	});

	it("uses the historical archive endpoint for admins", async () => {
		expect((await GETHistoricalOrders(new Request("https://main.example/api/admin/ticketing/historical-orders"))).status).toBe(200);
		expect(fetchMock).toHaveBeenCalledWith(
			new URL("https://ticketing.example/api/internal/admin/historical-orders"),
			expect.objectContaining({ cache: "no-store" }),
		);
	});

	it("requires the capacity filter to be confirmed by the upstream service", async () => {
		const request = new Request("https://main.example/api/admin/ticketing/capacity-refunds?cursor=abc");
		fetchMock.mockResolvedValueOnce(Response.json({ orders: [], nextCursor: null, filter: "capacity" }));
		const result = await GETCapacityQueue(request);
		expect(result.status).toBe(200);
		expect(fetchMock).toHaveBeenCalledWith(
			new URL("https://ticketing.example/api/internal/admin/orders?attention=capacity&cursor=abc"),
			expect.objectContaining({ cache: "no-store" }),
		);
		fetchMock.mockResolvedValueOnce(Response.json({ orders: [], nextCursor: null }));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		expect((await GETCapacityQueue(request)).status).toBe(503);
		log.mockRestore();
	});

	it("passes the server-only token and cursor without returning the token", async () => {
		const result = await GET(new Request("https://main.example/api/admin/ticketing/orders?cursor=abc"));
		expect(fetchMock).toHaveBeenCalledWith(
			new URL("https://ticketing.example/api/internal/admin/orders?cursor=abc"),
			expect.objectContaining({
				headers: { Authorization: `Bearer ${token}` },
				cache: "no-store",
				redirect: "error",
			}),
		);
		expect(result.headers.get("cache-control")).toBe("no-store");
		expect(await result.json()).toEqual({ orders: [{ id: "order" }], nextCursor: null });
	});

	it("rejects insecure non-local service URLs", async () => {
		vi.stubEnv("TICKETING_SERVICE_URL", "http://ticketing.example");
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const result = await GET(new Request("https://main.example/api/admin/ticketing/orders"));
		expect(result.status).toBe(503);
		expect(fetchMock).not.toHaveBeenCalled();
		log.mockRestore();
	});

	it("rejects malformed cursors before contacting the ticketing service", async () => {
		const result = await GET(new Request("https://main.example/api/admin/ticketing/orders?cursor=bad!"));
		expect(result.status).toBe(400);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("reports upstream failures without exposing their response", async () => {
		fetchMock.mockResolvedValue(Response.json({ secret: "not for the browser" }, { status: 500 }));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		const result = await GET(new Request("https://main.example/api/admin/ticketing/orders"));
		expect(result.status).toBe(503);
		expect(await result.json()).toEqual({ error: "Could not load ticketing records" });
		log.mockRestore();
	});

	it("validates candidate IDs and does not expose unrelated upstream data", async () => {
		const attemptId = "00000000-0000-4000-8000-000000000001";
		const candidate = "00000000-0000-4000-8000-000000000002";
		const request = new Request("https://main.example/api/admin/ticketing/candidates");
		fetchMock.mockResolvedValueOnce(Response.json({
			attemptId, candidates: [candidate], nextCursor: null, unrelated: "private",
		}));
		const result = await proxyTicketingList(request, "/api/internal/admin/example", "candidates");
		expect(await result.json()).toEqual({ attemptId, candidates: [candidate], nextCursor: null });
		fetchMock.mockResolvedValueOnce(Response.json({ attemptId: null, candidates: [candidate], nextCursor: null }));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		expect((await proxyTicketingList(request, "/api/internal/admin/example", "candidates")).status).toBe(503);
		log.mockRestore();
	});

	it("guards and validates the Stripe refund candidate search and its pagination", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const refundId = "00000000-0000-4000-8000-000000000002";
		const context = { params: Promise.resolve({ orderId }) };
		const request = new Request("https://main.example/api/candidates?cursor=re_previous");
		mocks.requireSuperAdmin.mockResolvedValueOnce({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await GETRefundCandidates(request, context)).status).toBe(403);
		expect(fetchMock).not.toHaveBeenCalled();
		expect((await GETRefundCandidates(request, { params: Promise.resolve({ orderId: "invalid" }) })).status).toBe(400);
		expect((await GETRefundCandidates(new Request("https://main.example/?cursor=bad"), context)).status).toBe(400);
		expect(fetchMock).not.toHaveBeenCalled();
		fetchMock.mockResolvedValueOnce(Response.json({ refundId, candidates: ["re_one"], nextCursor: "re_next", secret: "hidden" }));
		const result = await GETRefundCandidates(request, context);
		expect(fetchMock).toHaveBeenCalledWith(
			new URL(`https://ticketing.example/api/internal/admin/orders/${orderId}/capacity-refund-candidates?cursor=re_previous`),
			expect.objectContaining({ cache: "no-store" }),
		);
		expect(await result.json()).toEqual({ refundId, candidates: ["re_one"], nextCursor: "re_next" });
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		fetchMock.mockResolvedValueOnce(Response.json({ refundId: null, candidates: ["re_one"], nextCursor: null }));
		expect((await GETRefundCandidates(request, context)).status).toBe(503);
		fetchMock.mockResolvedValueOnce(Response.json({ refundId, candidates: ["not-a-refund"], nextCursor: null }));
		expect((await GETRefundCandidates(request, context)).status).toBe(503);
		log.mockRestore();
	});
});
