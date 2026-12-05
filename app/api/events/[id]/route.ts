import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const { id: rawId } = await params;
	const id = Number(rawId);
	if (!/^[1-9]\d*$/.test(rawId) || !Number.isSafeInteger(id)) {
		return Response.json({ error: "Invalid event ID" }, { status: 400 });
	}

	const supabase = await createSupabaseServerClient();
	const { data, error } = await supabase
		.from("projects")
		.select("id, slug, title, description, img, event_date, location")
		.eq("id", id)
		.eq("visibility_status", "visible")
		.not("event_date", "is", null)
		.maybeSingle();

	if (error) {
		console.error("Could not load public event:", error);
		return Response.json({ error: "Could not load event" }, { status: 500 });
	}
	if (!data) {
		return Response.json({ error: "Event not found" }, { status: 404 });
	}

	return Response.json(
		{ event: data },
		{ headers: { "Cache-Control": "no-store" } },
	);
}
