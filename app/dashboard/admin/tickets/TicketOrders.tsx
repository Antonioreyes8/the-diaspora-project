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
	event_ids: number[];
	payment_mode: "test" | "live" | null;
	refund_available: boolean;
	capacity_refund?: { status: string; stripe_status: string | null } | null;
	sold_out_notification_status?: "pending" | "accepted" | "failed" | "unknown" | null;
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
	paid_amount?: number | null;
	refunds?: { id: string; amount: number; status: string }[];
};

type HistoricalOrder = Omit<Order, "ticket_email_status" | "event_ids" | "payment_mode" | "refund_available"> & {
	tickets: Array<Pick<Ticket, "id" | "project_id" | "ticket_code" | "status" | "first_name" | "last_name">>;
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
		&& Array.isArray(value.event_ids) && value.event_ids.every((id: unknown) =>
			typeof id === "number" && Number.isSafeInteger(id) && id > 0)
		&& (value.payment_mode === null || value.payment_mode === "test" || value.payment_mode === "live")
		&& typeof value.refund_available === "boolean"
		&& (value.sold_out_notification_status === undefined || value.sold_out_notification_status === null
			|| (typeof value.sold_out_notification_status === "string"
				&& ["pending", "accepted", "failed", "unknown"].includes(value.sold_out_notification_status)))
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
		&& (value.paid_amount === undefined || value.paid_amount === null
			|| (typeof value.paid_amount === "number" && Number.isSafeInteger(value.paid_amount) && value.paid_amount >= 0))
		&& (value.refunds === undefined || (Array.isArray(value.refunds) && value.refunds.every((refund: unknown) =>
			isObject(refund) && typeof refund.id === "string" && uuidPattern.test(refund.id)
			&& typeof refund.amount === "number" && Number.isSafeInteger(refund.amount) && refund.amount > 0
			&& typeof refund.status === "string"
			&& ["reserved", "unknown", "pending", "succeeded", "failed", "canceled"].includes(refund.status))))
		&& (value.first_name === null || typeof value.first_name === "string")
		&& (value.last_name === null || typeof value.last_name === "string");
}

function isCapacityOrder(value: unknown): value is Order {
	return isOrder(value) && value.status === "capacity_exceeded"
		&& value.amount_total > 0 && value.capacity_refund !== undefined;
}

function isEmailAttentionOrder(value: unknown): value is Order {
	return isOrder(value) && value.status === "fulfilled"
		&& ["pending", "failed", "unknown"].includes(value.ticket_email_status);
}

function isHistoricalOrder(value: unknown): value is HistoricalOrder {
	return isObject(value) && isOrder({ ...value, ticket_email_status: "historical", event_ids: [], payment_mode: null, refund_available: false })
		&& Array.isArray(value.tickets) && value.tickets.every((ticket: unknown) =>
			isObject(ticket) && typeof ticket.id === "string" && uuidPattern.test(ticket.id)
			&& typeof ticket.project_id === "number" && Number.isSafeInteger(ticket.project_id)
			&& typeof ticket.ticket_code === "string" && typeof ticket.status === "string"
			&& (ticket.first_name === null || typeof ticket.first_name === "string")
			&& (ticket.last_name === null || typeof ticket.last_name === "string"));
}

type EventDate = { id: number; title: string; event_date: string | null };
type Period = "upcoming" | "past";

function isEventDate(event: unknown): event is EventDate {
	return isObject(event) && typeof event.id === "number" && Number.isSafeInteger(event.id)
		&& typeof event.title === "string" && (event.event_date === null
			|| (typeof event.event_date === "string" && !Number.isNaN(Date.parse(event.event_date))));
}

