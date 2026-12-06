import TicketShop from "./ticketShop";
import { getTicketEvents } from "@/lib/tickets/catalog";
import { ticketingStorefrontUrl } from "@/lib/tickets/storefront";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
	const storefrontUrl = ticketingStorefrontUrl();
	if (storefrontUrl) redirect(storefrontUrl);
	const events = await getTicketEvents();
	return <TicketShop events={events} />;
}
