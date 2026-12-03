// Supabase Edge Function: parse-bulletin
// Converts an uploaded PDF or Word (.docx) church bulletin into SundayKit JSON via Gemini API.
// Enforces Pastor PIN verification and the 4 Free Weekly AI Uploads limit on the server.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import mammoth from "npm:mammoth@1.8.0";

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

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

const EXTRACTION_PROMPT = `You are SundayKit's church bulletin parser.
Extract ALL content from the provided church bulletin document and return ONLY a valid JSON object matching the exact SundayKit schema below.

Rules:
1. Keep existing church metadata (name, shortName, slug, logo, themeColor, themeColorDark, address, phone, email, website, mission, vision, staff) from the provided existingChurchJson unless the new document explicitly updates them.
2. Extract the new week's complete data:
   - service: { date, season, occasion, sermonTitle, preacher, scriptureRef, scriptureReader, worshipTimeBadge, timeSummary }
   - scriptures: [ { reference, verses: [ { num, text } ] } ]
   - worshipOrder: [ { title, detail?, leader?, stand?, unison?, responsive?: [ { role: "L"|"C"|"All", text } ], jumpTab?: "sermon"|"hymns"|"news", jumpLabel? } ]
   - hymns: [ { slot, title, hymnal, leaders, lyrics } ] (include printed lyrics verbatim; for copyrighted songs not printed in full, write a 1-line hymnal reference)
   - weeklySchedule: [ { day, subtitle?, items: [ string ] } ]
   - announcements: [ { title, body } ]
   - thankYous: [ string ]
   - worshipTeams: { thisWeekLabel, thisWeek: [ { role, name } ], nextWeekLabel, nextWeek: [ { role, name } ] }
   - celebrations: { birthdays: [ { name, date } ], anniversaries: string }
   - prayers: { healing: [ string ], sympathy: [ string ], assistedLiving: [ string ] }
   - attendance: { date, worship: number, sundaySchoolTeachers: number, sundaySchoolStudents: number }
   - giving: { date, items: [ { label, amount } ], total }
   - staff: [ { role, name } ]
3. For UMC / United Methodist churches, ensure church.logo is "assets/umc-cross-and-flame.svg" unless a custom logo is already set.
4. Preserve clean line breaks (\\n) in church.welcomeNote and hymns[].lyrics.
5. Never invent facts not in the document or existingChurchJson. Return ONLY raw JSON with no markdown fences.`;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Server Supabase env vars missing" }, 500);
    }
    if (!geminiApiKey) {
      return jsonResponse({ error: "GEMINI_API_KEY secret is not configured in Supabase" }, 500);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const formData = await req.formData();
    const slug = String(formData.get("slug") || "").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    const pin = String(formData.get("pin") || "").trim();
    const file = formData.get("file") as File | null;
    const existingJsonRaw = String(formData.get("existingJson") || "{}");

    if (!slug || !pin || !file) {
      return jsonResponse({ error: "Missing required fields: slug, pin, and file" }, 400);
    }

    const fileName = file.name || "bulletin";
    const lowerName = fileName.toLowerCase();
    const isPdf = lowerName.endsWith(".pdf") || file.type === "application/pdf";
    const isDocx =
      lowerName.endsWith(".docx") ||
      file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    if (!isPdf && !isDocx) {
      return jsonResponse({ error: "Please upload a PDF (.pdf) or Word (.docx) file." }, 400);
    }

    if (file.size > 15 * 1024 * 1024) {
      return jsonResponse({ error: "File size must be under 15 MB." }, 400);
    }

    // 1. Load or bootstrap church row + verify PIN
    let { data: churchRow } = await adminClient
      .from("church_bulletins")
      .select("slug, plan, ai_uploads_used, free_upload_limit, bulletin_json")
      .eq("slug", slug)
      .maybeSingle();

    let existingChurchJson: Record<string, unknown> = {};
    try {
      existingChurchJson = JSON.parse(existingJsonRaw);
    } catch {
      existingChurchJson = {};
    }

    if (!churchRow) {
      // First time this church uses Supabase backend — seed from existing JSON & default PIN 1234
      const sanitized = structuredClone(existingChurchJson) as Record<string, Record<string, unknown>>;
      const initialPin = String(sanitized?.settings?.adminPin || "1234");
      if (sanitized?.settings) delete sanitized.settings.adminPin;

      const { data: inserted, error: insertErr } = await adminClient
        .from("church_bulletins")
        .insert({
          slug,
          plan: "free",
          ai_uploads_used: 0,
          free_upload_limit: 4,
          bulletin_json: sanitized,
        })
        .select("slug, plan, ai_uploads_used, free_upload_limit, bulletin_json")
        .single();

      if (insertErr) throw insertErr;
      churchRow = inserted;

      await adminClient.schema("private").from("church_admin_secrets").upsert({
        church_slug: slug,
        admin_pin: initialPin,
      });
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

    // 2. Enforce 4 Free Weekly AI Uploads limit for Free plan churches
    const used = churchRow.ai_uploads_used || 0;
    const limit = churchRow.free_upload_limit ?? 4;
    if (churchRow.plan === "free" && used >= limit) {
      return jsonResponse(
        {
          error: "FREE_LIMIT_REACHED",
          message: `You have used all ${limit} free weekly AI uploads (1 full month). Upgrade to Basic ($29/mo or $299/yr) for unlimited uploads.`,
          usage: {
            plan: churchRow.plan,
            aiUploadsUsed: used,
            freeUploadLimit: limit,
            remaining: 0,
          },
        },
        402
      );
    }

    // 3. Build Gemini API request payload (PDF inlineData OR Word .docx extracted text)
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parts: Array<Record<string, unknown>> = [
      {
        text: `${EXTRACTION_PROMPT}\n\nExisting church JSON for reference (preserve church contact/branding unless updated):\n${JSON.stringify(
          churchRow.bulletin_json && Object.keys(churchRow.bulletin_json).length
            ? churchRow.bulletin_json
            : existingChurchJson
        )}`,
      },
    ];

    if (isPdf) {
      parts.push({
        inlineData: {
          mimeType: "application/pdf",
          data: uint8ToBase64(bytes),
        },
      });
    } else {
      // Extract full text from Word (.docx) using mammoth
      const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const result = await mammoth.extractRawText({ arrayBuffer });
      const docText = (result.value || "").trim();
      if (!docText) {
        return jsonResponse({ error: "Could not read any text from this Word document." }, 400);
      }
      parts.push({
        text: `=== UPLOADED WORD DOCUMENT (${fileName}) ===\n${docText}`,
      });
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${encodeURIComponent(
        geminiApiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error("Gemini error:", errText);
      return jsonResponse({ error: "AI_PARSE_FAILED", message: "Gemini API could not parse the document." }, 502);
    }

    const geminiJson = await geminiRes.json();
    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const cleanedText = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();

    let parsedBulletin: Record<string, unknown>;
    try {
      parsedBulletin = JSON.parse(cleanedText);
    } catch {
      return jsonResponse({ error: "INVALID_AI_JSON", message: "AI output was not valid JSON. Please try again." }, 502);
    }

    // Never leak adminPin in returned JSON; preserve server plan
    const settings = (parsedBulletin.settings as Record<string, unknown>) || {};
    delete settings.adminPin;
    settings.plan = churchRow.plan;
    parsedBulletin.settings = settings;

    // 4. Increment server-side usage counter and log conversion
    const newUsed = used + 1;
    await adminClient
      .from("church_bulletins")
      .update({ ai_uploads_used: newUsed, updated_at: new Date().toISOString() })
      .eq("slug", slug);

    await adminClient.schema("private").from("ai_upload_logs").insert({
      church_slug: slug,
      file_name: fileName,
      file_type: isPdf ? "pdf" : "docx",
    });

    return jsonResponse({
      ok: true,
      bulletin: parsedBulletin,
      usage: {
        plan: churchRow.plan,
        aiUploadsUsed: newUsed,
        freeUploadLimit: limit,
        remaining: churchRow.plan === "free" ? Math.max(0, limit - newUsed) : null,
      },
    });
  } catch (err) {
    console.error("parse-bulletin error:", err);
    return jsonResponse({ error: "INTERNAL_ERROR", message: String(err) }, 500);
  }
});
