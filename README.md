# Singularity Arena

Школьная киберспортивная платформа «Singularity Arena»: регистрация по школьному списку, каталог игр и турниров, заявки, single/double-elimination сетки, очки и панель администратора. Этапы 1–8 сохранены; Stage 9 добавляет школьный каталог, саморегистрацию, полные double-elimination сетки и автоматический расчёт очков.

Проект использует обычные HTML, CSS и классические JavaScript-файлы: без фреймворков, сборки, пакетного менеджера и ES-модулей. Hash-роутер и `textContent`-рендер работают на статическом хостинге и в демо-режиме через `file://`.

## Запуск локально

Для постоянного демо-хранилища запустите статический сервер:

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

Откройте `http://localhost:8080`. Можно также открыть `index.html` напрямую. Если браузер блокирует `localStorage` для `file://`, данные временно хранятся в памяти вкладки.

По умолчанию в `js/config.js` включён общий режим. Для полностью локального демо установите `USE_SUPABASE=false` или оставьте `SUPABASE_URL` / `SUPABASE_ANON_KEY` пустыми. При отключённой или неполной конфигурации приложение использует `localStorage`.

## Supabase Studio: ручная установка

Выполните миграции в порядке:

1. `supabase/migrations/001_init.sql` — базовые таблицы, RLS, RPC и публикации realtime.
2. `supabase/migrations/002_team_invitations.sql` — команды, приглашения, таймауты и командные RPC.
3. `supabase/migrations/003_students.sql` — 13 студентов 9 класса, nullable unique `accounts.student_id`, регистрация, admin reset и student CRUD.
4. `supabase/migrations/004_double_elimination.sql` — losers rounds, grand final, rematch, places и полный JSON bracket storage.
5. `supabase/migrations/005_activity.sql` — `points`, `tournaments_participated` и идемпотентный пересчёт activity.
6. `supabase/seed.sql` — только 3 игры. Аккаунты намеренно не создаются; студенты добавляются миграцией 003.

Миграции не применяются автоматически из репозитория. Повторный запуск цепочки не сбрасывает существующие турниры, заявки, команды или аккаунты. `001_init.sql` не откатывает уже расширенный public view при повторном запуске.

После установки проверьте URL и publishable key в `js/config.js`. Seed использует `ON CONFLICT DO NOTHING` и не перезаписывает пользовательские данные.

## Регистрация и пароли

- Публичный маршрут `#/register` показывает только незарегистрированных студентов выбранного класса.
- Ученик выбирает логин и пароль; роль, имя, фамилия и класс наследуются из записи `students` (`default_role` также может быть `admin`). Для начальной настройки чистой базы используйте запись с ролью `admin`.
- Один студент может иметь не более одного аккаунта. Занятый логин и повторная регистрация отклоняются.
- Начальные demo credentials больше не создаются. Старые fixed logins отключаются при обновлении, их логины зарезервированы, а исторические турниры и заявки не удаляются; отключённые аккаунты нельзя изменить или удалить через admin RPC.
- Самостоятельная смена пароля отключена в профиле, API браузера и SQL `sa_update_account`.
- Пароль восстанавливает только администратор через admin reset. Legacy `sa_reset_password` остаётся совместимым alias, но также требует администратора.

## Турнирные сетки

- Legacy single elimination сохраняет Fisher–Yates, BYE, передачу победителей, счёт, чемпиона и рекурсивный сброс downstream results.
- Для новых полных bracket `3v3` с количеством approved teams, равным степени двойки (4, 8, …), создаётся double elimination:
  - winners rounds и losers rounds;
  - grand final;
  - rematch, если winners-bracket team проиграла первый grand final;
  - first, second и third places.
- Double bracket сохраняется целиком через `sa_save_bracket`; legacy remote `sa_set_match_result` используется только для single-elimination совместимости.
- При смене логина или ФИО участника обновляются все JSON-ветки сетки, включая losers, grand final, rematch и places.

## Очки и участие

После перевода турнира в статус `finished` activity пересчитывается заново:

- 1 место — 3 очка;
- 2 место — 2 очка;
- 3 место — 1 очко;
- каждый уникальный одобренный участник получает `tournaments_participated + 1` за турнир.

Для team application очки и участие распространяются на distinct roster accounts, а не только на captain. В legacy single elimination оба проигравших полуфинала получают third place. В double elimination third place определяется последним losers match, а first/second — grand final и при необходимости rematch.

Очки являются проекцией завершённых турниров, одобренных заявок и результатов сеток. Повторное сохранение bracket, повторный запуск пересчёта или повторный статус `finished` не добавляют очки дважды. Если турнир возвращён в `live`, его очки и участие снимаются до следующего завершения.

В профиле отображаются `points` и `tournamentsParticipated`; в public account JSON/view они доступны без password hash.

## Что реализовано

