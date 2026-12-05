"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "../admin.module.css";

type Order = {
	id: string;
	created_at: string;
	user_email: string;
	quantity: number;
	amount_total: number;
	currency: string;
	status: string;
	ticket_email_status: string;
	capacity_refund?: { status: string; stripe_status: string | null } | null;
};

type Ticket = {
	id: string;
	order_ticket_number: number | null;
	project_id: number;
	event_title: string | null;
	ticket_code: string;
	status: string;
	first_name: string | null;
	last_name: string | null;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isOrder(value: unknown): value is Order {
	return isObject(value) && typeof value.id === "string" && uuidPattern.test(value.id)
		&& typeof value.created_at === "string" && !Number.isNaN(Date.parse(value.created_at))
		&& typeof value.user_email === "string"
		&& typeof value.quantity === "number" && Number.isSafeInteger(value.quantity) && value.quantity > 0
		&& typeof value.amount_total === "number" && Number.isSafeInteger(value.amount_total) && value.amount_total >= 0
		&& typeof value.currency === "string" && /^[a-z]{3}$/i.test(value.currency)
		&& typeof value.status === "string" && typeof value.ticket_email_status === "string"
		&& (value.capacity_refund === undefined || value.capacity_refund === null
			|| (isObject(value.capacity_refund)
				&& typeof value.capacity_refund.status === "string"
				&& ["reserved", "unknown", "pending", "succeeded", "failed", "canceled"].includes(value.capacity_refund.status)
				&& (value.capacity_refund.stripe_status === null
					|| (typeof value.capacity_refund.stripe_status === "string"
						&& ["pending", "requires_action", "succeeded", "failed", "canceled"].includes(value.capacity_refund.stripe_status)))));
}

function isTicket(value: unknown): value is Ticket {
	return isObject(value) && typeof value.id === "string"
		&& (value.order_ticket_number === null || (typeof value.order_ticket_number === "number" && Number.isSafeInteger(value.order_ticket_number)))
		&& typeof value.project_id === "number" && Number.isSafeInteger(value.project_id)
		&& (value.event_title === null || typeof value.event_title === "string")
		&& typeof value.ticket_code === "string" && typeof value.status === "string"
		&& (value.first_name === null || typeof value.first_name === "string")
		&& (value.last_name === null || typeof value.last_name === "string");
}

function isCapacityOrder(value: unknown): value is Order {
	return isOrder(value) && value.status === "capacity_exceeded"
		&& value.amount_total > 0 && value.capacity_refund !== undefined;
}

async function fetchPage<T>(
	url: string,
	key: "orders" | "tickets",
	isRecord: (value: unknown) => value is T,
	cursor: string | null,
	signal: AbortSignal,
) {
	const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
	const result = await fetch(`${url}${query}`, { cache: "no-store", signal });
	const data: unknown = await result.json();
	if (!result.ok) {
		throw new Error(isObject(data) && typeof data.error === "string" ? data.error : "Could not load records");
	}
	if (!isObject(data)) throw new Error("Received invalid ticketing records");
	const records = data[key];
	const next = data.nextCursor;
	if (!Array.isArray(records) || !records.every(isRecord)
		|| (next !== null && (typeof next !== "string" || next.length > 256 || !/^[A-Za-z0-9_-]+$/.test(next)))) {
		throw new Error("Received invalid ticketing records");
	}
	return { records, next };
}

function usePagedRecords<T>(url: string, key: "orders" | "tickets", isRecord: (value: unknown) => value is T) {
	const [items, setItems] = useState<T[]>([]);
	const [nextCursor, setNextCursor] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [loaded, setLoaded] = useState(false);
	const [error, setError] = useState("");
	const activeRequest = useRef<AbortController | null>(null);

	const load = useCallback(async (cursor: string | null) => {
		activeRequest.current?.abort();
		const controller = new AbortController();
		activeRequest.current = controller;
		setLoading(true);
		setError("");
		try {
			const { records, next } = await fetchPage(url, key, isRecord, cursor, controller.signal);
			if (controller.signal.aborted) return;
			setItems((previous) => cursor ? [...previous, ...records] : records);
			setNextCursor(next);
			setLoaded(true);
		} catch (cause) {
			if (!controller.signal.aborted) {
				setError(cause instanceof Error ? cause.message : "Could not load records");
			}
		} finally {
			if (!controller.signal.aborted) setLoading(false);
		}
	}, [url, key, isRecord]);

	useEffect(() => {
		const controller = new AbortController();
		activeRequest.current = controller;
		void fetchPage(url, key, isRecord, null, controller.signal).then(
			({ records, next }) => {
				if (controller.signal.aborted) return;
				setItems(records);
				setNextCursor(next);
				setLoaded(true);
				setLoading(false);
			},
			(cause: unknown) => {
				if (controller.signal.aborted) return;
				setError(cause instanceof Error ? cause.message : "Could not load records");
				setLoading(false);
			},
		);
		return () => {
			controller.abort();
			activeRequest.current?.abort();
		};
	}, [url, key, isRecord]);

	return { items, nextCursor, loading, loaded, error, load };
}

function OrderTickets({ orderId }: { orderId: string }) {
	const { items, nextCursor, loading, loaded, error, load } = usePagedRecords(
		`/api/admin/ticketing/orders/${orderId}/tickets`, "tickets", isTicket,
	);
	return (
		<div className={styles.ticketDetails}>
			{items.map((ticket) => (
				<div className={styles.ticketRow} key={ticket.id}>
					<strong>Ticket {ticket.order_ticket_number ?? "—"}</strong>
					<span>{ticket.event_title ?? `Event #${ticket.project_id} (details unavailable)`}</span>
					<span>{[ticket.first_name, ticket.last_name].filter(Boolean).join(" ") || "Name unavailable"}</span>
					<span>Code: {ticket.ticket_code}</span>
					<span>Status: {ticket.status}</span>
				</div>
			))}
			{loaded && items.length === 0 && <p>No tickets have been issued for this order.</p>}
			{error && <p className={styles.errorText} role="alert">{error}</p>}
			{loading && <p>Loading tickets…</p>}
			{!loading && error && !loaded && <button className={styles.actionButton} onClick={() => void load(null)}>Retry</button>}
			{!loading && nextCursor && <button className={styles.actionButton} onClick={() => void load(nextCursor)}>Load more tickets</button>}
		</div>
	);
}

function EmailCandidates({ orderId, onVerified }: { orderId: string; onVerified: () => void }) {
	const [attemptId, setAttemptId] = useState<string | null>(null);
	const [candidates, setCandidates] = useState<string[]>([]);
	const [nextCursor, setNextCursor] = useState<string | null>(null);
	const [loaded, setLoaded] = useState(false);
	const [busy, setBusy] = useState<"search" | "verify" | null>(null);
	const [error, setError] = useState("");

	async function load(cursor: string | null) {
		setBusy("search");
		setError("");
		if (!cursor) {
			setLoaded(false);
			setAttemptId(null);
			setCandidates([]);
			setNextCursor(null);
		}
		try {
			const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
			const result = await fetch(`/api/admin/ticketing/orders/${orderId}/email-candidates${query}`, { cache: "no-store" });
			const data: unknown = await result.json();
			if (!result.ok) throw new Error(isObject(data) && typeof data.error === "string" ? data.error : "Could not search emails");
			if (!isObject(data) || (data.attemptId !== null && (typeof data.attemptId !== "string" || !uuidPattern.test(data.attemptId)))
				|| !Array.isArray(data.candidates) || !data.candidates.every((id: unknown) => typeof id === "string" && uuidPattern.test(id))
				|| (data.nextCursor !== null && (typeof data.nextCursor !== "string" || !uuidPattern.test(data.nextCursor)))) {
				throw new Error("Received invalid email candidates");
			}
			if (cursor && data.attemptId !== attemptId) throw new Error("The email attempt changed; start a new search");
			const pageCandidates: string[] = data.candidates;
			setAttemptId(data.attemptId);
			setCandidates((previous) => cursor ? [...previous, ...pageCandidates] : pageCandidates);
			setNextCursor(data.nextCursor);
			setLoaded(true);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not search emails");
		} finally {
			setBusy(null);
		}
	}

	async function verify(emailId: string) {
		if (!attemptId) {
			setError("No unresolved email attempt is selected.");
			return;
		}
		setBusy("verify");
		setError("");
		try {
			let response: Response;
			try {
				response = await fetch(`/api/admin/ticketing/orders/${orderId}/email-reconciliation`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ attemptId, emailId }),
					cache: "no-store",
				});
			} catch (cause) {
				throw new Error("Could not verify or record the outcome. Refresh and check before trying again.", { cause });
			}
			let data: unknown;
			try {
				data = await response.json();
			} catch (cause) {
				throw new Error("Could not verify or record the outcome. Refresh and check before trying again.", { cause });
			}
			if (!response.ok) throw new Error(isObject(data) && typeof data.error === "string" ? data.error : "Could not verify email");
			if (!isObject(data) || (data.result !== "updated" && data.result !== "already_current")) {
				throw new Error("Could not verify or record the outcome. Refresh and check before trying again.");
			}
			onVerified();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not verify email");
		} finally {
			setBusy(null);
		}
	}

	return <div className={styles.ticketDetails}>
		<p>Search Resend for emails to this buyer. Matches are only candidates, not proof of acceptance; verification is still required. No email will be sent.</p>
		<button className={styles.actionButton} disabled={busy !== null} onClick={() => void load(null)}>Find email candidates</button>
		{busy === "search" && <p>Searching emails…</p>}
		{busy === "verify" && <p>Verifying email acceptance…</p>}
		{error && <p className={styles.errorText} role="alert">{error}</p>}
		{loaded && !attemptId && <p>No unresolved email attempt found.</p>}
		{loaded && attemptId && <>
			<p>Unresolved attempt: {attemptId}</p>
			{candidates.length === 0 && <p>No candidates found in the pages searched. This does not prove an email was not sent.</p>}
			{candidates.map((id) => <div key={id}>
				<p>Candidate email ID: {id}</p>
				<button className={styles.actionButton} disabled={busy !== null} onClick={() => void verify(id)}>Verify acceptance</button>
			</div>)}
			{nextCursor && <button className={styles.actionButton} disabled={busy !== null} onClick={() => void load(nextCursor)}>Search more emails</button>}
		</>}
	</div>;
}

