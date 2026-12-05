import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
	createSupabaseServerClient: mocks.createSupabaseServerClient,
}));

import { GET } from "@/app/api/events/[id]/route";

function requestEvent(id: string) {
	return GET(new Request(`http://localhost/api/events/${id}`), {
		params: Promise.resolve({ id }),
	});
}

describe("public event lookup", () => {
	const query = {
		select: vi.fn(),
		eq: vi.fn(),
		not: vi.fn(),
		maybeSingle: vi.fn(),
	};

	beforeEach(() => {
		vi.resetAllMocks();
		query.select.mockReturnValue(query);
		query.eq.mockReturnValue(query);
		query.not.mockReturnValue(query);
		mocks.createSupabaseServerClient.mockResolvedValue({
			from: vi.fn().mockReturnValue(query),
		});
	});

	it("returns a visible event even after its date", async () => {
		const event = { id: 3, title: "Test event", event_date: "2020-01-01" };
		query.maybeSingle.mockResolvedValue({ data: event, error: null });

		const response = await requestEvent("3");

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ event });
		expect(response.headers.get("Cache-Control")).toBe("no-store");
		expect(query.eq).toHaveBeenCalledWith("id", 3);
		expect(query.eq).toHaveBeenCalledWith("visibility_status", "visible");
		expect(query.not).toHaveBeenCalledWith("event_date", "is", null);
	});

	it("rejects invalid IDs without querying the database", async () => {
		const response = await requestEvent("not-a-number");

		expect(response.status).toBe(400);
		expect(mocks.createSupabaseServerClient).not.toHaveBeenCalled();
	});

	it("returns 404 for an event that is not publicly available", async () => {
		query.maybeSingle.mockResolvedValue({ data: null, error: null });

		const response = await requestEvent("3");

		expect(response.status).toBe(404);
	});

	it("surfaces database errors instead of treating them as missing events", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		query.maybeSingle.mockResolvedValue({
			data: null,
			error: new Error("Database unavailable"),
		});

		const response = await requestEvent("3");

		expect(response.status).toBe(500);
		vi.restoreAllMocks();
	});
});
