import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/lib/stripe";
import { ticketingServiceOrigin } from "@/lib/ticketing-service";

export const runtime = "nodejs";

export async function POST(request: Request) {
	const signature = request.headers.get("stripe-signature");
	const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
	if (!signature || !webhookSecret) {
		return NextResponse.json(
			{ error: "Webhook is not configured" },
			{ status: 400 },
		);
	}

	const body = await request.text();
	let event: Stripe.Event;
	try {
		event = getStripe().webhooks.constructEvent(
			body,
			signature,
			webhookSecret,
		);
	} catch {
		return NextResponse.json(
			{ error: "Invalid Stripe signature" },
			{ status: 400 },
		);
	}

	const ticketCheckout =
		(event.type === "checkout.session.completed" ||
			event.type === "checkout.session.async_payment_succeeded") &&
		event.data.object.metadata?.ticket_checkout_attempt_id !== undefined &&
		event.data.object.metadata?.ticket_checkout_attempt_id !== null;
	const refundEvent =
		event.type === "refund.created" ||
		event.type === "refund.updated" ||
		event.type === "refund.failed";
	if (ticketCheckout || refundEvent) {
		try {
			const origin = ticketingServiceOrigin(
				process.env.TICKETING_SERVICE_URL ?? "https://diaspora-ticketing.vercel.app",
			);
			const response = await fetch(`${origin}/ticketing/api/webhooks/stripe`, {
				method: "POST",
				headers: { "content-type": "application/json", "stripe-signature": signature },
				body,
				redirect: "error",
				signal: AbortSignal.timeout(20000),
			});
			if (!response.ok) throw new Error(`Ticketing service returned ${response.status}`);
			return NextResponse.json({ received: true });
		} catch (error) {
			console.error("Could not forward ticketing webhook", error);
			return NextResponse.json({ error: "Ticket processing is temporarily unavailable" }, { status: 503 });
		}
	}

	if ((event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded")
		&& event.data.object.metadata?.cart_items) {
		console.warn("Legacy ticket checkout event received after retirement; no fulfillment was attempted.");
	}

	return NextResponse.json({ received: true });
}
