# Singularity Arena

Школьная киберспортивная платформа «Singularity Arena»: авторизация, каталог игр и турниров, заявки, турнирные сетки и панель администратора. Этапы 1–4 сохранены; этап 5 добавляет общую Supabase-базу, realtime и RLS, а также исправляет имя `mikhaylova.a` на **Арина Михайлова**.

Проект использует обычные HTML, CSS и классические JavaScript-файлы: без фреймворков, сборки, пакетного менеджера и ES-модулей. Hash-роутер и `textContent`-рендер работают и на статическом хостинге, и через `file://` в демо-режиме.

## Запуск локально

Для постоянного демо-хранилища запустите статический сервер:

```bash
python3 -m http.server 8080 --bind 0.0.0.0
```

Откройте `http://localhost:8080`. Можно также открыть `index.html` напрямую: классические скрипты и hash-роутер это поддерживают. Если браузер блокирует `localStorage` для `file://`, данные временно хранятся в памяти вкладки.

По умолчанию в `js/config.js` включён общий режим. Для полностью локального демо установите `USE_SUPABASE=false` или оставьте `SUPABASE_URL` / `SUPABASE_ANON_KEY` пустыми. При отключённой или неполной конфигурации приложение автоматически использует `localStorage` и не ломает интерфейс.

## Supabase Studio: ручная установка

