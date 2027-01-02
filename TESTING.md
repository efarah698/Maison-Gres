# Test checklist per role

Create one test user per role (Admin → Users → Add user), then sign in as each one, ideally in a private browser window. Tick each line. Anything marked **must fail** has to show an error or simply not be possible.

## IT Admin
- [ ] Sees tabs: Units, Clients, Reports, Admin, Account
- [ ] Admin → Users: add a user, change a role, reset a password, deactivate and reactivate
- [ ] Try to change your own role to Manager while you are the only admin → **must fail** ("last active IT Admin")
- [ ] Admin → Units: rename a unit, change rate; dashboard shows the new name
- [ ] Admin → Settings: change currency to EUR; amounts show €
- [ ] Admin → Audit log shows all of the above with your email
- [ ] Download full backup → a .json file downloads

## Manager
- [ ] Sees Units, Clients, Reports, Account. No Admin tab
- [ ] Create a booking on Unit 1, 10th to 13th, new client, deposit 50
- [ ] Calendar shows 10, 11, 12 coloured **amber** (partial). The 13th stays free
- [ ] Create another booking on Unit 1, 12th to 14th → **must fail** ("already booked")
- [ ] Create one on Unit 1, 13th to 15th → works (back-to-back)
- [ ] Record the remaining payment → days turn **green**
- [ ] Tap a booked day → name, Call and WhatsApp buttons, total, paid, balance
- [ ] "Add to my calendar (.ics)" opens in the phone calendar with a reminder
- [ ] Cancel a booking → those dates become free
- [ ] Reports: occupancy, financial, client list, arrivals; Export CSV opens in Excel
- [ ] Typing `#/admin` in the address bar → bounced to home

## Auditor
- [ ] Sees Units, Clients, Reports, Audit, Account
- [ ] Can open bookings and see money, but there is **no** New reservation, Edit, Cancel or Record payment
- [ ] Audit log shows the Manager's actions above, including the before/after of each change
- [ ] Reports export works

## Viewer
- [ ] Sees only Units and Account
- [ ] Calendar shows booked days in dark grey, **no names, no amounts**; tapping a booked day shows guests, breakfast and the staff note only
- [ ] Home shows a "Today" list with number of guests, breakfast yes/no and special notes
- [ ] Typing `#/clients` or `#/reports` → bounced to home
- [ ] Their calendar feed shows "Unit X: Booked" without names

## Staff
- [ ] Sees only Tasks and Account; Arabic/English button works
- [ ] Sees only the tasks of their own team(s), no amounts
- [ ] Reception sees today's guests: name, breakfast, extra bed, notes and what is left to pay. **Must not** see a total, a nightly price, a phone number or a Check in button.
- [ ] Cleaning, Kitchen and Maintenance → **must not** see any name
- [ ] Maintenance sees no guest list. Cleaning sees only extra beds and notes per unit, no guest numbers
- [ ] Kitchen: Yes or No for each unit with breakfast; a No shows in red on the Admin's Staff page
- [ ] "Done" on a photo task without a photo → **must fail**
- [ ] Cleaning finishes a unit → Reception, Manager and IT Admin get an alert
- [ ] Reception taps "Not OK" with a reason → Cleaning sees it and can redo it. Then Reception approves → Manager and IT Admin get an alert
- [ ] Cleaning finishes another unit and the Manager approves → it is gone from Reception's list
- [ ] Reception: "I took the payment" → Manager and IT Admin get an alert. Tap it → the booking opens → Record → Check in
- [ ] Check in a unit whose cleaning isn't approved → a warning appears first
- [ ] Report a problem → alert to Manager and IT Admin. Maintenance marks it solved → someone confirms → it is in Reports → Problems
- [ ] Admin → Checklists: add a point under Public restroom → Cleaning sees it
- [ ] Bell → turn on phone alerts on one iPhone (from the home screen) and one Android, lock the phone, and trigger an alert
- [ ] Tick a photo task from a real phone → the camera opens, and the Admin can open the photo
- [ ] Typing `#/clients`, `#/reports` or `#/unit/1` → bounced to Tasks

## Security spot-check (do once, takes 2 min)
This proves the protection is in the database, not just hidden buttons.
1. Sign in as the **Viewer** in Chrome, press F12 → Console, and paste:
   ```js
   const k = Object.keys(localStorage).find(k => k.includes('auth-token')); const t = JSON.parse(localStorage[k]).access_token;
   fetch('https://YOUR-PROJECT.supabase.co/rest/v1/clients?select=*', { headers: { apikey: 'YOUR-ANON-KEY', Authorization: 'Bearer ' + t } }).then(r => r.json()).then(console.log)
   ```
2. Result **must be `[]`** (empty list). If you see client names, stop and tell me.
3. Repeat with `reservations`, `payments`, `units` and `settings` in place of `clients`. All of them **must be `[]`** too.

## Office (update 8)
- [ ] Admin > Units: the Orea units show **Orea**, all others **Maison Gres**
- [ ] Kitchen: an expense can't be saved without choosing Maison Gres or Orea, or without a photo of the bill; **no** income, profit or salaries anywhere
- [ ] Kitchen sees only the kitchen stock, Reception only the reception stock
- [ ] Manager > Office: the expense appears under the right business; a payment recorded on an Orea booking raises Orea's income
- [ ] Manager: import an Excel inventory, then the same file again: the second time there is nothing to import
- [ ] Reception: send laundry, receive part of it, close the rest as missing; Manager and IT Admin get an alert

## Laundry stock (update 9)
- [ ] Reception: "Time to count" shows on Tasks; the count can't be sent until every item has both numbers
- [ ] Manager: import the first count from Excel; empty quantities show "not counted yet", and items marked "no" are not offered under Send laundry
- [ ] Manager and IT Admin get an alert with what is missing; the reminder disappears for 3 months
- [ ] Bought or thrown away changes what we own, and the next count doesn't call it missing
- [ ] Kitchen, Cleaning, Maintenance and Viewer see none of it

## Mezout and water alerts (update 10)
- [ ] Maintenance enters 25% for the mezout → Manager and IT Admin get "Mezout level is low: 25%", and the number is red on the Staff page
- [ ] Staff > Checklists > Mezout level: change the minimum to 20%, and the red goes away
- [ ] Maintenance can't see or change the minimum

## Stock by scan and factures (update 11)
- [ ] On a real iPhone, from the Home Screen icon: Office > Stock > Take out opens the camera and reads a bottle
- [ ] An unknown barcode asks for its item once; the second scan finds it. Two identical bottles in a row count twice
- [ ] Camera refused: "take a photo of the barcode", typing the number and choosing from the list still work
- [ ] "Who took what" shows the name, the quantity and the time
- [ ] Import a facture: the expense and the stock change together; the same facture again is refused; a wrong total shows the difference
- [ ] New items ask for their barcode after the import
- [ ] Cancel the expense: the stock goes back
- [ ] Manager > Reports > Stock and purchases: start + purchased - taken out = should be. Kitchen can't open it
- [ ] Kitchen has "Count the liquor" on Mondays; Kitchen and Reception have "Count all the stock" on the 1st

## Laundry of Maison Gres and Orea (update 12)
- [ ] Office > Laundry: each business shows only its own items, trips, counts and units
- [ ] A count for one business changes nothing in the other, and the alert starts with the name of the business
- [ ] Import: the file with a Maison Gres and an Orea column fills both lists; old names are switched off

## Phone reminders
- [ ] iPhone: subscribed with **Remove Alerts OFF**; a booking for tomorrow shows an alert at 9:00 today
- [ ] Android: notification rule "1 day before at 9:00" added on the subscribed calendar
