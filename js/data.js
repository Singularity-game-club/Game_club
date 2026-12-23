/*
 * Singularity Arena — data layer.
 * This is the only file that reads from or writes to localStorage.
 * All public methods are asynchronous so later stages can replace the
 * storage adapter without changing the pages.
 */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  var PREFIX = 'sa_';
  var SEED_VERSION = '2';
  var KEYS = {
    accounts: 'accounts',
    games: 'games',
    tournaments: 'tournaments',
    applications: 'applications',
    brackets: 'brackets',
    session: 'session',
    seedVersion: 'seed_version'
  };

  // The memory fallback keeps the application usable when a browser blocks
  // localStorage (some file:// and private browsing configurations do this).
  var memoryStorage = Object.create(null);
  var storageUnavailable = false;
  var initializationPromise = null;

  function storageKey(key) {
    return PREFIX + key;
  }

  function getItem(key) {
    var fullKey = storageKey(key);
    if (!storageUnavailable) {
      try {
        return global.localStorage.getItem(fullKey);
      } catch (error) {
        storageUnavailable = true;
      }
    }
    return Object.prototype.hasOwnProperty.call(memoryStorage, fullKey)
      ? memoryStorage[fullKey]
      : null;
  }

  function setItem(key, value) {
    var fullKey = storageKey(key);
    var stringValue = String(value);
    if (!storageUnavailable) {
      try {
        global.localStorage.setItem(fullKey, stringValue);
        return;
      } catch (error) {
        storageUnavailable = true;
      }
    }
    memoryStorage[fullKey] = stringValue;
  }

  function removeItem(key) {
    var fullKey = storageKey(key);
    delete memoryStorage[fullKey];
    if (!storageUnavailable) {
      try {
        global.localStorage.removeItem(fullKey);
      } catch (error) {
        storageUnavailable = true;
      }
    }
  }

  function readJSON(key, fallback) {
    var raw = getItem(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    setItem(key, JSON.stringify(value));
  }

  function clone(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function randomId() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return global.crypto.randomUUID();
    }
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function fallbackHash(value) {
    // FNV-1a is deliberately only a file:// fallback. Normal deployments use
    // Web Crypto and store a hexadecimal SHA-256 digest.
    var stringValue = String(value);
    var hash = 2166136261;
    for (var index = 0; index < stringValue.length; index += 1) {
      hash ^= stringValue.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return 'fnv1a:' + (hash >>> 0).toString(16).padStart(8, '0');
  }

  async function hashPassword(value) {
    var stringValue = String(value);
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === 'function' && typeof global.TextEncoder === 'function') {
      try {
        var encoded = new global.TextEncoder().encode(stringValue);
        var digest = await global.crypto.subtle.digest('SHA-256', encoded);
        var bytes = new Uint8Array(digest);
        var hex = '';
        for (var index = 0; index < bytes.length; index += 1) {
          hex += bytes[index].toString(16).padStart(2, '0');
        }
        return hex;
      } catch (error) {
        // Fall through to the same fallback used for restricted file:// contexts.
      }
    }
    return fallbackHash(stringValue);
  }

  async function verifyPassword(value, expectedHash) {
    if (typeof expectedHash !== 'string') return false;
    if (expectedHash.indexOf('fnv1a:') === 0) {
      return fallbackHash(value) === expectedHash;
    }
    return (await hashPassword(value)) === expectedHash;
  }

  function seedDate(offsetDays) {
    var date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offsetDays);
    return date.toISOString();
  }

  var GAME_SEEDS = [
    { id: 'g-brawl', name: 'Brawl Stars', emoji: '🌟', color: '#FFC53D', formats: ['1v1', '3v3'] },
    { id: 'g-cr', name: 'Clash Royale', emoji: '👑', color: '#4C8DFF', formats: ['1v1'] },
    { id: 'g-cs2', name: 'Counter-Strike 2', emoji: '🎯', color: '#FF7A1A', formats: ['1v1', '5v5'] }
  ];

  var ACCOUNT_SEEDS = [
    { login: 'arsentyev.v', password: 'r7w3rv2a', firstName: 'Влад', lastName: 'Арсентьев', grade: 9, role: 'player' },
    { login: 'kudryashov.a', password: 'zqxhsypy', firstName: 'Антон', lastName: 'Кудряшов', grade: 9, role: 'player' },
    { login: 'lvova.s', password: 'nbbmnpr8', firstName: 'София', lastName: 'Львова', grade: 9, role: 'player' },
    { login: 'piterkin.i', password: 'qxquebz7', firstName: 'Иван', lastName: 'Питеркин', grade: 9, role: 'admin' },
    { login: 'terentev.l', password: 'e266ej7h', firstName: 'Лев', lastName: 'Терентьев', grade: 9, role: 'player' },
    { login: 'mikhaylova.a', password: 'ykabvzvg', firstName: 'Ария', lastName: 'Михайлова', grade: 9, role: 'player' },
    { login: 'pantilov.i', password: 'gtkbwep6', firstName: 'Иван', lastName: 'Пантилов', grade: 9, role: 'player' },
    { login: 'nikolaev.e', password: '6tcnd489', firstName: 'Егор', lastName: 'Николаев', grade: 9, role: 'player' },
    { login: 'antonov.s', password: '9jbhseqg', firstName: 'Святослав', lastName: 'Антонов', grade: 9, role: 'player' },
    { login: 'dolgova.v', password: 'pca4kpkv', firstName: 'Варя', lastName: 'Долгова', grade: 9, role: 'player' },
    { login: 'ilin.m', password: '2quqmkwe', firstName: 'Максим', lastName: 'Ильин', grade: 9, role: 'admin' },
    { login: 'tikhonov.r', password: 'brv5vre9', firstName: 'Роман', lastName: 'Тихонов', grade: 9, role: 'admin' },
    { login: 'govorova.m', password: 'uf5phbgd', firstName: 'Мария', lastName: 'Говорова', grade: 9, role: 'player' }
  ];

  var TOURNAMENT_SEEDS = [
    {
      id: 't1',
      gameId: 'g-cs2',
      title: 'Singularity Cup #1',
      description: 'Первый школьный турнир по CS2. Формат 1v1, single elimination.',
      format: '1v1',
      maxSlots: 8,
      startDate: seedDate(0),
      status: 'live',
      prize: 'Грамота + звание чемпиона школы',
      createdBy: 'piterkin.i'
    },
    {
      id: 't2',
      gameId: 'g-brawl',
      title: 'Brawl Stars: Открытие сезона',
      description: 'Командный турнир 3v3. Собери команду и подай заявку.',
      format: '3v3',
      maxSlots: 16,
      startDate: seedDate(7),
      status: 'registration',
      prize: 'Грамота + мерч школы',
      createdBy: 'piterkin.i'
    },
    {
      id: 't3',
      gameId: 'g-cr',
      title: 'Royale Ladder',
      description: 'Ладдер-турнир по Clash Royale.',
      format: '1v1',
      maxSlots: 8,
      startDate: seedDate(14),
      status: 'soon',
      prize: 'Грамота',
      createdBy: 'ilin.m'
    }
  ];

  function applicationSeed(id, tournamentId, accountLogin, status, extra) {
    var base = {
      id: id,
      tournamentId: tournamentId,
      accountLogin: accountLogin,
      teamName: null,
      roster: null,
      status: status,
      createdAt: nowISO()
    };
    return Object.assign(base, extra || {});
  }

  function makeApplicationSeeds() {
    var seeds = [
      applicationSeed('a-t1-arsentyev', 't1', 'arsentyev.v', 'approved'),
      applicationSeed('a-t1-kudryashov', 't1', 'kudryashov.a', 'approved'),
      applicationSeed('a-t1-lvova', 't1', 'lvova.s', 'approved'),
      applicationSeed('a-t1-terentev', 't1', 'terentev.l', 'approved'),
      applicationSeed('a-t1-mikhaylova', 't1', 'mikhaylova.a', 'approved'),
      applicationSeed('a-t1-pantilov', 't1', 'pantilov.i', 'approved'),
      applicationSeed('a-t1-nikolaev', 't1', 'nikolaev.e', 'pending'),
      applicationSeed('a-t1-antonov', 't1', 'antonov.s', 'rejected'),
      applicationSeed('a-t2-dolgova', 't2', 'dolgova.v', 'pending', {
        teamName: 'Валькирии',
        roster: 'Долгова, Львова, Говорова'
      }),
      applicationSeed('a-t2-govorova', 't2', 'govorova.m', 'pending', {
        teamName: 'Космос',
        roster: 'Говорова, Михайлова'
      }),
      applicationSeed('a-t2-nikolaev', 't2', 'nikolaev.e', 'pending', {
        teamName: 'Николаев и Ко',
        roster: 'Николаев, Антонов, Пантилов'
      })
    ];
    return seeds;
  }

  async function seedAll() {
    var accounts = await Promise.all(ACCOUNT_SEEDS.map(async function (account) {
      var record = clone(account);
      record.passwordHash = await hashPassword(record.password);
      delete record.password;
      record.createdAt = nowISO();
      return record;
    }));

    var tournaments = clone(TOURNAMENT_SEEDS);
    tournaments[0].startDate = seedDate(0);
    tournaments[1].startDate = seedDate(7);
    tournaments[2].startDate = seedDate(14);
    writeJSON(KEYS.accounts, accounts);
    writeJSON(KEYS.games, GAME_SEEDS);
    writeJSON(KEYS.tournaments, tournaments);
    writeJSON(KEYS.applications, makeApplicationSeeds());
    writeJSON(KEYS.brackets, {});
    removeItem(KEYS.session);
    // Write the version last: an interrupted seed never looks complete.
    setItem(KEYS.seedVersion, SEED_VERSION);
  }

  async function initialize() {
    var version = getItem(KEYS.seedVersion);
    var requiredKeys = [KEYS.accounts, KEYS.games, KEYS.tournaments, KEYS.applications, KEYS.brackets];
    var missingData = requiredKeys.some(function (key) { return getItem(key) === null; });
    if (version !== SEED_VERSION || missingData) {
      await seedAll();
    }
  }

  function ensureInitialized() {
    if (!initializationPromise) {
      initializationPromise = initialize().catch(function (error) {
        initializationPromise = null;
        throw error;
      });
    }
    return initializationPromise;
  }

  function records(key) {
    var value = readJSON(key, []);
    return Array.isArray(value) ? value : [];
  }

  function normalizeLoginValue(login) {
    return String(login || '').trim().toLowerCase();
  }

  function findByLogin(login) {
    var normalized = normalizeLoginValue(login);
    return records(KEYS.accounts).find(function (account) {
      return normalizeLoginValue(account.login) === normalized;
    }) || null;
  }

  function notFound(entity) {
    return new Error(entity + ' not found');
  }

  function mutationError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  // Logins are deliberately ASCII: they are used in URLs, session records and
  // bracket references, and remain unambiguous when case is ignored.
  function validateLogin(login) {
    if (typeof login !== 'string') {
      throw mutationError('INVALID_LOGIN', 'Логин должен быть строкой');
    }
    var normalized = normalizeLoginValue(login);
    if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(normalized)) {
      throw mutationError('INVALID_LOGIN', 'Логин: 3–40 символов; латинские буквы, цифры, точка, дефис или underscore; начинается с буквы или цифры');
    }
    return normalized;
  }

  function currentActorLogin() {
    if (global.App && global.App.state && global.App.state.user && global.App.state.user.login) {
      return normalizeLoginValue(global.App.state.user.login);
    }
    var session = readJSON(KEYS.session, null);
    return session && session.login ? normalizeLoginValue(session.login) : '';
  }

  function validateAccountFields(record) {
    var login = validateLogin(record && record.login);
    if (typeof record.firstName !== 'string' || typeof record.lastName !== 'string') {
      throw mutationError('INVALID_NAME', 'Имя и фамилия должны быть строками');
    }
    var firstName = record.firstName.trim();
    var lastName = record.lastName.trim();
    if (!firstName || !lastName) {
      throw mutationError('INVALID_NAME', 'Имя и фамилия обязательны');
    }
    if (firstName.length > 60 || lastName.length > 60) {
      throw mutationError('INVALID_NAME', 'Имя и фамилия должны содержать не более 60 символов');
    }
    if (typeof record.grade === 'boolean' || record.grade === null || record.grade === '') {
      throw mutationError('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
    }
    var grade = Number(record.grade);
    if (!Number.isInteger(grade) || grade < 1 || grade > 11) {
      throw mutationError('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
    }
    if (record.role !== 'player' && record.role !== 'admin') {
      throw mutationError('INVALID_ROLE', 'Роль должна быть игрок или администратор');
    }
    if (Object.prototype.hasOwnProperty.call(record, 'password') && typeof record.password !== 'string') {
      throw mutationError('INVALID_PASSWORD', 'Пароль должен быть строкой');
    }
    if (Object.prototype.hasOwnProperty.call(record, 'password') && record.password.length < 6) {
      throw mutationError('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
    }
    if (!record.password && !record.passwordHash) {
      throw mutationError('PASSWORD_REQUIRED', 'Пароль обязателен');
    }
    return { login: login, firstName: firstName, lastName: lastName, grade: grade, role: record.role };
  }

  function validateGameFields(record) {
    var name = String(record && record.name || '').trim();
    if (name.length < 2 || name.length > 40) {
      throw mutationError('INVALID_GAME_NAME', 'Название игры должно содержать от 2 до 40 символов');
    }
    var emoji = String(record.emoji || '').trim();
    if (!emoji) throw mutationError('INVALID_GAME_EMOJI', 'Выберите эмодзи игры');
    var color = String(record.color || '').trim();
    if (!/^#[0-9a-f]{6}$/i.test(color)) {
      throw mutationError('INVALID_GAME_COLOR', 'Выберите корректный цвет игры');
    }
    var formats = Array.isArray(record.formats) ? record.formats.slice() : [];
    if (!formats.length) {
      throw mutationError('INVALID_GAME_FORMATS', 'Выберите хотя бы один формат');
    }
    formats = formats.map(function (format) { return String(format); });
    if (formats.some(function (format) { return ['1v1', '3v3', '5v5'].indexOf(format) < 0; })) {
      throw mutationError('INVALID_GAME_FORMATS', 'Формат должен быть 1v1, 3v3 или 5v5');
    }
    return { name: name, emoji: emoji, color: color.toUpperCase(), formats: formats };
  }

  function assertUniqueAccountLogin(all, login, excludeLogin) {
    var normalized = normalizeLoginValue(login);
    var excluded = normalizeLoginValue(excludeLogin);
    if (all.some(function (account) {
      return normalizeLoginValue(account.login) === normalized && normalizeLoginValue(account.login) !== excluded;
    })) {
      throw mutationError('ACCOUNT_EXISTS', 'Аккаунт с таким логином уже существует');
    }
  }

  function assertUniqueGameName(all, name, excludeId) {
    var normalized = String(name || '').trim().toLowerCase();
    if (all.some(function (game) {
      return game.id !== excludeId && String(game.name || '').trim().toLowerCase() === normalized;
    })) {
      throw mutationError('GAME_EXISTS', 'Игра с таким названием уже существует');
    }
  }

  function assertAccountRoleProtection(all, previous, next) {
    var actor = currentActorLogin();
    if (actor === normalizeLoginValue(previous.login) && previous.role === 'admin' && next.role !== 'admin') {
      throw mutationError('ACCOUNT_SELF_DEMOTION', 'Нельзя понизить самого себя');
    }
    var admins = all.filter(function (account) { return account.role === 'admin'; }).length;
    if (previous.role === 'admin' && next.role !== 'admin' && admins <= 1) {
      throw mutationError('LAST_ADMIN', 'Должен остаться хотя бы один админ');
    }
  }

  function slotReferencesLogin(slot, login) {
    if (!slot || typeof slot !== 'object') return false;
    var normalized = normalizeLoginValue(login);
    return ['login', 'accountLogin', 'captainLogin', 'playerLogin', 'userLogin'].some(function (key) {
      return slot[key] !== undefined && slot[key] !== null && normalizeLoginValue(slot[key]) === normalized;
    });
  }

  function bracketReferencesLogin(bracket, login) {
    if (!bracket || typeof bracket !== 'object') return false;
    if (slotReferencesLogin(bracket, login)) return true;
    if (typeof bracket.champion === 'string' && normalizeLoginValue(bracket.champion) === normalizeLoginValue(login)) return true;
    if (slotReferencesLogin(bracket.champion, login)) return true;
    var rounds = Array.isArray(bracket.rounds) ? bracket.rounds : [];
    var found = rounds.some(function (matches) {
      return (Array.isArray(matches) ? matches : []).some(function (match) {
        return !!match && (slotReferencesLogin(match.a, login) || slotReferencesLogin(match.b, login));
      });
    });
    if (found) return true;
    return (Array.isArray(bracket.slots) ? bracket.slots : []).some(function (slot) {
      return slotReferencesLogin(slot, login);
    });
  }

  function findAccountBracketReferences(login) {
    var brackets = readJSON(KEYS.brackets, {});
    var tournaments = records(KEYS.tournaments);
    var titles = {};
    tournaments.forEach(function (tournament) { titles[tournament.id] = tournament.title; });
    return Object.keys(brackets).filter(function (tournamentId) {
      return bracketReferencesLogin(brackets[tournamentId], login);
    }).map(function (tournamentId) {
      return { tournamentId: tournamentId, title: titles[tournamentId] || tournamentId };
    });
  }

  function bracketReferenceError(reference) {
    return mutationError('BRACKET_REFERENCE', 'Участник в сетке турнира „' + reference.title + '“. Сначала пересформируйте сетку');
  }

  function assertAccountDeleteProtection(all, account) {
    var admins = all.filter(function (item) { return item.role === 'admin'; }).length;
    if (account.role === 'admin' && admins <= 1) {
      throw mutationError('LAST_ADMIN', 'Должен остаться хотя бы один админ');
    }
    if (currentActorLogin() === normalizeLoginValue(account.login)) {
      throw mutationError('ACCOUNT_SELF_DELETE', 'Нельзя удалить собственный аккаунт');
    }
    var references = findAccountBracketReferences(account.login);
    if (references.length) throw bracketReferenceError(references[0]);
  }

  function syncBracketIdentity(brackets, previousLogin, account) {
    var oldLogin = normalizeLoginValue(previousLogin);
    var newLogin = normalizeLoginValue(account.login);
    function updateSlot(slot) {
      if (!slot || typeof slot !== 'object' || !slotReferencesLogin(slot, oldLogin)) return;
      ['login', 'accountLogin', 'captainLogin', 'playerLogin', 'userLogin'].forEach(function (key) {
        if (slot[key] !== undefined && slot[key] !== null && normalizeLoginValue(slot[key]) === oldLogin) slot[key] = newLogin;
      });
      if (!slot.teamName) {
        var fullName = (String(account.firstName || '') + ' ' + String(account.lastName || '')).trim() || newLogin;
        if (Object.prototype.hasOwnProperty.call(slot, 'name')) slot.name = fullName;
        if (Object.prototype.hasOwnProperty.call(slot, 'FIO')) slot.FIO = fullName;
        if (Object.prototype.hasOwnProperty.call(slot, 'firstName')) slot.firstName = account.firstName;
        if (Object.prototype.hasOwnProperty.call(slot, 'lastName')) slot.lastName = account.lastName;
        if (Object.prototype.hasOwnProperty.call(slot, 'grade')) slot.grade = account.grade;
      }
    }
    Object.keys(brackets || {}).forEach(function (tournamentId) {
      var bracket = brackets[tournamentId];
      if (!bracket || typeof bracket !== 'object') return;
      if (typeof bracket.champion === 'string' && normalizeLoginValue(bracket.champion) === oldLogin) bracket.champion = newLogin;
      updateSlot(bracket.champion);
      (Array.isArray(bracket.rounds) ? bracket.rounds : []).forEach(function (matches) {
        (Array.isArray(matches) ? matches : []).forEach(function (match) {
          if (!match) return;
          updateSlot(match.a);
          updateSlot(match.b);
        });
      });
      (Array.isArray(bracket.slots) ? bracket.slots : []).forEach(updateSlot);
    });
    return brackets;
  }

  async function accountPatch(patch) {
    var next = clone(patch) || {};
    if (Object.prototype.hasOwnProperty.call(next, 'password')) {
      next.passwordHash = await hashPassword(next.password);
      delete next.password;
    }
    return next;
  }

  function assertNoActiveDuplicate(all, candidate, excludeId) {
    if (!candidate || (candidate.status !== 'pending' && candidate.status !== 'approved')) return;
    var login = String(candidate.accountLogin || '').trim().toLowerCase();
    var duplicate = all.find(function (item) {
      return item.id !== excludeId &&
        item.tournamentId === candidate.tournamentId &&
        String(item.accountLogin || '').trim().toLowerCase() === login &&
        (item.status === 'pending' || item.status === 'approved');
    });
    if (duplicate) {
      var error = new Error('Active application already exists');
      error.code = 'DUPLICATE_APPLICATION';
      throw error;
    }
  }

  async function restoreApplicationRecord(record) {
    await ensureInitialized();
    if (!record || !record.id) throw new Error('Application id is required');
    var all = records(KEYS.applications);
    var index = all.findIndex(function (item) { return item.id === record.id; });
    var restored = clone(record);
    if (index >= 0) all[index] = restored;
    else all.push(restored);
    writeJSON(KEYS.applications, all);
    return clone(restored);
  }

  async function restoreTournamentSnapshot(snapshot) {
    await ensureInitialized();
    if (!snapshot || !snapshot.tournament || !snapshot.tournament.id) {
      throw new Error('Tournament snapshot is required');
    }
    var tournaments = records(KEYS.tournaments);
    var tournamentIndex = tournaments.findIndex(function (item) {
      return item.id === snapshot.tournament.id;
    });
    if (tournamentIndex >= 0) tournaments[tournamentIndex] = clone(snapshot.tournament);
    else tournaments.push(clone(snapshot.tournament));
    writeJSON(KEYS.tournaments, tournaments);

    var applications = records(KEYS.applications);
    (snapshot.applications || []).forEach(function (record) {
      var index = applications.findIndex(function (item) { return item.id === record.id; });
      if (index >= 0) applications[index] = clone(record);
      else applications.push(clone(record));
    });
    writeJSON(KEYS.applications, applications);

    var brackets = readJSON(KEYS.brackets, {});
    if (snapshot.bracket) brackets[snapshot.tournament.id] = clone(snapshot.bracket);
    else delete brackets[snapshot.tournament.id];
    writeJSON(KEYS.brackets, brackets);
    return clone(snapshot.tournament);
  }

  var Data = {
    accounts: {
      async list() {
        await ensureInitialized();
        return clone(records(KEYS.accounts));
      },
      async get(login) {
        await ensureInitialized();
        return clone(findByLogin(login));
      },
      async create(account) {
        await ensureInitialized();
        if (!account) throw mutationError('INVALID_ACCOUNT', 'Аккаунт обязателен');
        var all = records(KEYS.accounts);
        var record = clone(account);
        var validated = validateAccountFields(record);
        assertUniqueAccountLogin(all, validated.login);
        record.login = validated.login;
        record.firstName = validated.firstName;
        record.lastName = validated.lastName;
        record.grade = validated.grade;
        record.role = validated.role;
        var patch = await accountPatch(record);
        Object.assign(record, patch);
        delete record.password;
        if (!record.passwordHash) throw mutationError('PASSWORD_REQUIRED', 'Пароль обязателен');
        record.createdAt = record.createdAt || nowISO();
        all.push(record);
        writeJSON(KEYS.accounts, all);
        return clone(record);
      },
      async update(login, patch) {
        await ensureInitialized();
        var all = records(KEYS.accounts);
        var index = all.findIndex(function (account) {
          return normalizeLoginValue(account.login) === normalizeLoginValue(login);
        });
        if (index < 0) throw notFound('Account');
        var previous = clone(all[index]);
        var changesInput = clone(patch) || {};
        var merged = Object.assign({}, previous, changesInput);
        var validated = validateAccountFields(merged);
        assertUniqueAccountLogin(all, validated.login, previous.login);
        var next = Object.assign({}, previous, changesInput);
        next.login = validated.login;
        next.firstName = validated.firstName;
        next.lastName = validated.lastName;
        next.grade = validated.grade;
        next.role = validated.role;
        assertAccountRoleProtection(all, previous, next);
        var changes = await accountPatch(changesInput);
        delete changes.password;
        next = Object.assign({}, previous, changes, {
          login: validated.login,
          firstName: validated.firstName,
          lastName: validated.lastName,
          grade: validated.grade,
          role: validated.role
        });
        var oldLogin = normalizeLoginValue(previous.login);
        var loginChanged = oldLogin !== normalizeLoginValue(next.login);
        all[index] = next;
        writeJSON(KEYS.accounts, all);

        var applications = records(KEYS.applications);
        var applicationsChanged = false;
        applications.forEach(function (application) {
          if (loginChanged && normalizeLoginValue(application.accountLogin) === oldLogin) {
            application.accountLogin = next.login;
            applicationsChanged = true;
          }
        });
        if (applicationsChanged) writeJSON(KEYS.applications, applications);

        var brackets = readJSON(KEYS.brackets, {});
        var beforeBrackets = JSON.stringify(brackets);
        syncBracketIdentity(brackets, previous.login, next);
        if (JSON.stringify(brackets) !== beforeBrackets) writeJSON(KEYS.brackets, brackets);

        if (loginChanged) {
          var tournaments = records(KEYS.tournaments);
          var tournamentsChanged = false;
          tournaments.forEach(function (tournament) {
            if (normalizeLoginValue(tournament.createdBy) === oldLogin) {
              tournament.createdBy = next.login;
              tournamentsChanged = true;
            }
          });
          if (tournamentsChanged) writeJSON(KEYS.tournaments, tournaments);
        }
        var session = readJSON(KEYS.session, null);
        if (session && normalizeLoginValue(session.login) === oldLogin) {
          session.login = next.login;
          session.role = next.role;
          writeJSON(KEYS.session, session);
        }
        return clone(next);
      },
      async remove(login) {
        await ensureInitialized();
        var all = records(KEYS.accounts);
        var normalized = normalizeLoginValue(login);
        var account = all.find(function (item) { return normalizeLoginValue(item.login) === normalized; });
        if (!account) return false;
        assertAccountDeleteProtection(all, account);
        var next = all.filter(function (item) { return normalizeLoginValue(item.login) !== normalized; });
        writeJSON(KEYS.accounts, next);
        // Account deletion is intentionally cascading. The administrator takes
        // a snapshot before calling this method so Undo can restore both parts.
        writeJSON(KEYS.applications, records(KEYS.applications).filter(function (application) {
          return normalizeLoginValue(application.accountLogin) !== normalized;
        }));
        var session = readJSON(KEYS.session, null);
        if (session && normalizeLoginValue(session.login) === normalized) removeItem(KEYS.session);
        return true;
      }
    },

    games: {
      async list() {
        await ensureInitialized();
        return clone(records(KEYS.games));
      },
      async get(id) {
        await ensureInitialized();
        return clone(records(KEYS.games).find(function (game) { return game.id === id; }) || null);
      },
      async create(game) {
        await ensureInitialized();
        if (!game) throw mutationError('INVALID_GAME', 'Игра обязательна');
        var record = clone(game);
        record.id = record.id || randomId();
        // Defaults keep the original public CRUD API convenient for callers;
        // the admin form always supplies and validates every field explicitly.
        record.emoji = record.emoji || '🌟';
        record.color = record.color || '#7C3AED';
        if (record.formats !== undefined && !Array.isArray(record.formats)) {
          throw mutationError('INVALID_GAME_FORMATS', 'Форматы должны быть массивом 1v1, 3v3 или 5v5');
        }
        record.formats = Array.isArray(record.formats) ? record.formats : ['1v1'];
        var validated = validateGameFields(record);
        var all = records(KEYS.games);
        assertUniqueGameName(all, validated.name);
        if (all.some(function (item) { return item.id === record.id; })) {
          throw mutationError('GAME_EXISTS', 'Игра с таким идентификатором уже существует');
        }
        record.name = validated.name;
        record.emoji = validated.emoji;
        record.color = validated.color;
        record.formats = validated.formats;
        all.push(record);
        writeJSON(KEYS.games, all);
        return clone(record);
      },
      async update(id, patch) {
        await ensureInitialized();
        var all = records(KEYS.games);
        var index = all.findIndex(function (game) { return game.id === id; });
        if (index < 0) throw notFound('Game');
        var changes = clone(patch) || {};
        delete changes.id;
        var merged = Object.assign({}, all[index], changes);
        var validated = validateGameFields(merged);
        assertUniqueGameName(all, validated.name, id);
        all[index] = Object.assign({}, all[index], changes, validated);
        writeJSON(KEYS.games, all);
        return clone(all[index]);
      },
      async remove(id) {
        await ensureInitialized();
        var all = records(KEYS.games);
        if (!all.some(function (game) { return game.id === id; })) return false;
        var tournamentCount = records(KEYS.tournaments).filter(function (tournament) {
          return tournament.gameId === id;
        }).length;
        if (tournamentCount) {
          throw mutationError('GAME_HAS_TOURNAMENTS', 'Нельзя удалить игру: есть турниры (' + tournamentCount + ')');
        }
        writeJSON(KEYS.games, all.filter(function (game) { return game.id !== id; }));
        return true;
      }
    },

    tournaments: {
      async list() {
        await ensureInitialized();
        return clone(records(KEYS.tournaments));
      },
      async get(id) {
        await ensureInitialized();
        return clone(records(KEYS.tournaments).find(function (tournament) { return tournament.id === id; }) || null);
      },
      async create(tournament) {
        await ensureInitialized();
        if (!tournament || !tournament.title) throw new Error('Tournament title is required');
        var record = clone(tournament);
        record.id = record.id || randomId();
        if (records(KEYS.tournaments).some(function (item) { return item.id === record.id; })) {
          throw new Error('Tournament already exists');
        }
        record.createdAt = record.createdAt || nowISO();
        var all = records(KEYS.tournaments);
        all.push(record);
        writeJSON(KEYS.tournaments, all);
        return clone(record);
      },
      async update(id, patch) {
        await ensureInitialized();
        var all = records(KEYS.tournaments);
        var index = all.findIndex(function (tournament) { return tournament.id === id; });
        if (index < 0) throw notFound('Tournament');
        var changes = clone(patch) || {};
        delete changes.id;
        all[index] = Object.assign({}, all[index], changes);
        writeJSON(KEYS.tournaments, all);
        return clone(all[index]);
      },
      async remove(id) {
        await ensureInitialized();
        var all = records(KEYS.tournaments);
        var next = all.filter(function (tournament) { return tournament.id !== id; });
        if (next.length === all.length) return false;
        writeJSON(KEYS.tournaments, next);
        writeJSON(KEYS.applications, records(KEYS.applications).filter(function (application) {
          return application.tournamentId !== id;
        }));
        var brackets = readJSON(KEYS.brackets, {});
        delete brackets[id];
        writeJSON(KEYS.brackets, brackets);
        return true;
      }
    },

    applications: {
      async list(filter) {
        await ensureInitialized();
        var all = records(KEYS.applications);
        if (typeof filter === 'function') return clone(all.filter(filter));
        if (!filter) return clone(all);
        return clone(all.filter(function (application) {
          return Object.keys(filter).every(function (key) {
            return application[key] === filter[key];
          });
        }));
      },
      async create(application) {
        await ensureInitialized();
        if (!application || !application.tournamentId || !application.accountLogin) {
          throw new Error('Tournament and account are required');
        }
        var record = clone(application);
        record.id = record.id || randomId();
        record.status = record.status || 'pending';
        record.teamName = record.teamName || null;
        record.roster = record.roster || null;
        record.createdAt = record.createdAt || nowISO();
        if (!records(KEYS.tournaments).some(function (tournament) { return tournament.id === record.tournamentId; })) {
          throw notFound('Tournament');
        }
        var all = records(KEYS.applications);
        assertNoActiveDuplicate(all, record, record.id);
        all.push(record);
        writeJSON(KEYS.applications, all);
        return clone(record);
      },
      async update(id, patch) {
        await ensureInitialized();
        var all = records(KEYS.applications);
        var index = all.findIndex(function (application) { return application.id === id; });
        if (index < 0) throw notFound('Application');
        var changes = clone(patch) || {};
        delete changes.id;
        var updated = Object.assign({}, all[index], changes);
        assertNoActiveDuplicate(all, updated, id);
        all[index] = updated;
        writeJSON(KEYS.applications, all);
        return clone(all[index]);
      },
      async remove(id) {
        await ensureInitialized();
        var all = records(KEYS.applications);
        var next = all.filter(function (application) { return application.id !== id; });
        if (next.length === all.length) return false;
        writeJSON(KEYS.applications, next);
        return true;
      }
    },

    brackets: {
      async get(tournamentId) {
        await ensureInitialized();
        var all = readJSON(KEYS.brackets, {});
        return clone(all[tournamentId] || null);
      },
      async set(tournamentId, bracket) {
        await ensureInitialized();
        if (!tournamentId) throw new Error('Tournament id is required');
        var all = readJSON(KEYS.brackets, {});
        if (bracket === null || bracket === undefined) {
          delete all[tournamentId];
        } else {
          var record = clone(bracket);
          record.tournamentId = tournamentId;
          all[tournamentId] = record;
        }
        writeJSON(KEYS.brackets, all);
        return clone(all[tournamentId] || null);
      }
    },

    session: {
      async get() {
        await ensureInitialized();
        return clone(readJSON(KEYS.session, null));
      },
      async set(login) {
        await ensureInitialized();
        var account = findByLogin(login);
        if (!account) throw notFound('Account');
        var session = { login: account.login, role: account.role, ts: nowISO() };
        writeJSON(KEYS.session, session);
        return clone(session);
      },
      async clear() {
        await ensureInitialized();
        removeItem(KEYS.session);
        return true;
      }
    },

    async reset() {
      if (initializationPromise) {
        try {
          await initializationPromise;
        } catch (error) {
          // A reset is also a recovery path for a partially initialized store.
        }
      }
      await seedAll();
      initializationPromise = Promise.resolve();
      return true;
    },

    // Security helpers are shared with auth.js so both use exactly the same
    // digest and fallback algorithm. They do not expose storage internals.
    hashPassword: hashPassword,
    verifyPassword: verifyPassword,
    fallbackHash: fallbackHash,
    randomId: randomId,

    // Internal restoration helpers are used only by undo actions. The public
    // CRUD signatures above remain unchanged.
    _internal: {
      restoreApplication: restoreApplicationRecord,
      restoreTournament: restoreTournamentSnapshot,
      async countApproved(tournamentId) {
        await ensureInitialized();
        return records(KEYS.applications).filter(function (application) {
          return application.tournamentId === tournamentId && application.status === 'approved';
        }).length;
      },
      async countTournamentsForGame(gameId) {
        await ensureInitialized();
        return records(KEYS.tournaments).filter(function (tournament) {
          return tournament.gameId === gameId;
        }).length;
      },
      async countAdmins() {
        await ensureInitialized();
        return records(KEYS.accounts).filter(function (account) { return account.role === 'admin'; }).length;
      },
      async findAccountBracketReferences(login) {
        await ensureInitialized();
        return findAccountBracketReferences(login);
      },
      bracketReferencesLogin: bracketReferencesLogin,
      async accountSnapshot(login) {
        await ensureInitialized();
        var account = findByLogin(login);
        if (!account) return null;
        return {
          account: clone(account),
          applications: clone(records(KEYS.applications).filter(function (application) {
            return normalizeLoginValue(application.accountLogin) === normalizeLoginValue(login);
          }))
        };
      },
      async restoreAccount(snapshot) {
        await ensureInitialized();
        if (!snapshot || !snapshot.account || !snapshot.account.login) {
          throw mutationError('INVALID_ACCOUNT_SNAPSHOT', 'Снимок аккаунта обязателен');
        }
        var all = records(KEYS.accounts);
        var login = normalizeLoginValue(snapshot.account.login);
        if (all.some(function (account) { return normalizeLoginValue(account.login) === login; })) {
          throw mutationError('ACCOUNT_EXISTS', 'Аккаунт с таким логином уже существует');
        }
        var account = clone(snapshot.account);
        account.login = login;
        all.push(account);
        writeJSON(KEYS.accounts, all);
        var applications = records(KEYS.applications);
        (snapshot.applications || []).forEach(function (record) {
          if (!record || !record.id) return;
          var index = applications.findIndex(function (item) { return item.id === record.id; });
          if (index >= 0) applications[index] = clone(record);
          else applications.push(clone(record));
        });
        writeJSON(KEYS.applications, applications);
        return clone(account);
      },
      async restoreGame(game) {
        await ensureInitialized();
        if (!game || !game.id) throw mutationError('INVALID_GAME_SNAPSHOT', 'Снимок игры обязателен');
        var all = records(KEYS.games);
        if (all.some(function (item) { return item.id === game.id; })) {
          throw mutationError('GAME_EXISTS', 'Игра с таким идентификатором уже существует');
        }
        var validated = validateGameFields(game);
        assertUniqueGameName(all, validated.name);
        var record = clone(game);
        record.name = validated.name;
        record.emoji = validated.emoji;
        record.color = validated.color;
        record.formats = validated.formats;
        all.push(record);
        writeJSON(KEYS.games, all);
        return clone(record);
      },
      validateAccountFields: validateAccountFields,
      validateGameFields: validateGameFields,
      normalizeLogin: normalizeLoginValue
    }
  };

  App.data = Data;
  global.Data = Data;
})(window);
