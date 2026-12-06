import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
	constructEvent: vi.fn(),
}));

vi.mock("@/lib/stripe", () => ({
	getStripe: () => ({
		webhooks: { constructEvent: mocks.constructEvent },
	}),
}));
import { POST } from "@/app/api/tickets/webhook/route";

const event = {
	id: "evt_test_123",
	type: "checkout.session.completed",
	data: { object: { id: "cs_test_123", mode: "payment" } },
};

function webhookRequest() {
	return new Request("http://localhost/api/tickets/webhook", {
		method: "POST",
		headers: { "stripe-signature": "test-signature" },
		body: "{}",
	});
}

describe("Stripe ticket webhook", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubEnv("STRIPE_WEBHOOK_SECRET", "test-webhook-secret");
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		mocks.constructEvent.mockReturnValue(event);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	});

	it("forwards concurrent duplicate deliveries to idempotent ticketing fulfillment", async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		mocks.constructEvent.mockReturnValue({
			...event,
			data: { object: { ...event.data.object, metadata: { ticket_checkout_attempt_id: "attempt" } } },
		});
		const responses = await Promise.all([
			POST(webhookRequest()),
			POST(webhookRequest()),
		]);

		expect(responses.map((response) => response.status)).toEqual([200, 200]);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("logs retired legacy checkout events without forwarding or fulfilling them", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		mocks.constructEvent.mockReturnValue({
			...event,
			data: { object: { ...event.data.object, metadata: { cart_items: "[]" } } },
		});
		const response = await POST(webhookRequest());
		expect(response.status).toBe(200);
		expect(warn).toHaveBeenCalledOnce();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("forwards the unchanged signed body for new ticket checkouts", async () => {
		const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		mocks.constructEvent.mockReturnValue({
			...event,
			data: { object: { ...event.data.object, metadata: { ticket_checkout_attempt_id: "attempt" } } },
		});
		expect((await POST(webhookRequest())).status).toBe(200);
		expect(fetchMock).toHaveBeenCalledWith(
			"https://ticketing.example/ticketing/api/webhooks/stripe",
			expect.objectContaining({
				method: "POST",
				body: "{}",
				headers: { "content-type": "application/json", "stripe-signature": "test-signature" },
				redirect: "error",
			}),
		);
	});

	it.each(["refund.created", "refund.updated", "refund.failed"])(
		"forwards %s to the ticketing service", async (type) => {
			const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
			vi.stubGlobal("fetch", fetchMock);
			mocks.constructEvent.mockReturnValue({ ...event, type });
			expect((await POST(webhookRequest())).status).toBe(200);
			expect(fetchMock).toHaveBeenCalledOnce();
		},
	);

	it("asks Stripe to retry if the new service rejects or cannot receive an event", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fetchMock = vi.fn()
			.mockResolvedValueOnce(new Response(null, { status: 400 }))
			.mockRejectedValueOnce(new Error("network unavailable"));
		vi.stubGlobal("fetch", fetchMock);
		mocks.constructEvent.mockReturnValue({ ...event, type: "refund.updated" });
		expect((await POST(webhookRequest())).status).toBe(503);
		expect((await POST(webhookRequest())).status).toBe(503);
	});

	it("does not forward events with invalid signatures or unsafe service URLs", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const fetchMock = vi.fn();
		vi.stubGlobal("fetch", fetchMock);
		mocks.constructEvent.mockImplementationOnce(() => { throw new Error("invalid signature"); });
		expect((await POST(webhookRequest())).status).toBe(400);
		mocks.constructEvent.mockReturnValue({ ...event, type: "refund.created" });
		vi.stubEnv("TICKETING_SERVICE_URL", "http://untrusted.example");
		expect((await POST(webhookRequest())).status).toBe(503);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