1. Откройте project в [Supabase Studio](https://supabase.com/dashboard) и перейдите в **SQL Editor**.
2. Выполните `supabase/migrations/001_init.sql` — создаст таблицы, RLS-политики, `public_accounts`, RPC-функции и публикации realtime.
3. После успешного выполнения миграции выполните `supabase/seed.sql` — games, 13 аккаунтов с SHA-256-хэшами, турниры `t1`–`t3` и stage-2 заявки.
4. Проверьте, что в `js/config.js` указаны URL и publishable key вашего project. Файлы миграции и seed намеренно **не применяются автоматически** из репозитория.

Seed использует `ON CONFLICT DO NOTHING`; отдельное точечное обновление исправляет старое имя `Ария` только для `mikhaylova.a`. Повторный seed не должен сбрасывать пароли или пользовательские турниры.

## Публикация

Проект является статическим сайтом с точкой входа `index.html`; его можно разместить на Cloudflare Pages или любом другом static host. Auto-deploy настраивается в панели хостинга: в репозитории нет CI workflow, поэтому сам push в `main` не гарантирует публикацию. GitHub Pages для этого проекта не требуется.

## Демо-аккаунты

Свободной регистрации нет: аккаунты выдаёт администрация. В seed — **13 аккаунтов**: 3 администратора и 10 игроков, все 9 класс. Временные пары stage-2 намеренно не повторяются в этой документации; для общего режима пароль можно заменить через «Смену пароля» или административный сброс.

| Роль | Логин | ФИО |
| --- | --- | --- |
| Администратор | `piterkin.i` | Иван Питеркин |
| Администратор | `ilin.m` | Максим Ильин |
| Администратор | `tikhonov.r` | Роман Тихонов |
| Игрок | `arsentyev.v` | Влад Арсентьев |
| Игрок | `kudryashov.a` | Антон Кудряшов |
| Игрок | `lvova.s` | София Львова |
| Игрок | `terentev.l` | Лев Терентьев |
| Игрок | `mikhaylova.a` | Арина Михайлова |
| Игрок | `pantilov.i` | Иван Пантилов |
| Игрок | `nikolaev.e` | Егор Николаев |
| Игрок | `antonov.s` | Святослав Антонов |
| Игрок | `dolgova.v` | Варя Долгова |
| Игрок | `govorova.m` | Мария Говорова |

## Что реализовано

- Тёмная неоновая дизайн-система, адаптивные карточки/таблицы, canvas-фоны, доступные модальные окна, тосты и клавиатурная навигация.
- Hash-роутинг: `#/`, `#/tournaments`, `#/tournament/{id}`, `#/profile`, `#/admin`.
- Вход по выданным логину и паролю, роли `admin`/`player`, защищённые маршруты и выход.
- Каталог турниров с поиском, фильтрами, сортировкой и пустыми состояниями; детальная страница с участниками и составами.
- Подача и отзыв заявок, защита от дублей, лимиты мест и модерация администратором.
- Single-elimination сетки: Fisher–Yates, BYE, передача победителей, счёт, чемпион, рекурсивный сброс следующих результатов.
- Управление играми и аккаунтами, JSON-импорт/экспорт, каскадные удаления и protections для последнего админа, self-delete/demote и участников сетки.
- Этап 5: общий backend, realtime-подписки и повторный рендер затронутых представлений, индикатор режима в футере и сообщение `Нет связи с сервером` при сетевом сбое.

### Исправление имени

В демо-сидах и `supabase/seed.sql` используется `Арина Михайлова`. При инициализации демо-режима точечная миграция изменяет только существующую запись `mikhaylova.a` со старым именем `Ария` в `localStorage sa_accounts`; `sa_seed_version`, турниры, заявки и сетки не перезаписываются. Имена в slots сетки дополнительно обновляются из актуальной записи аккаунта в памяти, поэтому профиль, админка, заявки и сетки показывают «Арина Михайлова».

## Данные и API

В демо mode ключи `localStorage` используют префикс `sa_`: `sa_accounts`, `sa_games`, `sa_tournaments`, `sa_applications`, `sa_brackets`, `sa_session` и `sa_seed_version`. Сессия содержит только `{ login, role, ts }`; credential для authenticated RPC живёт только в оперативной памяти до перезагрузки. В общем режиме после перезагрузки требуется повторный вход.

Публичный асинхронный API сохранён: `Data.accounts`, `Data.games`, `Data.tournaments`, `Data.applications`, `Data.brackets`, `Data.session`, `Data.reset`, а также `Data.subscribe(table, cb)`. Объекты по-прежнему используют camelCase (`firstName`, `gameId`, `maxSlots`, `accountLogin` и т. п.). Remote-адаптер читает `from(...).select()` и вызывает authenticated `rpc('sa_*', ...)`; демо `subscribe` является no-op.

Порядок обычных script-тегов: `config.js` → Supabase UMD (`window.supabase`) → `supabase.js` → `data.js` → `auth.js` → `ui.js` → `pages/*.js` → `app.js`. Создаётся один Supabase client. При пустой конфигурации или недоступном CDN включается демо-адаптер.

## Безопасность — честное описание

- Publishable browser key в `js/config.js` — нормальная практика для Supabase; он не является secret service key.
- Пароли в демо-сидах и seed хранятся как SHA-256 hex-хэши, а не в открытом виде. Demo и remote mode всегда используют SHA-256, включая pure-JS fallback; legacy FNV verification сохранена только для старых локальных демо-данных. Это учебная схема, а не замена современного password hashing с солью.
- Прямой `SELECT` на `accounts` закрыт для `anon` и `authenticated`; публичный `public_accounts` view явно перечисляет поля и не содержит `password_hash`.
- RLS включена на всех таблицах. Чтение games/tournaments/applications/brackets публичное; все writes выполняются через `SECURITY DEFINER` RPC с проверкой login, hash и role.
- RPC проверяют duplicate/slot limits, own-pending withdrawal, admin approval limits, delete restrictions, self-delete/demote, last-admin, account-authorship и bracket-participant protections. В общем режиме турнир с результатами или чемпионом нельзя удалить; незавершённые турниры сохраняют каскадное удаление заявок и сетки.
- **Это учебный проект. Для production нужен Supabase Auth, безопасное хранение хэшей паролей и пересмотр модели авторизации; текущая custom hash/RPC-схема недостаточно безопасна для реальных пользовательских данных.**

## Структура

```text
index.html
css/style.css
js/config.js             URL, publishable key и mode switch
js/supabase.js           один client и remote Data adapter
js/data.js               демо localStorage, сиды и public Data API
js/auth.js               вход, сессия, роли и смена пароля
js/app.js                роутер, shell, сетки и realtime rerender
js/ui.js                 компоненты, тосты, модалки и анимации
js/pages/home.js
js/pages/tournaments.js
js/pages/tournament.js
js/pages/profile.js
js/pages/admin.js
supabase/migrations/001_init.sql
supabase/seed.sql
```

## Проверка

```bash
for file in js/*.js js/pages/*.js; do node --check "$file"; done
git diff --check
```

Затем в демо-режиме проверьте регрессию этапов 1–4, вход `piterkin.i` и `arsentyev.v`, отклонение неправильного пароля и точечную Arina-миграцию без сброса турниров. В Supabase после ручного запуска SQL проверьте оба входа, закрытие accounts SELECT, отсутствие `password_hash`, отклонение invalid mutations, realtime между двумя браузерами для tournaments/applications/approval и ширины 360/1440 px без overflow и console errors. Эти remote-проверки требуют фактического выполнения миграции и seed в Studio.
