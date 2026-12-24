-- Singularity Arena — clean seed.
-- Run after migrations 001_init.sql through 005_activity.sql.
-- Accounts are intentionally empty: users register through sa_register.
-- Students are seeded by 003_students.sql; this file contains games only.

insert into public.games (id, name, emoji, color, formats) values
  ('g-brawl', 'Brawl Stars', '🌟', '#FFC53D', array['1v1', '3v3', 'solo']),
  ('g-cr', 'Clash Royale', '👑', '#4C8DFF', array['1v1']),
  ('g-cs2', 'Counter-Strike 2', '🎯', '#FF7A1A', array['1v1', '5v5'])
on conflict do nothing;
