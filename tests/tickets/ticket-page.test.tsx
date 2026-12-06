import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	getTicketEvents: vi.fn().mockResolvedValue([]),
	redirect: vi.fn(() => { throw new Error("redirect"); }),
}));

vi.mock("@/lib/tickets/catalog", () => ({ getTicketEvents: mocks.getTicketEvents }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/app/tickets/ticketShop", () => ({ default: () => null }));

import TicketsPage from "@/app/tickets/page";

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

	it("opens the local ticketing app in development", async () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("TICKETING_SERVICE_URL", "http://localhost:48712");
		await expect(TicketsPage()).rejects.toThrow("redirect");
		expect(mocks.redirect).toHaveBeenCalledWith("http://localhost:48712");
		expect(mocks.getTicketEvents).not.toHaveBeenCalled();
	});

	it.each([
		["production", "http://localhost:48712"],
		["development", "https://ticketing.example"],
	])("keeps the existing checkout for %s with %s", async (env, url) => {
		vi.stubEnv("NODE_ENV", env);
		vi.stubEnv("TICKETING_STOREFRONT_URL", "");
		vi.stubEnv("TICKETING_SERVICE_URL", url);
		await TicketsPage();
		expect(mocks.redirect).not.toHaveBeenCalled();
		expect(mocks.getTicketEvents).toHaveBeenCalled();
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
