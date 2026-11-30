# Deploy Maison Gres, step by step

Time needed: about 45 minutes the first time. Cost: $0 (Supabase free plan + GitHub Pages).

You will set up two things:

| Piece | Where it runs | What it holds |
|---|---|---|
| **Backend** | Supabase (free) | Database, logins, role permissions, calendar feed |
| **Frontend** | GitHub Pages (`https://efarah698.github.io/newpublic/`) | The app screens only. No data, no secrets |

> **Rule that never changes:** the Supabase **service_role / secret key** never goes into GitHub, the app, or a chat message. Only the **anon / publishable key** goes to GitHub, and that one is designed to be public. Your data is protected by the database permissions (RLS), not by hiding that key.

---

## Part 1. Create the Supabase project (10 min)

1. Go to <https://supabase.com>, sign up (GitHub login is fine), click **New project**.
2. Name: `maison-gres`. Set a strong **database password** and save it in your password manager. Region: pick the one closest to you (for Lebanon: *Frankfurt* / `eu-central-1`).
3. Wait about 2 minutes for it to finish.
4. Open **Project Settings → API** (or **API Keys**). Copy two values into a note for later:
   - **Project URL**, like `https://abcdxyz.supabase.co`
   - **anon public** key (newer projects call it **publishable** key, starts with `sb_publishable_`)

## Part 2. Create the database (5 min)

1. In Supabase open **SQL Editor → New query**.
2. Open each file below from the `supabase/migrations` folder, paste the full contents, click **Run**. **Run them in this order**, one at a time, and wait for "Success" each time:
   1. `0001_schema.sql` (tables, double-booking protection)
   2. `0002_security.sql` (roles and permissions)
   3. `0003_audit.sql` (audit log)
   4. `0004_seed.sql` (the 9 units)
3. Check: **Table Editor → units** shows 9 rows.

If one fails, read the red error, don't continue to the next file, and send me the error.

## Part 3. Lock down sign-in (3 min)

1. **Authentication → Sign In / Providers** (older dashboards: **Authentication → Providers / Settings**):
   - Turn **OFF** "Allow new users to sign up". Only you create accounts.
   - Keep **Email** provider ON. Turn **OFF** "Confirm email" (you create users already confirmed).
2. **Authentication → URL Configuration**: set **Site URL** to `https://efarah698.github.io/newpublic/`.

## Part 4. Create yourself as IT Admin (3 min)

1. **Authentication → Users → Add user → Create new user**. Enter your email and a strong password. Tick **Auto Confirm User**. Click **Create user**.
2. **SQL Editor → New query**, paste this with your email, and **Run**:
   ```sql
   update public.profiles set role = 'admin', full_name = 'Elias' where email = 'YOUR-EMAIL@example.com';
   select email, role from public.profiles;
   ```
   You should see your email with role `admin`.

From now on you add every other person from inside the app (Admin → Users → Add user).

## Part 5. Deploy the two server functions (10 min)

These are small programs that run on Supabase. The app needs them for (a) the phone-calendar feed and (b) letting you create users and reset passwords from the Admin portal.

### Option A: from the dashboard (no installs)

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Name it exactly `ical`. Delete the sample code, paste the full contents of `supabase/functions/ical/index.ts`, click **Deploy**.
3. Open the `ical` function → **Details / Settings** → turn **OFF "Enforce JWT verification"** (Verify JWT) → Save. *Phone calendars can't log in, so the secret token in the link is the protection.*
4. Repeat steps 1-2 with the name `admin-users` and the file `supabase/functions/admin-users/index.ts`. **Leave JWT verification ON** for this one.
5. **Edge Functions → Secrets** (or Manage secrets) → add `ALLOWED_ORIGIN` = `https://efarah698.github.io`. *(Optional but recommended: only your site can call the admin function from a browser.)*

### Option B: with the Supabase CLI (if you prefer the terminal)

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF        # the "abcdxyz" part of your URL
npx supabase functions deploy ical --no-verify-jwt
npx supabase functions deploy admin-users
npx supabase secrets set ALLOWED_ORIGIN=https://efarah698.github.io
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically. Do not add them yourself.

## Part 6. Put the code on GitHub (10 min)

