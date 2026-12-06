import { redirect } from "next/navigation";
import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSuperAdmin } from "@/lib/auth/authorization";
import styles from "../admin.module.css";
import TicketOrders from "./TicketOrders";
import AdminNav from "../AdminNav";

export default async function AdminTicketsPage() {
	const supabase = await createSupabaseServerClient();
	const { data: { user } } = await supabase.auth.getUser();
	if (!user || !(await isSuperAdmin(user, supabase))) {
		redirect("/dashboard/profile");
	}

	return (
		<div className={styles.adminContainer}>
			<div className={styles.adminHeader}>
				<h1 className={styles.adminTitle}>Admin</h1>
				<Link href="/dashboard/profile">Back to profile</Link>
			</div>
			<AdminNav active="orders" />
			<TicketOrders />
		</div>
	);
}
