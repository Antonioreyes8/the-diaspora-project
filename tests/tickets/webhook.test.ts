import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	constructEvent: vi.fn(),
	processTicketPaymentEvent: vi.fn(),
}));

vi.mock("@/lib/tickets/stripe", () => ({
	getStripe: () => ({
		webhooks: { constructEvent: mocks.constructEvent },
	}),
}));
vi.mock("@/lib/tickets/fulfillment", () => {
	class PermanentTicketEventError extends Error {}

	return {
		PermanentTicketEventError,
		processTicketPaymentEvent: mocks.processTicketPaymentEvent,
	};
});

import { POST } from "@/app/api/tickets/webhook/route";
import { PermanentTicketEventError } from "@/lib/tickets/fulfillment";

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
		mocks.constructEvent.mockReturnValue(event);
		mocks.processTicketPaymentEvent.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it("forwards concurrent duplicate deliveries to idempotent fulfillment", async () => {
		const responses = await Promise.all([
			POST(webhookRequest()),
			POST(webhookRequest()),
		]);

		expect(responses.map((response) => response.status)).toEqual([200, 200]);
		expect(mocks.processTicketPaymentEvent).toHaveBeenCalledTimes(2);
		expect(mocks.processTicketPaymentEvent).toHaveBeenNthCalledWith(
			1,
			"cs_test_123",
			"evt_test_123",
		);
		expect(mocks.processTicketPaymentEvent).toHaveBeenNthCalledWith(
			2,
			"cs_test_123",
			"evt_test_123",
		);
	});

	it("returns a retryable response when temporary processing fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		mocks.processTicketPaymentEvent.mockRejectedValue(
			new Error("database temporarily unavailable"),
		);

		const response = await POST(webhookRequest());

		expect(response.status).toBe(503);
		expect(await response.json()).toEqual({
			error: "Payment processing is temporarily unavailable",
		});
	});

	it("acknowledges permanently invalid ticket events without asking Stripe to retry", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		mocks.processTicketPaymentEvent.mockRejectedValue(
			new PermanentTicketEventError("invalid ticket metadata"),
		);

		const response = await POST(webhookRequest());

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ received: true });
	});
});
