/**
 * File: next.config.ts
 * Purpose: Next.js configuration file for build and runtime settings.
 * Responsibilities:
 *   - Configure image domains for remote loading
 *   - Set up Next.js build options
 * Key Concepts:
 *   - Next.js configuration object
 * Dependencies:
 *   - None
 * How It Fits:
 *   - Used by Next.js build system for application configuration
 */

import path from "path";

/** @type {import('next').NextConfig} */
const nextConfig = {
	async redirects() {
		return [{ source: "/tickets/:path*", destination: "/ticketing", permanent: true }];
	},
	async rewrites() {
		const origin = process.env.NODE_ENV === "development" && process.env.TICKETING_SERVICE_URL
			? process.env.TICKETING_SERVICE_URL
			: "https://diaspora-ticketing.vercel.app";
		const url = new URL(origin);
		const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
		if ((url.protocol !== "https:" && !(local && url.protocol === "http:"))
			|| url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
			throw new Error("Invalid ticketing service URL.");
		}
		return [
			{ source: "/ticketing", destination: `${url.origin}/ticketing` },
			{ source: "/ticketing/:path*", destination: `${url.origin}/ticketing/:path*` },
		];
	},
	turbopack: {
		root: path.resolve(__dirname),
	},
	images: {
		remotePatterns: [
			{
				protocol: "https",
				hostname: "sshdocgpnnptiftcccei.supabase.co",
			},
		],
	},
};

module.exports = nextConfig;
