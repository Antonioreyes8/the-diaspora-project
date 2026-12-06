export function ticketingStorefrontUrl(): string | null {
	const configured = process.env.TICKETING_STOREFRONT_URL;
	if (configured) {
		if (!URL.canParse(configured)) throw new Error("Invalid ticketing storefront URL.");
		const url = new URL(configured);
		if (url.protocol !== "https:" || url.username || url.password
			|| !["/", "/ticketing", "/ticketing/"].includes(url.pathname) || url.search || url.hash
			|| ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
			throw new Error("Invalid ticketing storefront URL.");
		}
		return `${url.origin}${url.pathname === "/" ? "" : "/ticketing"}`;
	}
	if (process.env.NODE_ENV === "production") return "https://thediasporaproject.org/ticketing";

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
			return `${url.origin}/ticketing`;
		}
	}
	return null;
}
