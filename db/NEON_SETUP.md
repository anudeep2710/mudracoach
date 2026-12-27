# Neon database setup

This guide takes you from nothing to a working database. Follow the steps in order.
It takes about 10 minutes. You need a free Neon account and the Sarvam API key.

The app works without a database (it keeps data in memory), but that data disappears
whenever the server restarts. Do these steps before sharing the app with anyone.

---

## Step 1: Create the Neon project

1. Go to https://console.neon.tech and sign in.
2. Click **New Project**.
3. Name it `mudracoach`. Pick the region closest to your users (for India: **AWS Asia Pacific (Singapore)** or **Mumbai** if offered).
4. Click **Create Project**.

## Step 2: Copy the connection string

1. On the project dashboard, click **Connect**.
2. Leave **Connection pooling** switched on.
3. Copy the string that starts with `postgresql://` and ends with `?sslmode=require` (it may have more options after that; keep them).

This string contains the database password. Treat it like a password: do not paste it
into chat tools, screenshots, or git.

## Step 3: Create the tables

1. In the Neon console, open **SQL Editor**.
2. Open the file `db/schema.sql` from this project, copy everything, and paste it into the editor.
3. Click **Run**.

You should see success with no errors. The script is safe to run again at any time:
it only creates what is missing and never deletes data.

It creates 8 tables: `users`, `auth_sessions`, `workout_sessions`, `prism_events`,
`document_scans`, `voice_logs`, `ai_usage_daily`, `audit_logs`.

A database made with an older copy of the script needs nothing from you: the app adds the newer
columns and the `audit_logs` table itself on first use. It only adds; it never removes or rewrites data.

## Step 4: Configure your local machine

1. In the project folder, copy `.env.example` to a new file named `.env.local`.
2. Fill in both values:

   ```
   SARVAM_API_KEY=<your key from https://indus.sarvam.ai>
   DATABASE_URL=<the connection string from Step 2>
   ```

   Optional: `APP_ENCRYPTION_KEY`, a random string of at least 32 characters, encrypts saved scan text and
   physio notes. See `.env.example` for how to make one. **Use the same key everywhere that shares one
   database, keep a safe copy, and never change it.** Text encrypted with a lost key cannot be recovered.

3. Restart the dev server (`npm run dev`). Environment changes are only read at startup.

`.env.local` is already ignored by git. Check with `git status` that it does not appear.

## Step 5: Configure Vercel

1. Open the project on https://vercel.com, then **Settings > Environment Variables**.
2. Add `SARVAM_API_KEY` and `DATABASE_URL` with the same values as Step 4.
3. Tick **Production** and **Preview** for both.
4. **Redeploy** the project. New variables only apply to new deployments.

## Step 6: Verify

This check is for the admin account only. If you have not made one, sign up in the app with your own email,
set `ADMIN_EMAIL` to that address, then restart or redeploy. The sign-up form refuses the admin address once it is set.

Sign in as the admin, then open this address in the same browser.
Use your Vercel URL in place of localhost once deployed. Other accounts are refused.

```
http://localhost:3000/api/db/health
```

A correct setup returns:

```json
{
  "storage": "neon",
  "connected": true,
  "tablesReady": true,
  "missingTables": [],
  "sarvamConfigured": true
}
```

| What you see | What it means | Fix |
| --- | --- | --- |
| `"storage": "memory"` | `DATABASE_URL` is not set where the server runs | Redo Step 4 (local) or Step 5 (Vercel), then restart or redeploy |
| `"connected": false` with `"storage": "neon"` | The connection string is wrong, or the Neon project is paused or deleted | Copy the string again from Step 2 |
| `"tablesReady": false` | Some tables are missing; `missingTables` lists them | Redo Step 3 |
| `"sarvamConfigured": false` | `SARVAM_API_KEY` is not set | Add the key, then restart or redeploy |

Then test a real round trip:

1. Create a normal account in the app and finish the set-up screens.
2. In the Neon SQL Editor, run `SELECT id, full_name, created_at FROM users;` and confirm the new row is there.
3. Restart the server, reload the app and confirm you are still signed in.

---

## Things to know

- **The Sarvam key is server-only.** The app reads it only from `SARVAM_API_KEY`. There is no way to supply a key from the browser.
- **Preview mode.** With no key (or when a Sarvam call fails or is rate-limited), AI routes answer with `"mode": "preview"` and a `reason`. Preview answers never contain invented transcripts, document values, or model scores presented as real.
- **AI call limits.** Each account gets 10 calls a day and 25 in total, and all non-admin accounts together get 150 a day. These are counted in the database, so they hold across servers.
- **Burst limits and the in-memory store are per server instance.** An account can make 6 calls in 10 minutes. On Vercel, several instances can run at once and each keeps its own burst counter. In-memory data (when `DATABASE_URL` is unset) is not shared between instances either.
- **Passwords** are stored only as salted scrypt hashes. **Session tokens** are stored only as SHA-256 hashes. Neither can be read back from the database.
- **Deleting a user** (`DELETE FROM users WHERE id = '...'`) also removes that user's sessions, workouts, scans, logs and prism events.
- **Encryption.** With `APP_ENCRYPTION_KEY` set, scan text and physio notes are encrypted when saved. Older text stays readable and is encrypted the next time it is saved. Checked results, red flags, guidance and training notes are not encrypted.
- **Audit log.** `audit_logs` keeps sign-ups, failed sign-ins, signed-out devices, deleted scans and admin checks for 90 days, with masked emails and shortened addresses.
- **Expired logins** are cleaned up the next time that user signs in. To clear all of them by hand: `DELETE FROM auth_sessions WHERE expires_at < NOW();`
