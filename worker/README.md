# FieldOps worker

The worker is a small server that does the heavy work for the portal. Right now it runs **Auto takeoff**: it reads a plan PDF, traces the duct, and saves an Excel takeoff the portal can download.

It runs separately from the portal (on Render), so a big plan set never slows the portal down.

## How it works

1. In the portal, someone clicks **Run auto takeoff** on a plan set. That adds a row to the `auto_takeoffs` table.
2. The worker checks the table every 10 seconds, picks up the run and scans the PDF.
3. If the scan has questions (up to 4), the portal shows them. The user answers, and the worker carries on.
4. The worker saves `takeoff.xlsx` and a review page to the `takeoff-results` storage bucket, plus the totals. The portal shows them.

## One-time setup

### 1. Run the database change
In Supabase, open **SQL Editor**, paste all of `supabase/migrations/0009_auto_takeoff.sql`, and click **Run**.

### 2. Get your service role key
In Supabase, go to **Project Settings → API Keys** and copy the **secret** (service role) key.
This key can read and change everything. Put it only in Render. Never put it in the portal code or in Vercel.

### 3. Create the worker on Render
1. Sign in at render.com with your GitHub account.
2. Click **New → Background Worker** and pick the `fieldops` repository.
3. Set:
   - **Branch:** `main`
   - **Root Directory:** `worker`
   - **Language / Runtime:** Docker
   - **Instance type:** Starter (512 MB) is fine to start. Move up to Standard if large plan sets fail.
4. Under **Environment Variables** add:
   - `SUPABASE_URL` = your project URL (same as `VITE_SUPABASE_URL`)
   - `SUPABASE_SERVICE_ROLE_KEY` = the secret key from step 2
5. Click **Create Background Worker**. When the log says `worker started`, it's ready.

Each push to `main` that changes the `worker` folder redeploys it.

## Limits

The takeoff tool is an early open-source project (see `mech_takeoff/README.md`, MIT license, by Hamza Jabbar). It:
- works only on vector PDFs with selectable text (not scans),
- measures straight duct runs from size labels; gauge is assumed from width,
- does not take off flex, hangers, dampers, piping or risers, and finds only some fittings.

Treat its numbers as a first pass and check them against the drawings.

## Takeoff tool version

`mech_takeoff/` is copied from github.com/hamzaabduljabbar/mech-takeoff at commit `de6e082` (Dec 18, 2026). Keep its LICENSE file.
