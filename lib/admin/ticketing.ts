import "server-only";

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

export function ticketingResponse(data: unknown, status = 200) {
	return Response.json(data, {
		status,
		headers: { "Cache-Control": "no-store" },
	});
}

function ticketingService(path: string) {
	const serviceUrl = process.env.TICKETING_SERVICE_URL;
	const token = process.env.TICKETING_ADMIN_API_TOKEN;
	if (!serviceUrl || !token || token.length < 32) {
		console.error("Ticketing admin service is not configured");
		return null;
	}

	let url: URL;
	try {
		const base = new URL(serviceUrl);
		const local =
			base.hostname === "localhost" ||
			base.hostname === "127.0.0.1" ||
			base.hostname === "[::1]";
		if (
			(base.protocol !== "https:" && !(local && base.protocol === "http:")) ||
			base.username ||
			base.password ||
			base.pathname !== "/" ||
			base.search ||
			base.hash
		) {
			throw new Error("Invalid service URL");
		}
		url = new URL(path, base);
	} catch {
		console.error("Ticketing admin service URL is invalid");
		return null;
	}
	return { url, token };
}

export async function proxyTicketingList(
	request: Request,
	path: string,
	key: "orders" | "tickets" | "candidates" | "capacityCandidates",
	requiredFilter?: "capacity" | "email",
) {
	const service = ticketingService(path);
	if (!service) return ticketingResponse({ error: "Ticketing service is not configured" }, 503);
	const { url, token } = service;

	const cursor = new URL(request.url).searchParams.get("cursor");
	if (cursor !== null) {
		if (cursor.length > 256 || !/^[A-Za-z0-9_-]+$/.test(cursor)
			|| (key === "capacityCandidates" && !/^re_[A-Za-z0-9_]+$/.test(cursor))) {
			return ticketingResponse({ error: "Invalid cursor" }, 400);
		}

		url.searchParams.set("cursor", cursor);
	}

	let upstream: Response;
	try {
		upstream = await fetch(url, {
			headers: { Authorization: `Bearer ${token}` },
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(10000),
		});
	} catch {
		console.error("Ticketing admin service could not be reached");
		return ticketingResponse({ error: "Could not load ticketing records" }, 503);
	}
	if (!upstream.ok) {
		console.error("Ticketing admin service rejected the request", upstream.status);
		return ticketingResponse({ error: "Could not load ticketing records" }, upstream.status === 400 ? 400 : 503);
	}

	try {
		const data: unknown = await upstream.json();
		const arrayKey = key === "capacityCandidates" ? "candidates" : key;
		if (!isObject(data)) throw new Error("Invalid service response");
		const records = data[arrayKey];
		if (
			!Array.isArray(records) ||
			(requiredFilter !== undefined && data.filter !== requiredFilter) ||
			!("nextCursor" in data) ||
			(data.nextCursor !== null && typeof data.nextCursor !== "string") ||
			(key === "candidates" && (
				!records.every((candidate: unknown) => typeof candidate === "string" && uuidPattern.test(candidate)) ||
				(data.attemptId !== null && (typeof data.attemptId !== "string" || !uuidPattern.test(data.attemptId))) ||
				(data.nextCursor !== null && (typeof data.nextCursor !== "string" || !uuidPattern.test(data.nextCursor))) ||
				(data.attemptId === null && (records.length !== 0 || data.nextCursor !== null))
			)) ||
			(key === "capacityCandidates" && (
				!records.every((candidate: unknown) => typeof candidate === "string" && /^re_[A-Za-z0-9_]+$/.test(candidate)) ||
				(data.refundId !== null && (typeof data.refundId !== "string" || !uuidPattern.test(data.refundId))) ||
				(data.nextCursor !== null && (typeof data.nextCursor !== "string" || data.nextCursor.length > 256 || !/^re_[A-Za-z0-9_]+$/.test(data.nextCursor))) ||
				(data.refundId === null && (records.length !== 0 || data.nextCursor !== null))
			))
		) {
			throw new Error("Invalid service response");
		}
		if (key === "candidates") {
			return ticketingResponse({ candidates: data.candidates, attemptId: data.attemptId, nextCursor: data.nextCursor });
		}
		if (key === "capacityCandidates") {
			return ticketingResponse({ candidates: data.candidates, refundId: data.refundId, nextCursor: data.nextCursor });
		}
		return ticketingResponse({ [key]: data[key], nextCursor: data.nextCursor });
	} catch {
		console.error("Ticketing admin service returned an invalid response");
		return ticketingResponse({ error: "Could not load ticketing records" }, 503);
	}
}

