# MudraCoach

An eyes-free gym spotter that runs in the browser and coaches in 10 Indian languages and English. Prop your phone against a water bottle: MudraCoach tracks your joints on the device, counts your reps and speaks short corrections. It also reads blood reports and physio notes, and shapes its advice around them.

**Live app:** [mudracoach.vercel.app](https://mudracoach.vercel.app)

Built for the Sarvam AI Year-End Hackathon 2026, track Resolution 02 (Hit the Gym).

![Spotter tab, showing the guided demo figure, today's target and the coaching panel](docs/images/spotter.png)

## Contents

- [Features](#features)
- [Try it in two minutes](#try-it-in-two-minutes)
- [How it works](#how-it-works)
- [Sarvam AI products used](#sarvam-ai-products-used)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Deployment](#deployment)
- [Usage limits](#usage-limits)
- [Security and privacy](#security-and-privacy)
- [Health disclaimer](#health-disclaimer)
- [Credits](#credits)

## Features

### Spotter

- Tracks pose and counts reps on the device for squats, pushups, Surya Namaskar and desk posture. Camera video never leaves the browser.
- Tightens its limits for the areas you flag: right knee, left knee, lower back, shoulders, wrists and neck.
- Warns you within about half a second when your form drifts, with its own sentence for each body part. The language can be changed in the middle of a set.
- Speaks with a recorded clip or the browser's voice for free. Without either, Sarvam Bulbul speaks and uses an AI call. Record clips with `scripts/make-voice-clips.mjs`.
- Runs a full AI form check when you ask for one, and answers spoken questions between sets.
- Offers a rep target or a 45-second hold, a rest timer and optional auto-save.
- Includes a guided demo figure, so you can try it without a camera.
- Shows air quality and heat for people who train outdoors.

### Scan

- Reads blood reports, physio notes and food labels from a PDF or photo of up to 4 MB.
- Checks each blood result against the range printed on the report, using fixed rules rather than AI.
- Explains out-of-range results in plain language with information from NIH MedlinePlus.
- Asks before a physio note becomes your active one.
- Reopens saved scans without using another AI call.

### Training log

- Takes dictated or typed notes, and sets logged by hand.
- Finds sets and sore joints in a note, and offers one-tap buttons to log them.
- Shows your week, daily target and form trends, with search and filters.

### Profile and navigation

- Shows today's target, streak, average form and latest blood report in one place.
- Lists the devices signed in to your account and lets you sign any of them out.
- Opens a command palette with `Ctrl+K` or `Cmd+K`.
- Gives each tab its own link, such as `/?tab=spotter&exercise=Pushup`.

**Languages:** Hindi, Tamil, Telugu, Bengali, Kannada, Malayalam, Marathi, Gujarati, Punjabi, Odia and English.

![Training log tab, showing the week, daily target, manual set form and notes](docs/images/training-log.png)

## Try it in two minutes

1. [Create an account](https://mudracoach.vercel.app/?auth=signup), then choose a language and any areas to protect.
2. On **Spotter**, select **See a correction** to watch the demo figure get coached. No camera is needed.
3. Select **Start camera**, do a few reps, then select **Save set**.
4. On **Scan**, upload a blood report or physio note, confirm the document type and select **Read this document**.
5. Open **Training log** to see your set.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    Camera --> Pose["MediaPipe pose tracking"]
    Pose --> Rules["Form rules and rep counter"]
    Rules --> Cue["On-device voice cue"]
  end
  Rules -->|"joint angles, no video"| API["Next.js API routes"]
  API -->|"exercise and counted mistakes"| Groq["Groq, writes warnings and set summaries"]
  API --> Sarvam["Sarvam AI"]
  API --> Neon[("Neon PostgreSQL")]
  API --> Data["MedlinePlus, Open Food Facts, wger, Open-Meteo"]
```

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript and Tailwind CSS 4.
- **Pose tracking:** MediaPipe Tasks Vision, running in the browser.
- **Backend:** Next.js API routes on Vercel.
- **Database:** Neon PostgreSQL, with an in-memory store when no database is set.

## Sarvam AI products used

All seven are called from the server, so the API key never reaches the browser.

| Product | Route | Used for |
| --- | --- | --- |
| Sarvam 105B | `/api/sarvam/chat`, `/api/sarvam/insights` | Coaching replies, exercise swaps, food ideas and blood report suggestions. `/api/spotter/*`: translating the coach's warnings and summaries |
| Sarvam Prism | `/api/sarvam/prism` | Injury risk, form score and recommended action |
| Document AI | `/api/sarvam/document` | Reading blood reports, physio notes and food labels |
| Saaras | `/api/sarvam/stt` | Spoken questions between sets |
| Bulbul | `/api/sarvam/tts` | Spoken replies and corrections |
| Sarvam Dictate | `/api/sarvam/dictate` | Dictated training notes |
| Mayura | `/api/sarvam/translate` | Translating replies between the 10 Indian languages and English |

### The coach's words (Groq)

The on-device rules decide what is wrong. Groq (`openai/gpt-oss-120b`) decides how to say it:

- **Before a set:** when the camera starts, Groq writes two ways to say each warning for that exercise. Sarvam 105B translates them in one call. Groq then reads the translations back in English, and any that no longer mean the same are dropped. The rest play at once during the set. This costs two or three Groq calls and one Sarvam call. The server keeps the sentences until it restarts, and the device keeps a complete list.
- **After a set:** the device counts the reps each mistake was seen in and notes the worst angle. Groq turns that into two sentences and Sarvam 105B translates them: one call each. A summary with a number that was not counted is dropped.

For English, Groq's sentences are used as they are: nothing is translated or read back.

Until Groq's sentences arrive, or when they cannot be made, ready-made sentences are used.

The browser's own voice reads automatic cues for free. Where it has none for the language, Bulbul reads them, which uses one more AI call for each new phrase. Chrome on Windows, for example, has a voice for Hindi but not for the other nine Indian languages.

## Getting started

### Prerequisites

- Node.js 22.18 or later, and npm
- Optional: a [Sarvam AI](https://indus.sarvam.ai) API key
- Optional: a [Neon](https://neon.tech) PostgreSQL database

### Run it locally

```bash
git clone https://github.com/anudeep2710/mudracoach.git
cd mudracoach
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

You can leave every variable empty. AI features then return clearly labelled previews, and data is kept in memory until the server restarts.

To keep your data, follow the [database setup guide](db/NEON_SETUP.md).

## Environment variables

Set these in `.env.local` for local work, or in the Vercel project settings. Never commit `.env.local`.

| Variable | Purpose | If empty |
| --- | --- | --- |
| `SARVAM_API_KEY` | Turns on the live AI features | AI features return labelled previews |
| `GROQ_API_KEY` | Writes the warnings and set summaries. They also need `SARVAM_API_KEY`. | Ready-made warnings, no summary |
| `GROQ_API_KEY_BACKUPS` | More Groq keys, separated by commas. The next one is used when a key fails. | Only the main key is used |
| `DATABASE_URL` | Neon connection string | Data is kept in memory and lost on restart |
| `APP_ENCRYPTION_KEY` | Encrypts saved scan text and physio notes. Use at least 32 random characters. | That text is stored unencrypted |
| `ADMIN_EMAIL` | The account allowed to open `/diagnostics` | The project owner's address is used, so set this on your own deployment |
| `OFF_CONTACT` | Contact address sent to Open Food Facts with each lookup | No contact address is sent |

Keep a safe copy of `APP_ENCRYPTION_KEY` and do not change it. Text encrypted with a lost or changed key cannot be recovered.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the development server |
| `npm run build` | Creates a production build |
| `npm start` | Serves the production build |
| `npm test` | Runs the unit tests with Node's built-in test runner |
| `npx tsc --noEmit` | Checks types |

## Project structure

```text
mudracoach/
├── db/               Database schema and setup guide
├── docs/images/      README screenshots
├── public/           Icons and web app manifest
├── src/
│   ├── app/          Pages and API routes
│   ├── components/   Screens and shared interface parts
│   ├── hooks/        Account, coaching and pose tracking state
│   └── lib/          Business rules, data access and outside services
│       └── pose/     Joint angles, form rules and rep counting
└── tests/            Unit tests
```

## Deployment

1. Import the repository at [vercel.com/new](https://vercel.com/new).
2. Add the [environment variables](#environment-variables) you need.
3. Create the tables by running [`db/schema.sql`](db/schema.sql) in the Neon SQL Editor.
4. Deploy. If you change a variable later, redeploy for it to take effect.
5. To use `/diagnostics`, sign up in the app with your own email first. Then set `ADMIN_EMAIL` to that address and redeploy. The sign-up form refuses the admin address once it is set.

A database made with an older version is upgraded on first use. The upgrade only adds columns and tables. See the [database setup guide](db/NEON_SETUP.md) for details and checks.

## Usage limits

These limits protect the shared AI credits. Rep counting and on-device cues are always unlimited.

| Limit | AI calls |
| --- | --- |
| Per account, per day | 10 |
| Per account, in total | 25 |
| Per account, in any 10 minutes | 6 |
| All non-admin accounts together, per day | 150 |

Daily limits reset at midnight IST. One full form check uses up to 3 calls.

## Security and privacy

- **Video stays on the device.** Pose tracking runs in the browser, and camera frames are never uploaded.
- **AI features send data to Sarvam AI.** Depending on the feature, that is joint angles, voice recordings, uploaded documents, or your profile and physio note.
- **Warnings and summaries send data to Groq.** It gets only the exercise, the language, the reps or seconds in the set how often each form problem was seen, and its worst angle. It never gets your name, injuries, notes, voice or video.
- **Passwords and sessions** are stored only as hashes, and the session cookie cannot be read by scripts.
- **Encryption at rest** covers scan text and physio notes when `APP_ENCRYPTION_KEY` is set. Checked blood results, guidance and training notes are not encrypted.
- **Outside requests** from the server go only to a fixed list of services.
- **Admin data** needs the admin account and a fresh password check every 15 minutes.
- **An audit log** keeps security events for 90 days, with masked emails and shortened IP addresses.
- **Location** is used only for the outdoor check, and is rounded to about 11 km.

## Health disclaimer

MudraCoach gives general fitness guidance. It is not a medical device, and it does not diagnose or treat any condition. Speak to a doctor or physiotherapist about pain, injuries and test results.

## Credits

- [Sarvam AI](https://www.sarvam.ai) for language, speech and document models
- [Groq](https://groq.com) for writing the warnings and set summaries
- [MediaPipe](https://ai.google.dev/edge/mediapipe) for pose tracking
- [MedlinePlus](https://medlineplus.gov), from the US National Library of Medicine, for lab test information
- [Open Food Facts](https://world.openfoodfacts.org) for food data
- [wger](https://wger.de) for exercise information
- [Open-Meteo](https://open-meteo.com) for weather and air quality
