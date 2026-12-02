# SundayKit — Supabase + Gemini AI Auto-Upload Setup (5 Minutes)

This folder turns SundayKit into a real multi-church SaaS backend with:
- **Pastor Admin AI PDF / Word (`.docx`) Uploader** (powered by Gemini 2.5 Flash)
- **Server-side 4 Free Weekly AI Uploads limit** (1 full month free trial → Basic $29/mo or $299/yr)
- **Instant Live Publishing** (every edit in Pastor Admin immediately updates all congregation phones)
- **Real-Time NFC Attendance Sync** across the entire sanctuary

---

## Step 1: Create a Free Supabase Project
1. Go to https://supabase.com/dashboard and create a free project (e.g., `sundaykit-prod`).
2. Open **SQL Editor** → paste the entire contents of `schema.sql` → click **Run**.

## Step 2: Get a Gemini API Key
1. Go to https://aistudio.google.com/apikey and click **Create API key**.
2. Copy the key (`AIza...`). Each weekly bulletin conversion costs less than **$0.01**.

## Step 3: Deploy the 3 Edge Functions
Run these commands from `sundaykit/bulletin/`:

```bash
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF>
npx supabase secrets set GEMINI_API_KEY=<YOUR_GEMINI_API_KEY>
npx supabase functions deploy parse-bulletin --no-verify-jwt
npx supabase functions deploy publish-bulletin --no-verify-jwt
npx supabase functions deploy checkin-attendance --no-verify-jwt
```

*(Why `--no-verify-jwt`? Because each function verifies the church's Pastor PIN directly against `private.church_admin_secrets` using the server-only `SUPABASE_SERVICE_ROLE_KEY` — zero user sign-ups required!)*

## Step 4: Connect Frontend (`bulletin/config.js`)
Open `bulletin/config.js` and paste your **Project URL** and **Publishable / Anon Key** from Supabase **Project Settings → API**:

```js
window.SUNDAYKIT_CONFIG = {
  supabaseUrl: "https://<YOUR_PROJECT_REF>.supabase.co",
  supabasePublishableKey: "<YOUR_PUBLISHABLE_OR_ANON_KEY>",
  freeAiUploadLimit: 4,
  upgradeUrl: "https://claude.ai/artifact/ADuPrHXjiAZACKTGRyuiJA#play-15dd8cd198dd"
};
```

Push to GitHub (`git push origin main`), and every church's Pastor Admin immediately has live AI PDF/Word uploads with automatic 4-upload free trial enforcement!

---

## Upgrading a Church After Their 4 Free Uploads
When a church upgrades to **Basic ($29/mo or $299/yr)** or **All-in-One ($49/mo or $499/yr)**, run one SQL line in Supabase SQL Editor:

```sql
update public.church_bulletins
set plan = 'basic' -- or 'all_in_one'
where slug = 'grace-umc';
```

Their Pastor Admin immediately unlocks unlimited weekly AI PDF/Word uploads!
