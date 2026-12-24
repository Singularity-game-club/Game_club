/* Singularity Arena — one Supabase client and the remote Data adapter.
 * The adapter deliberately maps snake_case database rows to the camelCase
 * objects used by stages 1–4. No password hash is ever returned to the UI.
 */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  var config = App.config || {};
  var requested = config.USE_SUPABASE === true || config.USE_SUPABASE === 'true';
  var url = String(config.SUPABASE_URL || '').trim();
  var key = String(config.SUPABASE_ANON_KEY || '').trim();
  var umdAvailable = !!(global.supabase && typeof global.supabase.createClient === 'function');
  var enabled = !!(requested && url && key && umdAvailable);
  var client = null;
  var actor = null;
  var channelSequence = 0;

  if (enabled) {
    try {
      client = global.supabase.createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        realtime: { params: { eventsPerSecond: 10 } }
      });
      if (!client) enabled = false;
    } catch (error) {
      client = null;
      enabled = false;
    }
  }

  function makeError(code, message) {
    var error = new Error(message);
    error.code = code;
    error.__saNormalized = true;
    return error;
  }

  function normalizeError(error) {
    if (!error) return makeError('NETWORK_ERROR', 'Нет связи с сервером');
    if (error.__saNormalized) return error;
    var raw = String(error.message || error.details || error.error || error || '');
    var match = raw.match(/SA:([A-Z0-9_]+):([\s\S]*)$/);
    if (match) return makeError(match[1], match[2] || 'Не удалось выполнить действие');
    var code = error.code && error.code !== 'P0001' ? String(error.code) : 'SUPABASE_ERROR';
    var message = error.details || raw || 'Не удалось выполнить действие';
    if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(raw)) {
      code = 'NETWORK_ERROR';
      message = 'Нет связи с сервером';
    }
    var wrapped = makeError(code, message);
    wrapped.cause = error;
    return wrapped;
  }

  function setActor(login, passwordHash) {
    actor = {
      login: String(login || '').trim().toLowerCase(),
      passwordHash: String(passwordHash || '')
    };
    if (!actor.login || !actor.passwordHash) actor = null;
  }

  function getActor() {
    return actor ? { login: actor.login, passwordHash: actor.passwordHash } : null;
  }

  function clearActor() { actor = null; }

  async function rpc(name, params, authenticated) {
    if (!enabled || !client) throw makeError('NETWORK_ERROR', 'Нет связи с сервером');
    var payload = Object.assign({}, params || {});
    if (authenticated !== false) {
      if (!actor) throw makeError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
      payload.p_actor_login = actor.login;
      payload.p_actor_hash = actor.passwordHash;
    }
    try {
      var response = await client.rpc(name, payload);
      if (response && response.error) throw normalizeError(response.error);
      return response ? response.data : null;
    } catch (error) {
      throw normalizeError(error);
    }
  }

  async function selectRows(table, filters) {
    if (!enabled || !client) throw makeError('NETWORK_ERROR', 'Нет связи с сервером');
    try {
      var query = client.from(table).select('*');
      Object.keys(filters || {}).forEach(function (keyName) {
        if (filters[keyName] !== undefined && filters[keyName] !== null) query = query.eq(keyName, filters[keyName]);
      });
      var response = await query;
      if (response && response.error) throw normalizeError(response.error);
      return response && Array.isArray(response.data) ? response.data : [];
    } catch (error) {
      throw normalizeError(error);
    }
  }

  function clone(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function normalizeLogin(value) { return String(value || '').trim().toLowerCase(); }

  // Web Crypto is used when available. This small standards-based fallback is
  // needed for file:// and older static-host browsers, where subtle crypto may
  // be absent but the remote seed still contains SHA-256 hashes.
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

  function mapAccount(row) {
    if (!row) return null;
    return {
      login: row.login,
      firstName: row.firstName !== undefined ? row.firstName : row.first_name,
      lastName: row.lastName !== undefined ? row.lastName : row.last_name,
      grade: row.grade,
      role: row.role,
      createdAt: row.createdAt !== undefined ? row.createdAt : row.created_at,
      studentId: row.studentId !== undefined ? row.studentId : row.student_id,
      points: Number(row.points || 0),
      tournamentsParticipated: Number(row.tournamentsParticipated !== undefined
        ? row.tournamentsParticipated : (row.tournaments_participated || 0))
    };
  }

  function mapStudent(row) {
    if (!row) return null;
    return {
      id: row.id,
      firstName: row.firstName !== undefined ? row.firstName : row.first_name,
      lastName: row.lastName !== undefined ? row.lastName : row.last_name,
      grade: Number(row.grade),
      defaultRole: row.defaultRole !== undefined ? row.defaultRole : (row.default_role || 'player'),
      registered: row.registered === undefined ? undefined : !!row.registered,
      accountLogin: row.accountLogin !== undefined ? row.accountLogin : row.account_login
    };
  }

  function mapGame(row) {
    if (!row) return null;
    return { id: row.id, name: row.name, emoji: row.emoji, color: row.color, formats: row.formats || [] };
  }

  function mapTournament(row) {
    if (!row) return null;
    return {
      id: row.id,
      gameId: row.gameId !== undefined ? row.gameId : row.game_id,
      title: row.title,
      description: row.description,
      format: row.format,
      maxSlots: row.maxSlots !== undefined ? row.maxSlots : row.max_slots,
      startDate: row.startDate !== undefined ? row.startDate : row.start_date,
      status: row.status,
      prize: row.prize,
      createdBy: row.createdBy !== undefined ? row.createdBy : row.created_by,
      createdAt: row.createdAt !== undefined ? row.createdAt : row.created_at,
      invitationTimeoutDays: Number(row.invitationTimeoutDays !== undefined ? row.invitationTimeoutDays :
        (row.invitation_timeout_days !== undefined ? row.invitation_timeout_days : 7))
    };
  }

  function mapApplication(row) {
    if (!row) return null;
    return {
      id: row.id,
      tournamentId: row.tournamentId !== undefined ? row.tournamentId : row.tournament_id,
      accountLogin: row.accountLogin !== undefined ? row.accountLogin : row.account_login,
      teamId: row.teamId !== undefined ? row.teamId : row.team_id,
      teamName: row.teamName !== undefined ? row.teamName : row.team_name,
      captainLogin: row.captainLogin !== undefined ? row.captainLogin : row.captain_login,
      roster: row.roster,
      rosterNote: row.rosterNote !== undefined ? row.rosterNote : row.roster_note,
      status: row.status,
      createdAt: row.createdAt !== undefined ? row.createdAt : row.created_at,
      teamStatus: row.teamStatus !== undefined ? row.teamStatus : row.team_status
    };
  }

  function mapTeam(row) {
    if (!row) return null;
    return {
      id: row.id,
      tournamentId: row.tournamentId !== undefined ? row.tournamentId : row.tournament_id,
      captainLogin: row.captainLogin !== undefined ? row.captainLogin : row.captain_login,
      name: row.name,
      status: row.status,
      roster: row.roster || [],
      createdAt: row.createdAt !== undefined ? row.createdAt : row.created_at,
      updatedAt: row.updatedAt !== undefined ? row.updatedAt : row.updated_at,
      lastWithdrawnApplicationId: row.lastWithdrawnApplicationId !== undefined
        ? row.lastWithdrawnApplicationId : row.last_withdrawn_application_id
    };
  }

  function mapInvitation(row) {
    if (!row) return null;
    return {
      id: row.id,
      teamId: row.teamId !== undefined ? row.teamId : row.team_id,
      invitedLogin: row.invitedLogin !== undefined ? row.invitedLogin : row.invited_login,
      status: row.status,
      createdAt: row.createdAt !== undefined ? row.createdAt : row.created_at,
      expiresAt: row.expiresAt !== undefined ? row.expiresAt : row.expires_at,
      reason: row.reason,
      respondedAt: row.respondedAt !== undefined ? row.respondedAt : row.responded_at,
      teamName: row.teamName !== undefined ? row.teamName : row.team_name,
      tournamentId: row.tournamentId !== undefined ? row.tournamentId : row.tournament_id,
      tournamentTitle: row.tournamentTitle !== undefined ? row.tournamentTitle : row.tournament_title,
      rejectedInvitations: row.rejectedInvitations || row.rejected_invitations || []
    };
  }

  function mapBracket(row) {
    if (!row) return null;
    return {
      tournamentId: row.tournamentId !== undefined ? row.tournamentId : row.tournament_id,
      size: row.size,
      rounds: row.rounds || [],
      champion: row.champion === undefined ? null : row.champion,
      generatedAt: row.generatedAt !== undefined ? row.generatedAt : row.generated_at,
      losersRounds: row.losersRounds !== undefined ? row.losersRounds : (row.losers_rounds || []),
      grandFinal: row.grandFinal !== undefined ? row.grandFinal : row.grand_final,
      rematch: row.rematch === undefined ? null : row.rematch,
      places: row.places || {},
      doubleElimination: row.doubleElimination !== undefined ? !!row.doubleElimination : !!row.double_elimination
    };
  }

  function createData(demo) {
    var remote = {};

    function hydrate(bracket, accounts) {
      if (!bracket) return null;
      if (demo._internal && typeof demo._internal.hydrateBracket === 'function') {
        return demo._internal.hydrateBracket(bracket, accounts || []);
      }
      return bracket;
    }

    async function accountList() {
      var rows = await selectRows('public_accounts');
      return rows.map(mapAccount);
    }

    async function accountGet(login) {
      var accounts = await accountList();
      var normalized = normalizeLogin(login);
      return accounts.find(function (account) { return normalizeLogin(account.login) === normalized; }) || null;
    }

    async function studentList(filter) {
      var results = await Promise.all([selectRows('students'), accountList()]);
      var accounts = results[1];
      var all = results[0].map(function (row) {
        var student = mapStudent(row);
        var account = accounts.find(function (item) {
          return item.studentId && normalizeLogin(item.studentId) === normalizeLogin(student.id);
        });
        student.registered = !!account;
        student.accountLogin = account ? account.login : null;
        return student;
      });
      if (typeof filter === 'function') return all.filter(filter);
      if (!filter || typeof filter !== 'object') return all;
      return all.filter(function (student) {
        return Object.keys(filter).every(function (key) {
          if (key === 'registered') return student.registered === !!filter[key];
          if (key === 'grade') return Number(student.grade) === Number(filter[key]);
          return student[key] === filter[key];
        });
      });
    }

    async function register(payload) {
      payload = payload || {};
      var login = normalizeLogin(payload.login);
      var password = String(payload.password || '');
      if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(login)) {
        throw makeError('INVALID_LOGIN', 'Логин: 3–32 символа; латиница, цифры, точка, дефис или underscore');
      }
      if (password.length < 6) throw makeError('PASSWORD_TOO_SHORT', 'Пароль должен содержать не менее 6 символов');
      if (payload.confirmation !== undefined && password !== String(payload.confirmation || '')) {
        throw makeError('PASSWORD_MISMATCH', 'Пароли не совпадают');
      }
      if (payload.acknowledged !== true && payload.acknowledge !== true) {
        throw makeError('ACKNOWLEDGMENT_REQUIRED', 'Подтвердите, что регистрация необратима');
      }
      var studentId = String(payload.studentId || payload.student_id || '').trim();
      if (!studentId) throw makeError('STUDENT_NOT_FOUND', 'Неверный ученик');
      var result = await rpc('sa_register', {
        p_login: login,
        p_password_hash: await hashPassword(password),
        p_student_id: studentId
      }, false);
      return mapAccount(result);
    }

    remote.students = {
      async list(filter) { return studentList(filter); },
      async get(id) {
        var students = await studentList();
        return students.find(function (student) { return String(student.id) === String(id); }) || null;
      },
      async available(grade) {
        var numericGrade = Number(grade);
        if (!Number.isInteger(numericGrade) || numericGrade < 1 || numericGrade > 11) {
          throw makeError('INVALID_GRADE', 'Класс должен быть целым числом от 1 до 11');
        }
        var result = await rpc('sa_available_students', { p_grade: numericGrade }, false);
        return jsonRows(result).map(mapStudent);
      },
      async create(record) {
        if (!record) throw makeError('INVALID_STUDENT', 'Некорректная запись ученика');
        var result = await rpc('sa_create_student', { p_record: clone(record) });
        return mapStudent(result);
      },
      async update(id, patch) {
        if (!id) throw makeError('STUDENT_NOT_FOUND', 'Ученик не найден');
        var result = await rpc('sa_update_student', { p_student_id: String(id), p_patch: clone(patch) || {} });
        return mapStudent(result);
      },
      async remove(id) {
        if (!id) throw makeError('STUDENT_NOT_FOUND', 'Ученик не найден');
        var result = await rpc('sa_delete_student', { p_student_id: String(id) });
        return !result || result.ok !== false;
      }
    };

    remote.register = register;

    function bracketWithNames(row, accounts) {
      return hydrate(mapBracket(row), accounts);
    }

    async function teamWithRoster(row) {
      if (!row) return null;
      // teams.roster is derived from the captain and accepted invitations, not
      // a table column. Hydrate it through the public, hash-free JSON RPC.
      if (row.roster !== undefined) return mapTeam(row);
      var result = await rpc('sa_team_json', { p_id: row.id }, false);
      return mapTeam(result || row);
    }

    function jsonRows(value) {
      if (Array.isArray(value)) return value;
      if (typeof value === 'string') {
        try { return jsonRows(JSON.parse(value)); } catch (error) { return []; }
      }
      return value ? [value] : [];
    }

    async function hashPassword(value) {
      var result = await demo.hashPassword(value);
      // The demo adapter intentionally retains its legacy FNV fallback. Remote
      // credentials must always be SHA-256, including restricted file:// contexts.
      return result.indexOf('fnv1a:') === 0 ? sha256Hex(value) : result;
    }

    async function verifyLoginHash(login, passwordHash) {
      var result = await rpc('sa_verify_login', {
        p_login: normalizeLogin(login), p_password_hash: String(passwordHash || '')
      }, false);
      return mapAccount(result);
    }

    remote.accounts = {
      async list() { return accountList(); },
      async get(login) { return accountGet(login); },
      async create(account) {
        if (!account) throw makeError('INVALID_ACCOUNT', 'Аккаунт обязателен');
        var record = clone(account);
        var passwordHash = record.passwordHash || '';
        if (!passwordHash && typeof record.password === 'string') passwordHash = await hashPassword(record.password);
        if (!passwordHash) throw makeError('PASSWORD_REQUIRED', 'Пароль обязателен');
        record.password_hash = passwordHash;
        delete record.password;
        delete record.passwordHash;
        var result = await rpc('sa_create_account', { p_record: record });
        return mapAccount(result);
      },
      async update(login, patch) {
        var oldLogin = normalizeLogin(login);
        var changes = clone(patch) || {};
        if (Object.prototype.hasOwnProperty.call(changes, 'password') ||
          Object.prototype.hasOwnProperty.call(changes, 'passwordHash') ||
          Object.prototype.hasOwnProperty.call(changes, 'password_hash')) {
          throw makeError('PASSWORD_CHANGE_DISABLED', 'Используйте административный сброс пароля');
        }
        var result = mapAccount(await rpc('sa_update_account', { p_login: oldLogin, p_patch: changes }));
        var current = getActor();
        if (current && current.login === oldLogin) {
          var nextHash = changes.password_hash || current.passwordHash;
          setActor(result.login, nextHash);
          await remote.session.set(result.login, result);
        }
        return result;
      },
      async remove(login) {
        var result = await rpc('sa_delete_account', { p_login: normalizeLogin(login) });
        return !result || result.ok !== false;
      }
    };

    remote.games = {
      async list() {
        var rows = await selectRows('games');
        return rows.map(mapGame);
      },
      async get(id) {
        var rows = await selectRows('games', { id: id });
        return rows.length ? mapGame(rows[0]) : null;
      },
      async create(game) {
        if (!game) throw makeError('INVALID_GAME', 'Игра обязательна');
        var record = clone(game);
        record.id = record.id || demo.randomId();
        record.emoji = record.emoji || '🌟';
        record.color = record.color || '#7C3AED';
        if (record.formats !== undefined && !Array.isArray(record.formats)) {
          throw makeError('INVALID_GAME_FORMATS', 'Форматы должны быть массивом 1v1, 3v3, 5v5 или solo');
        }
        record.formats = Array.isArray(record.formats) ? record.formats : ['1v1'];
        var result = await rpc('sa_create_game', { p_record: record });
        return mapGame(result);
      },
      async update(id, patch) {
        var changes = clone(patch) || {};
        delete changes.id;
        var result = await rpc('sa_update_game', { p_game_id: id, p_patch: changes });
        return mapGame(result);
      },
      async remove(id) {
        var result = await rpc('sa_delete_game', { p_game_id: id });
        return !result || result.ok !== false;
      }
    };

    remote.tournaments = {
      async list() {
        var rows = await selectRows('tournaments');
        return rows.map(mapTournament);
      },
      async get(id) {
        var rows = await selectRows('tournaments', { id: id });
        return rows.length ? mapTournament(rows[0]) : null;
      },
      async create(tournament) {
        if (!tournament || !tournament.title) throw new Error('Tournament title is required');
        var record = clone(tournament);
        record.id = record.id || demo.randomId();
        record.createdBy = record.createdBy || (getActor() && getActor().login);
        var result = await rpc('sa_create_tournament', { p_record: record });
        return mapTournament(result);
      },
      async update(id, patch) {
        var changes = clone(patch) || {};
        delete changes.id;
        var result = await rpc('sa_update_tournament', { p_tournament_id: id, p_patch: changes });
        return mapTournament(result);
      },
      async remove(id) {
        var result = await rpc('sa_delete_tournament', { p_tournament_id: id });
        return !result || result.ok !== false;
      }
    };

    remote.teams = {
      async list(filter) {
        var filters = {};
        if (filter && typeof filter === 'object') {
          if (filter.tournamentId !== undefined) filters.tournament_id = filter.tournamentId;
          if (filter.captainLogin !== undefined) filters.captain_login = filter.captainLogin;
          if (filter.status !== undefined) filters.status = filter.status;
          if (filter.id !== undefined) filters.id = filter.id;
        }
        var rows = await selectRows('teams', filters);
        var all = await Promise.all(rows.map(teamWithRoster));
        if (typeof filter === 'function') return all.filter(filter);
        if (!filter || typeof filter !== 'object') return all;
        return all.filter(function (team) {
          return Object.keys(filter).every(function (key) { return team[key] === filter[key]; });
        });
      },
      async get(id) {
        var rows = await selectRows('teams', { id: id });
        return rows.length ? teamWithRoster(rows[0]) : null;
      },
      async create(payload) {
        if (!payload || !payload.tournamentId) throw makeError('INVALID_TEAM', 'Турнир и название команды обязательны');
        var result = await rpc('sa_create_team', {
          p_tournament_id: payload.tournamentId,
          p_team_name: String(payload.name || payload.teamName || '').trim()
        });
        return mapTeam(result);
      }
    };

    remote.invitations = {
      async list(filter) {
        var current = getActor();
        if (!current) throw makeError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
        var hasPlayerFilter = filter && (filter.playerLogin || filter.invitedLogin || filter.accountLogin);
        if (filter && typeof filter === 'object' && filter.id !== undefined && !filter.teamId && !filter.team_id && !hasPlayerFilter) {
          var foundById = await remote.invitations.get(filter.id);
          return (foundById ? [foundById] : []).filter(function (invitation) {
            return Object.keys(filter).every(function (key) { return invitation[key] === filter[key]; });
          });
        }
        var params = {};
        if (filter && (filter.teamId || filter.team_id)) params.p_team_id = filter.teamId || filter.team_id;
        else if (filter && (filter.playerLogin || filter.invitedLogin || filter.accountLogin)) {
          params.p_player_login = filter.playerLogin || filter.invitedLogin || filter.accountLogin;
        } else params.p_player_login = current.login;
        var result = await rpc('sa_list_invitations', params);
        var all = jsonRows(result).map(mapInvitation);
        if (typeof filter === 'function') return all.filter(filter);
        if (!filter || typeof filter !== 'object') return all;
        return all.filter(function (invitation) {
          return Object.keys(filter).every(function (key) {
            if (key === 'playerLogin' || key === 'invitedLogin' || key === 'accountLogin') {
              return normalizeLogin(invitation.invitedLogin) === normalizeLogin(filter[key]);
            }
            if (key === 'team_id') return invitation.teamId === filter[key];
            return invitation[key] === filter[key];
          });
        });
      },
      async get(id) {
        var current = getActor();
        if (!current) throw makeError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
        var own = await remote.invitations.list({ playerLogin: current.login });
        var found = own.find(function (item) { return item.id === id; });
        if (found) return found;
        var teams = await remote.teams.list();
        for (var index = 0; index < teams.length; index += 1) {
          var rows;
          try {
            rows = await remote.invitations.list({ teamId: teams[index].id });
          } catch (error) {
            if (error && error.code === 'TEAM_ACCESS_DENIED') continue;
            throw error;
          }
          found = rows.find(function (item) { return item.id === id; });
          if (found) return found;
        }
        return null;
      },
      async create(payload) {
        if (!payload || !payload.teamId) throw makeError('TEAM_NOT_FOUND', 'Команда не найдена');
        var result = await rpc('sa_invite_to_team', {
          p_team_id: payload.teamId,
          p_invited_login: normalizeLogin(payload.invitedLogin || payload.login)
        });
        return mapInvitation(result);
      },
      async respond(id, accept) {
        var accepted = typeof accept === 'object' && accept !== null ? !!accept.accept : !!accept;
        var result = await rpc('sa_respond_to_invitation', { p_invitation_id: id, p_accept: accepted });
        return mapInvitation(result);
      },
      async cancel(id) {
        var result = await rpc('sa_cancel_invitation', { p_invitation_id: id });
        return mapInvitation(result);
      },
      async expire() {
        return rpc('sa_expire_invitations', {});
      },
      async update(id, patch) {
        if (patch && (patch.status === 'accepted' || patch.status === 'rejected')) {
          return remote.invitations.respond(id, patch.status === 'accepted');
        }
        throw makeError('INVALID_INVITATION_STATUS', 'Статус приглашения изменяется через ответ игрока');
      },
      async remove(id) {
        return remote.invitations.cancel(id);
      }
    };

    remote.applications = {
      async list(filter) {
        var filters = {};
        if (filter && typeof filter === 'object') {
          if (filter.tournamentId !== undefined) filters.tournament_id = filter.tournamentId;
          if (filter.accountLogin !== undefined) filters.account_login = filter.accountLogin;
          if (filter.teamId !== undefined) filters.team_id = filter.teamId;
          if (filter.captainLogin !== undefined) filters.captain_login = filter.captainLogin;
          if (filter.status !== undefined) filters.status = filter.status;
          if (filter.id !== undefined) filters.id = filter.id;
        }
        var rows = await selectRows('applications', filters);
        var all = rows.map(mapApplication);
        if (typeof filter === 'function') return all.filter(filter);
        if (!filter || typeof filter !== 'object') return all;
        return all.filter(function (application) {
          return Object.keys(filter).every(function (keyName) { return application[keyName] === filter[keyName]; });
        });
      },
      async submit(application) {
        if (!application || !application.tournamentId) {
          throw new Error('Tournament and account are required');
        }
        var current = getActor();
        var record = clone(application);
        record.accountLogin = record.accountLogin || record.account_login || (current && current.login);
        if (!record.accountLogin) throw new Error('Tournament and account are required');
        record.id = record.id || demo.randomId();
        record.status = 'pending';
        record.teamName = record.teamName || null;
        record.roster = record.roster || null;
        var result = await rpc('sa_submit_application', { p_application: record });
        return mapApplication(result);
      },
      async create(application) {
        return remote.applications.submit(application);
      },
      async update(id, patch) {
        var changes = clone(patch) || {};
        delete changes.id;
        var keys = Object.keys(changes);
        if (keys.length === 1 && keys[0] === 'status') {
          var moderated = await rpc('sa_moderate_application', { p_application_id: id, p_status: changes.status });
          return mapApplication(moderated);
        }
        var result = await rpc('sa_update_application', { p_application_id: id, p_patch: changes });
        return mapApplication(result);
      },
      async remove(id) {
        var result = await rpc('sa_withdraw_application', { p_application_id: id });
        return !result || result.ok !== false;
      }
    };

    remote.brackets = {
      async list() {
        var rows = await selectRows('brackets');
        if (!rows.length) return [];
        var accounts = await accountList();
        return rows.map(function (row) { return bracketWithNames(row, accounts); });
      },
      async get(tournamentId) {
        var rows = await selectRows('brackets', { tournament_id: tournamentId });
        if (!rows.length) return null;
        var accounts = await accountList();
        return bracketWithNames(rows[0], accounts);
      },
      async set(tournamentId, bracket) {
        if (!tournamentId) throw new Error('Tournament id is required');
        if (bracket === null || bracket === undefined) {
          await rpc('sa_reset_bracket', { p_tournament_id: tournamentId });
          return null;
        }
        var record = clone(bracket);
        record.tournamentId = tournamentId;
        var result = await rpc('sa_save_bracket', { p_tournament_id: tournamentId, p_bracket: record });
        var accounts = await accountList();
        return bracketWithNames(result, accounts);
      }
    };

    remote.session = {
      async get() { return demo.session.get(); },
      async set(login, account) {
        account = account || await accountGet(login);
        if (!account) throw new Error('Account not found');
        return demo.session.set(account.login, account);
      },
      async clear() {
        clearActor();
        return demo.session.clear();
      }
    };

    remote.subscribe = function (table, callback) {
      if (!enabled || !client || typeof client.channel !== 'function' || typeof callback !== 'function') {
        return function () {};
      }
      var channelName = 'sa-' + table + '-' + (++channelSequence);
      var channel;
      try {
        channel = client.channel(channelName)
          .on('postgres_changes', { event: '*', schema: 'public', table: table }, function (payload) {
            try { callback(payload); } catch (error) { /* A view error must not break realtime. */ }
          })
          .subscribe();
      } catch (error) {
        return function () {};
      }
      return function () {
        try {
          var removed = client.removeChannel(channel);
          if (removed && typeof removed.catch === 'function') removed.catch(function () {});
        } catch (error) { /* already closed */ }
      };
    };

    remote.reset = async function () {
      throw makeError('DEMO_RESET_DISABLED', 'В общем режиме сброс демо-данных недоступен');
    };

    remote.hashPassword = hashPassword;
    remote.verifyPassword = demo.verifyPassword;
    remote.fallbackHash = demo.fallbackHash;
    remote.randomId = demo.randomId;

    remote._internal = {
      hydrateBracket: demo._internal.hydrateBracket,
      bracketReferencesLogin: demo._internal.bracketReferencesLogin,
      normalizeLogin: demo._internal.normalizeLogin,
      validateAccountFields: demo._internal.validateAccountFields,
      validateGameFields: demo._internal.validateGameFields,
      verifyLoginHash: verifyLoginHash,
      async verifyLogin(login, password) {
        return verifyLoginHash(login, await hashPassword(password));
      },
      async register(payload) { return remote.register(payload); },
      async availableStudents(grade) { return remote.students.available(grade); },
      async resetPasswordByAdmin(login, password) {
        var passwordHash = await hashPassword(password);
        await rpc('sa_reset_password_by_admin', {
          p_login: normalizeLogin(login), p_new_password_hash: passwordHash
        });
        var current = getActor();
        if (current && current.login === normalizeLogin(login)) {
          setActor(login, passwordHash);
          await remote.session.set(login, await accountGet(login));
        }
        return true;
      },
      async generateBracket(tournamentId, bracket) {
        var record = clone(bracket);
        record.tournamentId = tournamentId;
        var result = await rpc('sa_generate_bracket', { p_tournament_id: tournamentId, p_bracket: record });
        var accounts = await accountList();
        return bracketWithNames(result, accounts);
      },
      async setMatchResult(tournamentId, bracket, round, index, scoreA, scoreB, reset) {
        var record = clone(bracket);
        record.tournamentId = tournamentId;
        var result = await rpc('sa_set_match_result', {
          p_tournament_id: tournamentId, p_round: round, p_index: index,
          p_score_a: scoreA, p_score_b: scoreB, p_reset: !!reset, p_bracket: null
        });
        var accounts = await accountList();
        return bracketWithNames(result, accounts);
      },
      async resetMatchResult(tournamentId, bracket, round, index) {
        return remote._internal.setMatchResult(tournamentId, bracket, round, index, 0, 0, true);
      },
      async restoreApplication(record) {
        var result = await rpc('sa_restore_application', { p_record: clone(record) });
        return mapApplication(result);
      },
      async restoreTournament(snapshot) {
        var result = await rpc('sa_restore_tournament', { p_snapshot: clone(snapshot) });
        return mapTournament(result);
      },
      async restoreAccount(snapshot) {
        if (!snapshot || !snapshot.account) throw makeError('INVALID_ACCOUNT_SNAPSHOT', 'Снимок аккаунта обязателен');
        // A public snapshot intentionally has no password hash. Remote account
        // deletion therefore does not offer an unsafe credential-less Undo.
        throw makeError('PASSWORD_REQUIRED', 'Для восстановления аккаунта в общем режиме задайте пароль заново');
      },
      async restoreGame(game) {
        var result = await rpc('sa_create_game', { p_record: clone(game) });
        return mapGame(result);
      },
      async countApproved(tournamentId) {
        return (await remote.applications.list({ tournamentId: tournamentId, status: 'approved' })).length;
      },
      async countTournamentsForGame(gameId) {
        return (await remote.tournaments.list()).filter(function (tournament) { return tournament.gameId === gameId; }).length;
      },
      async countAdmins() {
        return (await accountList()).filter(function (account) { return account.role === 'admin'; }).length;
      },
      async findAccountBracketReferences(login) {
        var results = await Promise.all([remote.tournaments.list(), remote.brackets.list()]);
        var titles = {};
        results[0].forEach(function (tournament) { titles[tournament.id] = tournament.title; });
        return results[1].filter(function (bracket) {
          return demo._internal.bracketReferencesLogin(bracket, login);
        }).map(function (bracket) {
          return { tournamentId: bracket.tournamentId, title: titles[bracket.tournamentId] || bracket.tournamentId };
        });
      },
      async accountSnapshot(login) {
        var account = await accountGet(login);
        if (!account) return null;
        return { account: account, applications: await remote.applications.list({ accountLogin: account.login }) };
      }
    };

    return remote;
  }

  App.supabase = {
    client: client,
    enabled: enabled,
    requested: requested,
    config: config,
    createData: createData,
    setActor: setActor,
    getActor: getActor,
    clearActor: clearActor,
    rpc: rpc,
    normalizeError: normalizeError,
    sha256Hex: sha256Hex
  };
})(window);
