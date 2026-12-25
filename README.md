# MudraCoach — Real-Time AI Pose, Rehab & Indian Nutrition Coach

> **Sarvam AI Year-End Hackathon 2026 · Track: Resolution 02 (`Hit the Gym`)**
> *Live browser webcam pose tracking that speaks instant `<250ms` biomechanical form corrections in 10 Indian languages, guarded by `Sarvam Prism` (~44ms System-1 injury-risk probabilities) and grounded in your Indian blood reports & packaged food labels via `Document AI`.*

![MudraCoach Blueprint](./public/blueprint-sketch.svg)

---

## Why MudraCoach?
Most fitness apps assume Western gyms, English-only logging, and manual calorie entry—and fail the moment your knee hurts mid-set or you eat *ghar-ka-khana* (dal, roti, paneer, curd, poha).

**MudraCoach** brings real-time physical-therapy-grade coaching to any Indian browser:
1. **Live Biomechanical Pose Stage (0 GPU cost, 100% client-side MediaPipe):** Tracks knee angle, torso alignment, shoulder symmetry, and reps across **Squats, Pushups, Surya Namaskar, and Desk Posture**—plus a **1-click Demo Pose Simulator** so anyone can test without turning on their webcam.
2. **Dual-System Voice AI Brain (`Sarvam Prism` + `Sarvam 105B`):** Instead of waiting on a slow LLM for every decision, **`Sarvam Prism` (`POST /v2/systemone`)** evaluates calibrated `injury_risk` (`noul`), `form_quality` (`score`), and `recommended_action` (`choice`) probabilities in real time and displays them live on a split-screen **Agent Brain HUD**.
3. **Hands-Free Voice Commands (`Saaras v4`) & Instant Regional Cues (`Bulbul v4 Flash`):** Speak mid-set in Hinglish/Tanglish/Telenglish (*"Right knee mein dard hai, easy option batao"*) and hear crisp spoken form corrections & exercise swaps across **10 Indian languages**.
4. **Indian Blood Report & Food-Label Scanner (`Document AI`):** Upload a Vitamin D / B12 / HbA1c diagnostic report, physiotherapy prescription, or Indian packaged snack label to automatically adapt workout load and *ghar-ka-khana* protein swaps.
5. **Clean Recovery & Meal Journal (`Sarvam Dictate`) + Parents' Daily Walk Check-In:** Dictate messy post-workout notes/meals cleanly, or trigger warm, zero-jargon regional audio check-ins for Indian parents.

---

## Architecture: 7 Sarvam AI Products Working in One Closed Loop

```mermaid
flowchart LR
    U["Webcam Pose / Mic / Indian Lab PDF"] --> MP["MediaPipe Pose\n(Client-Side Angles)"]
    U --> DOC["Document AI (Sarvam Vision)\n/doc-ai/v1/job/parse"]
    U --> STT["Saaras v4 (Codemix STT)\n/speech-to-text"]
    U --> DIC["Sarvam Dictate\n/v2/dictate"]

    MP --> PRISM["Sarvam Prism (~44ms)\nPOST /v2/systemone"]
    STT --> PRISM
    DOC --> LLM["Sarvam 105B\n/v1/chat/completions"]
    PRISM --> LLM

    PRISM --> HUD["Live Agent Brain HUD\nCalibrated Probability Gauges"]
    LLM --> MAY["Mayura v1\n/translate (10 Indian Langs)"]
    LLM --> TTS["Bulbul v4 Flash\n/text-to-speech (<250ms)"]
```

| # | Sarvam AI Product | API Route in Repo | Role in MudraCoach |
| :-: | :--- | :--- | :--- |
| 1 | **Sarvam 105B** | `src/app/api/sarvam/chat/route.ts` | Adaptive exercise swaps, injury-safe regressions, *ghar-ka-khana* protein plans, and warm parents' walk check-ins |
| 2 | **Sarvam Prism** | `src/app/api/sarvam/prism/route.ts` | System-1 calibrated decisions (`noul` injury risk, `score` form quality, `choice` next action) via `POST /v2/systemone` |
| 3 | **Document AI (Sarvam Vision)** | `src/app/api/sarvam/document/route.ts` | Async PDF/image parsing (`/doc-ai/v1/job/parse` + status polling + `/results`) for Indian lab reports, physio Rx & food labels |
| 4 | **Saaras v4** | `src/app/api/sarvam/stt/route.ts` | Hands-free mid-workout codemix voice commands (`mode: "codemix"`) |
| 5 | **Bulbul v4 Flash** | `src/app/api/sarvam/tts/route.ts` | Ultra-low-latency spoken form corrections & wellness audio cues (with LRU caching to protect credits) |
| 6 | **Sarvam Dictate** | `src/app/api/sarvam/dictate/route.ts` | Strips verbal fillers from messy post-workout & Indian meal logs via `POST /v2/dictate` |
| 7 | **Mayura v1** | `src/app/api/sarvam/translate/route.ts` | Colloquial translation across all **10 Indian languages** with bounded server-side caching |

---

## 10 Supported Indian Languages

`hi-IN` (**हिन्दी** Hindi) · `ta-IN` (**தமிழ்** Tamil) · `te-IN` (**తెలుగు** Telugu) · `bn-IN` (**বাংলা** Bengali) · `kn-IN` (**ಕನ್ನಡ** Kannada) · `ml-IN` (**മലയാളം** Malayalam) · `mr-IN` (**मराठी** Marathi) · `gu-IN` (**ગુજરાતી** Gujarati) · `pa-IN` (**ਪੰਜਾਬੀ** Punjabi) · `od-IN` (**ଓଡ଼ିଆ** Odia)

---

## Local Setup & Quickstart

### Prerequisites
- **Node.js 20+** and **npm 10+**
- A **Sarvam AI API Key** from [indus.sarvam.ai](https://indus.sarvam.ai)

### 1. Clone & Install
```bash
git clone <your-public-repo-url>
cd mudracoach
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and paste your Sarvam Indus key:
```bash
cp .env.example .env.local
```
```env
SARVAM_API_KEY=your_sarvam_indus_api_key_here
```
*(You can also paste a temporary key directly in the top-right **API Key (BYOK)** drawer in the UI—stored only in browser memory.)*

### 3. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000):
1. Click **Trigger Form Drift → Prism + Bulbul** (or enable **Live Webcam**) to watch real-time joint angles drive `Sarvam Prism` probabilities and `Bulbul v4 Flash` voice cues.
2. Click the **Saaras v4** mic (or sample codemix pill) to report knee discomfort and watch `Sarvam 105B` swap your exercise + Indian meal plan.
3. Upload a PDF/photo or click **Test Vit D / HbA1c Lab Report** in the **Document AI** panel.
4. Switch among all **10 Indian languages** in the top bar and click **Mayura → Speak**.

---

## Deploy to Vercel (1-Click)
1. Push this repository to GitHub (public repo).
2. Import it in [vercel.com/new](https://vercel.com/new).
3. Add the environment variable `SARVAM_API_KEY` in Vercel Project Settings.
4. Click **Deploy** — ready to share live!
