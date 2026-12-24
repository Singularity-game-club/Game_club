-- Singularity Arena — clean seed.
-- Run after supabase/migrations/001_init.sql in Supabase Studio.
-- Games and accounts only. Passwords are stored as SHA-256 hexadecimal hashes.

insert into public.games (id, name, emoji, color, formats) values
  ('g-brawl', 'Brawl Stars', '🌟', '#FFC53D', array['1v1', '3v3', 'solo']),
  ('g-cr', 'Clash Royale', '👑', '#4C8DFF', array['1v1']),
  ('g-cs2', 'Counter-Strike 2', '🎯', '#FF7A1A', array['1v1', '5v5'])
on conflict do nothing;

insert into public.accounts (login, password_hash, first_name, last_name, grade, role) values
  ('arsentyev.v', '1f46dee46c787556c286100e391d6b14c860688eaf23ec9cf7c86d532ee0efc2', 'Влад', 'Арсентьев', 9, 'player'),
  ('kudryashov.a', 'b5001d38c632caeae58fea788a2c843f262b67c13064613a615c7a3452c3260f', 'Антон', 'Кудряшов', 9, 'player'),
  ('lvova.s', '7dfecd719d1274722bcb8b0fae03905227d9b8a967a139ab206381010b0d4109', 'София', 'Львова', 9, 'player'),
  ('piterkin.i', 'f434d51e6d5af328b4b1524cd1f0bff6fff1b72ce50ab089031f90cfb2f95b88', 'Иван', 'Питеркин', 9, 'admin'),
  ('terentev.l', 'a7d13f3e1cd95db1afe31fbcd77f3f2e3bf8a9775c798520db002ea265fb45e0', 'Лев', 'Терентьев', 9, 'player'),
  ('mikhaylova.a', '33713faf759c4d85fa2aece7cb69c0bc02ef49a1e0c5b964ff9da3b73cba13a7', 'Арина', 'Михайлова', 9, 'player'),
  ('pantilov.i', '7407a494f34c43f3be864c3367f435bd9541178611fdfc27536e5de3c0e88cd8', 'Иван', 'Пантилов', 9, 'player'),
  ('nikolaev.e', '8b85b861aef57826f428e858bc8d72f3406441cbbb30b507b4411837069c336c', 'Егор', 'Николаев', 9, 'player'),
  ('antonov.s', 'f4209c618ec4b6bc4bb4c01722059de6570240ade4eb5f570470ace463a1949b', 'Святослав', 'Антонов', 9, 'player'),
  ('dolgova.v', '6e5ba21e82c51287ec73fa976051a3997c29c6f0b9592c8d66bbbff9868579f2', 'Варя', 'Долгова', 9, 'player'),
  ('ilin.m', 'd25200413108532f03668b4e9012d3ee374bc5ac9f02dcac64fc738d1fd1c66e', 'Максим', 'Ильин', 9, 'admin'),
  ('tikhonov.r', 'b2cb01e9e2a9e4eb1c6c01054392bb197817b179f51a4c3631ceb845acee6bc0', 'Роман', 'Тихонов', 9, 'admin'),
  ('govorova.m', 'd15997235a2159ffeea460cc203c7bf3180c8c1b6d0b457070d7651decff2ab6', 'Мария', 'Говорова', 9, 'player')
on conflict do nothing;