function useEventDates(ids: number[]) {
	const key = JSON.stringify([...new Set(ids)].sort((a, b) => a - b));
	const [result, setResult] = useState<{ key: string; events: EventDate[]; error: string } | null>(null);
	useEffect(() => {
		const controller = new AbortController();
		const ids: number[] = JSON.parse(key);
		const batches = Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) => ids.slice(index * 100, index * 100 + 100));
		void Promise.all(batches.map(async (batch) => {
			const response = await fetch("/api/admin/ticketing/event-dates", {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify(batch), cache: "no-store", signal: controller.signal,
			});
			const body: unknown = await response.json();
			if (!response.ok || !isObject(body) || !Array.isArray(body.events) || !body.events.every(isEventDate)) {
				throw new Error("Could not load event dates.");
			}
			return body.events.filter(isEventDate);
		})).then((batches) => {
			if (!controller.signal.aborted) setResult({ key, events: batches.flat(), error: "" });
		}).catch(() => {
			if (!controller.signal.aborted) setResult({ key, events: [], error: "Could not load event dates. Refresh to try again." });
		});
		return () => controller.abort();
	}, [key]);
	return result?.key === key ? result : null;
}

export function matchesPeriod(ids: number[], events: EventDate[], period: Period, now = Date.now()) {
	if (!ids.length) return true;
	return ids.some((id) => {
		const date = events.find((event) => event.id === id)?.event_date;
		if (!date) return true;
		return period === "upcoming" ? Date.parse(date) > now : Date.parse(date) <= now;
	});
}

function dateUnavailable(ids: number[], events: EventDate[]) {
	return !ids.length || ids.some((id) => !events.find((event) => event.id === id)?.event_date);
}

async function fetchPage<T>(
	url: string,
	key: "orders" | "tickets",
	isRecord: (value: unknown) => value is T,
	cursor: string | null,
	signal: AbortSignal,
) {
	const query = cursor ? `${url.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}` : "";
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

function VerifyProviderRecord({ path, field, label, pattern, onVerified }: {
	path: string;
	field: "stripeRefundId" | "emailId";
	label: string;
	pattern: RegExp;
	onVerified?: () => void;
}) {
	const [value, setValue] = useState("");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");

	async function verify() {
		const id = value.trim();
		if (!pattern.test(id)) {
			setMessage(`Enter a valid ${label}.`);
			return;
		}
		setBusy(true);
		setMessage("");
		try {
			const response = await fetch(path, {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ [field]: id }), cache: "no-store",
			});
			const data: unknown = await response.json();
			if (!response.ok || !isObject(data) || (data.result !== "updated" && data.result !== "already_current")) {
				throw new Error("Could not verify the outcome.");
			}
			setMessage("Outcome verified and recorded. Refresh to see the current status.");
			onVerified?.();
		} catch {
			setMessage("Outcome could not be verified. Refresh and review before trying again.");
		} finally {
			setBusy(false);
		}
	}

	return <div>
		<label>{label} <input value={value} onChange={(event) => setValue(event.target.value)} disabled={busy} /></label>
		<button className={styles.actionButton} disabled={busy} onClick={() => void verify()}>Verify {label}</button>
		{message && <p role="status">{message}</p>}
	</div>;
}

function TicketRefundVerification({ orderId, ticketId, refundId }: { orderId: string; ticketId: string; refundId: string }) {
	return <div>
		<p>Find the refund in Stripe and enter its ID. A missing refund does not prove it cannot arrive later.</p>
		<VerifyProviderRecord path={`/api/admin/ticketing/orders/${orderId}/tickets/${ticketId}/refunds/${refundId}/reconciliation`}
			field="stripeRefundId" label="Stripe refund ID" pattern={/^re_[A-Za-z0-9_]+$/} />
	</div>;
}

