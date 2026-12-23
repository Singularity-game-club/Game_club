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

  function findByLogin(login) {
    var normalized = String(login || '').trim().toLowerCase();
    return records(KEYS.accounts).find(function (account) {
      return String(account.login).toLowerCase() === normalized;
    }) || null;
  }

  function notFound(entity) {
    return new Error(entity + ' not found');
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
        if (!account || !String(account.login || '').trim()) {
          throw new Error('Account login is required');
        }
        var login = String(account.login).trim().toLowerCase();
        if (findByLogin(login)) throw new Error('Account already exists');
        var record = clone(account);
        record.login = login;
        var patch = await accountPatch(record);
        Object.assign(record, patch);
        delete record.password;
        if (!record.passwordHash) throw new Error('Account password hash is required');
        record.createdAt = record.createdAt || nowISO();
        var all = records(KEYS.accounts);
        all.push(record);
        writeJSON(KEYS.accounts, all);
        return clone(record);
      },
      async update(login, patch) {
        await ensureInitialized();
        var all = records(KEYS.accounts);
        var index = all.findIndex(function (account) {
          return String(account.login).toLowerCase() === String(login || '').trim().toLowerCase();
        });
        if (index < 0) throw notFound('Account');
        var changes = await accountPatch(patch);
        delete changes.login;
        delete changes.password;
        all[index] = Object.assign({}, all[index], changes, { login: all[index].login });
        writeJSON(KEYS.accounts, all);
        return clone(all[index]);
      },
      async remove(login) {
        await ensureInitialized();
        var all = records(KEYS.accounts);
        var normalized = String(login || '').trim().toLowerCase();
        var next = all.filter(function (account) {
          return String(account.login).toLowerCase() !== normalized;
        });
        if (next.length === all.length) return false;
        writeJSON(KEYS.accounts, next);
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
        if (!game || !game.name) throw new Error('Game name is required');
        var record = clone(game);
        record.id = record.id || randomId();
        if (records(KEYS.games).some(function (item) { return item.id === record.id; })) {
          throw new Error('Game already exists');
        }
        var all = records(KEYS.games);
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
        all[index] = Object.assign({}, all[index], changes);
        writeJSON(KEYS.games, all);
        return clone(all[index]);
      },
      async remove(id) {
        await ensureInitialized();
        var all = records(KEYS.games);
        var next = all.filter(function (game) { return game.id !== id; });
        if (next.length === all.length) return false;
        writeJSON(KEYS.games, next);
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
      }
    }
  };

  App.data = Data;
  global.Data = Data;
})(window);