1. On GitHub click **New repository**. Name: `newpublic`. Visibility: **Public** (GitHub Pages is free only for public repos). Don't add a README. Create.
2. Upload the code. Either:
   - **No terminal:** unzip `maison-gres.zip`, then on the empty repo page click **uploading an existing file**, drag in **everything inside** the `maison-gres` folder (including the hidden `.github` folder; on Mac press `Cmd+Shift+.` in Finder to see it), and **Commit**. If the `.github` folder won't drag, create the file manually: **Add file → Create new file**, name `.github/workflows/deploy.yml`, paste its content, commit.
   - **Terminal:**
     ```bash
     cd maison-gres
     git init -b main
     git add .
     git commit -m "Maison Gres reservation app"
     git remote add origin https://github.com/efarah698/newpublic.git
     git push -u origin main
     ```
3. Add the two public settings: repo **Settings → Secrets and variables → Actions → New repository secret**:
   - `VITE_SUPABASE_URL` = your Project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon / publishable key (**not** the service_role / secret key)
4. Turn on Pages: repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. Start the deploy: **Actions** tab → **Deploy to GitHub Pages** → **Run workflow** (or just push any change). Wait for the green tick (about 1-2 min).
6. Open **https://efarah698.github.io/newpublic/** and sign in with the admin account from Part 4.

> If you see the orange "Demo mode" banner on the live site, the two secrets from step 3 are missing or misspelled. Fix them and re-run the workflow.

> If you later rename the repo, nothing else changes: the workflow reads the repo name automatically. If you use a repo called `efarah698.github.io` instead, change `VITE_BASE` in `.github/workflows/deploy.yml` to `/`.

## Part 7. First-day setup inside the app (10 min)

1. **Admin → Units**: rename the 9 units, set sleeps and nightly rate.
2. **Admin → Settings**: resort name and currency (e.g. `USD`).
3. **Admin → Users → Add user** for each person. Pick their role. Copy the temporary password and send it to them privately (not in a group chat). Tell them to change it in **Account**.
4. **Install on your phone**: open the site in Safari (iPhone) → Share → **Add to Home Screen**; or Chrome (Android) → ⋮ → **Install app**.

## Part 8. Phone calendar and the day-before reminder (3 min per phone)

1. In the app open **Account → Create my calendar link**.
2. **iPhone:** tap **Subscribe on iPhone** → **Subscribe**. On the next screen set **Remove Alerts = OFF** (important: if it stays on, iOS deletes the reminders), Auto-refresh = Every hour → Done.
3. **Android / Google Calendar:** tap **Add to Google Calendar** (do it on a computer if the phone doesn't open it). Google **ignores reminders inside subscribed calendars** and refreshes them only every 8 to 24 hours. So in Google Calendar → Settings → this calendar → **Event notifications / All-day event notifications** → add "1 day before at 9:00". Expect new bookings to show up with a delay.
4. Each user gets their own link. Viewers' links show "Booked" only, without client names.
5. Treat the link like a password. If it leaks, press **Make a new link** and subscribe again.

---

## Keeping it running

- **Free plan pauses after 7 days with no activity.** Normal daily use keeps it awake. If it pauses, log in to supabase.com and click **Restore**. Your data is kept. If the resort closes for the season, open the app once a week, or move to the Pro plan ($25/month), which also adds daily backups.
- **Backups:** the free plan has no restorable backups. Once a month: **Admin → Settings & backup → Download full backup** and keep the file somewhere safe (not in the public repo).
- **Updating the app:** change code, push to `main`, the site redeploys itself. Database changes go in a new numbered SQL file run in the SQL Editor.
- **Forgot your own admin password:** Supabase dashboard → Authentication → Users → your user → **Send password recovery**, or set a new one there.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Blank page on github.io | Pages source isn't "GitHub Actions", or the workflow failed. Check the **Actions** tab. |
| Orange "Demo mode" banner on the live site | Repo secrets missing. See Part 6 step 3, then re-run the workflow. |
| "Invalid login credentials" | Wrong password, or the user wasn't auto-confirmed. Re-create with **Auto Confirm User**. |
| Signed in but sees nothing / "not active" | Their profile is deactivated or has no role. Admin → Users. |
| "Add user" fails with "Failed to send a request" | `admin-users` function not deployed, or `ALLOWED_ORIGIN` doesn't match exactly `https://efarah698.github.io` (no trailing slash, no `/newpublic`). |
| Calendar subscription fails | `ical` function not deployed, or JWT verification is still ON for it. |
| "This unit is already booked" | Working as intended: the database refuses overlapping bookings. Check-out day is free for the next guest. |
