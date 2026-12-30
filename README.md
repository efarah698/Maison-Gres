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
| Edit staff checklists | ✓ | ✓ | ✗ | ✗ |

**Staff** (cleaning, maintenance, reception, kitchen) see only their own team's checklist, plus today's guest numbers, breakfast and staff notes. No money, no phone numbers, no calendar feed. Only the reception team also gets the names of today's guests (`get_guest_names()`).

Enforced by Postgres RLS policies in `supabase/migrations/0002_security.sql` and `0009_viewer_stay_info.sql`. Viewers can't read the units, settings, reservations, clients or payments tables; they get price-free data from `get_availability()`, `get_units_basic()` and `get_resort_name()`. The UI only mirrors them.

## How things work

- **No double bookings:** a Postgres exclusion constraint on `(unit_id, daterange(check_in, check_out))` ignores cancelled bookings. Check-out day is free for the next arrival.
- **Payment status** is derived from payments: unpaid / partial / paid. Negative payments are refunds.
- **Audit log** is written by database triggers and is append-only (updates and deletes are blocked even for direct SQL).
- **Staff tasks** (`0010_staff_tasks.sql`): the tasks of a day are worked out from `task_templates` and the bookings; `task_checks` stores what was done. No background job. Staff go through `get_tasks()` and `complete_task()` only. Photos are in the private `task-photos` bucket for 90 days and are not part of the database backup.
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
supabase/functions/       ical (calendar feed), admin-users (user management)
.github/workflows/        GitHub Pages deploy
```
