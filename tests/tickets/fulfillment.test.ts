import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	retrieveSession: vi.fn(),
	createRefund: vi.fn(),
	rpc: vi.fn(),
	from: vi.fn(),
	sendOrderTicketsEmail: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tickets/stripe", () => ({
	getStripe: () => ({
		checkout: { sessions: { retrieve: mocks.retrieveSession } },
		refunds: { create: mocks.createRefund },
	}),
}));
vi.mock("@/lib/supabase/admin", () => ({
	getSupabaseAdmin: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
vi.mock("@/lib/tickets/email", () => ({
	sendOrderTicketsEmail: mocks.sendOrderTicketsEmail,
}));

import { processTicketPaymentEvent } from "@/lib/tickets/fulfillment";

const paidSession = {
	id: "cs_test_123",
	mode: "payment",
	payment_status: "paid",
	metadata: { cart_items: JSON.stringify([{ p: 42, q: 2, c: 2500 }]) },
	customer_details: { email: " buyer@example.com " },
	customer_email: null,
	custom_fields: [
		{ key: "first_name", text: { value: "Ada" } },
		{ key: "last_name", text: { value: "Lovelace" } },
	],
	payment_intent: "pi_test_123",
	amount_total: 5000,
	currency: "usd",
};

describe("ticket payment fulfillment", () => {
	let ticketOrders: {
		select: ReturnType<typeof vi.fn>;
		update: ReturnType<typeof vi.fn>;
	};
	let tickets: { update: ReturnType<typeof vi.fn> };

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.retrieveSession.mockResolvedValue(paidSession);
		mocks.rpc.mockResolvedValue({ data: "fulfilled", error: null });
		mocks.createRefund.mockResolvedValue({ id: "re_test_123" });
		mocks.sendOrderTicketsEmail.mockResolvedValue(undefined);

		ticketOrders = {
			select: vi.fn(() => ({
				eq: vi.fn(() => ({
					single: vi.fn().mockResolvedValue({
						data: { id: "order_test_123" },
						error: null,
					}),
				})),
			})),
			update: vi.fn(() => ({
				eq: vi.fn().mockResolvedValue({ error: null }),
			})),
		};
		tickets = {
			update: vi.fn(() => ({
				eq: vi.fn().mockResolvedValue({ error: null }),
			})),
		};
		mocks.from.mockImplementation((table: string) =>
			table === "tickets" ? tickets : ticketOrders,
		);
	});

	it("does not repeat ticket side effects when the RPC reports a duplicate", async () => {
		let fulfillmentCalls = 0;
		mocks.rpc.mockImplementation(async () => {
			fulfillmentCalls += 1;
			return {
				data: fulfillmentCalls === 1 ? "fulfilled" : "already_fulfilled",
				error: null,
			};
		});

		await Promise.all([
			processTicketPaymentEvent("cs_test_123", "evt_test_123"),
			processTicketPaymentEvent("cs_test_123", "evt_test_123"),
		]);

		expect(mocks.rpc).toHaveBeenCalledTimes(2);
		expect(mocks.sendOrderTicketsEmail).toHaveBeenCalledTimes(1);
		expect(tickets.update).toHaveBeenCalledTimes(1);
	});

	it("uses an idempotency key when refunding an order that exceeds capacity", async () => {
		mocks.rpc.mockResolvedValue({ data: "capacity_exceeded", error: null });

		await processTicketPaymentEvent("cs_test_123", "evt_test_123");

		expect(mocks.createRefund).toHaveBeenCalledWith(
			{ payment_intent: "pi_test_123" },
			{ idempotencyKey: "ticket-capacity-refund-cs_test_123" },
		);
		expect(ticketOrders.update).toHaveBeenCalledWith(
			expect.objectContaining({ status: "refunded" }),
		);
		expect(mocks.sendOrderTicketsEmail).not.toHaveBeenCalled();
	});

	it("propagates temporary database failures so the webhook can request a retry", async () => {
		const databaseError = new Error("database temporarily unavailable");
		mocks.rpc.mockResolvedValue({ data: null, error: databaseError });

		await expect(
			processTicketPaymentEvent("cs_test_123", "evt_test_123"),
		).rejects.toBe(databaseError);
		expect(mocks.sendOrderTicketsEmail).not.toHaveBeenCalled();
	});
});
