import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase
    .from("projects")
    .select("id, slug, title, description, img, event_date, location")
    .eq("visibility_status", "visible")
    .gte("event_date", new Date().toISOString())
    .order("event_date", { ascending: true });

  if (error) {
    console.error("Could not load public events:", error);
    return Response.json({ error: "Could not load events" }, { status: 500 });
  }

  return Response.json({ events: data });
}