function CapacityRefundCandidates({ orderId }: { orderId: string }) {
	const [refundId, setRefundId] = useState<string | null>(null);
	const [candidates, setCandidates] = useState<string[]>([]);
	const [nextCursor, setNextCursor] = useState<string | null>(null);
	const [loaded, setLoaded] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	async function search(cursor: string | null) {
		setBusy(true);
		setError("");
		if (!cursor) {
			setLoaded(false);
			setRefundId(null);
			setCandidates([]);
			setNextCursor(null);
		}
		try {
			const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
			const response = await fetch(`/api/admin/ticketing/orders/${orderId}/capacity-refund-candidates${query}`, { cache: "no-store" });
			const data: unknown = await response.json();
			if (!response.ok) throw new Error(isObject(data) && typeof data.error === "string" ? data.error : "Could not search refunds");
			if (!isObject(data) || (data.refundId !== null && (typeof data.refundId !== "string" || !uuidPattern.test(data.refundId)))
				|| !Array.isArray(data.candidates)
				|| !data.candidates.every((id: unknown) => typeof id === "string" && /^re_[A-Za-z0-9_]+$/.test(id))
				|| (data.nextCursor !== null && (typeof data.nextCursor !== "string" || !/^re_[A-Za-z0-9_]+$/.test(data.nextCursor)))
				|| (data.refundId === null && (data.candidates.length !== 0 || data.nextCursor !== null))) {
				throw new Error("Received invalid refund candidates");
			}
			if (cursor && data.refundId !== refundId) throw new Error("The refund reservation changed; start a new search");
			const pageCandidates: string[] = data.candidates;
			setRefundId(data.refundId);
			setCandidates((previous) => cursor ? [...previous, ...pageCandidates] : pageCandidates);
			setNextCursor(data.nextCursor);
			setLoaded(true);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Could not search refunds");
		} finally {
			setBusy(false);
		}
	}

	return <div className={styles.ticketDetails}>
		<p>Search Stripe test mode for possible refunds. A match still needs verification; no match does not prove a refund was never sent or that a delayed request cannot arrive. This search does not create or update a refund.</p>
		<button className={styles.actionButton} disabled={busy} onClick={() => void search(null)}>Find refund candidates</button>
		{busy && <p>Searching refunds…</p>}
		{error && <p className={styles.errorText} role="alert">{error}</p>}
		{loaded && !refundId && <p>No capacity refund reservation found.</p>}
		{loaded && refundId && <>
			<p>Refund reservation: {refundId}</p>
			{candidates.length === 0 && <p>No candidates found in the pages searched.</p>}
			{candidates.map((id) => <p key={id}>Candidate Stripe refund ID: {id}</p>)}
			{nextCursor && <button className={styles.actionButton} disabled={busy} onClick={() => void search(nextCursor)}>Search more refunds</button>}
		</>}
	</div>;
}

