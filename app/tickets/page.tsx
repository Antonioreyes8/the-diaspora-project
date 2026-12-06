import TicketShop from "./ticketShop";
import { getTicketEvents } from "@/lib/tickets/catalog";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
	const storefrontUrl = process.env.TICKETING_STOREFRONT_URL;
	if (storefrontUrl) {
		if (!URL.canParse(storefrontUrl)) throw new Error("Invalid ticketing storefront URL.");
		const url = new URL(storefrontUrl);
		if (url.protocol !== "https:" || url.username || url.password
			|| url.pathname !== "/" || url.search || url.hash
			|| ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
			throw new Error("Invalid ticketing storefront URL.");
		}
		redirect(url.origin);
	}
	const serviceUrl = process.env.TICKETING_SERVICE_URL;
	if (process.env.NODE_ENV === "development" && serviceUrl) {
		if (!URL.canParse(serviceUrl)) throw new Error("Invalid ticketing service URL.");
		const url = new URL(serviceUrl);
		const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
		if (local) {
			if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
				|| url.pathname !== "/" || url.search || url.hash) {
				throw new Error("Invalid local ticketing service URL.");
			}
			redirect(url.origin);
		}
	}
	const events = await getTicketEvents();
	return <TicketShop events={events} />;
}
