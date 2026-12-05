// @vitest-environment jsdom
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
	exchange: vi.fn(),
	getSession: vi.fn(),
	router: { replace: vi.fn() },
}));
vi.mock("@/lib/supabase/client", () => ({
	supabase: { auth: { exchangeCodeForSession: mocks.exchange, getSession: mocks.getSession } },
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));

import AuthCallbackPage from "@/app/auth/callback/page";

describe("OAuth callback", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		window.history.replaceState(null, "", "/auth/callback?code=test-code");
		vi.stubGlobal("scrollTo", vi.fn());
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("completes one exchange even when Strict Mode reruns the effect", async () => {
		let complete: (result: { data: { session: object }; error: null }) => void = () => {};
		mocks.exchange.mockReturnValue(new Promise((resolve) => { complete = resolve; }));
		render(<StrictMode><AuthCallbackPage /></StrictMode>);
		complete({ data: { session: {} }, error: null });
		await waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith("/dashboard/profile"));
		expect(mocks.exchange).toHaveBeenCalledTimes(1);
	});

	it("shows a returned exchange error rather than hanging", async () => {
		mocks.exchange.mockResolvedValue({
			data: { session: null },
			error: new Error("Sign-in exchange failed"),
		});
		render(<StrictMode><AuthCallbackPage /></StrictMode>);
		expect(await screen.findByText("Sign-in exchange failed")).toBeTruthy();
		expect(mocks.router.replace).not.toHaveBeenCalledWith("/dashboard/profile");
	});
});
