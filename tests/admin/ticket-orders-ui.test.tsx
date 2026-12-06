// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TicketOrders from "@/app/dashboard/admin/tickets/TicketOrders";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("ticket orders view", () => {
	it("filters orders needing email review", async () => {
		const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ orders: [], nextCursor: null }) }));
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.change(screen.getByLabelText("Show orders"), { target: { value: "email" } });
		expect(await screen.findByText("No ticketing orders found.")).toBeTruthy();
		expect(screen.getByText("Pending emails may still be processing.")).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/admin/ticketing/orders?attention=email",
			expect.objectContaining({ cache: "no-store" }),
		);
	});

	it("does not display an old filter's response after switching", async () => {
		let resolveEmail!: (value: { ok: boolean; json: () => Promise<object> }) => void;
		const emailResponse = new Promise<{ ok: boolean; json: () => Promise<object> }>((resolve) => {
			resolveEmail = resolve;
		});
		const fetchMock = vi.fn((url: string) => url.includes("attention=email")
			? emailResponse
			: Promise.resolve({ ok: true, json: async () => ({ orders: [], nextCursor: null }) }));
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.change(screen.getByLabelText("Show orders"), { target: { value: "email" } });
		fireEvent.change(screen.getByLabelText("Show orders"), { target: { value: "all" } });
		resolveEmail({ ok: true, json: async () => ({ orders: [{
			id: "00000000-0000-4000-8000-000000000001", created_at: "2026-12-05T06:00:00Z",
			user_email: "old-filter@example.invalid", quantity: 1, amount_total: 2500,
			currency: "usd", status: "fulfilled", ticket_email_status: "unknown",
		}], nextCursor: null }) });
		expect(await screen.findByText("No ticketing orders found.")).toBeTruthy();
		expect(screen.queryByText("old-filter@example.invalid")).toBeNull();
	});

	it("shows imported historical orders as view-only", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const ticketId = "00000000-0000-4000-8000-000000000002";
		const fetchMock = vi.fn(async (url: string) => {
			if (url.endsWith("/historical-orders")) return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "history@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled",
					tickets: [{ id: ticketId, project_id: 3, ticket_code: "OLD-CODE", status: "issued",
						first_name: "Test", last_name: "Buyer" }] }],
				nextCursor: null,
			}) };
			return { ok: true, json: async () => ({ orders: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(screen.getByText("Historical orders"));
		fireEvent.click(await screen.findByText("history@example.invalid"));
		expect(screen.getByText(/OLD-CODE/)).toBeTruthy();
		expect(screen.getByText(/Imported records are view-only/)).toBeTruthy();
		expect(screen.queryByText("Refund this ticket (test mode)")).toBeNull();
	});

	it("shows when a failed sold-out notice needs manual follow-up", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const fetchMock = vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "capacity_exceeded",
					ticket_email_status: "not_sent", sold_out_notification_status: "failed" }],
				nextCursor: null,
			}) };
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		expect(await screen.findByText("Contact the buyer manually about this sold-out order.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Retry failed sold-out notice" })).toBeNull();
	});

	it("submits a test ticket refund in cents and prevents duplicate submission", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const ticketId = "00000000-0000-4000-8000-000000000002";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "accepted" }],
				nextCursor: null,
			}) };
			if (url.endsWith("/refund") && options?.method === "POST") return { ok: true, json: async () => ({ result: "updated" }) };
			return { ok: true, json: async () => ({ tickets: [{
				id: ticketId, order_ticket_number: 1, project_id: 3, event_title: "Event",
				ticket_code: "CODE", status: "issued", first_name: "Test", last_name: "Buyer", refunds: [],
			}], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.click(await screen.findByText("Refund this ticket (test mode)"));
		fireEvent.change(screen.getByLabelText("Refund amount in USD"), { target: { value: "12.50" } });
		const button = screen.getByRole("button", { name: "Submit test refund" });
		fireEvent.click(button);
		expect(await screen.findByRole("status")).toHaveTextContent("Refund outcome recorded");
		expect(button).toBeDisabled();
		const refundCall = fetchMock.mock.calls.find(([url]) => url.endsWith("/refund"));
		expect(JSON.parse(String(refundCall?.[1]?.body))).toEqual({ refundId: expect.any(String), amount: 1250 });
	});

	it("resumes a reserved refund with its original ID and amount", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const ticketId = "00000000-0000-4000-8000-000000000002";
		const refundId = "00000000-0000-4000-8000-000000000003";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "accepted" }],
				nextCursor: null,
			}) };
			if (url.endsWith("/refund") && options?.method === "POST") return { ok: true, json: async () => ({ result: "updated" }) };
			return { ok: true, json: async () => ({ tickets: [{
				id: ticketId, order_ticket_number: 1, project_id: 3, event_title: "Event",
				ticket_code: "CODE", status: "issued", first_name: "Test", last_name: "Buyer",
				refunds: [{ id: refundId, amount: 1250, status: "reserved" }],
			}], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.click(await screen.findByRole("button", { name: "Continue reserved refund" }));
		expect(await screen.findByRole("status")).toHaveTextContent("Refund outcome recorded");
		const refundCall = fetchMock.mock.calls.find(([url]) => url.endsWith("/refund"));
		expect(JSON.parse(String(refundCall?.[1]?.body))).toEqual({ refundId, amount: 1250 });
		expect(screen.queryByText("Refund this ticket (test mode)")).toBeNull();
	});

	it("verifies an unresolved ticket refund without resubmitting it", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const ticketId = "00000000-0000-4000-8000-000000000002";
		const refundId = "00000000-0000-4000-8000-000000000003";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "accepted" }],
				nextCursor: null,
			}) };
			if (url.endsWith("/reconciliation") && options?.method === "POST") return { ok: true, json: async () => ({ result: "updated" }) };
			return { ok: true, json: async () => ({ tickets: [{
				id: ticketId, order_ticket_number: 1, project_id: 3, event_title: "Event",
				ticket_code: "CODE", status: "issued", first_name: "Test", last_name: "Buyer",
				refunds: [{ id: refundId, amount: 1250, status: "unknown" }],
			}], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.change(await screen.findByLabelText("Stripe refund ID"), { target: { value: "re_one" } });
		fireEvent.click(screen.getByRole("button", { name: "Verify Stripe refund ID" }));
		expect(await screen.findByRole("status")).toHaveTextContent("Outcome verified and recorded");
		const verification = fetchMock.mock.calls.find(([url]) => url.endsWith("/reconciliation"));
		expect(JSON.parse(String(verification?.[1]?.body))).toEqual({ stripeRefundId: "re_one" });
		expect(fetchMock.mock.calls.some(([url]) => url.endsWith("/refund"))).toBe(false);
	});
	it("allows one retry for failed emails and requires review after an ambiguous response", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "failed" }],
				nextCursor: null,
			}) };
			if (url.endsWith("/email-retry") && options?.method === "POST") throw new Error("response lost");
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		const button = await screen.findByRole("button", { name: "Retry failed email" });
		fireEvent.click(button);
		expect(await screen.findByRole("status")).toHaveTextContent("Refresh the order and review its status");
		expect(button).toBeDisabled();
		expect(fetchMock.mock.calls.filter(([url]) => url.endsWith("/email-retry"))).toHaveLength(1);
	});

	it("expands an order and pages through its tickets", async () => {
		const fetchMock = vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") {
				return { ok: true, json: async () => ({
					orders: [{
						id: "00000000-0000-0000-0000-000000000001", created_at: "2026-12-05T06:00:00Z",
						user_email: "buyer@example.invalid", quantity: 2, amount_total: 5000,
						currency: "usd", status: "fulfilled", ticket_email_status: "accepted",
					}],
					nextCursor: null,
				}) };
			}
			const second = url.includes("?cursor=");
			return { ok: true, json: async () => ({
				tickets: [{
					id: second ? "ticket-2" : "ticket-1", order_ticket_number: second ? 2 : 1,
					project_id: 3, event_title: "Current event title",
					ticket_code: second ? "TKT-2" : "TKT-1", status: "issued",
					first_name: "Test", last_name: "Buyer",
				}],
				nextCursor: second ? null : "next-page",
			}) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		const buyer = await screen.findByText("buyer@example.invalid");
		expect(fetchMock).toHaveBeenCalledTimes(1);
		fireEvent.click(buyer);
		expect(await screen.findByText("Current event title")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Load more tickets" }));
		expect(await screen.findByText("Ticket 2")).toBeTruthy();
		expect(screen.getByText("Ticket 1")).toBeTruthy();
		expect(screen.getByText("Historical orders")).toBeTruthy();
	});

	it("shows errors and allows retry", async () => {
		const fetchMock = vi.fn()
			.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Service unavailable" }) })
			.mockResolvedValueOnce({ ok: true, json: async () => ({ orders: [], nextCursor: null }) });
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		expect(await screen.findByRole("alert")).toHaveTextContent("Service unavailable");
		fireEvent.click(screen.getByRole("button", { name: "Retry" }));
		expect(await screen.findByText("No ticketing orders found.")).toBeTruthy();
	});

	it("shows sold-out refund states without suggesting an unknown outcome is safe to retry", async () => {
		const base = {
			created_at: "2026-12-05T06:00:00Z", quantity: 1, currency: "usd",
			status: "capacity_exceeded", ticket_email_status: "not_sent",
		};
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
			ok: true,
			json: async () => ({
				orders: [
					{ ...base, id: "00000000-0000-0000-0000-000000000001", user_email: "unknown@example.invalid", amount_total: 2500, capacity_refund: { status: "unknown", stripe_status: null } },
					{ ...base, id: "00000000-0000-0000-0000-000000000002", user_email: "action@example.invalid", amount_total: 2500, capacity_refund: { status: "pending", stripe_status: "requires_action" } },
					{ ...base, id: "00000000-0000-0000-0000-000000000003", user_email: "unreserved@example.invalid", amount_total: 2500, capacity_refund: null },
					{ ...base, id: "00000000-0000-0000-0000-000000000004", user_email: "free@example.invalid", amount_total: 0, capacity_refund: null, sold_out_notification_status: "unknown" },
				],
				nextCursor: null,
			}),
		}));
		render(<TicketOrders />);
		expect(await screen.findByText("Sold-out refund: Outcome unknown; review required")).toBeTruthy();
		expect(screen.getByText("Sold-out refund: Action required")).toBeTruthy();
		expect(screen.getByText("Sold-out refund: Not reserved; review required")).toBeTruthy();
		expect(screen.getByText("Sold-out refund: No payment to refund")).toBeTruthy();
		expect(screen.getByText("Sold-out notice: unknown")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /refund/i })).toBeNull();
	});

	it("paginates the sold-out order filter", async () => {
		const fetchMock = vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") return {
				ok: true, json: async () => ({ orders: [], nextCursor: null }),
			};
			const second = url.includes("&cursor=");
			return { ok: true, json: async () => ({
				orders: [{
					id: second ? "00000000-0000-0000-0000-000000000002" : "00000000-0000-0000-0000-000000000001",
					created_at: "2026-12-05T06:00:00Z", user_email: second ? "older@example.invalid" : "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "capacity_exceeded",
					ticket_email_status: "not_sent", capacity_refund: { status: "unknown", stripe_status: null },
				}],
				nextCursor: second ? null : "next-page",
			}) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		await screen.findByText("No ticketing orders found.");
		expect(fetchMock).toHaveBeenCalledTimes(1);
		fireEvent.change(screen.getByLabelText("Show orders"), { target: { value: "capacity" } });
		expect(await screen.findByText("buyer@example.invalid")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Load more orders" }));
		expect(await screen.findByText("older@example.invalid")).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/admin/ticketing/orders?attention=capacity&cursor=next-page", expect.objectContaining({ cache: "no-store" }),
		);
	});

	it("verifies an email found in Resend without sending it again", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const emailId = "00000000-0000-4000-8000-000000000003";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{
					id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "unknown",
				}], nextCursor: null,
			}) };
			if (url.includes("/email-reconciliation") && options?.method === "POST") {
				return { ok: true, json: async () => ({ result: "updated" }) };
			}
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});

		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.change(await screen.findByLabelText("Resend email ID"), { target: { value: emailId } });
		fireEvent.click(screen.getByRole("button", { name: "Verify Resend email ID" }));
		expect(await screen.findByRole("status")).toHaveTextContent("Email acceptance verified");
		expect(screen.getByText(/delivery is not confirmed/)).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			`/api/admin/ticketing/orders/${orderId}/email-reconciliation`,
			expect.objectContaining({ method: "POST", body: JSON.stringify({ emailId }) }),
		);
	});

	it("verifies a refund found in Stripe without creating one", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url.includes("/capacity-refund-reconciliation") && options?.method === "POST") {
				return { ok: true, json: async () => ({ result: "updated" }) };
			}
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "capacity_exceeded",
					ticket_email_status: "not_sent", capacity_refund: { status: "unknown", stripe_status: null } }],
				nextCursor: null,
			}) };
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		expect(await screen.findByText(/A missing refund does not prove it cannot arrive later/)).toBeTruthy();
		fireEvent.change(screen.getByLabelText("Stripe refund ID"), { target: { value: "re_found" } });
		expect(screen.queryByRole("button", { name: /send.*refund|retry.*refund/i })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Verify Stripe refund ID" }));
		expect(await screen.findByRole("status")).toHaveTextContent("Refund outcome verified and recorded");
		expect(fetchMock).toHaveBeenCalledWith(
			`/api/admin/ticketing/orders/${orderId}/capacity-refund-reconciliation`,
			expect.objectContaining({ method: "POST", body: JSON.stringify({ stripeRefundId: "re_found" }) }),
		);
	});

	it("keeps an unverified attempt visible and warns when the response is lost", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const emailId = "00000000-0000-4000-8000-000000000003";
		const fetchMock = vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{
					id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "unknown",
				}], nextCursor: null,
			}) };
			if (url.includes("/email-reconciliation")) throw new Error("Network failed");
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.change(await screen.findByLabelText("Resend email ID"), { target: { value: emailId } });
		fireEvent.click(screen.getByRole("button", { name: "Verify Resend email ID" }));
		expect(await screen.findByRole("status")).toHaveTextContent("Refresh and review before trying again");
		expect(screen.getByText(/Email: unknown/)).toBeTruthy();
	});
});
