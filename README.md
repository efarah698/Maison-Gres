# Maison Gres

Reservation manager for a 9-unit resort: availability calendars, clients, payments, reports, roles, audit log and a phone-calendar feed with day-before reminders.

- **Frontend:** React + Vite + TypeScript + Tailwind, hosted on GitHub Pages
- **Backend:** Supabase (Postgres, Auth, Row Level Security, Edge Functions)
- **Deploy:** see [DEPLOY.md](DEPLOY.md). **Role tests:** see [TESTING.md](TESTING.md)

## Roles

| | IT Admin | Manager | Auditor | Viewer |
|---|:-:|:-:|:-:|:-:|
| Availability calendar | ✓ | ✓ | ✓ | ✓ (no names) |
| Number of guests, breakfast, staff note | ✓ | ✓ | read | read |
| Prices (nightly and extra-bed rates) | ✓ | ✓ | read | ✗ |
| Client names, phones, payments | ✓ | ✓ | read | ✗ |
| Create / edit / cancel bookings, record payments | ✓ | ✓ | ✗ | ✗ |
| Reports + CSV export | ✓ | ✓ | ✓ | ✗ |
| Audit log | ✓ | ✗ | ✓ | ✗ |
| Users, units, settings, backup | ✓ | ✗ | ✗ | ✗ |
| Staff monitoring (tasks, photos) | ✓ | ✓ | read | ✗ |
| Approve staff work, solve problems | ✓ | ✓ | ✗ | ✗ |
| Edit staff checklists and places | ✓ | ✓ | ✗ | ✗ |
| Accounting, stock, laundry | ✓ | ✓ | read | ✗ |

IT Admin can do everything a Manager can and gets every alert a Manager gets.

**Staff** (cleaning, maintenance, reception, kitchen) see only their own team's checklist. Maintenance gets nothing about guests. Cleaning gets extra beds and notes per unit (`get_unit_notes()`). Kitchen gets guest numbers, breakfast and notes, and answers "served?" with Yes or No per unit. No phone numbers, no calendar feed, no money. The exception is reception, which also gets the names of today's guests, the amount left to pay, extra beds and notes (`get_reception_guests()`), and never the total or the nightly rate. Reception can't check guests in.

**Office** (`0012_office.sql`): kitchen enters expenses and sees only the ones the kitchen added, never income or profit, and has its own stock. Reception has its own stock and the laundry. Every entry belongs to one business, Maison Gres (`gres`) or Orea (`orea`). Booking payments are counted as income live, by `units.business` and by payment day (not nights × price), and are never copied into `account_entries`. Entries are cancelled with a reason, never deleted. Stock quantities change only through `move_stock()`. **Laundry of two businesses** (`0017_laundry_business.sql`): every laundry item, trip and count belongs to `gres` or `orea`; `send_laundry()` and `save_linen_count()` take it from the items and refuse a mix. After running 0012 or 0013 again, run 0017 again too. **Laundry stock** (`0013_laundry_stock.sql`): a full count of the linen every 3 months, by reception or a manager. Owned = last count + bought - thrown away; the next count is compared with that. Pieces at the laundry are added by the database. The first count can come from Excel (`import_linen()`, manager only; an empty quantity stays "not counted"). Photos of bills are in the private `receipts` bucket, kept for good, and are not part of the database backup.

Enforced by Postgres RLS policies in `supabase/migrations/0002_security.sql` and `0009_viewer_stay_info.sql`. Viewers can't read the units, settings, reservations, clients or payments tables; they get price-free data from `get_availability()`, `get_units_basic()` and `get_resort_name()`. The UI only mirrors them.

## How things work

- **No double bookings:** a Postgres exclusion constraint on `(unit_id, daterange(check_in, check_out))` ignores cancelled bookings. Check-out day is free for the next arrival.
- **Payment status** is derived from payments: unpaid / partial / paid. Negative payments are refunds.
- **Audit log** is written by database triggers and is append-only (updates and deletes are blocked even for direct SQL).
- **Staff tasks** (`0010_staff_tasks.sql`): the tasks of a day are worked out from `task_templates` and the bookings; `task_checks` stores what was done. No background job. Staff go through `get_tasks()` and `complete_task()` only. Photos are in the private `task-photos` bucket for 90 days and are not part of the database backup.
- **Second check** (`0011_approvals_problems_alerts.sql`): finished cleaning and maintenance work waits for reception, a manager or an admin. One approval is enough. "Not OK" sends it back with a reason. Check-in warns (but doesn't block) if the cleaning isn't approved or money is unpaid.
- **Problems** go open → solved → confirmed, with the history under Reports → Problems.
- **Money taken by reception** is stored in `collections`. It becomes a payment only when a manager or admin records it from the booking.
- **Alerts** are rows in `alerts`, shown under the bell. `supabase/functions/push` also sends them to phones (Web Push). It creates its own keys in `push_keys` on first use. Without the function the bell still works.
- **Low level alerts** (`0014_low_level_alerts.sql`): a mezout or water reading at or below `task_templates.low_level` (30% by default, 0 = off, edited in Staff → Checklists) alerts the managers and admins. A database trigger on `task_checks` sends it.
- **Stock by barcode** (`0015_stock_scan.sql`): staff scan to take out, add or count. An unknown code is linked to an item once (`link_barcode()`, one item per code and team, `pack` = how many one scan stands for). The reader is `zxing-wasm`, loaded from our own site only when the camera opens, because Safari on iPhone has no built-in one. Store-made codes (starting with 2) are refused. No link with the POS.
- **Factures** (`0016_factures.sql`): a facture photo is turned into a CSV outside the app, with an instruction the app provides. `import_facture()` saves the expense and the stock in one transaction, refuses the same facture twice and checks that the lines add up. Cancelling the expense takes the stock back out, except for items counted since. `get_stock_report()` gives start + purchased - taken out against the count.
- **Counting tasks**: liquor weekly, everything monthly (due on the 1st, open for 7 days).
- **Calendar feed:** `supabase/functions/ical` serves a per-user secret `.ics` link. All-day events with a 09:00 alert the day before check-in.
- **User management:** `supabase/functions/admin-users` (IT Admin only) creates users with a temporary password and resets passwords. Open sign-up is disabled.

## Local development

```bash
npm install
npm run dev          # no .env.local → DEMO mode with sample data and a role switcher
cp .env.example .env.local   # fill in Supabase URL + anon key to use the real backend
npm run build
```

## Project layout

```
src/lib/api.ts            data interface (live Supabase or in-memory demo)
src/lib/supabaseApi.ts    live implementation
src/lib/demoApi.ts        demo implementation with sample data
src/pages/                Dashboard, UnitPage (calendar), Clients, Reports, Admin, Account, Login
supabase/migrations/      run in order in the Supabase SQL editor
supabase/functions/       ical (calendar feed), admin-users (user management), push (phone alerts)
.github/workflows/        GitHub Pages deploy
```
