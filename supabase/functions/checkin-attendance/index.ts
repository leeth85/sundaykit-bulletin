// Supabase Edge Function: checkin-attendance
// Handles real-time NFC / 1-Tap attendance check-ins (deduplicated per device & service date)
// and PIN-protected live attendance listing for Pastor Admin.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server Supabase env vars missing" }, 500);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const body = await req.json();
    const action = String(body.action || "checkin");
    const slug = String(body.slug || "").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    const serviceDate = String(body.serviceDate || "").trim();

    if (!slug || !serviceDate) {
      return jsonResponse({ error: "Missing slug or serviceDate" }, 400);
    }

    if (action === "list") {
      // Pastor-only live attendance list
      const pin = String(body.pin || "").trim();
      const { data: secretRow } = await adminClient
        .schema("private")
        .from("church_admin_secrets")
        .select("admin_pin")
        .eq("church_slug", slug)
        .maybeSingle();

      if (pin !== (secretRow?.admin_pin || "1234")) {
        return jsonResponse({ error: "INVALID_PIN" }, 403);
      }

      const { data: rows, error } = await adminClient
        .from("church_attendance")
        .select("id, attendee_name, is_named, party_count, source, checked_in_at")
        .eq("church_slug", slug)
        .eq("service_date", serviceDate)
        .order("checked_in_at", { ascending: false });

      if (error) throw error;
      return jsonResponse({ ok: true, entries: rows || [] });
    }

    // Public 1-tap / NFC check-in upsert (deduplicated per device_id + service_date)
    const deviceId = String(body.deviceId || "").trim();
    if (!deviceId) {
      return jsonResponse({ error: "Missing deviceId" }, 400);
    }

    const attendeeName = String(body.name || "Anonymous Tap").trim().slice(0, 80) || "Anonymous Tap";
    const isNamed = Boolean(body.isNamed);
    const partyCount = Math.min(20, Math.max(1, parseInt(String(body.count || 1), 10) || 1));
    const source = String(body.source || "NFC Auto-Tap").slice(0, 40);

    const { error } = await adminClient.from("church_attendance").upsert(
      {
        church_slug: slug,
        service_date: serviceDate,
        device_id: deviceId,
        attendee_name: attendeeName,
        is_named: isNamed,
        party_count: partyCount,
        source,
      },
      { onConflict: "church_slug,service_date,device_id" }
    );

    if (error) throw error;
    return jsonResponse({ ok: true });
  } catch (err) {
    console.error("checkin-attendance error:", err);
    return jsonResponse({ error: "INTERNAL_ERROR", message: String(err) }, 500);
  }
});
