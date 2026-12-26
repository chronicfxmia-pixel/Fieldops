# FieldOps: project notes for Claude

FieldOps is Don Mechanical's live project management portal for HVAC subcontractors, at https://portal.donmechanical.com.
It is the main app. The older single-file Sub Hub app (repo chronicfxmia-pixel/sub-hub) is kept as a reference for features to bring over, starting with its AI tools.

## The owner
- 10 years in HVAC project management. Has never coded.
- Explain things in short, plain steps. No jargon. Straight to the point.

## Stack
- React + Vite + TypeScript in `client/`, shared types in `shared/`.
- Supabase for sign-in, database and file storage. Every table is company-scoped with row level security.
- Schedule activities, rentals and other project logs live in `project_records` (kind + JSON data), so they need no database changes. Schedule logic is in `client/src/lib/schedule.ts` (tested with node).
- Database changes go in new numbered files in `supabase/migrations/`. Never edit an old migration. The owner runs new ones in the Supabase SQL Editor.
- Hosted on Vercel (team don-mechanical, project fieldops). Pushing to `main` deploys live once the repo is linked.
- `.env` is not committed. Vercel needs VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY set as environment variables.
- Never put the Supabase service role key, database password or any AI key in the client code.

## Rules for every change
- Say "project", not "job", everywhere the user can see it.
- Show "—" instead of a made-up number when data is missing (see `marginText` in `client/src/lib/calc.ts`).
- Work on a branch and open a pull request so Vercel makes a preview link. Merge to `main` only when the owner approves.
- Test the build and look at every screen you touched on computer and phone sizes before asking for approval.
