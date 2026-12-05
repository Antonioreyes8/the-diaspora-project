/**
 * File: app/auth/callback/page.tsx
 * Purpose: Completes the OAuth sign-in flow for Supabase Google login.
 * Responsibilities:
 *   - Handle redirect callback from Google OAuth
 *   - Exchange auth code for a Supabase session
 *   - Validate session and redirect to the protected dashboard
 * Key Concepts:
 *   - OAuth callback handling in client-side React effect
 *   - Supabase session exchange and session retrieval
 *   - Surface exchange and session errors instead of leaving the page loading
 * How It Fits:
 *   - Required by the login flow to complete authentication before protected routes
 */

"use client";

import { supabase } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import styles from "./callback.module.css";

type CallbackState =
	| { status: "loading" }
	| { status: "error"; message: string };

async function finishSignIn() {
	const url = new URL(window.location.href);
	const oauthError = url.searchParams.get("error");
	if (oauthError) {
		const description = url.searchParams.get("error_description") ?? oauthError;
		throw new Error(description.replace(/\+/g, " "));
	}

	const code = url.searchParams.get("code");
	if (code) {
		const { data, error } = await supabase.auth.exchangeCodeForSession(code);
		if (error) throw error;
		if (data.session) return;
	}

	const { data: { session }, error } = await supabase.auth.getSession();
	if (error) throw error;
	if (!session) throw new Error("Sign-in could not be completed. Please try again.");
}

export default function AuthCallbackPage() {
	const router = useRouter();
	const [state, setState] = useState<CallbackState>({ status: "loading" });
	const signIn = useRef<Promise<void> | null>(null);

	useEffect(() => {
		let active = true;
		let redirectTimer: ReturnType<typeof setTimeout> | undefined;
		// Share the exchange across Strict Mode's effect cleanup and re-run.
		signIn.current ??= finishSignIn();
		signIn.current.then(
			() => {
				if (!active) return;
				window.scrollTo({ top: 0, behavior: "instant" });
				router.replace("/dashboard/profile");
			},
			(error: unknown) => {
				if (!active) return;
				const errorMessage =
					error instanceof Error ? error.message : "Unexpected sign-in error";
				setState({ status: "error", message: errorMessage });
				redirectTimer = setTimeout(() => {
					if (active) router.replace("/login");
				}, 3000);
			},
		);

		return () => {
			active = false;
			if (redirectTimer) clearTimeout(redirectTimer);
		};
	}, [router]);

	return (
		<div className={styles.wrap}>
			{state.status === "loading" ? (
				<div className={styles.loadingCard}>
					<div className={styles.spinner} />
					<p className={styles.loadingText}>Signing you in…</p>
				</div>
			) : (
				<div className={styles.errorCard}>
					<p className={styles.errorLabel}>Sign-in failed</p>
					<h2 className={styles.errorTitle}>Something went wrong</h2>
					<p className={styles.errorMessage}>{state.message}</p>
					<p className={styles.redirectNote}>Redirecting back to login…</p>
				</div>
			)}
		</div>
	);
}