export async function proxyEmailReconciliation(
	orderId: string,
	payload: { attemptId: string; emailId: string; actorId: string },
) {
	return proxyReconciliation(`/api/internal/admin/orders/${orderId}/email-reconciliation`, payload, "email");
}

export async function proxyCapacityRefundReconciliation(
	orderId: string,
	payload: { refundId: string; stripeRefundId: string; actorId: string },
) {
	return proxyReconciliation(`/api/internal/admin/orders/${orderId}/capacity-refund-reconciliation`, payload, "refund");
}

export async function proxyEmailRetry(
	orderId: string,
	payload: { attemptId: string; actorId: string },
) {
	return proxyReconciliation(`/api/internal/admin/orders/${orderId}/email-retry`, payload, "retry");
}

export async function proxySoldOutNotificationRetry(
	orderId: string,
	payload: { attemptId: string; actorId: string },
) {
	return proxyReconciliation(`/api/internal/admin/orders/${orderId}/sold-out-notification-retry`, payload, "retry");
}

export async function proxyTicketRefund(
	orderId: string,
	ticketId: string,
	payload: { refundId: string; actorId: string; amount: number },
) {
	return proxyReconciliation(`/api/internal/admin/orders/${orderId}/tickets/${ticketId}/refund`, payload, "ticket refund");
}

export async function proxyTicketRefundReconciliation(
	orderId: string, ticketId: string, refundId: string,
	payload: { stripeRefundId: string; actorId: string },
) {
	return proxyReconciliation(`/api/internal/admin/orders/${orderId}/tickets/${ticketId}/refunds/${refundId}/reconciliation`, payload, "refund");
}

async function proxyReconciliation(path: string, payload: object, kind: "email" | "refund" | "retry" | "ticket refund") {
	const service = ticketingService(path);
	if (!service) return ticketingResponse({ error: "Ticketing service is not configured" }, 503);
	let upstream: Response;
	try {
		upstream = await fetch(service.url, {
			method: "POST",
			headers: { Authorization: `Bearer ${service.token}`, "Content-Type": "application/json" },
			body: JSON.stringify(payload),
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(kind === "retry" || kind === "ticket refund" ? 45000 : 20000),
		});
	} catch {
		console.error(`Ticketing ${kind} verification request failed`);
		return ticketingResponse({ error: "Could not verify or record the outcome. Refresh and check before trying again." }, 503);
	}
	if (kind === "email" && upstream.status === 422) return ticketingResponse({ error: "This email does not verify the attempt." }, 422);
	if (!upstream.ok) {
		console.error(`Ticketing ${kind} verification was unsuccessful`, upstream.status);
		return ticketingResponse({ error: "Could not verify or record the outcome. Refresh and check before trying again." }, 503);
	}
	try {
		const data: unknown = await upstream.json();
		if (!isObject(data) || (kind === "retry"
			? data.result !== "accepted" && data.result !== "already_exists"
			: data.result !== "updated" && data.result !== "already_current")) {
			throw new Error("Invalid reconciliation response");
		}
		return ticketingResponse({ result: data.result });
	} catch {
		console.error(`Ticketing ${kind} verification returned an invalid response`);
		return ticketingResponse({ error: "Could not verify or record the outcome. Refresh and check before trying again." }, 503);
	}
}
