import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	getTicketEvents: vi.fn().mockResolvedValue([]),
	redirect: vi.fn(() => { throw new Error("redirect"); }),
	getProjectBySlug: vi.fn().mockResolvedValue({ title: "Test", img: "/test.png", dateLabel: "Test", description: "" }),
	getSupabaseAdmin: vi.fn(),
}));

vi.mock("@/lib/tickets/catalog", () => ({ getTicketEvents: mocks.getTicketEvents }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/app/tickets/ticketShop", () => ({ default: () => null }));
vi.mock("@/lib/projects/queries", () => ({ getProjectBySlug: mocks.getProjectBySlug }));
vi.mock("@/lib/tickets/availability", () => ({ getAvailableTicketCount: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: mocks.getSupabaseAdmin }));
vi.mock("@/lib/tickets/stripe", () => ({ getStripe: vi.fn() }));

import TicketsPage from "@/app/tickets/page";
import TicketPage from "@/app/tickets/[slug]/page";
import { POST } from "@/app/api/tickets/checkout/route";

beforeEach(() => {
	vi.stubEnv("TICKETING_STOREFRONT_URL", "");
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.clearAllMocks();
});

describe("tickets page", () => {
	it("uses an explicitly configured HTTPS storefront", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("TICKETING_STOREFRONT_URL", "https://tickets.example");
		await expect(TicketsPage()).rejects.toThrow("redirect");
		expect(mocks.redirect).toHaveBeenCalledWith("https://tickets.example");
		expect(mocks.getTicketEvents).not.toHaveBeenCalled();
	});

	it("allows an explicitly configured ticketing path", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("TICKETING_STOREFRONT_URL", "https://tickets.example/ticketing/");
		await expect(TicketsPage()).rejects.toThrow("redirect");
		expect(mocks.redirect).toHaveBeenCalledWith("https://tickets.example/ticketing");
	});

	it("opens the local ticketing app in development", async () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("TICKETING_SERVICE_URL", "http://localhost:48712");
		await expect(TicketsPage()).rejects.toThrow("redirect");
		expect(mocks.redirect).toHaveBeenCalledWith("http://localhost:48712/ticketing");
		expect(mocks.getTicketEvents).not.toHaveBeenCalled();
	});

	it("routes production ticket traffic to the new storefront", async () => {
		vi.stubEnv("NODE_ENV", "production");
		await expect(TicketsPage()).rejects.toThrow("redirect");
		expect(mocks.redirect).toHaveBeenCalledWith("https://thediasporaproject.org/ticketing");
	});

	it("keeps the existing checkout in development with a remote service", async () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("TICKETING_STOREFRONT_URL", "");
		vi.stubEnv("TICKETING_SERVICE_URL", "https://ticketing.example");
		await TicketsPage();
		expect(mocks.redirect).not.toHaveBeenCalled();
		expect(mocks.getTicketEvents).toHaveBeenCalled();
	});

	it("redirects old event links but preserves old checkout success pages", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const params = Promise.resolve({ slug: "event" });
		await expect(TicketPage({ params, searchParams: Promise.resolve({}) })).rejects.toThrow("redirect");
		expect(mocks.getProjectBySlug).not.toHaveBeenCalled();
		vi.clearAllMocks();
		await TicketPage({ params, searchParams: Promise.resolve({ ticket: "success", session_id: "cs_old" }) });
		expect(mocks.redirect).not.toHaveBeenCalled();
		expect(mocks.getProjectBySlug).toHaveBeenCalledWith("event");
	});

	it("blocks new legacy checkout requests after cutover", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const response = await POST(new Request("https://main.example/api/tickets/checkout", { method: "POST" }));
		expect(response.status).toBe(503);
		expect(mocks.getSupabaseAdmin).not.toHaveBeenCalled();
	});

	it.each(["http://tickets.example", "https://localhost:3000", "https://tickets.example/path"])(
		"rejects an unsafe storefront URL: %s", async (url) => {
			vi.stubEnv("TICKETING_STOREFRONT_URL", url);
			await expect(TicketsPage()).rejects.toThrow("Invalid ticketing storefront URL");
			expect(mocks.redirect).not.toHaveBeenCalled();
		},
	);

	it("rejects unsafe local URLs", async () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("TICKETING_SERVICE_URL", "http://localhost:48712/unexpected");
		await expect(TicketsPage()).rejects.toThrow("Invalid local ticketing service URL");
		expect(mocks.redirect).not.toHaveBeenCalled();
	});
});
