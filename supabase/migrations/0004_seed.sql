-- Maison Gres: starting data. Rename units later from Admin > Units.
insert into public.settings (id) values (1) on conflict do nothing;

insert into public.units (id, name, description, capacity, nightly_rate) values
  (1, 'Unit 1', 'Studio', 2, 90),
  (2, 'Unit 2', 'Studio', 2, 90),
  (3, 'Unit 3', 'Studio', 2, 90),
  (4, 'Unit 4', 'One-bedroom', 4, 140),
  (5, 'Unit 5', 'One-bedroom', 4, 140),
  (6, 'Unit 6', 'One-bedroom', 4, 140),
  (7, 'Unit 7', 'One-bedroom', 4, 140),
  (8, 'Unit 8', 'Family villa', 6, 220),
  (9, 'Unit 9', 'Family villa', 6, 220)
on conflict (id) do nothing;
