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
		expect(screen.getByText(/Historical orders have not been migrated/)).toBeTruthy();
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
					{ ...base, id: "00000000-0000-0000-0000-000000000004", user_email: "free@example.invalid", amount_total: 0, capacity_refund: null },
				],
				nextCursor: null,
			}),
		}));
		render(<TicketOrders />);
		expect(await screen.findByText("Sold-out refund: Outcome unknown; review required")).toBeTruthy();
		expect(screen.getByText("Sold-out refund: Action required")).toBeTruthy();
		expect(screen.getByText("Sold-out refund: Not reserved; review required")).toBeTruthy();
		expect(screen.getByText("Sold-out refund: No payment to refund")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /refund/i })).toBeNull();
	});

	it("loads the paginated sold-out queue separately from recent orders", async () => {
		const fetchMock = vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") return {
				ok: true, json: async () => ({ orders: [], nextCursor: null }),
			};
			const second = url.includes("?cursor=");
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
		fireEvent.click(screen.getByText("Paid sold-out orders awaiting refund"));
		expect(await screen.findByText("buyer@example.invalid")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Load more sold-out orders" }));
		expect(await screen.findByText("older@example.invalid")).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			"/api/admin/ticketing/capacity-refunds?cursor=next-page", expect.objectContaining({ cache: "no-store" }),
		);
	});

	it("searches possible emails without implying a match proves acceptance", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const attemptId = "00000000-0000-4000-8000-000000000002";
		const emailId = "00000000-0000-4000-8000-000000000003";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{
					id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "unknown",
				}], nextCursor: null,
			}) };
			if (url.includes("/email-candidates")) return { ok: true, json: async () => ({
				attemptId, candidates: [emailId], nextCursor: null,
			}) };
			if (url.includes("/email-reconciliation") && options?.method === "POST") {
				return { ok: true, json: async () => ({ result: "updated" }) };
			}
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});

		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.click(await screen.findByRole("button", { name: "Find email candidates" }));
		expect(await screen.findByText(`Candidate email ID: ${emailId}`)).toBeTruthy();
		expect(screen.getByText(/not proof of acceptance/)).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			`/api/admin/ticketing/orders/${orderId}/email-candidates`, expect.objectContaining({ cache: "no-store" }),
		);
		fireEvent.click(screen.getByRole("button", { name: "Verify acceptance" }));
		expect(await screen.findByRole("status")).toHaveTextContent("Email acceptance verified");
		expect(screen.getByText(/delivery is not confirmed/)).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			`/api/admin/ticketing/orders/${orderId}/email-reconciliation`,
			expect.objectContaining({ method: "POST", body: JSON.stringify({ attemptId, emailId }) }),
		);
	});

	it("searches refund candidates read-only and warns that a search is inconclusive", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const refundId = "00000000-0000-4000-8000-000000000002";
		const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
			if (options?.method && options.method !== "GET") throw new Error("Unexpected write request");
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{ id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "capacity_exceeded",
					ticket_email_status: "not_sent", capacity_refund: { status: "unknown", stripe_status: null } }],
				nextCursor: null,
			}) };
			if (url.includes("/capacity-refund-candidates")) return { ok: true, json: async () => url.includes("?cursor=")
				? { refundId, candidates: ["re_found"], nextCursor: null }
				: { refundId, candidates: [], nextCursor: "re_previous" } };
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		expect(await screen.findByText(/no match does not prove a refund was never sent/)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Find refund candidates" }));
		expect(await screen.findByText("No candidates found in the pages searched.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Search more refunds" }));
		expect(await screen.findByText("Candidate Stripe refund ID: re_found")).toBeTruthy();
		expect(fetchMock).toHaveBeenCalledWith(
			`/api/admin/ticketing/orders/${orderId}/capacity-refund-candidates?cursor=re_previous`,
			expect.objectContaining({ cache: "no-store" }),
		);
		expect(screen.queryByRole("button", { name: /verify.*refund|send.*refund|retry.*refund/i })).toBeNull();
		expect(fetchMock.mock.calls.every(([, options]) => !options || options.method === undefined)).toBe(true);
	});

	it("keeps an unverified attempt visible and warns when the response is lost", async () => {
		const orderId = "00000000-0000-4000-8000-000000000001";
		const attemptId = "00000000-0000-4000-8000-000000000002";
		const emailId = "00000000-0000-4000-8000-000000000003";
		const fetchMock = vi.fn(async (url: string) => {
			if (url === "/api/admin/ticketing/orders") return { ok: true, json: async () => ({
				orders: [{
					id: orderId, created_at: "2026-12-05T06:00:00Z", user_email: "buyer@example.invalid",
					quantity: 1, amount_total: 2500, currency: "usd", status: "fulfilled", ticket_email_status: "unknown",
				}], nextCursor: null,
			}) };
			if (url.includes("/email-candidates")) return { ok: true, json: async () => ({
				attemptId, candidates: [emailId], nextCursor: null,
			}) };
			if (url.includes("/email-reconciliation")) throw new Error("Network failed");
			return { ok: true, json: async () => ({ tickets: [], nextCursor: null }) };
		});
		vi.stubGlobal("fetch", fetchMock);
		render(<TicketOrders />);
		fireEvent.click(await screen.findByText("buyer@example.invalid"));
		fireEvent.click(await screen.findByRole("button", { name: "Find email candidates" }));
		fireEvent.click(await screen.findByRole("button", { name: "Verify acceptance" }));
		expect(await screen.findByRole("alert")).toHaveTextContent("Refresh and check before trying again");
		expect(screen.getByText(/Email: unknown/)).toBeTruthy();
	});
});
