# MudraCoach — Eyes-Free AI Gym Spotter in 10 Indian Languages

> **Sarvam AI Year-End Hackathon 2026 · Track: Resolution 02 (`Hit the Gym`)**
> Prop your phone against your water bottle—**MudraCoach** tracks your joints on-device in your browser, runs explicit injury-risk checks via **Sarvam Prism**, gives personalized Indian-food & safe-swap coaching via **Sarvam 105B**, reads blood reports and physio notes with **Document AI**, and speaks short cues in **10 Indian languages** (`Bulbul v4 Flash`).

---

## Core Experience (Web + Mobile-First PWA)
1. **Landing Page, Account Auth & 2-Step Onboarding (`LandingPage`, `AuthGate`, `/api/auth/*`, `/api/profile`):**
   * Email + Password Sign Up / Sign In (`crypto.scrypt` + `httpOnly` `mudra_session` cookie; no guest bypass).
   * Personalize sensitive joints (**Right Knee, Left Knee, Lower Back, Shoulders, Wrists, Neck**), coaching style, training setting (Gym, Home, or Outdoors), diet preference, and native Indian language.
   * Persistent per-account AI call limits stored in **Neon PostgreSQL** (`10/day`, `25 lifetime`, `6 per 10 min` burst) with a live `AI calls` balance indicator and IST midnight reset—while on-device pose tracking and drift cues remain unlimited.
2. **Live Form Spotter (`Spotter` tab):**
   * **Client-side MediaPipe Pose Tracking (₹0 GPU cost; video never leaves the device)** with biomechanical rules & rep counters for **Squat, Pushup, Surya Namaskar, and Desk Posture**, tightening joint limits for flagged injury areas.
   * Built-in **Guided Demo** athletic figure for instant previews without a camera, plus front/rear phone camera toggle.
   * Automatic sustained-drift cues run locally via browser speech synthesis (**0 Sarvam credits**); explicit **Check form** / **See a correction** triggers **Sarvam Prism → Sarvam 105B → Bulbul TTS**.
   * Hands-free mid-set voice commands (**`Saaras v4`**), colloquial translation (**`Mayura v1`**), and an opt-in **Outdoor air & heat** card (Open-Meteo, ~11 km rounded coordinates, 0 Sarvam credits) for users training outdoors.
3. **Blood Report & Physio Note Scanner (`Scan` tab — `Document AI` + `Sarvam 105B` + NIH MedlinePlus):**
   * Upload a PDF or take a photo (up to 4 MB, verified magic bytes, explicit preview before submit).
   * **Blood Reports:** Extracts text via **Sarvam Document AI**, checks each test value against its printed reference range in deterministic server code (`labInsights.ts`) with PII redaction (`docCondense.ts`), enriches verified out-of-range markers with plain-language **NIH MedlinePlus** lab test explanations, and presents structured food, exercise, tip, and doctor-question tabs.
   * **Physio Notes:** Lets you review the extracted note and explicitly confirm before applying it to your live Spotter profile. Lab reports are blocked from overwriting physio notes.
   * Reopen any saved scan from history with zero extra AI calls.
4. **Training Log & Voice Journal (`Training log` tab — `Sarvam Dictate`):**
   * Dictate post-set notes and soreness hands-free into clean timeline entries alongside saved camera sets and rep stats—privately scoped per account in **Neon PostgreSQL**.
5. **Admin-Only Diagnostics (`/diagnostics`, `/api/admin/diagnostics`):**
   * Strictly gated to the configured admin account; exposes per-user daily AI credit usage, Neon health, and manual live probes for Sarvam endpoints.

---

## Judge Walkthrough (2-Minute Test Flow)
1. **Create an account** on the landing page (under 30 seconds) and pick your language + optional joint flags.
2. **Guided Demo (`Spotter` tab):** Tap **See a correction** or **Try a sample form check** to see **Sarvam Prism + Sarvam 105B + Bulbul** run live and watch the `AI calls` counter update immediately.
3. **Live Camera Set (`Spotter` tab):** Tap **Start camera**, complete reps (on-device MediaPipe counts them locally), and tap **Save set** (resets the rep counter and logs the set to **Training log**).
4. **Scan (`Scan` tab):** Upload a blood report PDF or physio note photo, confirm the document type, and tap **Read this document** to inspect verified out-of-range results, MedlinePlus explanations, and tailored suggestions.

---

## 7 Sarvam AI Products Wired Server-Side
*(Zero API-key input in the UI — `SARVAM_API_KEY` stays strictly server-side with bounded caching, burst rate limiting, and persistent Neon daily/lifetime caps.)*

| Product | API Route | Role |
| :--- | :--- | :--- |
| **Sarvam 105B** | `src/app/api/sarvam/chat/route.ts`, `insights/route.ts` | Safe exercise swaps, Indian recovery food guidance & verified blood-report suggestions |
| **Sarvam Prism** | `src/app/api/sarvam/prism/route.ts` | System-1 calibrated injury risk, form score & action gate (`POST /v2/systemone`) |
| **Document AI** | `src/app/api/sarvam/document/route.ts` | Async PDF/photo parsing (`maxDuration = 60`) for blood reports, physio notes & food labels |
| **Saaras v4** | `src/app/api/sarvam/stt/route.ts` | Hands-free mid-set codemix voice commands |
| **Bulbul v4 Flash** | `src/app/api/sarvam/tts/route.ts` | Low-latency spoken form corrections in 10 Indian languages (LRU cached) |
| **Sarvam Dictate** | `src/app/api/sarvam/dictate/route.ts` | Clean hands-free post-set & pain logging |
| **Mayura v1** | `src/app/api/sarvam/translate/route.ts` | Colloquial translation across all 10 Indian languages (cached) |

**10 Supported Indian Languages:** `hi-IN` (हिन्दी) · `ta-IN` (தமிழ்) · `te-IN` (తెలుగు) · `bn-IN` (বাংলা) · `kn-IN` (ಕನ್ನಡ) · `ml-IN` (മലയാളം) · `mr-IN` (मराठी) · `gu-IN` (ગુજરાતી) · `pa-IN` (ਪੰਜਾਬੀ) · `od-IN` (ଓଡ଼ିଆ)

---

## Local Setup, Neon PostgreSQL & Vercel Deployment

### 1. Install & Run Locally
```bash
git clone https://github.com/anudeep2710/mudracoach.git
cd mudracoach
npm install
cp .env.example .env.local
npm run dev
```
The app runs immediately with zero env vars (using honest preview envelopes and an in-memory dev store) and activates live Sarvam APIs + Neon PostgreSQL as soon as `SARVAM_API_KEY` and `DATABASE_URL` are set.

### 2. Provision Neon PostgreSQL
See **[db/NEON_SETUP.md](./db/NEON_SETUP.md)** and **[db/schema.sql](./db/schema.sql)** for the 8-table schema (`users`, `auth_sessions`, `workout_sessions`, `prism_events`, `document_scans`, `voice_logs`, `ai_usage_daily`, `audit_logs`) and `/api/db/health` verification.

### 3. Deploy to Vercel
1. Import the GitHub repository in [vercel.com/new](https://vercel.com/new).
2. Add Environment Variables: `SARVAM_API_KEY`, `DATABASE_URL`, and `ADMIN_EMAIL` (optional override). Set `APP_ENCRYPTION_KEY` to encrypt saved scan text and physio notes (see `.env.example`).
3. Deploy and verify `GET /api/db/health` (as admin) returns `{ storage: "neon", tablesReady: true, sarvamConfigured: true }`.
