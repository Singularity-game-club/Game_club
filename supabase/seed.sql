-- Singularity Arena — clean seed for stage 9 v2.
-- Run after migrations 001_init.sql through 006_simple_registration.sql.
-- Accounts are intentionally empty: users register themselves through sa_register.
-- The students directory was removed by migration 006; this file contains games only.

insert into public.games (id, name, emoji, color, formats) values
  ('g-brawl', 'Brawl Stars', '🌟', '#FFC53D', array['1v1', '3v3', 'solo']),
  ('g-cr', 'Clash Royale', '👑', '#4C8DFF', array['1v1']),
  ('g-cs2', 'Counter-Strike 2', '🎯', '#FF7A1A', array['1v1', '5v5'])
on conflict do nothing;
