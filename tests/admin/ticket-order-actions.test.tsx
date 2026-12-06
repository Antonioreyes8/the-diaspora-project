// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TicketOrders from "@/app/dashboard/admin/tickets/TicketOrders";

const orderId = "00000000-0000-4000-8000-000000000001";
const ticketId = "00000000-0000-4000-8000-000000000002";
const order = {
	id: orderId, created_at: "2026-01-01T00:00:00Z", user_email: "buyer@example.invalid",
	quantity: 1, amount_total: 1250, currency: "usd", status: "fulfilled",
	ticket_email_status: "accepted", event_ids: [3], payment_mode: "live", refund_available: true,
};

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("ticket order actions", () => {
	it("shows the paid share and confirms before refunding or resending", async () => {
		const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
		vi.stubGlobal("confirm", confirm);
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url.endsWith("/event-dates")) return { ok: true, json: async () => ({
				events: [{ id: 3, title: "Future event", event_date: "2099-01-01T00:00:00Z" }],
			}) };
			if (options?.method === "POST" && url.endsWith("/refund")) return { ok: true, json: async () => ({ result: "updated" }) };
			if (options?.method === "POST" && url.endsWith("/email-retry")) return { ok: true, json: async () => ({ result: "accepted" }) };
			if (url.endsWith("/tickets")) return { ok: true, json: async () => ({ tickets: [{
				id: ticketId, order_ticket_number: 1, project_id: 3, event_title: "Future event",
				ticket_code: "CODE", status: "issued", first_name: "Test", last_name: "Buyer", paid_amount: 1250, refunds: [],
			}], nextCursor: null }) };
			return { ok: true, json: async () => ({ orders: [order], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		expect(await screen.findByText("Paid: $12.50")).toBeInTheDocument();
		const button = screen.getByRole("button", { name: "Refund ticket" });
		fireEvent.click(button);
		expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/refund"))).toBe(false);
		fireEvent.click(button);
		await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/refund"))).toBe(true));
		const refund = fetchMock.mock.calls.find(([url]) => url.endsWith("/refund"));
		expect(JSON.parse(String(refund?.[1]?.body))).toMatchObject({ amount: 1250 });
		fireEvent.click(screen.getByRole("button", { name: "Resend ticket email" }));
		await waitFor(() => expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/email-retry"))).toBe(true));
		expect(confirm).toHaveBeenCalledTimes(3);
	});

	it("shows imported records only in past events even when the event date is future", async () => {
		const fetchMock = vi.fn(async (url: string) => {
			if (url.endsWith("/event-dates")) return { ok: true, json: async () => ({
				events: [{ id: 3, title: "Future event", event_date: "2099-01-01T00:00:00Z" }],
			}) };
			if (url.endsWith("/historical-orders")) return { ok: true, json: async () => ({
				orders: [{ ...order, tickets: [{ id: ticketId, project_id: 3, ticket_code: "OLD", status: "issued", first_name: "Test", last_name: "Buyer" }] }],
				nextCursor: null,
			}) };
			return { ok: true, json: async () => ({ orders: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		expect(screen.queryByText("Imported orders")).toBeNull();
		expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/historical-orders"))).toBe(false);
		fireEvent.click(screen.getByRole("button", { name: "Past events" }));
		expect(await screen.findByText("buyer@example.invalid")).toBeInTheDocument();
		expect(screen.getByText("Imported orders")).toBeInTheDocument();
	});
});
