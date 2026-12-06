import Link from "next/link";
import styles from "./admin.module.css";

export default function AdminNav({ active }: { active: "access" | "orders" }) {
	return <nav className={styles.tabList} aria-label="Admin sections">
		<Link href="/dashboard/admin" className={styles.tabButton} aria-current={active === "access" ? "page" : undefined}>Access management</Link>
		<Link href="/dashboard/admin/tickets" className={styles.tabButton} aria-current={active === "orders" ? "page" : undefined}>Ticket orders</Link>
	</nav>;
}