function OrderRow({ order }: { order: Order }) {
	const [open, setOpen] = useState(false);
	const [verified, setVerified] = useState(false);
	const amount = new Intl.NumberFormat("en-US", { style: "currency", currency: order.currency }).format(order.amount_total / 100);
	const emailStatus = verified ? "refresh for current status"
		: order.ticket_email_status === "accepted" ? "accepted by provider" : order.ticket_email_status;
	let refundStatus: string | null = null;
	if (order.capacity_refund) {
		const refund = order.capacity_refund;
		refundStatus = refund.status === "reserved" ? "Reserved; not submitted"
			: refund.status === "unknown" ? "Outcome unknown; review required"
			: refund.status === "pending" && refund.stripe_status === "requires_action" ? "Action required"
			: refund.status === "pending" ? "Pending"
			: refund.status === "succeeded" ? "Succeeded"
			: `${refund.status === "failed" ? "Failed" : "Canceled"}; review required`;
	} else if (order.status === "capacity_exceeded") {
		refundStatus = order.capacity_refund === undefined ? "Status unavailable"
			: order.amount_total === 0 ? "No payment to refund" : "Not reserved; review required";
	}
	return (
		<details className={styles.ticketOrder} onToggle={(event) => setOpen(event.currentTarget.open)}>
			<summary>
				<strong>{order.user_email}</strong> · {order.quantity} {order.quantity === 1 ? "ticket" : "tickets"} · {amount}
				<span>Order: {order.status} · Email: {emailStatus} · {new Date(order.created_at).toLocaleString()}</span>
				{refundStatus && <span>Sold-out refund: {refundStatus}</span>}
			</summary>
			{open && <>
				<OrderTickets orderId={order.id} />
				{order.capacity_refund && <CapacityRefundCandidates orderId={order.id} />}
				{verified && <p role="status">Email acceptance verified. Refresh to see the current order status; delivery is not confirmed.</p>}
				{!verified && (order.ticket_email_status === "pending" || order.ticket_email_status === "unknown")
					&& <EmailCandidates orderId={order.id} onVerified={() => setVerified(true)} />}
			</>}
		</details>
	);
}

