# FieldOps changes

## Dec 25, 2026: Scheduling, insurance tracking, equipment rentals

### Schedule (new tab on every project, new Schedule page in the menu)
- Gantt chart of your activities (orange) and the GC's (gray), Days or Weeks view, today line, baseline bars.
- Drag your bars on a computer to move them. Tap or click any bar to edit.
- "Starts after" links (e.g. `A1010`, `M20+2`). When something finishes later, everything that waits on it moves later too. GC activities keep the GC's dates.
- Import the GC schedule from CSV (P6, MS Project, Excel) or paste rows. Re-import updates: matched by Activity ID, moved dates are flagged "GC moved +3d", and your linked activities move with them.
- "Needs before start" checks PO, submittal and RFI numbers and flags what isn't ready.
- 3-week lookahead PDF (per project, or all projects from the Schedule page).
- Save baseline, then see days gained or lost against it.
- Schedule page: crew needed by week across all projects against the crew you have, late activities, next three weeks.

### Vendor insurance
- Each vendor can hold several policies (general liability, auto, workers comp, umbrella...), each with its own expiration, limit and additional-insured flag.
- Warnings at 30 days and when expired, on Vendors, Command center and Calendar.
- "Email for updated certificate" writes the request for you.
- **Needs database update `supabase/migrations/0009_vendor_insurance.sql`.** Until it runs, the old single insurance date keeps working.

### Equipment rentals (new Rentals tab on every project)
- Lift, crane and generator rentals with on-rent and planned off-rent dates, contract and pickup numbers.
- Command center warns 2 days before the planned off-rent date and every day it's past.

### Also
- Command center: late activities, GC date moves, schedule risks, rentals and insurance.
- Calendar: new Schedule color; off-rent dates and insurance expirations.
- Sample data includes a schedule and rentals.

## Dec 18, 2026
- Margin shows "—" and a "No budget" tag when a project has no budget, instead of 100%.
- New estimate asks for a name first. "Delete N empty drafts" clears blank estimates.
