# MudraCoach

When you train alone, nobody corrects your form, and you cannot read a screen in the middle of a set. MudraCoach is a gym spotter that runs in the browser: it watches your joints through the camera, counts your reps and speaks corrections in ten Indian languages and English, using Sarvam AI.

**Live app:** [mudracoach.vercel.app](https://mudracoach.vercel.app) · Sarvam AI Year-End Hackathon 2026, track "Hit the Gym"

**Demo video:** [watch the film, 1 minute 45 seconds](https://mudracoach.vercel.app/launch-film.mp4). It is also on the landing page under "Watch the film". It is made from the app's own screens on its built-in sample figure; nobody is filmed.

### Try it in one minute

You do not need a medical document or a gym.

1. **Hear it.** On the landing page, tap a language under "Hear the coach in your language". It plays a Sarvam Bulbul recording. No sign-up, no AI call.
2. **Move.** Sign up, then start the camera. On a laptop, pick **Desk posture** and slouch in your chair. On a phone, pick **Squat**, prop it up and stand side-on. No camera? Choose **See a correction** to watch a demo figure.
3. **Scan.** Open **Scan**, choose **Try a sample blood report**, then select **Read this document**. The person in it is made up. Reading takes about 20 seconds.

## Contents

- [Answers to the five judging questions](#answers-to-the-five-judging-questions)
- [Where AI is not trusted](#where-ai-is-not-trusted)
- [Architecture](#architecture)
- [Sarvam products used](#sarvam-products-used)
- [Limits](#limits)
- [Set-up](#set-up)
- [Project structure](#project-structure)
- [Known limits](#known-limits)
- [Privacy and data](#privacy-and-data)
- [Credits](#credits)

## Answers to the five judging questions

### Does it work?

It is live, and each step above can be checked in the app. Rep counting and recorded cues run without an AI call, so they carry on when an allowance is used up or a model is down. When an AI feature cannot run, the server marks the answer `preview` and gives the reason; it does not invent a transcript or a lab value. The logic is covered by 113 unit tests in [`tests/`](tests).

### How deep is the Sarvam use?

Seven Sarvam products, each with its own job; the [table below](#sarvam-products-used) gives the route and model name for each. Sarvam 105B writes the form warnings, translates them, then reads its own translations back into English so that code can check the meaning. A form check chains three products: Prism decides, 105B explains, Bulbul speaks. Start at [`src/app/api/spotter/words.ts`](src/app/api/spotter/words.ts).

The app is Sarvam-first, with a backup. If Sarvam gives no usable wording in time, Groq is asked instead, and the screen then says "Backup wording".

### Is it useful?

It helps in the middle of a set, when you cannot read a screen: it says the rep number (up to 20) and tells you aloud how to fix a mistake. Flagging a knee, the lower back or shoulders tightens the relevant form limits. For mild knee discomfort the coach is instructed to offer an easier leg exercise; for sharp pain, to say stop, rest and see a professional ([`chat/route.ts`](src/app/api/sarvam/chat/route.ts)).

### What is original?

The camera, the coach's voice and your documents meet in one place. A physio note you confirm shapes the coach's replies, and a blood report shapes its exercise and food suggestions. Fixed rules, not models, count the reps, trigger the live corrections and compare the lab values. AI-written warnings and summaries must pass checks before they are used ([`coachLines.ts`](src/lib/coachLines.ts), [`src/lib/pose/`](src/lib/pose)).

### Is it polished?

The app ships with 495 Sarvam Bulbul recordings: 25 cues and the numbers 1 to 20 in each of 11 languages. They play first, so there is no wait for a speech model. The coach credits its words and voice on screen. A set is confirmed with "Saved 12 reps", and its form score is measured on the device: the share of judged reps without a form problem, or of judged time in good form for a hold. If you ask for an AI form check, its score is saved instead: Prism's, or a rule-based estimate when Prism is unavailable. See [`public/voice/`](public/voice) and `measuredFormScore` in [`useCoach.ts`](src/hooks/useCoach.ts).

![Spotter tab with the guided demo figure, today's target and the coaching panel](docs/images/spotter.png)

*Screenshot from 27 December. The AI allowance it shows has since been raised.*

## Where AI is not trusted

| Decision | Who makes it | Code |
| --- | --- | --- |
| Does this rep count? Is a live correction needed? | Joint angles and fixed rules, on the device. MediaPipe finds the joints. No video leaves the browser. | [`src/lib/pose/`](src/lib/pose) |
| Is this lab value high or low? | Code compares it with the range printed on the report. If there is no clear range, it uses the lab's own High/Low mark, or gives no verdict. | [`labInsights.ts`](src/lib/labInsights.ts) |
| Is this lab value real? | 105B copies the rows; code keeps a row only if its name and value appear together in the report text. Unread rows are counted and shown, and implausible values are marked as misread. | [`labInsights.ts`](src/lib/labInsights.ts) |
| What does this test measure? | MedlinePlus, from the US National Library of Medicine, for the out-of-range tests it covers. | [`medlinePlus.ts`](src/lib/medlinePlus.ts) |
| Should a physio note change my coaching? | You. The scan is saved to your history, but it becomes your active note only after you see the text and confirm. | [`ChartWorkspace.tsx`](src/components/ChartWorkspace.tsx) |
| Is this AI-written warning safe to use? | Code. See below. | [`coachLines.ts`](src/lib/coachLines.ts) |

**How a warning is checked.** Each sentence must be short, contain no numbers or medical words, state the right fix and not state the opposite one. After translation, 105B (or Groq, if it cannot) reads the sentence back into English without seeing the original, and the same meaning check runs again. English needs no translation, so it skips that step. Sentences that fail are dropped. If none are left, a fixed built-in sentence is used.

**How a summary is checked.** A set summary may only contain numbers the device counted. If the translation changes a number, the summary is not used.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Your browser"]
    Camera --> Pose["MediaPipe joint tracking"]
    Pose --> Rules["Form rules, rep counter, form score"]
    Rules --> Clips["Recorded Sarvam Bulbul clips"]
  end

  Rules -->|"angles and counts, no video"| API["Next.js API routes"]
  Browser -->|"speech, documents, text"| API

  subgraph Sarvam["Sarvam AI"]
    LLM["Sarvam 105B"]
    Prism["Sarvam Prism"]
    Doc["Document AI"]
    STT["Saaras"]
    TTS["Bulbul"]
    MT["Mayura"]
    Dict["Dictate"]
  end

  API ==> Sarvam
  API -.->|"backup for coach wording"| Groq["Groq"]
  API --> Neon[("Neon PostgreSQL")]
  API --> Data["MedlinePlus, Open Food Facts, Open-Meteo"]
```

Built with Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4 and MediaPipe Tasks Vision.

## Sarvam products used

Seven products. All are called from the server, so the API key never reaches the browser.

| Product | What it does here | Route file | Model name sent |
| --- | --- | --- | --- |
| Sarvam 105B | Coaching replies, exercise swaps and food ideas; reads lab rows and writes suggestions; writes, translates and reads back form warnings; writes set summaries | [`chat`](src/app/api/sarvam/chat/route.ts), [`insights`](src/app/api/sarvam/insights/route.ts), [`spotter/lines`](src/app/api/spotter/lines/route.ts), [`spotter/summary`](src/app/api/spotter/summary/route.ts) | `sarvam-105b` |
| Sarvam Prism | Injury risk, form score and next action for a form check | [`prism`](src/app/api/sarvam/prism/route.ts) | `sarvam-prism` |
| Document AI | Reads blood reports, physio notes and food labels | [`document`](src/app/api/sarvam/document/route.ts) | None; the parse job takes no model name |
| Saaras (speech-to-text) | Spoken questions, including mixed-language speech | [`stt`](src/app/api/sarvam/stt/route.ts) | `saaras:v4`, then `saaras:v3` |
| Bulbul (text-to-speech) | Coach replies and the recorded cues | [`tts`](src/app/api/sarvam/tts/route.ts) | `bulbul:v4-flash`, then `bulbul:v3` |
| Mayura (translate) | Translates a coach reply on request; also used to prepare translated screen text | [`translate`](src/app/api/sarvam/translate/route.ts) | `mayura:v1` |
| Dictate | Turns a spoken training note into clean text | [`dictate`](src/app/api/sarvam/dictate/route.ts) | None; if it is refused, `saaras:v4` is used and the response names the engine |

Sarvam's documentation covers its chat models, 105B included, under the name Token Factory. We do not count that as another product.

**What you hear and what you see.** For each fixed cue, the recorded Bulbul sentence is spoken, while the wording written by 105B is shown on screen. A set summary has no recording, so the browser's own voice reads it, or Bulbul where the browser has no voice for the language.

**Languages:** Hindi, Tamil, Telugu, Bengali, Kannada, Malayalam, Marathi, Gujarati, Punjabi, Odia and English ([`languages.ts`](src/lib/languages.ts)).

## Limits

These protect a shared credit balance. They are set in [`usage.ts`](src/lib/usage.ts) and [`rateLimit.ts`](src/lib/rateLimit.ts).

| Limit | Amount |
| --- | --- |
| AI calls per account, in any 10 minutes | 15 |
| AI calls per account, per day | 40 |
| AI calls per account, in total | 120 |
| AI calls for all non-admin accounts together, per day | 150 |
| AI calls per network address, in any 10 minutes | 90 |
| AI calls for all non-admin accounts on one server instance, in any 10 minutes | 80 |
| Sign-ups per network address, per hour | 30 |

Daily limits reset at midnight IST. The 10-minute and hourly limits are counted on each server instance.

What uses a call:

- **Nothing:** rep counting, recorded cues and rep numbers, the landing-page voices, and reopening a saved scan.
- **One:** preparing warnings the first time you use an exercise in a language (none if they are already saved), and a set summary, plus one more if Bulbul has to read it.
- **Up to three:** a full form check, or reading a blood report.
- **Up to four:** a spoken question, because it also runs a form check.

## Set-up

You need Node.js 22.18 or later, and npm.

```bash
git clone https://github.com/anudeep2710/mudracoach.git
cd mudracoach
npm install
cp .env.example .env.local
npm run dev
```

Then open `http://localhost:3000`. Every variable can stay empty: AI features then return labelled previews, and data is kept in memory until the server restarts.

### Environment variables

Set these in `.env.local`, or in the Vercel project settings. Never commit `.env.local`.

| Variable | Purpose | If empty |
| --- | --- | --- |
| `SARVAM_API_KEY` | Turns on the AI features | Labelled previews |
| `GROQ_API_KEY` | Backup writer for warnings and summaries. Needs `SARVAM_API_KEY` too. | No backup: if Sarvam fails, warnings use the built-in sentences and no summary is given |
| `GROQ_API_KEY_BACKUPS` | More Groq keys, separated by commas | Only the main key is used |
| `DATABASE_URL` | Neon PostgreSQL connection string | Data is kept in memory |
| `APP_ENCRYPTION_KEY` | Encrypts saved scan text and physio notes. At least 32 characters. Keep a copy and never change it: text encrypted with a lost key cannot be recovered. | That text is stored unencrypted |
| `ADMIN_EMAIL` | The account that may open `/diagnostics` | The project owner's address, so set your own |
| `OFF_CONTACT` | Contact address sent to Open Food Facts with each lookup | None is sent |

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run build`, then `npm start` | Builds and serves the production version |
| `npm test` | Runs the unit tests |
| `npx tsc --noEmit` | Checks types |

### Deploy to Vercel

1. Import the repository in Vercel and add the variables above.
2. Run [`db/schema.sql`](db/schema.sql) in the Neon SQL Editor. The [database guide](db/NEON_SETUP.md) has details and checks.
3. Deploy. Redeploy after changing a variable.
4. For `/diagnostics`, sign up with your own email first, then set `ADMIN_EMAIL` to it and redeploy. Sign-up refuses the admin address once it is set.

## Project structure

```text
mudracoach/
├── db/                  Database schema and set-up guide
├── docs/images/         README screenshots
├── public/
│   ├── samples/         Made-up blood report and physio note
│   └── voice/           495 Bulbul recordings, one folder per language
├── scripts/             Records the voice clips and translates screen text
├── src/
│   ├── app/api/         Server routes: sarvam/, spotter/, auth/ and data
│   ├── components/      Screens and shared interface parts
│   ├── hooks/           Account, coaching and pose tracking state
│   └── lib/             Rules, checks, limits, data access, outside services
│       └── pose/        Joint angles, form rules and rep counting
└── tests/               Unit tests
```

## Known limits

- The translations have not yet been reviewed by native speakers. Only key screen text is translated; the rest is in English.
- Form rules cover four exercises: squat, pushup, Surya Namaskar and desk posture.
- Squats done facing the camera are counted, but their form is not judged. Stand side-on.
- A physio note guides the coach's replies. It does not change the on-device form rules; the areas you flag do.
- The meaning check on translations relies on key words. It catches reversed instructions, not awkward phrasing.
- MudraCoach is not a medical device. It does not diagnose or treat anything. See a doctor or physiotherapist about pain, injuries and test results.

## Privacy and data

- **Video stays on the device.** Camera frames are never uploaded. The browser downloads the MediaPipe files from jsDelivr and Google.
- **Sarvam AI** receives what a feature needs: joint angles, voice recordings, uploaded documents and, for coaching, your name, profile, injury flags and physio note.
- **Groq, only as a backup,** receives the exercise, the fixed list of form problems, set counts and worst angles, and translated warnings to read back. It never gets your name, injuries, notes, voice or video.
- **MedlinePlus** receives a test code, **Open Food Facts** a product name or barcode, and **Open-Meteo** a location rounded to about 11 km, only if you ask for the outdoor check.
- **Encryption at rest** (AES-256-GCM) covers scan text and physio notes only when `APP_ENCRYPTION_KEY` is set to at least 32 characters. Without it, or with a shorter key, that text is stored unencrypted. Checked lab results, guidance and training notes are not encrypted.
- **Passwords and session tokens** are stored only as hashes. Page scripts cannot read the session cookie.
- **Server requests** to outside services go only to a [fixed list of hosts](src/lib/egress.ts).
- **Security events** are logged with masked emails and shortened IP addresses. Entries older than 90 days are removed when the admin opens the log.

## Credits

- [Sarvam AI](https://www.sarvam.ai): language, decision, speech, translation and document models
- [Groq](https://groq.com): backup wording for warnings and set summaries (`openai/gpt-oss-120b`)
- [MediaPipe](https://ai.google.dev/edge/mediapipe): pose tracking
- [MedlinePlus](https://medlineplus.gov), US National Library of Medicine: lab test information
- [Open Food Facts](https://world.openfoodfacts.org): food data
- [Open-Meteo](https://open-meteo.com): weather and air quality
