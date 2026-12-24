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
    teams: 'teams',
    invitations: 'invitations',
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
    // FNV-1a is retained only to verify legacy local demo credentials.
    // New demo seeds and new passwords use hexadecimal SHA-256 digests.
    var stringValue = String(value);
    var hash = 2166136261;
    for (var index = 0; index < stringValue.length; index += 1) {
      hash ^= stringValue.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return 'fnv1a:' + (hash >>> 0).toString(16).padStart(8, '0');
  }

  function sha256Utf8Bytes(value) {
    var stringValue = String(value);
    var bytes = [];
    for (var index = 0; index < stringValue.length; index += 1) {
      var code = stringValue.charCodeAt(index);
      if (code >= 0xD800 && code <= 0xDBFF && index + 1 < stringValue.length) {
        var next = stringValue.charCodeAt(index + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          code = 0x10000 + ((code - 0xD800) << 10) + (next - 0xDC00);
          index += 1;
        } else code = 0xFFFD;
      } else if (code >= 0xD800 && code <= 0xDFFF) code = 0xFFFD;
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xC0 | (code >> 6), 0x80 | (code & 63));
      else if (code < 0x10000) bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
      else bytes.push(0xF0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
    return bytes;
  }

  function sha256Hex(value) {
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var bytes = sha256Utf8Bytes(value);
    var bitLength = bytes.length * 8;
    var highLength = Math.floor(bitLength / 4294967296);
    var lowLength = bitLength % 4294967296;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    var shift;
    for (shift = 24; shift >= 0; shift -= 8) bytes.push(Math.floor(highLength / Math.pow(2, shift)) & 255);
    for (shift = 24; shift >= 0; shift -= 8) bytes.push(Math.floor(lowLength / Math.pow(2, shift)) & 255);
    function rotateRight(word, amount) { return (word >>> amount) | (word << (32 - amount)); }
    for (var offset = 0; offset < bytes.length; offset += 64) {
      var words = new Array(64);
      var index;
      for (index = 0; index < 16; index += 1) {
        var position = offset + index * 4;
        words[index] = ((bytes[position] << 24) | (bytes[position + 1] << 16) | (bytes[position + 2] << 8) | bytes[position + 3]) >>> 0;
      }
      for (index = 16; index < 64; index += 1) {
        var x = words[index - 15], y = words[index - 2];
        var sigma0 = rotateRight(x, 7) ^ rotateRight(x, 18) ^ (x >>> 3);
        var sigma1 = rotateRight(y, 17) ^ rotateRight(y, 19) ^ (y >>> 10);
        words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
      }
      var a = hash[0], b = hash[1], c = hash[2], d = hash[3];
      var e = hash[4], f = hash[5], g = hash[6], h = hash[7];
      for (index = 0; index < 64; index += 1) {
        var sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
        var choose = (e & f) ^ (~e & g);
        var temp1 = (h + sum1 + choose + K[index] + words[index]) >>> 0;
        var sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
        var majority = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (sum0 + majority) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      hash[0] = (hash[0] + a) >>> 0; hash[1] = (hash[1] + b) >>> 0;
      hash[2] = (hash[2] + c) >>> 0; hash[3] = (hash[3] + d) >>> 0;
      hash[4] = (hash[4] + e) >>> 0; hash[5] = (hash[5] + f) >>> 0;
      hash[6] = (hash[6] + g) >>> 0; hash[7] = (hash[7] + h) >>> 0;
    }
    return hash.map(function (word) { return word.toString(16).padStart(8, '0'); }).join('');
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
        // Restricted file:// and older browsers can still verify SHA-256 seeds
        // through the pure-JS implementation above.
      }
    }
    return sha256Hex(stringValue);
  }

  async function verifyPassword(value, expectedHash) {
    if (typeof expectedHash !== 'string') return false;
    if (expectedHash.indexOf('fnv1a:') === 0) {
      return fallbackHash(value) === expectedHash;
    }
    return (await hashPassword(value)) === expectedHash;
  }

  var GAME_SEEDS = [
    { id: 'g-brawl', name: 'Brawl Stars', emoji: '🌟', color: '#FFC53D', formats: ['1v1', '3v3', 'solo'] },
    { id: 'g-cr', name: 'Clash Royale', emoji: '👑', color: '#4C8DFF', formats: ['1v1'] },
    { id: 'g-cs2', name: 'Counter-Strike 2', emoji: '🎯', color: '#FF7A1A', formats: ['1v1', '5v5'] }
  ];

  var ACCOUNT_SEEDS = [
    { login: 'arsentyev.v', passwordHash: '1f46dee46c787556c286100e391d6b14c860688eaf23ec9cf7c86d532ee0efc2', firstName: 'Влад', lastName: 'Арсентьев', grade: 9, role: 'player' },
    { login: 'kudryashov.a', passwordHash: 'b5001d38c632caeae58fea788a2c843f262b67c13064613a615c7a3452c3260f', firstName: 'Антон', lastName: 'Кудряшов', grade: 9, role: 'player' },
    { login: 'lvova.s', passwordHash: '7dfecd719d1274722bcb8b0fae03905227d9b8a967a139ab206381010b0d4109', firstName: 'София', lastName: 'Львова', grade: 9, role: 'player' },
    { login: 'piterkin.i', passwordHash: 'f434d51e6d5af328b4b1524cd1f0bff6fff1b72ce50ab089031f90cfb2f95b88', firstName: 'Иван', lastName: 'Питеркин', grade: 9, role: 'admin' },
    { login: 'terentev.l', passwordHash: 'a7d13f3e1cd95db1afe31fbcd77f3f2e3bf8a9775c798520db002ea265fb45e0', firstName: 'Лев', lastName: 'Терентьев', grade: 9, role: 'player' },
    { login: 'mikhaylova.a', passwordHash: '33713faf759c4d85fa2aece7cb69c0bc02ef49a1e0c5b964ff9da3b73cba13a7', firstName: 'Арина', lastName: 'Михайлова', grade: 9, role: 'player' },
    { login: 'pantilov.i', passwordHash: '7407a494f34c43f3be864c3367f435bd9541178611fdfc27536e5de3c0e88cd8', firstName: 'Иван', lastName: 'Пантилов', grade: 9, role: 'player' },
    { login: 'nikolaev.e', passwordHash: '8b85b861aef57826f428e858bc8d72f3406441cbbb30b507b4411837069c336c', firstName: 'Егор', lastName: 'Николаев', grade: 9, role: 'player' },
    { login: 'antonov.s', passwordHash: 'f4209c618ec4b6bc4bb4c01722059de6570240ade4eb5f570470ace463a1949b', firstName: 'Святослав', lastName: 'Антонов', grade: 9, role: 'player' },
    { login: 'dolgova.v', passwordHash: '6e5ba21e82c51287ec73fa976051a3997c29c6f0b9592c8d66bbbff9868579f2', firstName: 'Варя', lastName: 'Долгова', grade: 9, role: 'player' },
    { login: 'ilin.m', passwordHash: 'd25200413108532f03668b4e9012d3ee374bc5ac9f02dcac64fc738d1fd1c66e', firstName: 'Максим', lastName: 'Ильин', grade: 9, role: 'admin' },
    { login: 'tikhonov.r', passwordHash: 'b2cb01e9e2a9e4eb1c6c01054392bb197817b179f51a4c3631ceb845acee6bc0', firstName: 'Роман', lastName: 'Тихонов', grade: 9, role: 'admin' },
    { login: 'govorova.m', passwordHash: 'd15997235a2159ffeea460cc203c7bf3180c8c1b6d0b457070d7651decff2ab6', firstName: 'Мария', lastName: 'Говорова', grade: 9, role: 'player' }
  ];

  async function seedAll(preserveExisting) {
    var accounts = ACCOUNT_SEEDS.map(function (account) {
      var record = clone(account);
      if (!/^[0-9a-f]{64}$/i.test(record.passwordHash || '')) {
        throw new Error('Invalid demo account password hash');
      }
      record.createdAt = nowISO();
      return record;
    });

    if (!preserveExisting || getItem(KEYS.accounts) === null) writeJSON(KEYS.accounts, accounts);
    if (!preserveExisting || getItem(KEYS.games) === null) writeJSON(KEYS.games, GAME_SEEDS);
    if (!preserveExisting || getItem(KEYS.tournaments) === null) writeJSON(KEYS.tournaments, []);
    if (!preserveExisting || getItem(KEYS.applications) === null) writeJSON(KEYS.applications, []);
    if (!preserveExisting || getItem(KEYS.teams) === null) writeJSON(KEYS.teams, []);
    if (!preserveExisting || getItem(KEYS.invitations) === null) writeJSON(KEYS.invitations, []);
    if (!preserveExisting || getItem(KEYS.brackets) === null) writeJSON(KEYS.brackets, {});
    if (preserveExisting) return;
    removeItem(KEYS.session);
    // Write the version last: an interrupted seed never looks complete.
    setItem(KEYS.seedVersion, SEED_VERSION);
  }

  // Stage 5: correct only the known demo account, without touching the seed
  // version, tournaments, applications, brackets, or any other account.
  // Some early fixtures used snake_case while the UI uses camelCase, so both
  // representations are migrated when present.
  function migrateDemoAccountName() {
    var raw = getItem(KEYS.accounts);
    if (raw === null) return false;
    try {
      var accounts = JSON.parse(raw);
      if (!Array.isArray(accounts)) return false;
      var changed = false;
      accounts.forEach(function (account) {
        if (!account || String(account.login || '').trim().toLowerCase() !== 'mikhaylova.a') return;
        if (account.firstName === 'Ария') {
          account.firstName = 'Арина';
          changed = true;
        }
        if (account.first_name === 'Ария') {
          account.first_name = 'Арина';
          changed = true;
        }
      });
      if (changed) writeJSON(KEYS.accounts, accounts);
      return changed;
    } catch (error) {
      return false;
    }
  }

  async function initialize() {
    // A targeted migration must never look like a reason to reseed and erase
    // tournaments created by the user.
    if (global.App && global.App.supabase && global.App.supabase.enabled) return;
    migrateDemoAccountName();
    var version = getItem(KEYS.seedVersion);
    var requiredKeys = [KEYS.accounts, KEYS.games, KEYS.tournaments, KEYS.applications, KEYS.teams, KEYS.invitations, KEYS.brackets];
    var missingData = requiredKeys.some(function (key) { return getItem(key) === null; });
    var hasAnyData = requiredKeys.some(function (key) { return getItem(key) !== null; });
    if (hasAnyData) {
      // Existing installations are migrated, not reset. Fill only absent keys;
      // in particular, an old seed version must never erase user tournaments.
      if (missingData) await seedAll(true);
      return;
    }
    if (version !== SEED_VERSION || missingData) await seedAll();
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
    if (formats.some(function (format) { return ['1v1', '3v3', '5v5', 'solo'].indexOf(format) < 0; })) {
      throw mutationError('INVALID_GAME_FORMATS', 'Формат должен быть 1v1, 3v3, 5v5 или solo');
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

  // Bracket slots historically contain a denormalized name. Hydrate only the
  // in-memory copy from the current account so a corrected name is visible in
  // brackets without rewriting user brackets or resetting tournament data.
  function hydrateBracketNames(bracket, accountList) {
    if (!bracket || typeof bracket !== 'object') return bracket;
    var result = clone(bracket);
    var accounts = Array.isArray(accountList) ? accountList : records(KEYS.accounts);
    var byLogin = {};
    accounts.forEach(function (account) {
      if (account && account.login) byLogin[normalizeLoginValue(account.login)] = account;
    });
    function updateSlot(slot) {
      if (!slot || typeof slot !== 'object' || slot.teamName) return;
      var login = slot.login || slot.accountLogin || slot.captainLogin || slot.playerLogin || slot.userLogin;
      var account = byLogin[normalizeLoginValue(login)];
      if (!account) return;
      var fullName = (String(account.firstName || account.first_name || '') + ' ' + String(account.lastName || account.last_name || '')).trim();
      if (Object.prototype.hasOwnProperty.call(slot, 'name')) slot.name = fullName || account.login;
      if (Object.prototype.hasOwnProperty.call(slot, 'FIO')) slot.FIO = fullName || account.login;
      if (Object.prototype.hasOwnProperty.call(slot, 'firstName')) slot.firstName = account.firstName || account.first_name || '';
      if (Object.prototype.hasOwnProperty.call(slot, 'lastName')) slot.lastName = account.lastName || account.last_name || '';
      if (Object.prototype.hasOwnProperty.call(slot, 'grade')) slot.grade = account.grade;
    }
    updateSlot(result.champion);
    (Array.isArray(result.rounds) ? result.rounds : []).forEach(function (matches) {
      (Array.isArray(matches) ? matches : []).forEach(function (match) {
        if (!match) return;
        updateSlot(match.a);
        updateSlot(match.b);
      });
    });
    (Array.isArray(result.slots) ? result.slots : []).forEach(updateSlot);
    return result;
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

  function assertAccountTeamDeleteProtection(account) {
    var login = normalizeLoginValue(account.login);
    if (records(KEYS.teams).some(function (team) { return normalizeLoginValue(team.captainLogin) === login; })) {
      throw mutationError('ACCOUNT_HAS_TEAM', 'Нельзя удалить аккаунт: он является капитаном команды');
    }
    if (records(KEYS.invitations).some(function (invitation) {
      return invitation.status === 'accepted' && normalizeLoginValue(invitation.invitedLogin) === login;
    })) {
      throw mutationError('ACCOUNT_HAS_TEAM', 'Нельзя удалить аккаунт: он входит в состав команды');
    }
    var fullName = normalizeLoginValue((String(account.firstName || account.first_name || '') + ' ' +
      String(account.lastName || account.last_name || '')).trim());
    if (records(KEYS.applications).some(function (application) {
      return normalizeLoginValue(application.accountLogin) !== login && rosterValues(application.roster).some(function (player) {
        var normalizedPlayer = normalizeLoginValue(player);
        return normalizedPlayer === login || (fullName && normalizedPlayer === fullName);
      });
    })) {
      throw mutationError('ACCOUNT_HAS_APPLICATIONS', 'Нельзя удалить аккаунт: он указан в составе заявки');
    }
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

  function rosterValues(value) {
    var source = Array.isArray(value) ? value : String(value || '').split(',');
    var result = [];
    source.forEach(function (item) {
      var login = String(item === undefined || item === null ? '' : item).trim();
      if (!login) return;
      var duplicate = result.some(function (existing) {
        return existing.toLowerCase() === login.toLowerCase();
      });
      if (!duplicate) result.push(login);
    });
    return result;
  }

  function rosterReferencesPlayer(roster, playerLogin) {
    var player = normalizeLoginValue(playerLogin);
    var account = findByLogin(player);
    var fullName = account ? normalizeLoginValue((String(account.firstName || account.first_name || '') + ' ' +
      String(account.lastName || account.last_name || '')).trim()) : '';
    return rosterValues(roster).some(function (value) {
      var normalized = normalizeLoginValue(value);
      return normalized === player || (fullName && normalized === fullName);
    });
  }

  function isTeamFormat(format) {
    return format === '3v3' || format === '5v5';
  }

  function isSoloFormat(format) {
    return format === '1v1' || format === 'solo';
  }

  function formatLimits(format) {
    if (format === '3v3') return { min: 2, max: 3 };
    if (format === '5v5') return { min: 4, max: 5 };
    return { min: 1, max: 1 };
  }

  function tournamentRecord(id) {
    return records(KEYS.tournaments).find(function (item) { return item.id === id; }) || null;
  }

  function teamRecord(id) {
    return records(KEYS.teams).find(function (item) { return item.id === id; }) || null;
  }

  function teamRoster(team, invitationRows) {
    if (!team) return [];
    var rows = invitationRows || records(KEYS.invitations);
    var accepted = rows.filter(function (item) {
      return item.teamId === team.id && item.status === 'accepted';
    }).sort(function (a, b) {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }).map(function (item) { return item.invitedLogin; });
    return rosterValues([team.captainLogin].concat(accepted));
  }

  function expireInvitationRecords() {
    var all = records(KEYS.invitations);
    var changed = 0;
    var timestamp = nowISO();
    all.forEach(function (item) {
      var expires = new Date(item.expiresAt).getTime();
      if (item.status === 'pending' && Number.isFinite(expires) && expires <= Date.now()) {
        item.status = 'expired';
        item.reason = 'Истёк';
        item.respondedAt = timestamp;
        changed += 1;
      }
    });
    if (changed) writeJSON(KEYS.invitations, all);
    return changed;
  }

  function assertNoTeamMembership(tournamentId, playerLogin, excludeTeamId) {
    var player = normalizeLoginValue(playerLogin);
    var teams = records(KEYS.teams);
    var teamMap = {};
    teams.forEach(function (team) { teamMap[team.id] = team; });
    var duplicateCaptain = teams.some(function (team) {
      return team.tournamentId === tournamentId && team.id !== excludeTeamId &&
        normalizeLoginValue(team.captainLogin) === player;
    });
    if (duplicateCaptain) throw mutationError('ALREADY_IN_TEAM', 'Игрок уже капитан команды этого турнира');
    var duplicateInvitation = records(KEYS.invitations).some(function (invitation) {
      var team = teamMap[invitation.teamId];
      return team && team.tournamentId === tournamentId && invitation.teamId !== excludeTeamId &&
        invitation.status === 'accepted' && normalizeLoginValue(invitation.invitedLogin) === player;
    });
    if (duplicateInvitation) throw mutationError('ALREADY_IN_TEAM', 'Игрок уже принят в другую команду этого турнира');
    var duplicateApplication = records(KEYS.applications).some(function (application) {
      if (application.tournamentId !== tournamentId || application.status !== 'approved') return false;
      if (application.teamId && application.teamId === excludeTeamId) return false;
      if (application.teamId && !teamMap[application.teamId]) return false;
      if (application.teamId && teamMap[application.teamId].tournamentId !== tournamentId) return false;
      return rosterReferencesPlayer(application.roster, player);
    });
    if (duplicateApplication) throw mutationError('ALREADY_IN_TEAM', 'Игрок уже входит в одобренную команду этого турнира');
  }

  function assertTeamRosterSize(tournament, roster) {
    var limits = formatLimits(tournament.format);
    if (roster.length < limits.min || roster.length > limits.max) {
      throw mutationError('INVALID_ROSTER_SIZE', 'Размер команды должен быть от ' + limits.min + ' до ' + limits.max + ' игроков');
    }
  }

  function requireDemoActor() {
    var login = currentActorLogin();
    if (!login) throw mutationError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
    return login;
  }

  function canAccessTeamInvitations(team, actor, isAdmin) {
    if (!team) return false;
    if (isAdmin || normalizeLoginValue(team.captainLogin) === actor) return true;
    return records(KEYS.invitations).some(function (invitation) {
      return invitation.teamId === team.id && invitation.status === 'accepted' &&
        normalizeLoginValue(invitation.invitedLogin) === actor;
    });
  }

  function assertTeamApplicationWriteAccess(application, moderation) {
    var actor = requireDemoActor();
    var actorAccount = findByLogin(actor);
    var isAdmin = !!(actorAccount && actorAccount.role === 'admin');
    if (moderation) {
      if (!isAdmin) throw mutationError('ADMIN_REQUIRED', 'Доступ только для администраторов');
      return;
    }
    if (!isAdmin) {
      if (normalizeLoginValue(application.accountLogin) !== actor && normalizeLoginValue(application.captainLogin) !== actor) {
        throw mutationError('ADMIN_REQUIRED', 'Доступ только для администраторов');
      }
      if (application.status !== 'pending') throw mutationError('WITHDRAWAL_NOT_PENDING', 'Редактировать можно только заявку на рассмотрении');
    }
  }

  async function restoreApplicationRecord(record) {
    await ensureInitialized();
    if (!record || !record.id || !record.tournamentId || !record.accountLogin) {
      throw new Error('Application id is required');
    }
    var restored = clone(record);
    if (restored.status === undefined || restored.status === null) restored.status = 'pending';
    restored.roster = rosterValues(restored.roster);
    restored.captainLogin = restored.captainLogin || restored.accountLogin;
    if (['pending', 'approved', 'rejected'].indexOf(restored.status) < 0) {
      throw mutationError('INVALID_APPLICATION', 'Некорректная заявка для восстановления');
    }
    var tournament = tournamentRecord(restored.tournamentId);
    if (!tournament) throw notFound('Tournament');
    var all = records(KEYS.applications);
    var index = all.findIndex(function (item) { return item.id === restored.id; });
    var actor = currentActorLogin();
    var actorAccount = findByLogin(actor);
    if (!actor || !actorAccount) throw mutationError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
    var isAdmin = actorAccount.role === 'admin';
    if (!isAdmin && normalizeLoginValue(restored.accountLogin) !== actor) {
      throw mutationError('ADMIN_REQUIRED', 'Доступ только для администраторов');
    }
    if (!isAdmin && restored.status !== 'pending') {
      throw mutationError('USE_MODERATION', 'Статус заявки изменяется через модерацию');
    }
    if (!isAdmin && index >= 0) {
      if (normalizeLoginValue(all[index].accountLogin) !== actor) throw mutationError('ADMIN_REQUIRED', 'Доступ только для администраторов');
      throw mutationError('APPLICATION_EXISTS', 'Заявка уже существует');
    }
    var duplicate = all.some(function (item) {
      return item.id !== restored.id && item.tournamentId === restored.tournamentId &&
        normalizeLoginValue(item.accountLogin) === normalizeLoginValue(restored.accountLogin);
    });
    if (duplicate) throw mutationError('DUPLICATE_APPLICATION', 'У участника уже есть заявка на этот турнир');
    if (!isAdmin && index < 0 && isTeamFormat(tournament.format) && !restored.teamId) {
      throw mutationError('TEAM_REQUIRED', 'Для турнира 3v3/5v5 нужна команда и приглашения');
    }
    if (isSoloFormat(tournament.format)) {
      restored.teamId = null;
      restored.teamName = null;
      restored.captainLogin = restored.accountLogin;
      restored.roster = [restored.accountLogin];
    }
    var restoredTeam = null;
    if (restored.teamId) {
      restoredTeam = teamRecord(restored.teamId);
      if (!restoredTeam || restoredTeam.tournamentId !== tournament.id) throw notFound('Team');
      if (!isAdmin && !isTeamFormat(tournament.format)) {
        throw mutationError('TEAM_REQUIRED', 'Для этого турнира командная заявка не нужна');
      }
    }
    if (!isAdmin && index < 0 && restoredTeam && isTeamFormat(tournament.format)) {
      if (normalizeLoginValue(restoredTeam.captainLogin) !== actor ||
        normalizeLoginValue(restored.accountLogin) !== actor || normalizeLoginValue(restored.captainLogin) !== actor) {
        throw mutationError('CAPTAIN_REQUIRED', 'Восстановить заявку может только капитан');
      }
      if (restoredTeam.status !== 'assembling') throw mutationError('RESTORE_NOT_ALLOWED', 'Команда уже изменила статус');
      if (restoredTeam.lastWithdrawnApplicationId !== restored.id) {
        throw mutationError('RESTORE_NOT_ALLOWED', 'Нет отозванной заявки для восстановления');
      }
      var expectedRoster = teamRoster(restoredTeam);
      var actualRoster = rosterValues(restored.roster);
      var sameRoster = actualRoster.length === expectedRoster.length && expectedRoster.every(function (player) {
        return actualRoster.some(function (item) { return normalizeLoginValue(item) === normalizeLoginValue(player); });
      }) && actualRoster.every(function (player) {
        return expectedRoster.some(function (item) { return normalizeLoginValue(item) === normalizeLoginValue(player); });
      });
      if (!sameRoster) throw mutationError('INVALID_ROSTER', 'Состав заявки не совпадает с актуальной командой');
    }
    if (restored.status === 'approved') {
      var approved = all.filter(function (item) {
        return item.id !== restored.id && item.tournamentId === restored.tournamentId && item.status === 'approved';
      }).length;
      if (approved >= Number(tournament.maxSlots)) throw mutationError('SLOT_LIMIT', 'Все слоты заняты');
    }
    if (restoredTeam) {
      var teams = records(KEYS.teams);
      var teamIndex = teams.findIndex(function (team) { return team.id === restoredTeam.id; });
      if (teamIndex >= 0) {
        teams[teamIndex].status = restored.status === 'approved' ? 'approved' :
          (restored.status === 'rejected' ? 'rejected' : 'submitted');
        teams[teamIndex].lastWithdrawnApplicationId = null;
        teams[teamIndex].updatedAt = nowISO();
        writeJSON(KEYS.teams, teams);
      }
    }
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

    var teams = records(KEYS.teams);
    (snapshot.teams || []).forEach(function (record) {
      var index = teams.findIndex(function (item) { return item.id === record.id; });
      if (index >= 0) teams[index] = clone(record);
      else teams.push(clone(record));
    });
    writeJSON(KEYS.teams, teams);

    var invitations = records(KEYS.invitations);
    (snapshot.invitations || []).forEach(function (record) {
      var index = invitations.findIndex(function (item) { return item.id === record.id; });
      if (index >= 0) invitations[index] = clone(record);
      else invitations.push(clone(record));
    });
    writeJSON(KEYS.invitations, invitations);

    var applications = records(KEYS.applications);
    (snapshot.applications || []).forEach(function (record) {
      var restored = clone(record);
      restored.roster = rosterValues(restored.roster);
      restored.captainLogin = restored.captainLogin || restored.accountLogin;
      var index = applications.findIndex(function (item) { return item.id === restored.id; });
      if (index >= 0) applications[index] = restored;
      else applications.push(restored);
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
        var oldFullName = (String(previous.firstName || '') + ' ' + String(previous.lastName || '')).trim();
        var nextFullName = (String(next.firstName || '') + ' ' + String(next.lastName || '')).trim();
        var identityChanged = loginChanged || oldFullName !== nextFullName;
        all[index] = next;
        writeJSON(KEYS.accounts, all);

        var applications = records(KEYS.applications);
        var applicationsChanged = false;
        applications.forEach(function (application) {
          if (!identityChanged) return;
          if (loginChanged && normalizeLoginValue(application.accountLogin) === oldLogin) {
            application.accountLogin = next.login;
            applicationsChanged = true;
          }
          if (loginChanged && (normalizeLoginValue(application.captainLogin) === oldLogin ||
            (!application.captainLogin && normalizeLoginValue(application.accountLogin) === normalizeLoginValue(next.login)))) {
            application.captainLogin = next.login;
            applicationsChanged = true;
          }
          if (application.roster !== undefined && application.roster !== null) {
            var originalRoster = application.roster;
            var nextRoster = rosterValues(originalRoster).map(function (player) {
              if (loginChanged && normalizeLoginValue(player) === oldLogin) return next.login;
              if (normalizeLoginValue(player) === normalizeLoginValue(oldFullName)) return nextFullName;
              return player;
            });
            if (JSON.stringify(nextRoster) !== JSON.stringify(rosterValues(originalRoster))) {
              application.roster = Array.isArray(originalRoster) ? nextRoster : nextRoster.join(',');
              applicationsChanged = true;
            }
          }
        });
        if (applicationsChanged) writeJSON(KEYS.applications, applications);

        if (loginChanged) {
          var teams = records(KEYS.teams);
          var teamsChanged = false;
          teams.forEach(function (team) {
            if (normalizeLoginValue(team.captainLogin) === oldLogin) {
              team.captainLogin = next.login;
              teamsChanged = true;
            }
            if (Array.isArray(team.roster)) {
              var nextTeamRoster = team.roster.map(function (player) {
                return normalizeLoginValue(player) === oldLogin ? next.login : player;
              });
              if (JSON.stringify(nextTeamRoster) !== JSON.stringify(team.roster)) {
                team.roster = nextTeamRoster;
                teamsChanged = true;
              }
            }
          });
          if (teamsChanged) writeJSON(KEYS.teams, teams);
          var invitations = records(KEYS.invitations);
          var invitationsChanged = false;
          invitations.forEach(function (invitation) {
            if (normalizeLoginValue(invitation.invitedLogin) === oldLogin) {
              invitation.invitedLogin = next.login;
              invitationsChanged = true;
            }
          });
          if (invitationsChanged) writeJSON(KEYS.invitations, invitations);
        }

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
        var authoredTournaments = records(KEYS.tournaments).filter(function (tournament) {
          return normalizeLoginValue(tournament.createdBy) === normalized;
        });
        if (authoredTournaments.length) {
          throw mutationError('ACCOUNT_HAS_TOURNAMENTS', 'Нельзя удалить аккаунт: он указан автором турниров. Сначала измените авторство или удалите турниры');
        }
        assertAccountTeamDeleteProtection(account);
        var next = all.filter(function (item) { return normalizeLoginValue(item.login) !== normalized; });
        writeJSON(KEYS.accounts, next);
        // Account deletion is intentionally cascading. The administrator takes
        // a snapshot before calling this method so Undo can restore both parts.
        writeJSON(KEYS.applications, records(KEYS.applications).filter(function (application) {
          return normalizeLoginValue(application.accountLogin) !== normalized;
        }));
        writeJSON(KEYS.invitations, records(KEYS.invitations).filter(function (invitation) {
          return normalizeLoginValue(invitation.invitedLogin) !== normalized;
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
          throw mutationError('INVALID_GAME_FORMATS', 'Форматы должны быть массивом 1v1, 3v3, 5v5 или solo');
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
        var timeoutValue = record.invitationTimeoutDays !== undefined && record.invitationTimeoutDays !== null ? record.invitationTimeoutDays :
          (record.invitation_timeout_days !== undefined && record.invitation_timeout_days !== null ? record.invitation_timeout_days : 7);
        record.invitationTimeoutDays = Number(timeoutValue);
        if ([1, 2, 3, 5, 7].indexOf(record.invitationTimeoutDays) < 0) {
          throw mutationError('INVALID_INVITATION_TIMEOUT', 'Таймаут приглашений должен быть 1, 2, 3, 5 или 7 дней');
        }
        delete record.invitation_timeout_days;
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
        if (changes.invitationTimeoutDays !== undefined || changes.invitation_timeout_days !== undefined) {
          changes.invitationTimeoutDays = Number(changes.invitationTimeoutDays || changes.invitation_timeout_days);
          if ([1, 2, 3, 5, 7].indexOf(changes.invitationTimeoutDays) < 0) {
            throw mutationError('INVALID_INVITATION_TIMEOUT', 'Таймаут приглашений должен быть 1, 2, 3, 5 или 7 дней');
          }
          delete changes.invitation_timeout_days;
        }
        all[index] = Object.assign({}, all[index], changes);
        if (all[index].invitationTimeoutDays === undefined || all[index].invitationTimeoutDays === null) {
          var existingTimeout = all[index].invitation_timeout_days !== undefined && all[index].invitation_timeout_days !== null ?
            all[index].invitation_timeout_days : 7;
          all[index].invitationTimeoutDays = Number(existingTimeout);
          if ([1, 2, 3, 5, 7].indexOf(all[index].invitationTimeoutDays) < 0) {
            throw mutationError('INVALID_INVITATION_TIMEOUT', 'Таймаут приглашений должен быть 1, 2, 3, 5 или 7 дней');
          }
        }
        delete all[index].invitation_timeout_days;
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
        var removedTeams = records(KEYS.teams).filter(function (team) { return team.tournamentId === id; });
        var removedTeamIds = removedTeams.map(function (team) { return team.id; });
        writeJSON(KEYS.teams, records(KEYS.teams).filter(function (team) { return team.tournamentId !== id; }));
        writeJSON(KEYS.invitations, records(KEYS.invitations).filter(function (invitation) {
          return removedTeamIds.indexOf(invitation.teamId) < 0;
        }));
        var brackets = readJSON(KEYS.brackets, {});
        delete brackets[id];
        writeJSON(KEYS.brackets, brackets);
        return true;
      }
    },

    teams: {
      async list(filter) {
        await ensureInitialized();
        var all = records(KEYS.teams).map(function (team) {
          var copy = clone(team);
          copy.roster = teamRoster(team);
          return copy;
        });
        if (typeof filter === 'function') return clone(all.filter(filter));
        if (!filter) return clone(all);
        return clone(all.filter(function (team) {
          return Object.keys(filter).every(function (key) { return team[key] === filter[key]; });
        }));
      },
      async get(id) {
        await ensureInitialized();
        var team = teamRecord(id);
        if (!team) return null;
        var copy = clone(team);
        copy.roster = teamRoster(team);
        return copy;
      },
      async create(payload) {
        await ensureInitialized();
        if (!payload) throw mutationError('INVALID_TEAM', 'Данные команды обязательны');
        var actor = requireDemoActor();
        var captain = normalizeLoginValue(payload.captainLogin || actor);
        if (captain !== actor) throw mutationError('OWN_APPLICATION_REQUIRED', 'Команду можно создать только от своего аккаунта');
        var tournament = tournamentRecord(payload.tournamentId);
        if (!tournament) throw notFound('Tournament');
        if (!isTeamFormat(tournament.format)) throw mutationError('NOT_TEAM_TOURNAMENT', 'Для этого турнира команда не нужна');
        if (tournament.status !== 'registration') throw mutationError('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
        var name = String(payload.name || payload.teamName || '').trim();
        if (name.length < 2 || name.length > 60) throw mutationError('INVALID_TEAM_NAME', 'Название команды должно быть от 2 до 60 символов');
        if (records(KEYS.teams).some(function (team) {
          return team.tournamentId === tournament.id && normalizeLoginValue(team.captainLogin) === captain;
        })) throw mutationError('CAPTAIN_TEAM_EXISTS', 'Вы уже капитан команды этого турнира');
        if (records(KEYS.applications).some(function (application) {
          return application.tournamentId === tournament.id && normalizeLoginValue(application.accountLogin) === captain &&
            (application.status === 'pending' || application.status === 'approved');
        })) throw mutationError('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
        assertNoTeamMembership(tournament.id, captain);
        var team = {
          id: randomId(), tournamentId: tournament.id, captainLogin: captain, name: name,
          status: 'assembling', createdAt: nowISO(), updatedAt: nowISO(), roster: [captain], lastWithdrawnApplicationId: null
        };
        var all = records(KEYS.teams);
        all.push(team);
        writeJSON(KEYS.teams, all);
        return clone(team);
      }
    },

    invitations: {
      async list(filter) {
        await ensureInitialized();
        var actor = requireDemoActor();
        var actorAccount = findByLogin(actor);
        var isAdmin = !!(actorAccount && actorAccount.role === 'admin');
        expireInvitationRecords();
        var all = records(KEYS.invitations).map(function (invitation) {
          var copy = clone(invitation);
          var team = teamRecord(copy.teamId);
          var tournament = team ? tournamentRecord(team.tournamentId) : null;
          copy.teamName = team ? team.name : null;
          copy.tournamentId = team ? team.tournamentId : null;
          copy.tournamentTitle = tournament ? tournament.title : null;
          return copy;
        });
        var isFunction = typeof filter === 'function';
        var playerKey = !isFunction && filter && ['playerLogin', 'invitedLogin', 'accountLogin'].find(function (key) {
          return !!filter[key];
        });
        var playerFilter = playerKey ? normalizeLoginValue(filter[playerKey]) : null;
        var teamFilter = !isFunction && filter && (filter.teamId || filter.team_id);
        if (playerFilter !== null && !isAdmin && playerFilter !== actor) {
          throw mutationError('INVITATION_ACCESS_DENIED', 'Можно читать только свои приглашения');
        }
        if (teamFilter) {
          var requestedTeam = teamRecord(teamFilter);
          if (!requestedTeam) throw notFound('Team');
          if (!canAccessTeamInvitations(requestedTeam, actor, isAdmin)) {
            throw mutationError('TEAM_ACCESS_DENIED', 'Доступ к команде запрещён');
          }
        }
        var visible;
        if (teamFilter) visible = all.filter(function (invitation) { return invitation.teamId === teamFilter; });
        else if (playerFilter !== null) visible = all.filter(function (invitation) {
          return normalizeLoginValue(invitation.invitedLogin) === playerFilter;
        });
        else if (!isFunction && filter && filter.id !== undefined) visible = all.filter(function (invitation) {
          return canAccessTeamInvitations(teamRecord(invitation.teamId), actor, isAdmin) ||
            normalizeLoginValue(invitation.invitedLogin) === actor;
        });
        else visible = all.filter(function (invitation) {
          return normalizeLoginValue(invitation.invitedLogin) === actor;
        });
        if (isFunction) return clone(visible.filter(filter));
        return clone(visible.filter(function (invitation) {
          return Object.keys(filter || {}).every(function (key) {
            if (key === 'playerLogin' || key === 'invitedLogin' || key === 'accountLogin') {
              return normalizeLoginValue(invitation.invitedLogin) === normalizeLoginValue(filter[key]);
            }
            if (key === 'team_id') return invitation.teamId === filter[key];
            return invitation[key] === filter[key];
          });
        }));
      },
      async get(id) {
        var rows = await Data.invitations.list({ id: id });
        return rows.length ? rows[0] : null;
      },
      async create(payload) {
        await ensureInitialized();
        var captain = requireDemoActor();
        if (!payload || !payload.teamId) throw mutationError('TEAM_NOT_FOUND', 'Команда не найдена');
        var team = teamRecord(payload.teamId);
        if (!team) throw notFound('Team');
        if (normalizeLoginValue(team.captainLogin) !== captain) throw mutationError('CAPTAIN_REQUIRED', 'Только капитан может приглашать игроков');
        if (team.status !== 'assembling' && team.status !== 'rejected') throw mutationError('TEAM_NOT_ASSEMBLING', 'Состав команды уже заблокирован');
        var tournament = tournamentRecord(team.tournamentId);
        if (!tournament || tournament.status !== 'registration') throw mutationError('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
        var invited = normalizeLoginValue(payload.invitedLogin || payload.login);
        if (!findByLogin(invited)) throw mutationError('ACCOUNT_NOT_FOUND', 'Игрок не найден');
        if (invited === normalizeLoginValue(team.captainLogin)) throw mutationError('CANNOT_INVITE_CAPTAIN', 'Капитан уже входит в команду');
        assertNoTeamMembership(team.tournamentId, invited, team.id);
        expireInvitationRecords();
        var all = records(KEYS.invitations);
        var existing = all.find(function (item) {
          return item.teamId === team.id && normalizeLoginValue(item.invitedLogin) === invited;
        }) || null;
        if (existing && existing.status === 'accepted') return clone(existing);
        if (existing && existing.status === 'pending' && new Date(existing.expiresAt).getTime() > Date.now()) {
          throw mutationError('INVITATION_EXISTS', 'Приглашение уже отправлено');
        }
        var accepted = all.filter(function (item) { return item.teamId === team.id && item.status === 'accepted'; }).length;
        var limits = formatLimits(tournament.format);
        if (accepted + 1 >= limits.max) throw mutationError('ROSTER_FULL', 'В команде уже максимальное количество игроков');
        var timeout = Number(tournament.invitationTimeoutDays || 7);
        if ([1, 2, 3, 5, 7].indexOf(timeout) < 0) timeout = 7;
        var record = existing || { id: randomId(), teamId: team.id, invitedLogin: invited, createdAt: nowISO() };
        record.status = 'pending';
        record.createdAt = nowISO();
        record.expiresAt = new Date(Date.now() + timeout * 86400000).toISOString();
        record.reason = null;
        record.respondedAt = null;
        if (existing) all[all.indexOf(existing)] = record;
        else all.push(record);
        writeJSON(KEYS.invitations, all);
        return clone(record);
      },
      async respond(id, accept) {
        await ensureInitialized();
        var actor = requireDemoActor();
        var accepted = typeof accept === 'object' && accept !== null ? !!accept.accept : !!accept;
        expireInvitationRecords();
        var all = records(KEYS.invitations);
        var invitation = all.find(function (item) { return item.id === id; });
        if (!invitation) throw mutationError('INVITATION_NOT_FOUND', 'Приглашение не найдено');
        if (normalizeLoginValue(invitation.invitedLogin) !== actor) throw mutationError('INVITATION_OWNER_REQUIRED', 'Приглашение адресовано другому игроку');
        if (invitation.status === 'expired' || new Date(invitation.expiresAt).getTime() <= Date.now()) {
          throw mutationError('INVITATION_EXPIRED', 'Срок приглашения истёк');
        }
        if (invitation.status !== 'pending') {
          if ((accepted && invitation.status === 'accepted') || (!accepted && invitation.status === 'rejected')) return clone(invitation);
          throw mutationError('INVITATION_NOT_PENDING', 'Приглашение уже обработано');
        }
        var team = teamRecord(invitation.teamId);
        var tournament = team ? tournamentRecord(team.tournamentId) : null;
        if (!team || !tournament) throw notFound('Team');
        if (team.status !== 'assembling' && team.status !== 'rejected') throw mutationError('TEAM_NOT_ASSEMBLING', 'Состав команды уже заблокирован');
        if (tournament.status !== 'registration') throw mutationError('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
        invitation.respondedAt = nowISO();
        if (accepted) {
          assertNoTeamMembership(tournament.id, invitation.invitedLogin, team.id);
          var count = all.filter(function (item) {
            return item.teamId === team.id && item.status === 'accepted' && item.id !== id;
          }).length;
          if (count + 2 > formatLimits(tournament.format).max) throw mutationError('ROSTER_FULL', 'В команде уже максимальное количество игроков');
          invitation.status = 'accepted';
          invitation.reason = null;
          var rejected = [];
          all.forEach(function (item) {
            var otherTeam = teamRecord(item.teamId);
            if (item.id !== id && item.status === 'pending' && otherTeam && otherTeam.tournamentId === tournament.id &&
              normalizeLoginValue(item.invitedLogin) === normalizeLoginValue(invitation.invitedLogin)) {
              item.status = 'rejected';
              item.reason = 'Вы уже в команде';
              item.respondedAt = nowISO();
              rejected.push(clone(item));
            }
          });
          writeJSON(KEYS.invitations, all);
          var result = clone(invitation);
          result.rejectedInvitations = rejected;
          return result;
        }
        invitation.status = 'rejected';
        invitation.reason = 'Отклонено игроком';
        writeJSON(KEYS.invitations, all);
        return clone(invitation);
      },
      async cancel(id) {
        await ensureInitialized();
        var captain = requireDemoActor();
        expireInvitationRecords();
        var all = records(KEYS.invitations);
        var invitation = all.find(function (item) { return item.id === id; });
        if (!invitation) throw mutationError('INVITATION_NOT_FOUND', 'Приглашение не найдено');
        var team = teamRecord(invitation.teamId);
        if (!team || normalizeLoginValue(team.captainLogin) !== captain) throw mutationError('CAPTAIN_REQUIRED', 'Только капитан может отменить приглашение');
        if ((team.status !== 'assembling' && team.status !== 'rejected') || invitation.status !== 'pending') {
          throw mutationError('INVITATION_NOT_PENDING', 'Можно отменить только pending-приглашение');
        }
        invitation.status = 'rejected';
        invitation.reason = 'Отменено капитаном';
        invitation.respondedAt = nowISO();
        writeJSON(KEYS.invitations, all);
        return clone(invitation);
      },
      async expire() {
        await ensureInitialized();
        requireDemoActor();
        return expireInvitationRecords();
      },
      async update(id, patch) {
        if (patch && (patch.status === 'accepted' || patch.status === 'rejected')) return Data.invitations.respond(id, patch.status === 'accepted');
        throw mutationError('INVALID_INVITATION_STATUS', 'Статус приглашения изменяется через ответ игрока');
      },
      async remove(id) {
        return Data.invitations.cancel(id);
      }
    },

    applications: {
      async list(filter) {
        await ensureInitialized();
        var all = records(KEYS.applications).map(function (application) {
          var copy = clone(application);
          copy.roster = rosterValues(copy.roster);
          copy.captainLogin = copy.captainLogin || copy.accountLogin;
          return copy;
        });
        if (typeof filter === 'function') return clone(all.filter(filter));
        if (!filter) return clone(all);
        return clone(all.filter(function (application) {
          return Object.keys(filter).every(function (key) {
            return application[key] === filter[key];
          });
        }));
      },
      async submit(application) {
        await ensureInitialized();
        if (!application) throw new Error('Tournament and account are required');
        var actor = currentActorLogin();
        var account = normalizeLoginValue(application.accountLogin || application.account_login || actor);
        if (!application.tournamentId || !account) throw new Error('Tournament and account are required');
        if (actor && account !== actor) throw mutationError('OWN_APPLICATION_REQUIRED', 'Заявку можно подать только от своего аккаунта');
        var tournament = tournamentRecord(application.tournamentId);
        if (!tournament) throw notFound('Tournament');
        if (isTeamFormat(tournament.format) && !actor) throw mutationError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
        if (tournament.status !== 'registration') {
          throw mutationError('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
        }
        expireInvitationRecords();
        var all = records(KEYS.applications);
        var existing = all.find(function (item) {
          return item.tournamentId === tournament.id && normalizeLoginValue(item.accountLogin) === account;
        }) || null;
        var record = clone(application);
        record.tournamentId = tournament.id;
        record.accountLogin = account;
        record.teamId = record.teamId || record.team_id || null;
        var requestedTeam = null;
        if (isTeamFormat(tournament.format) && record.teamId) {
          requestedTeam = teamRecord(record.teamId);
          if (!requestedTeam || requestedTeam.tournamentId !== tournament.id) throw notFound('Team');
        }
        var existingTeam = requestedTeam
          ? all.find(function (item) { return item.teamId === requestedTeam.id; }) || null
          : null;
        if (existing && (existing.status === 'pending' || existing.status === 'approved') && (!existingTeam || existing.id !== existingTeam.id)) {
          throw mutationError('DUPLICATE_APPLICATION', 'У вас уже есть активная заявка на этот турнир');
        }
        if (existingTeam && (existingTeam.status === 'pending' || existingTeam.status === 'approved')) {
          throw mutationError('DUPLICATE_APPLICATION', 'Заявка этой команды уже активна');
        }
        if (existing && existingTeam && existing.id !== existingTeam.id) {
          throw mutationError('DUPLICATE_APPLICATION', 'У капитана уже есть заявка на этот турнир');
        }
        var target = existingTeam || existing;
        var approvedCount = all.filter(function (item) {
          return item.tournamentId === tournament.id && item.status === 'approved' &&
            (!target || item.id !== target.id);
        }).length;
        if (approvedCount >= Number(tournament.maxSlots)) throw mutationError('SLOT_LIMIT', 'Все слоты заняты');

        if (isSoloFormat(tournament.format)) {
          var solo = Object.assign({}, target || {}, record, {
            id: (target && target.id) || record.id || randomId(), teamId: null, teamName: null,
            captainLogin: account, roster: [account], status: 'pending', createdAt: nowISO()
          });
          if (target) all[all.indexOf(target)] = solo;
          else all.push(solo);
          writeJSON(KEYS.applications, all);
          return clone(solo);
        }

        if (isTeamFormat(tournament.format) && record.teamId) {
          var team = requestedTeam;
          if (normalizeLoginValue(team.captainLogin) !== account) {
            throw mutationError('CAPTAIN_REQUIRED', 'Только капитан может подать заявку команды');
          }
          if (team.status !== 'assembling' && team.status !== 'rejected') {
            throw mutationError('TEAM_NOT_ASSEMBLING', 'Команда уже отправила заявку');
          }
          if (tournament.status !== 'registration') throw mutationError('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
          var invitations = records(KEYS.invitations).filter(function (item) {
            return item.teamId === team.id && item.status === 'accepted';
          });
          var roster = teamRoster(team, invitations);
          assertTeamRosterSize(tournament, roster);
          roster.forEach(function (login) { assertNoTeamMembership(tournament.id, login, team.id); });
          var teamApplication = Object.assign({}, target || {}, record, {
            id: (target && target.id) || record.id || randomId(), tournamentId: tournament.id,
            accountLogin: team.captainLogin, teamId: team.id, teamName: team.name,
            captainLogin: team.captainLogin, roster: roster, status: 'pending', createdAt: nowISO()
          });
          if (target) all[all.indexOf(target)] = teamApplication;
          else all.push(teamApplication);
          var teams = records(KEYS.teams);
          var teamIndex = teams.findIndex(function (item) { return item.id === team.id; });
          teams[teamIndex].status = 'submitted';
          teams[teamIndex].lastWithdrawnApplicationId = null;
          teams[teamIndex].updatedAt = nowISO();
          writeJSON(KEYS.teams, teams);
          writeJSON(KEYS.applications, all);
          return clone(teamApplication);
        }

        if (isTeamFormat(tournament.format)) {
          throw mutationError('TEAM_REQUIRED', 'Для турнира 3v3/5v5 нужна команда и приглашения');
        }
        // Legacy non-team records remain readable and editable.
        var legacyRoster = rosterValues(record.roster);
        var legacyName = String(record.teamName || '').trim();
        if (legacyName.length < 2 || legacyName.length > 24 || !legacyRoster.length) {
          throw mutationError('INVALID_TEAM', 'Укажите название команды и состав');
        }
        if (tournament.status !== 'registration') throw mutationError('REGISTRATION_CLOSED', 'Регистрация на этот турнир закрыта');
        var legacy = Object.assign({}, target || {}, record, {
          id: (target && target.id) || record.id || randomId(), teamId: null,
          teamName: legacyName, captainLogin: account, roster: legacyRoster,
          status: 'pending', createdAt: nowISO()
        });
        if (target) all[all.indexOf(target)] = legacy;
        else all.push(legacy);
        writeJSON(KEYS.applications, all);
        return clone(legacy);
      },
      async create(application) {
        return Data.applications.submit(application);
      },
      async update(id, patch) {
        await ensureInitialized();
        var all = records(KEYS.applications);
        var index = all.findIndex(function (application) { return application.id === id; });
        if (index < 0) throw notFound('Application');
        var changes = clone(patch) || {};
        delete changes.id;
        var previous = all[index];
        var updated = Object.assign({}, previous, changes);
        var tournament = tournamentRecord(updated.tournamentId);
        if (changes.status !== undefined) {
          if (['pending', 'approved', 'rejected'].indexOf(changes.status) < 0) {
            throw mutationError('INVALID_APPLICATION_STATUS', 'Некорректный статус заявки');
          }
          if (updated.teamId) {
            var team = teamRecord(updated.teamId);
            if (!team || !tournament || team.tournamentId !== tournament.id || !isTeamFormat(tournament.format)) {
              throw notFound('Team');
            }
            assertTeamApplicationWriteAccess(previous, true);
            assertTeamRosterSize(tournament, rosterValues(updated.roster));
            if (changes.status === 'approved') {
              rosterValues(updated.roster).forEach(function (login) { assertNoTeamMembership(tournament.id, login, team.id); });
              var approved = all.filter(function (item) {
                return item.tournamentId === tournament.id && item.status === 'approved' && item.id !== id;
              }).length;
              if (approved >= Number(tournament.maxSlots)) throw mutationError('SLOT_LIMIT', 'Все слоты заняты');
            }
            var teams = records(KEYS.teams);
            var teamIndex = teams.findIndex(function (item) { return item.id === team.id; });
            teams[teamIndex].status = changes.status === 'approved' ? 'approved' :
              (changes.status === 'rejected' ? 'rejected' : 'submitted');
            teams[teamIndex].lastWithdrawnApplicationId = null;
            teams[teamIndex].updatedAt = nowISO();
            writeJSON(KEYS.teams, teams);
          }
        } else if (updated.teamId) {
          var notedTeam = teamRecord(updated.teamId);
          if (!notedTeam || !tournament || notedTeam.tournamentId !== tournament.id || !isTeamFormat(tournament.format)) {
            throw notFound('Team');
          }
          assertTeamApplicationWriteAccess(previous, false);
          var allowed = Object.keys(changes).every(function (key) { return key === 'rosterNote' || key === 'roster_note'; });
          if (!allowed) throw mutationError('TEAM_APPLICATION_IMMUTABLE', 'Состав командной заявки меняется через команду');
        }
        if (tournament && isSoloFormat(tournament.format)) {
          updated.teamId = null;
          updated.teamName = null;
          updated.captainLogin = updated.accountLogin;
          updated.roster = [updated.accountLogin];
        } else {
          updated.roster = rosterValues(updated.roster);
          updated.captainLogin = updated.captainLogin || updated.accountLogin;
        }
        assertNoActiveDuplicate(all, updated, id);
        all[index] = updated;
        writeJSON(KEYS.applications, all);
        return clone(all[index]);
      },
      async remove(id) {
        await ensureInitialized();
        var all = records(KEYS.applications);
        var application = all.find(function (item) { return item.id === id; });
        if (!application) return false;
        if (application.teamId) {
          var actor = requireDemoActor();
          var team = teamRecord(application.teamId);
          if (!team || team.tournamentId !== application.tournamentId || normalizeLoginValue(team.captainLogin) !== actor) {
            throw mutationError('CAPTAIN_REQUIRED', 'Отозвать заявку может только капитан');
          }
          if (application.status !== 'pending') throw mutationError('WITHDRAWAL_NOT_PENDING', 'Можно отозвать только заявку на рассмотрении');
          var teams = records(KEYS.teams);
          var teamIndex = teams.findIndex(function (item) { return item.id === team.id; });
          teams[teamIndex].status = 'assembling';
          teams[teamIndex].lastWithdrawnApplicationId = application.id;
          teams[teamIndex].updatedAt = nowISO();
          writeJSON(KEYS.teams, teams);
        } else {
          var current = currentActorLogin();
          if (current && normalizeLoginValue(application.accountLogin) !== current) {
            throw mutationError('OWN_WITHDRAWAL_ONLY', 'Отозвать можно только собственную заявку');
          }
          if (application.status !== 'pending') throw mutationError('WITHDRAWAL_NOT_PENDING', 'Можно отозвать только заявку на рассмотрении');
        }
        writeJSON(KEYS.applications, all.filter(function (item) { return item.id !== id; }));
        return true;
      }
    },

    brackets: {
      async list() {
        await ensureInitialized();
        var all = readJSON(KEYS.brackets, {});
        return Object.keys(all).map(function (id) { return hydrateBracketNames(all[id]); }).filter(Boolean);
      },
      async get(tournamentId) {
        await ensureInitialized();
        var all = readJSON(KEYS.brackets, {});
        return clone(hydrateBracketNames(all[tournamentId] || null));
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
        return clone(hydrateBracketNames(all[tournamentId] || null));
      }
    },

    session: {
      async get() {
        await ensureInitialized();
        return clone(readJSON(KEYS.session, null));
      },
      async set(login, account) {
        await ensureInitialized();
        account = account || findByLogin(login);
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

    // Realtime is meaningful only for the remote adapter. Keeping this method
    // on the demo API makes feature detection safe in every mode.
    subscribe(table, callback) {
      return function () {};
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
      hydrateBracket: hydrateBracketNames,
      async generateBracket(tournamentId, bracket) {
        return Data.brackets.set(tournamentId, bracket);
      },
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
          })),
          invitations: clone(records(KEYS.invitations).filter(function (invitation) {
            return normalizeLoginValue(invitation.invitedLogin) === normalizeLoginValue(login);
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
        var invitations = records(KEYS.invitations);
        (snapshot.invitations || []).forEach(function (record) {
          if (!record || !record.id) return;
          var index = invitations.findIndex(function (item) { return item.id === record.id; });
          if (index >= 0) invitations[index] = clone(record);
          else invitations.push(clone(record));
        });
        writeJSON(KEYS.invitations, invitations);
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
      normalizeLogin: normalizeLoginValue,
      rosterValues: rosterValues,
      isTeamFormat: isTeamFormat,
      isSoloFormat: isSoloFormat,
      teamRoster: teamRoster,
      expireInvitations: expireInvitationRecords
    }
  };

  App.demoData = Data;
  App.data = Data;
  global.Data = Data;

  // supabase.js is loaded before this file. It supplies a factory, not a second
  // client; the demo implementation above remains available for file:// and
  // for an empty/disabled configuration.
  if (App.supabase && App.supabase.enabled && typeof App.supabase.createData === 'function') {
    Data = App.supabase.createData(Data);
    App.data = Data;
    global.Data = Data;
  }
})(window);