function CapacityRefundQueue() {
	const { items, nextCursor, loading, loaded, error, load } = usePagedRecords(
		"/api/admin/ticketing/capacity-refunds", "orders", isCapacityOrder,
	);
	return <div className={styles.ticketDetails}>
		<p>Paid sold-out orders remain here until their full refund succeeds. No refund is created from this list.</p>
		{items.map((order) => <OrderRow key={order.id} order={order} />)}
		{loaded && items.length === 0 && <p>No paid sold-out orders awaiting refund.</p>}
		{error && <p className={styles.errorText} role="alert">{error}</p>}
		{loading && <p>Loading sold-out orders…</p>}
		{!loading && error && !loaded && <button className={styles.actionButton} onClick={() => void load(null)}>Retry</button>}
		{!loading && nextCursor && <button className={styles.actionButton} onClick={() => void load(nextCursor)}>Load more sold-out orders</button>}
	</div>;
}

export default function TicketOrders() {
	const [queueOpen, setQueueOpen] = useState(false);
	const { items, nextCursor, loading, loaded, error, load } = usePagedRecords(
		"/api/admin/ticketing/orders", "orders", isOrder,
	);
	return (
		<section aria-label="Ticketing orders">
			<p>New ticketing orders are shown here. Historical orders have not been migrated yet. Refunds and email retries are not available yet.</p>
			<details className={styles.ticketOrder} onToggle={(event) => setQueueOpen(event.currentTarget.open)}>
				<summary>Paid sold-out orders awaiting refund</summary>
				{queueOpen && <CapacityRefundQueue />}
			</details>
			{items.map((order) => <OrderRow key={order.id} order={order} />)}
			{loaded && items.length === 0 && <p>No ticketing orders found.</p>}
			{error && <p className={styles.errorText} role="alert">{error}</p>}
			{loading && <p>Loading orders…</p>}
			{!loading && error && !loaded && <button className={styles.actionButton} onClick={() => void load(null)}>Retry</button>}
			{!loading && nextCursor && <button className={styles.actionButton} onClick={() => void load(nextCursor)}>Load more orders</button>}
		</section>
	);
}
