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

  async function seedAll(preserveExisting) {
    var accounts = ACCOUNT_SEEDS.map(function (account) {
      var record = clone(account);
      if (!/^[0-9a-f]{64}$/i.test(record.passwordHash || '')) {
        throw new Error('Invalid demo account password hash');
      }
      record.createdAt = nowISO();
      return record;
    });

    var tournaments = clone(TOURNAMENT_SEEDS);
    tournaments[0].startDate = seedDate(0);
    tournaments[1].startDate = seedDate(7);
    tournaments[2].startDate = seedDate(14);
    if (!preserveExisting || getItem(KEYS.accounts) === null) writeJSON(KEYS.accounts, accounts);
    if (!preserveExisting || getItem(KEYS.games) === null) writeJSON(KEYS.games, GAME_SEEDS);
    if (!preserveExisting || getItem(KEYS.tournaments) === null) writeJSON(KEYS.tournaments, tournaments);
    if (!preserveExisting || getItem(KEYS.applications) === null) writeJSON(KEYS.applications, makeApplicationSeeds());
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
    var requiredKeys = [KEYS.accounts, KEYS.games, KEYS.tournaments, KEYS.applications, KEYS.brackets];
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
        var authoredTournaments = records(KEYS.tournaments).filter(function (tournament) {
          return normalizeLoginValue(tournament.createdBy) === normalized;
        });
        if (authoredTournaments.length) {
          throw mutationError('ACCOUNT_HAS_TOURNAMENTS', 'Нельзя удалить аккаунт: он указан автором турниров. Сначала измените авторство или удалите турниры');
        }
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
