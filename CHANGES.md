# FieldOps changes — Dec 18, 2026

## Margin no longer shows 100% on jobs without a budget
- `client/src/lib/calc.ts`: new `hasBudget` flag and `marginText()` helper. A job with no cost codes shows "—" for margin and a "No budget" status instead of "On track".
- Command center: Projected profit only counts jobs that have a budget, and notes how many jobs have none. Job health table shows "No budget yet" and "—" for labor when there are no planned hours.
- Projects, Project page and Accounting > Job cost use the same rule.

## New estimate asks for details first
- `client/src/pages/estimates.tsx`: "New estimate" opens a short form (bid name, client, bid due date) instead of saving a blank record right away. A name is required.
- When there are empty drafts (no name, client or line items), a "Delete N empty drafts" button appears so you can clear them.

No database changes. No new migrations.