- Тёмная неоновая дизайн-система, адаптивные карточки/таблицы, canvas-фоны, доступные модальные окна, тосты и клавиатурная навигация.
- Hash-роутинг: `#/`, `#/tournaments`, `#/tournament/{id}`, `#/team/{id}`, `#/profile`, `#/login`, `#/register`, `#/admin`.
- Каталог турниров с поиском, фильтрами, сортировкой и пустыми состояниями; детальная страница с участниками и составами.
- Подача и отзыв заявок, защита от дублей, лимиты мест и модерация администратором.
- Управление играми, аккаунтами и студентами, JSON import/export, каскадные удаления и защита последнего админа, self-delete/demote и участников сетки.
- Этап 5: общий backend, realtime-подписки и повторный рендер затронутых представлений.
- Этап 8: капитан создаёт команду для `3v3`/`5v5`, приглашает игроков, отвечает на приглашения и отправляет командную заявку. Размер состава проверяется на стороне адаптера и SQL; один игрок не может одновременно быть в нескольких командах турнира.
- Приглашения имеют срок `1`, `2`, `3`, `5` или `7` дней. Истёкшие приглашения помечаются как `expired`.
- Undo командной заявки привязан к id именно отозванной заявки; legacy solo-заявки и снимки турниров без `teams`/`invitations` продолжают восстанавливаться.

## Данные и API

В демо mode ключи `localStorage` используют префикс `sa_`: `sa_accounts`, `sa_students`, `sa_games`, `sa_tournaments`, `sa_applications`, `sa_teams`, `sa_invitations`, `sa_brackets`, `sa_session` и `sa_seed_version`. Сессия содержит только `{ login, role, ts }`; credential для authenticated RPC живёт только в оперативной памяти до перезагрузки.

Публичный асинхронный API сохранён: `Data.accounts`, `Data.students`, `Data.games`, `Data.tournaments`, `Data.applications`, `Data.teams`, `Data.invitations`, `Data.brackets`, `Data.session`, `Data.register`, `Data.reset` и `Data.subscribe(table, cb)`. Объекты используют camelCase (`firstName`, `gameId`, `maxSlots`, `accountLogin`, `tournamentsParticipated` и т. п.). Remote adapter читает `from(...).select()` и вызывает authenticated `rpc('sa_*', ...)`; demo `subscribe` является no-op.

Порядок script-тегов: `config.js` → Supabase UMD → `supabase.js` → `data.js` → `auth.js` → `ui.js` → `pages/*.js` → `app.js` → `double-elimination.js`. Создаётся один Supabase client.

## Безопасность — честное описание

- Publishable browser key в `js/config.js` — нормальная практика для Supabase; он не является secret service key.
- Новые пароли хранятся как SHA-256 hex-хэши. Это учебная схема, а не замена современного password hashing с солью; legacy FNV verification сохранена только для старых локальных данных.
- Прямой `SELECT` на `accounts` закрыт для `anon` и `authenticated`; публичный `public_accounts` view явно перечисляет поля и не содержит `password_hash`.
- RLS включена на всех таблицах. Чтение games/tournaments/applications/brackets/teams/students публичное; invitations доступны только владельцу, капитану, принявшему приглашение участнику команды или администратору через политики и проверенные RPC.
- Все административные и пользовательские mutations, кроме публичной `sa_register`, выполняются через `SECURITY DEFINER` RPC с проверкой login, hash и role. Password patch в `sa_update_account` запрещён на SQL уровне; admin reset требует admin actor.
- RPC проверяют duplicate/slot limits, own-pending withdrawal, admin approval limits, delete restrictions, self-delete/demote, last-admin, account-authorship и bracket-participant protections.
- **Это учебный проект. Для production нужен Supabase Auth, безопасное хранение хэшей паролей и пересмотр модели авторизации; текущая custom hash/RPC-схема недостаточно безопасна для реальных пользовательских данных.**

## Структура

```text
index.html
css/style.css
js/config.js             URL, publishable key и mode switch
js/supabase.js           один client и remote Data adapter
js/data.js               demo localStorage, student seeds и public Data API
js/auth.js               регистрация, вход, сессия и роли
js/app.js                роутер, shell, сетки и realtime rerender
js/double-elimination.js double-elimination domain engine
js/ui.js                 компоненты, тосты, модалки и анимации
js/pages/home.js
js/pages/tournaments.js
js/pages/tournament.js
js/pages/team.js
js/pages/profile.js
js/pages/login.js
js/pages/register.js
js/pages/admin.js
supabase/migrations/001_init.sql
supabase/migrations/002_team_invitations.sql
supabase/migrations/003_students.sql
supabase/migrations/004_double_elimination.sql
supabase/migrations/005_activity.sql
supabase/seed.sql
```

## Проверка

```bash
for file in js/*.js js/pages/*.js; do node --check "$file"; done
git diff --check
```

Локально проверены PGlite migration chain и repeat run, SQL registration/reset/RLS, double и legacy domain flows, idempotent activity, JSDOM registration/admin/bracket pages. Для release дополнительно нужно проверить реальный Supabase project, реальный браузер, widths 360/1440 px, remote adapter и отсутствие console errors. Эти remote-проверки не заменяются PGlite/JSDOM результатами.
