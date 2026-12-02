// Supabase Edge Function: publish-bulletin
// Verifies Pastor PIN and saves the edited SundayKit bulletin live to Postgres for all congregation phones.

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
    const slug = String(body.slug || "").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    const pin = String(body.pin || "").trim();
    const bulletin = body.bulletin;

    if (!slug || !pin || !bulletin || typeof bulletin !== "object") {
      return jsonResponse({ error: "Missing slug, pin, or bulletin payload" }, 400);
    }

    const { data: secretRow } = await adminClient
      .schema("private")
      .from("church_admin_secrets")
      .select("admin_pin")
      .eq("church_slug", slug)
      .maybeSingle();

    const expectedPin = secretRow?.admin_pin || "1234";
    if (pin !== expectedPin) {
      return jsonResponse({ error: "INVALID_PIN", message: "Incorrect Pastor PIN." }, 403);
    }

    // Sanitize adminPin before saving publicly readable JSON
    const sanitized = structuredClone(bulletin);
    if (sanitized.settings) {
      delete sanitized.settings.adminPin;
    }

    const now = new Date().toISOString();
    const { data: existing } = await adminClient
      .from("church_bulletins")
      .select("slug, plan, ai_uploads_used, free_upload_limit")
      .eq("slug", slug)
      .maybeSingle();

    if (existing) {
      const { error } = await adminClient
        .from("church_bulletins")
        .update({ bulletin_json: sanitized, updated_at: now })
        .eq("slug", slug);
      if (error) throw error;
    } else {
      const { error } = await adminClient.from("church_bulletins").insert({
        slug,
        plan: "free",
        ai_uploads_used: 0,
        free_upload_limit: 4,
        bulletin_json: sanitized,
        updated_at: now,
      });
      if (error) throw error;

      await adminClient.schema("private").from("church_admin_secrets").upsert({
        church_slug: slug,
        admin_pin: pin,
      });
    }

    return jsonResponse({ ok: true, updatedAt: now });
  } catch (err) {
    console.error("publish-bulletin error:", err);
    return jsonResponse({ error: "INTERNAL_ERROR", message: String(err) }, 500);
  }
});