function TicketRefund({ orderId, ticket }: { orderId: string; ticket: Ticket }) {
	const [refundId, setRefundId] = useState<string | null>(null);
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	async function submit(existing?: { id: string; amount: number }) {
		if (busy || refundId) return;
		const cents = existing?.amount ?? ticket.paid_amount;
		if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents <= 0) {
			setMessage("There is no verified payment available to refund for this ticket.");
			return;
		}
		const formatted = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
		if (!window.confirm(`Refund ${formatted} for this ticket? A successful refund invalidates the ticket.`)) return;
		const id = existing?.id ?? crypto.randomUUID();
		setRefundId(id);
		setBusy(true);
		setMessage("");
		try {
			const response = await fetch(`/api/admin/ticketing/orders/${orderId}/tickets/${ticket.id}/refund`, {
				method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
				body: JSON.stringify({ refundId: id, amount: cents }),
			});
			const result: unknown = await response.json();
			if (!response.ok || !isObject(result) || (result.result !== "updated" && result.result !== "already_current")) {
				throw new Error("Refund outcome could not be confirmed.");
			}
			setMessage("Refund outcome recorded. Refresh to see its current status.");
		} catch {
			setMessage("Refund outcome could not be confirmed. Refresh and review the refund before trying again.");
		} finally {
			setBusy(false);
		}
	}
	return <div>
		{ticket.refunds?.map((refund) => <div key={refund.id}>
			<p>Refund {refund.id}: {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(refund.amount / 100)} · {refund.status}</p>
			{refund.status === "reserved" && <button className={styles.actionButton} disabled={busy || refundId !== null}
				onClick={() => void submit(refund)}>Continue reserved refund</button>}
			{refund.status === "reserved" && <p>Only the admin who created this reservation can continue it.</p>}
			{refund.status !== "reserved" && <TicketRefundVerification orderId={orderId} ticketId={ticket.id} refundId={refund.id} />}
		</div>)}
		{!ticket.refunds?.length && ticket.paid_amount != null && ticket.paid_amount > 0 &&
			<button className={styles.actionButton} disabled={busy || refundId !== null} onClick={() => void submit()}>
				{busy ? "Starting refund…" : "Refund ticket"}
			</button>}
		{!ticket.refunds?.length && ticket.paid_amount === 0 && <p>No payment to refund for this ticket.</p>}
		{!ticket.refunds?.length && ticket.paid_amount == null && <p>Ticket payment amount unavailable; refunds are disabled.</p>}
		{refundId && <p>Refund request: {refundId}</p>}
		{message && <p role="status">{message}</p>}
	</div>;
}

function OrderTickets({ order }: { order: Order }) {
	const orderId = order.id;
	const { items, nextCursor, loading, loaded, error, load } = usePagedRecords(
		`/api/admin/ticketing/orders/${orderId}/tickets`, "tickets", isTicket,
	);
	return (
		<>
			{items.map((ticket) => (
				<div className={styles.ticketRow} key={ticket.id}>
					<strong>Ticket {ticket.order_ticket_number ?? "—"}</strong>
					<span>{ticket.event_title ?? `Event #${ticket.project_id} (details unavailable)`}</span>
					<span>{[ticket.first_name, ticket.last_name].filter(Boolean).join(" ") || "Name unavailable"}</span>
					<span>Code: {ticket.ticket_code}</span>
					<span>Status: {ticket.status}</span>
					{ticket.paid_amount != null && <span>Paid: {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(ticket.paid_amount / 100)}</span>}
					{order.status === "fulfilled" && uuidPattern.test(ticket.id) && order.refund_available && order.payment_mode
						&& <TicketRefund orderId={orderId} ticket={ticket} />}
				</div>
			))}
			{loaded && items.length === 0 && <p>No tickets have been issued for this order.</p>}
			{!order.refund_available && <p>Refunds are unavailable for this order in the current payment mode.</p>}
			{error && <p className={styles.errorText} role="alert">{error}</p>}
			{loading && <p>Loading tickets…</p>}
			{!loading && error && !loaded && <button className={styles.actionButton} onClick={() => void load(null)}>Retry</button>}
			{!loading && nextCursor && <button className={styles.actionButton} onClick={() => void load(nextCursor)}>Load more tickets</button>}
		</>
	);
}

