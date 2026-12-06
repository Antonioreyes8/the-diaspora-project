import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TicketOrders from "@/app/dashboard/admin/tickets/TicketOrders";

const live = {
	id: "00000000-0000-4000-8000-000000000001", created_at: "2026-01-01T00:00:00Z",
	user_email: "live@example.com", quantity: 1, amount_total: 100, currency: "usd",
	status: "fulfilled", ticket_email_status: "accepted", event_ids: [1],
	payment_mode: "live", refund_available: true,
};
const testOrder = {
	...live, id: "00000000-0000-4000-8000-000000000002",
	user_email: "test@example.com", event_ids: [2], payment_mode: "test", refund_available: false,
};
const legacy = {
	id: "00000000-0000-4000-8000-000000000003", created_at: "2025-01-01T00:00:00Z",
	user_email: "old@example.com", quantity: 1, amount_total: 100, currency: "usd", status: "fulfilled",
	tickets: [{ id: "00000000-0000-4000-8000-000000000004", project_id: 2,
		ticket_code: "OLD", status: "issued", first_name: null, last_name: null }],
};

describe("ticket order dashboard", () => {
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("groups current and imported orders by event date and labels their payment modes", async () => {
		vi.stubGlobal("fetch", vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") return Response.json({ orders: [live, testOrder], nextCursor: null });
			if (url === "/api/admin/ticketing/historical-orders") return Response.json({ orders: [legacy], nextCursor: null });
			if (url === `/api/admin/ticketing/orders/${testOrder.id}/tickets`) return Response.json({
				tickets: [{ id: "00000000-0000-4000-8000-000000000005", order_ticket_number: 1,
					project_id: 2, event_title: "Past", ticket_code: "TEST", status: "issued",
					first_name: null, last_name: null, refunds: [] }], nextCursor: null,
			});
			if (url === "/api/admin/ticketing/event-dates") return Response.json({ events: [
				{ id: 1, title: "Future", event_date: "2099-01-01T00:00:00Z" },
				{ id: 2, title: "Past", event_date: "2000-01-01T00:00:00Z" },
			] });
			throw new Error(`Unexpected request: ${url}`);
		}));
		render(<TicketOrders />);
		expect(await screen.findByText("live@example.com")).toBeTruthy();
		expect(screen.getByText(/Live order/)).toBeTruthy();
		expect(screen.queryByText("test@example.com")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Past events" }));
		await waitFor(() => expect(screen.getByText("test@example.com")).toBeTruthy());
		expect(screen.getByText("old@example.com")).toBeTruthy();
		expect(screen.getByText(/Test order/)).toBeTruthy();
		expect(screen.queryByText("live@example.com")).toBeNull();
		expect(screen.getByText(/Imported from the previous ticket system/)).toBeTruthy();
		fireEvent.click(screen.getByText("test@example.com"));
		expect(await screen.findByText(/Refunds are unavailable for this order/)).toBeTruthy();
		expect(screen.queryByText(/Refund this ticket/)).toBeNull();
	});
});
