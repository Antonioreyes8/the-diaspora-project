import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ guard: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/admin/guard", () => ({ requireSuperAdmin: mocks.guard }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({ from: mocks.from }) }));

import { POST } from "@/app/api/admin/ticketing/event-dates/route";
import { matchesPeriod } from "@/app/dashboard/admin/tickets/TicketOrders";

const request = (body: unknown) => new Request("https://example.test", {
	method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

describe("admin ticketing event dates", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.guard.mockResolvedValue({ authorized: true });
	});

	it("requires an admin before looking up event dates", async () => {
		mocks.guard.mockResolvedValue({ authorized: false, response: new Response(null, { status: 403 }) });
		expect((await POST(request([1]))).status).toBe(403);
		expect(mocks.from).not.toHaveBeenCalled();
	});

	it("looks up requested events and surfaces database failures", async () => {
		const inQuery = vi.fn().mockResolvedValueOnce({ data: [{ id: 1, title: "Event", event_date: null }], error: null })
			.mockResolvedValueOnce({ data: null, error: new Error("unavailable") });
		mocks.from.mockReturnValue({ select: () => ({ in: inQuery }) });
		expect(await (await POST(request([1, 1]))).json()).toEqual({ events: [{ id: 1, title: "Event", event_date: null }] });
		expect(inQuery).toHaveBeenCalledWith("id", [1]);
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		expect((await POST(request([1]))).status).toBe(503);
		log.mockRestore();
	});

	it("rejects malformed IDs without querying", async () => {
		expect((await POST(request([0, "1"]))).status).toBe(400);
		expect(mocks.from).not.toHaveBeenCalled();
	});
});

describe("order event periods", () => {
	const now = Date.parse("2026-01-01T00:00:00Z");
	const events = [
		{ id: 1, title: "Past", event_date: "2025-01-01T00:00:00Z" },
		{ id: 2, title: "Upcoming", event_date: "2027-01-01T00:00:00Z" },
	];
	it("shows mixed-event orders in both periods", () => {
		expect(matchesPeriod([1, 2], events, "upcoming", now)).toBe(true);
		expect(matchesPeriod([1, 2], events, "past", now)).toBe(true);
		expect(matchesPeriod([1], events, "upcoming", now)).toBe(false);
		expect(matchesPeriod([2], events, "past", now)).toBe(false);
	});
	it("keeps orders with missing dates visible for review", () => {
		expect(matchesPeriod([3], events, "upcoming", now)).toBe(true);
		expect(matchesPeriod([3], events, "past", now)).toBe(true);
	});
});