function OrderRow({ order, events, missingDate, onUpdated }: {
	order: Order; events: EventDate[]; missingDate: boolean; onUpdated: () => void;
}) {
	const [open, setOpen] = useState(false);
	const [verified, setVerified] = useState(false);
	const [refundVerified, setRefundVerified] = useState(false);
	const [retryBusy, setRetryBusy] = useState(false);
	const [retryMessage, setRetryMessage] = useState("");
	const [retryAttempted, setRetryAttempted] = useState(false);
	async function retryEmail() {
		if (retryBusy || retryAttempted) return;
		if (!window.confirm(`Resend the ticket email to ${order.user_email}?`)) return;
		setRetryBusy(true);
		setRetryAttempted(true);
		try {
			const response = await fetch(`/api/admin/ticketing/orders/${order.id}/email-retry`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ attemptId: crypto.randomUUID() }),
				cache: "no-store",
			});
			const result: unknown = await response.json();
			if (!response.ok || !isObject(result) || (result.result !== "accepted" && result.result !== "already_exists")) {
				throw new Error("Email retry could not be confirmed. Refresh the order and review its status before trying again.");
			}
			setRetryMessage(result.result === "accepted"
				? "Email accepted by the provider. Refresh to see the current order status; delivery is not confirmed."
				: "This attempt already exists. Refresh and review the current order status.");
			onUpdated();
		} catch {
			setRetryMessage("Email retry could not be confirmed. Refresh the order and review its status before trying again.");
		} finally {
			setRetryBusy(false);
		}
	}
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
				<span>{order.event_ids.map((id) => events.find((event) => event.id === id)?.title ?? `Event #${id}`).join(" · ") || "Event details unavailable"}</span>
				<span>{order.payment_mode ? `${order.payment_mode === "live" ? "Live" : "Test"} order · ` : "Payment mode unavailable · "}Order: {order.status} · Email: {emailStatus} · {new Date(order.created_at).toLocaleString()}</span>
				{missingDate && <span>Event date unavailable · review required</span>}
				{refundStatus && <span>Sold-out refund: {refundStatus}</span>}
				{(order.status === "capacity_exceeded" || order.status === "refunded")
					&& <span>Sold-out notice: {order.sold_out_notification_status === "accepted"
						? "accepted by provider" : order.sold_out_notification_status ?? "not recorded; review required"}</span>}
			</summary>
			{open && <div className={styles.ticketDetails}>
				<OrderTickets order={order} />
				{order.capacity_refund && order.refund_available && !refundVerified && <div>
					<p>Find the refund in Stripe. A missing refund does not prove it cannot arrive later.</p>
					<VerifyProviderRecord path={`/api/admin/ticketing/orders/${order.id}/capacity-refund-reconciliation`}
						field="stripeRefundId" label="Stripe refund ID" pattern={/^re_[A-Za-z0-9_]+$/}
						onVerified={() => setRefundVerified(true)} />
				</div>}
				{refundVerified && <p role="status">Refund outcome verified and recorded. Refresh to see the current status.</p>}
				{verified && <p role="status">Email acceptance verified. Refresh to see the current order status; delivery is not confirmed.</p>}
				{order.sold_out_notification_status === "failed" &&
					<p>Contact the buyer manually about this sold-out order.</p>}
				{!verified && (order.ticket_email_status === "pending" || order.ticket_email_status === "unknown")
					&& <div>
						<p>Find the email in Resend. A missing email does not prove it was not sent.</p>
						<VerifyProviderRecord path={`/api/admin/ticketing/orders/${order.id}/email-reconciliation`}
							field="emailId" label="Resend email ID" pattern={uuidPattern} onVerified={() => setVerified(true)} />
					</div>}
				{order.status === "fulfilled" && ["accepted", "failed"].includes(order.ticket_email_status) && <>
					<button className={styles.actionButton} disabled={retryBusy || retryAttempted} onClick={() => void retryEmail()}>
						{retryBusy ? "Sending email…" : "Resend ticket email"}
					</button>
					{retryMessage && <p role="status">{retryMessage}</p>}
				</>}
			</div>}
		</details>
	);
}

