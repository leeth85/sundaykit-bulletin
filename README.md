# SundayKit — Digital Bulletin Hub (Multi-Church Master Template)

This project is **SundayKit's single reusable web app** that serves mobile-friendly digital church bulletins for multiple churches. Each church is defined by a single JSON file inside `churches/`.

> **Important Rule:** Keep `christ-umc/` (`leeth85/christ-umc-bulletin`) completely separate and untouched. This repository (`sundaykit/bulletin`) is for onboarding and serving other churches (Free Basic + Pastor Admin, plus optional Pro/All-in-One upgrades).

---

## How URLs Work

- Default church (configured in `churches/index.json`):
  - `https://<your-domain>/` (loads `beth-eden`)
- Any specific church:
  - `https://<your-domain>/?church=beth-eden`
  - `https://<your-domain>/?church=grace-umc`
  - `https://<your-domain>/?church=<slug>`

---

## How to Add a New Church from a PDF (Instructions for AI & Pastor)

When the user uploads a church bulletin PDF (or Word/text) in **any new Antigravity conversation** while this folder is open:

1. **Extract all bulletin content** from the PDF:
   - Church metadata (`name`, `shortName`, `address`, `phone`, `email`, `website`, `mission`, `welcomeNote`, `visitorNote`)
   - Service info (`date`, `season`, `occasion`, `sermonTitle`, `preacher`, `scriptureRef`, `worshipTimeBadge`, `timeSummary`)
   - `scriptures` (passages and numbered verses)
   - `worshipOrder` (all liturgical items, including `unison` prayers and `responsive` readings with `L:`, `C:`, `All:`)
   - `hymns` (slot, title, hymnal #, leaders, public-domain lyrics or summary)
   - `weeklySchedule`, `announcements`, `thankYous`
   - `worshipTeams` (`thisWeek` and `nextWeek`), `celebrations` (`birthdays`, `anniversaries`)
   - `prayers` (`healing`, `sympathy`, `assistedLiving`), `attendance`, `giving`, `staff`
2. **Create a new JSON file** at `churches/<slug>.json` following the exact schema in `churches/beth-eden.json`.
   - Pick a short lowercase URL slug (e.g., `grace-umc`, `first-umc-rockford`).
   - Optionally customize `church.themeColor` and `church.themeColorDark`.
   - Set `settings.plan` to `"free"` (shows subtle `Powered by` footer) or `"pro"` (hides footer).
   - Default `settings.adminPin` is `"1234"` unless the user specifies another PIN.
3. **Register the new church** by adding an entry to `churches/index.json`.
4. **Update weekly PDFs (Auto Upload $29/mo workflow):**
   - Simply replace the weekly fields inside `churches/<slug>.json` (keep church contact info, staff, mission, and recurring prayers intact unless changed in the new PDF).

---

## Business Tiers Built Into the Template

- **Basic, free ($0, first 4 AI uploads free):** Basic digital bulletin + full 6-tab Pastor Quick Admin (`Basics`, `Attendance`, `Worship`, `Word & Hymns`, `News`, `Family`) + Privacy toggles (`showPrayers`, `showGiving`) + `Powered by SundayKit` footer.
- **Auto Upload ($29/mo):** Pastor emails Friday PDF -> updated via `churches/<slug>.json` in 5 minutes + custom branding (`showPoweredBy: false`) + Past Bulletins archive (coming soon).
- **All-in-One ($49/mo or $294/yr, 50% off yearly):** Adds NFC pew-sticker check-in and an attendance list, plus NFC sticker kits at half price or less on the yearly plan. Connect Card / 4-week welcome emails, Prayer Request inbox and Event RSVP are coming soon (not built in this repo yet).

Prices match the public landing page. Stripe payment links are still in test mode.

---

## Local Preview & Deployment

- **Preview locally:**
  ```bash
  python3 -m http.server 8765
  ```
  Then open `http://localhost:8765/?church=beth-eden`.
- **Deploy to GitHub Pages:**
  Push this folder to a new GitHub repository (e.g., `leeth85/church-bulletin-hub`) and enable GitHub Pages on the `main` branch (`/` root). Every `churches/<slug>.json` immediately becomes live at `https://leeth85.github.io/church-bulletin-hub/?church=<slug>`.
- **Note on Live Admin Sync:**
  Currently, edits in the Pastor Quick Admin save to the browser's `localStorage` (and can be exported via **Export JSON** to replace `churches/<slug>.json`). To enable real-time multi-device sync from Pastor Admin without GitHub commits, connect `loadData()` and `saveData()` in `app.js` to Supabase or Firebase.
