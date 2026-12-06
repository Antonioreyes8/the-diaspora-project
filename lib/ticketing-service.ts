import "server-only";

export function ticketingServiceOrigin(serviceUrl: string): string {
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
		throw new Error("Invalid ticketing service URL");
	}
	return base.origin;
}
