# MudraCoach — Eyes-Free AI Gym Spotter in 10 Indian Languages

> **Sarvam AI Year-End Hackathon 2026 · Track: Resolution 02 (`Hit the Gym`)**
> *"In a ₹800 local gym, nobody tells you your back is rounding until your disc slips."*
> Prop your phone against your water bottle—**MudraCoach** watches your set live in your browser, gates injury risk in ~44ms via **Sarvam Prism**, and interrupts aloud in **10 Indian languages** (`Bulbul v4 Flash`) the exact second your form breaks.

---

## Core Experience (Desktop Web Studio + Installable Mobile App / PWA)
1. **Authentication & Personalized Profile (`/api/auth/*`, `/api/profile`):**
   * Email + Password Sign Up / Sign In (`crypto.scrypt` + `httpOnly` `mudra_session` cookie) plus **1-Tap Guest Mode** for instant demos (upgradable to a full account without losing sets).
   * Flag sensitive joints (**Right Knee, Left Knee, Lower Back, Shoulders, Wrists, Neck**), pick your coaching tone (**Supportive**, **Strict Akhada**, **Calm Physio**), training setting, diet preference, and native Indian language.
2. **Live Form Spotter (`Spotter` tab):**
   * **Client-side MediaPipe Pose Tracking (₹0 GPU cost)** with dedicated biomechanical rules & rep counters for **Squat, Pushup, Surya Namaskar, and Desk Posture**—automatically tightening knee/spine limits when your profile flags an injury.
   * Front/rear phone camera flip + smooth **Guided Demo** athletic silhouette.
   * Hands-free mid-set voice commands (**`Saaras v4`**), instant spoken corrections (**`Bulbul v4 Flash`**), and safe exercise + recovery swaps (**`Sarvam 105B`** + **`Mayura v1`**).
3. **Physio & Trainer Chart Scanner (`Chart` tab — `Document AI`):**
   * Snap a photo (rear camera) or upload a doctor&apos;s physio note, gym chart, or lab PDF (4 MB cap) to extract constraints and sync them straight into your live Spotter profile.
4. **Set Log & Voice Journal (`Log` tab — `Sarvam Dictate`):**
   * Dictate messy post-set notes & soreness hands-free into clean timeline entries alongside logged sets and rep stats—privately scoped per user in **Neon PostgreSQL**.
5. **Hidden Judge Telemetry Drawer (`🧠` icon):**
   * Keeps the main athlete UI calm while giving judges 1-click access to live **`Sarvam Prism`** calibrated probabilities, real measured latencies, truthful 7-product status (`idle` | `preview` | `live`), and live `/api/db/health`.

---

## 7 Sarvam AI Products Wired Server-Side
*(Zero API-key input in the UI — `SARVAM_API_KEY` stays strictly server-side with bounded caching and per-user rate limiting.)*

| Product | API Route | Role |
| :--- | :--- | :--- |
| **Sarvam 105B** | `src/app/api/sarvam/chat/route.ts` | Personalized safe exercise swaps & Indian recovery guidance |
| **Sarvam Prism** | `src/app/api/sarvam/prism/route.ts` | System-1 calibrated injury risk, form score & action gate (`POST /v2/systemone`) |
| **Document AI** | `src/app/api/sarvam/document/route.ts` | Async PDF/photo parsing (`maxDuration = 60`) for physio notes, charts & lab reports |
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
The app runs immediately with zero env vars (using truthful preview envelopes and an in-memory dev repository) and automatically activates live Sarvam APIs + Neon PostgreSQL as soon as env vars are added.

### 2. Provision Neon PostgreSQL
See **[db/NEON_SETUP.md](./db/NEON_SETUP.md)** and **[db/schema.sql](./db/schema.sql)** for the 6-table schema (`users`, `auth_sessions`, `workout_sessions`, `prism_events`, `document_scans`, `voice_logs`) and `/api/db/health` verification step.

### 3. Deploy to Vercel
1. Import the GitHub repository in [vercel.com/new](https://vercel.com/new).
2. Add Environment Variables: `SARVAM_API_KEY` and `DATABASE_URL`.
3. Deploy and verify `GET /api/db/health` returns `{ storage: "neon", tablesReady: true, sarvamConfigured: true }`.