function HistoricalOrders() {
	const { items, nextCursor, loading, loaded, error, load } = usePagedRecords(
		"/api/admin/ticketing/historical-orders", "orders", isHistoricalOrder,
	);
	const dates = useEventDates(items.flatMap((order) => order.tickets.map((ticket) => ticket.project_id)));
	const visible = items;
	return <div className={styles.ticketDetails}>
		<p>Imported from the previous ticket system · View only</p>
		{visible.map((order) => <details className={styles.ticketOrder} key={order.id}>
			<summary>
				<strong>{order.user_email}</strong> · {order.quantity} {order.quantity === 1 ? "ticket" : "tickets"} ·{" "}
				{new Intl.NumberFormat("en-US", { style: "currency", currency: order.currency }).format(order.amount_total / 100)}
				<span>Order: {order.status} · {new Date(order.created_at).toLocaleString()}</span>
				{dates && dateUnavailable(order.tickets.map((ticket) => ticket.project_id), dates.events)
					&& <span>Event date unavailable · review required</span>}
			</summary>
			<div className={styles.ticketDetails}>
				<div className={styles.historicalTickets}>
					{order.tickets.map((ticket) => <p key={ticket.id}>
						{ticket.first_name} {ticket.last_name} · {dates?.events.find((event) => event.id === ticket.project_id)?.title ?? `Event #${ticket.project_id}`} · {ticket.ticket_code} · {ticket.status}
					</p>)}
					{order.tickets.length === 0 && <p>No tickets recorded for this order.</p>}
				</div>
			</div>
		</details>)}
		{loaded && visible.length === 0 && <p>No imported orders in the loaded records.</p>}
		{dates?.error && <p className={styles.errorText} role="alert">{dates.error}</p>}
		{error && <p className={styles.errorText} role="alert">{error}</p>}
		{loading && <p>Loading historical orders…</p>}
		{!loading && error && !loaded && <button className={styles.actionButton} onClick={() => void load(null)}>Retry</button>}
		{!loading && nextCursor && <button className={styles.actionButton} onClick={() => void load(nextCursor)}>Load more historical orders</button>}
	</div>;
}

function CurrentOrders({ filter, period }: { filter: "all" | "capacity" | "email"; period: Period }) {
	const url = `/api/admin/ticketing/orders${filter === "all" ? "" : `?attention=${filter}`}`;
	const { items, nextCursor, loading, loaded, error, load } = usePagedRecords(
		url, "orders", filter === "capacity" ? isCapacityOrder : filter === "email" ? isEmailAttentionOrder : isOrder,
	);
	const dates = useEventDates(items.flatMap((order) => order.event_ids));
	const visible = dates && !dates.error ? items.filter((order) => matchesPeriod(order.event_ids, dates.events, period)) : [];
	return <>
		{filter === "capacity" && <p>Paid sold-out orders remain here until their full refund succeeds. No refund is created from this list.</p>}
		{filter === "email" && <p>Pending emails may still be processing.</p>}
		{visible.map((order) => <OrderRow key={order.id} order={order} events={dates?.events ?? []} missingDate={dateUnavailable(order.event_ids, dates?.events ?? [])} onUpdated={() => void load(null)} />)}
		{loaded && dates && !dates.error && visible.length === 0 && <p>No matching orders in the loaded records.</p>}
		{dates?.error && <p className={styles.errorText} role="alert">{dates.error}</p>}
		{error && <p className={styles.errorText} role="alert">{error}</p>}
		{loading && <p>Loading orders…</p>}
		{!loading && error && !loaded && <button className={styles.actionButton} onClick={() => void load(null)}>Retry</button>}
		{!loading && nextCursor && <button className={styles.actionButton} onClick={() => void load(nextCursor)}>Load more orders</button>}
	</>;
}

export default function TicketOrders() {
	const [filter, setFilter] = useState<"all" | "capacity" | "email">("all");
	const [period, setPeriod] = useState<Period>("upcoming");
	return (
		<section aria-label="Ticketing orders">
			<h2 className={styles.sectionHeading}>Ticket orders</h2>
			<p className={styles.sectionDescription}>Browse orders by event date. Orders with unavailable dates appear in both views for review.</p>
			<div className={styles.periodTabs} aria-label="Order event period">
				<button type="button" aria-pressed={period === "upcoming"} onClick={() => setPeriod("upcoming")}>Upcoming events</button>
				<button type="button" aria-pressed={period === "past"} onClick={() => setPeriod("past")}>Past events</button>
			</div>
			<label className={styles.orderFilter}>Show{" "}
				<select value={filter} onChange={(event) => {
					const value = event.target.value;
					if (value === "all" || value === "capacity" || value === "email") setFilter(value);
				}}>
					<option value="all">All orders</option>
					<option value="capacity">Paid sold-out orders awaiting refund</option>
					<option value="email">Ticket emails needing review</option>
				</select>
			</label>
			<h3 className={styles.subheading}>Ticketing orders</h3>
			<CurrentOrders key={filter} filter={filter} period={period} />
			{filter === "all" && period === "past" && <section>
				<h3 className={styles.subheading}>Imported orders</h3>
				<HistoricalOrders />
			</section>}
		</section>
	);
}
