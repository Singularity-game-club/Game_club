/* Stage 9B — double elimination for full 3v3 brackets.
 * Legacy brackets keep their original single-elimination engine. New full 3v3
 * brackets use source links so edits and resets rebuild every downstream slot.
 */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  var api = App.bracket;
  if (!api) return;
  var original = {
    getMatch: api.getMatch,
    applyResult: api.applyResult,
    resetResult: api.resetResult,
    hasDownstreamResults: api.hasDownstreamResults,
    generate: api.generate
  };

  function clone(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function isDouble(bracket) { return !!(bracket && bracket.doubleElimination); }

  function clearResult(match) {
    if (!match) return;
    match.scoreA = null;
    match.scoreB = null;
    match.winner = null;
    match.status = 'pending';
  }

  function sameSlot(a, b) {
    if (a === b) return true;
    if (!a || !b) return false;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function assignSlots(match, a, b) {
    if (!match) return;
    var changed = !sameSlot(match.a, a) || !sameSlot(match.b, b);
    match.a = clone(a) || null;
    match.b = clone(b) || null;
    if (changed) clearResult(match);
  }

  function matchAt(bracket, ref, index) {
    if (!bracket) return null;
    if (ref === 'GF') return bracket.grandFinal || null;
    if (ref === 'REMATCH') return bracket.rematch || null;
    if (typeof ref === 'string' && /^L[0-9]+$/.test(ref)) {
      var round = Number(ref.slice(1));
      var matches = bracket.losersRounds && bracket.losersRounds[round - 1];
      return matches && matches[index] ? matches[index] : null;
    }
    return original.getMatch(bracket, ref, index);
  }

  function resolveSource(bracket, source) {
    if (!source) return null;
    var match = null;
    if (source.type === 'W') match = original.getMatch(bracket, source.round, source.index);
    else if (source.type === 'L') {
      var rounds = bracket.losersRounds || [];
      var matches = rounds[source.round - 1];
      match = matches && matches[source.index];
    } else if (source.type === 'GF') {
      match = bracket.grandFinal;
      return match ? clone(match[source.slot]) || null : null;
    }
    if (!match) return null;
    if (source.slot) return clone(match[source.slot]) || null;
    if (source.side === 'winner') {
      if (match.status !== 'done' && match.status !== 'bye') return null;
      if (!match.winner) return null;
      return clone(match[match.winner]) || null;
    }
    if (source.side === 'loser') {
      if (match.status !== 'done' || !match.winner) return null;
      return clone(match[match.winner === 'a' ? 'b' : 'a']) || null;
    }
    return null;
  }

  function loserSlot(match) {
    if (!match || match.status !== 'done' || !match.winner) return null;
    return clone(match[match.winner === 'a' ? 'b' : 'a']) || null;
  }

  function winnerSlot(match) {
    if (!match || (match.status !== 'done' && match.status !== 'bye') || !match.winner) return null;
    return clone(match[match.winner]) || null;
  }

  function syncDouble(bracket) {
    if (!isDouble(bracket)) return bracket;
    // Winners rounds are topological: a later round can only read an earlier
    // result. Initial slots are fixed; subsequent slots come from source links.
    (bracket.rounds || []).forEach(function (matches, roundIndex) {
      if (roundIndex === 0) return;
      (matches || []).forEach(function (match) {
        assignSlots(match, resolveSource(bracket, match.aFrom), resolveSource(bracket, match.bFrom));
      });
    });
    (bracket.losersRounds || []).forEach(function (matches) {
      (matches || []).forEach(function (match) {
        assignSlots(match, resolveSource(bracket, match.aFrom), resolveSource(bracket, match.bFrom));
      });
    });

    var grand = bracket.grandFinal;
    if (grand) assignSlots(grand, resolveSource(bracket, grand.aFrom), resolveSource(bracket, grand.bFrom));
    var rematch = bracket.rematch;
    var rematchNeeded = !!(grand && grand.status === 'done' && grand.winner === 'b');
    if (rematch) {
      rematch.required = rematchNeeded;
      if (!rematchNeeded) {
        rematch.a = null;
        rematch.b = null;
        clearResult(rematch);
      } else assignSlots(rematch, grand.a, grand.b);
    }

    var losers = bracket.losersRounds || [];
    var lastLosersRound = losers[losers.length - 1] || [];
    var third = loserSlot(lastLosersRound[0]);
    var first = null, second = null;
    if (grand && grand.status === 'done') {
      if (grand.winner === 'a') {
        first = clone(grand.a);
        second = clone(grand.b);
      } else if (rematch && rematch.status === 'done') {
        first = winnerSlot(rematch);
        second = loserSlot(rematch);
      }
    }
    bracket.champion = first || null;
    bracket.places = {
      first: first || null,
      second: second || null,
      third: third || null
    };
    // Explicit aliases make the podium convenient for API consumers too.
    bracket.firstPlace = bracket.places.first;
    bracket.secondPlace = bracket.places.second;
    bracket.thirdPlace = bracket.places.third;
    return bracket;
  }

  function validateResult(match, scoreA, scoreB) {
    if (!match || !match.a || !match.b || match.status === 'bye') {
      var error = new Error('Для этого матча нужны два участника');
      error.code = 'MATCH_NOT_READY';
      throw error;
    }
    scoreA = Number(scoreA);
    scoreB = Number(scoreB);
    if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0 || scoreA > 99 || scoreB > 99) {
      var scoreError = new Error('Счёт должен быть целым числом от 0 до 99');
      scoreError.code = 'INVALID_SCORE';
      throw scoreError;
    }
    if (scoreA === scoreB) {
      var drawError = new Error('Ничья невозможна — определите победителя');
      drawError.code = 'DRAW';
      throw drawError;
    }
    return { a: scoreA, b: scoreB };
  }

  function applyDoubleResult(bracket, ref, index, scoreA, scoreB) {
    var match = matchAt(bracket, ref, index);
    var score = validateResult(match, scoreA, scoreB);
    // A score edit invalidates every downstream result even when the winner
    // stays the same. syncDouble then rebuilds only the affected source chain.
    invalidateDoubleDownstream(bracket, ref, index);
    match.scoreA = score.a;
    match.scoreB = score.b;
    match.winner = score.a > score.b ? 'a' : 'b';
    match.status = 'done';
    return syncDouble(bracket);
  }

  function resetDoubleResult(bracket, ref, index) {
    var match = matchAt(bracket, ref, index);
    if (!match || match.status === 'bye') {
      var error = new Error('Матч не найден');
      error.code = 'MATCH_NOT_FOUND';
      throw error;
    }
    invalidateDoubleDownstream(bracket, ref, index);
    clearResult(match);
    return syncDouble(bracket);
  }

  function doubleRefKey(ref, index) {
    if (typeof ref === 'number' || (typeof ref === 'string' && /^\d+$/.test(ref))) {
      return 'W' + Number(ref) + ':' + Number(index);
    }
    if (ref === 'GF') return 'GF:0';
    if (ref === 'REMATCH') return 'REMATCH:0';
    if (typeof ref === 'string' && /^L\d+$/.test(ref)) return ref + ':' + Number(index);
    return '';
  }

  function doubleSourceKey(source) {
    if (!source) return '';
    if (source.type === 'W') return doubleRefKey(Number(source.round), source.index);
    if (source.type === 'L') return 'L' + Number(source.round) + ':' + Number(source.index);
    if (source.type === 'GF') return 'GF:0';
    return '';
  }

  function doubleMatchEntries(bracket) {
    var entries = [];
    (bracket.rounds || []).forEach(function (roundMatches, roundIndex) {
      (roundMatches || []).forEach(function (match, matchIndex) {
        if (match) entries.push({ key: doubleRefKey(roundIndex + 1, matchIndex), match: match });
      });
    });
    (bracket.losersRounds || []).forEach(function (roundMatches, roundIndex) {
      (roundMatches || []).forEach(function (match, matchIndex) {
        if (match) entries.push({ key: doubleRefKey('L' + (roundIndex + 1), matchIndex), match: match });
      });
    });
    if (bracket.grandFinal) entries.push({ key: 'GF:0', match: bracket.grandFinal });
    if (bracket.rematch) entries.push({ key: 'REMATCH:0', match: bracket.rematch });
    return entries;
  }

  function doubleDownstreamMatches(bracket, ref, index) {
    if (!bracket || !matchAt(bracket, ref, index)) return [];
    var targetKey = doubleRefKey(ref, index);
    if (!targetKey) return [];
    var entries = doubleMatchEntries(bracket);
    var downstream = {};
    downstream[targetKey] = true;
    // Source links form a DAG. Propagate only through actual consumers; an
    // unrelated completed match must not trigger a reset confirmation.
    var changed = true;
    while (changed) {
      changed = false;
      entries.forEach(function (item) {
        if (downstream[item.key]) return;
        var sources = [item.match.aFrom, item.match.bFrom];
        if (sources.some(function (source) { return downstream[doubleSourceKey(source)]; })) {
          downstream[item.key] = true;
          changed = true;
        }
      });
    }
    return entries.filter(function (item) { return item.key !== targetKey && downstream[item.key]; });
  }

  function doubleMatchHasResult(match) {
    return !!match && (match.status === 'done' || match.status === 'bye' || !!match.winner ||
      (match.scoreA !== null && match.scoreA !== undefined) ||
      (match.scoreB !== null && match.scoreB !== undefined));
  }

  function invalidateDoubleDownstream(bracket, ref, index) {
    doubleDownstreamMatches(bracket, ref, index).forEach(function (item) {
      clearResult(item.match);
    });
  }

  function hasDoubleDownstreamResults(bracket, ref, index) {
    return doubleDownstreamMatches(bracket, ref, index).some(function (item) {
      return doubleMatchHasResult(item.match);
    });
  }

  function sourcedMatch(id, round, index, aFrom, bFrom) {
    return {
      id: id, round: round, index: index, a: null, b: null,
      scoreA: null, scoreB: null, winner: null, status: 'pending',
      aFrom: aFrom || null, bFrom: bFrom || null
    };
  }

  function fixedMatch(id, round, index, a, b) {
    var match = sourcedMatch(id, round, index, null, null);
    match.a = clone(a) || null;
    match.b = clone(b) || null;
    return match;
  }

  function winnerSource(round, index) {
    return { type: 'W', round: round, index: index, side: 'winner' };
  }

  function loserSource(round, index) {
    return { type: 'W', round: round, index: index, side: 'loser' };
  }

  function losersWinnerSource(round, index) {
    return { type: 'L', round: round, index: index, side: 'winner' };
  }

  function pairSources(sources, round) {
    var matches = [];
    for (var index = 0; index < Math.floor(sources.length / 2); index += 1) {
      matches.push(sourcedMatch('l' + round + '-' + index, round, index, sources[index * 2], sources[index * 2 + 1]));
    }
    return matches;
  }

  function buildLosersRounds(winnersRounds) {
    var losersRounds = [];
    var current = (winnersRounds[0] || []).map(function (_, index) { return loserSource(1, index); });
    var initial = pairSources(current, 1);
    losersRounds.push(initial);
    current = initial.map(function (_, index) { return losersWinnerSource(1, index); });
    var winnersRoundCount = winnersRounds.length;
    for (var round = 2; round <= winnersRoundCount; round += 1) {
      var winnersLosers = (winnersRounds[round - 1] || []).map(function (_, index) { return loserSource(round, index); });
      var feedRound = losersRounds.length + 1;
      var feed = [];
      for (var index = 0; index < current.length; index += 1) {
        feed.push(sourcedMatch('l' + feedRound + '-' + index, feedRound, index, current[index], winnersLosers[index]));
      }
      losersRounds.push(feed);
      current = feed.map(function (_, feedIndex) { return losersWinnerSource(feedRound, feedIndex); });
      if (round < winnersRoundCount) {
        var internalRound = losersRounds.length + 1;
        var internal = pairSources(current, internalRound);
        losersRounds.push(internal);
        current = internal.map(function (_, internalIndex) { return losersWinnerSource(internalRound, internalIndex); });
      }
    }
    return losersRounds;
  }

  function powerOfTwo(value) {
    return value >= 4 && (value & (value - 1)) === 0;
  }

  async function generateDoubleOrLegacy(tournamentId) {
    var tournament = await Data.tournaments.get(tournamentId);
    if (!tournament) return original.generate(tournamentId);
    var approved = await Data.applications.list({ tournamentId: tournamentId, status: 'approved' });
    if (tournament.format !== '3v3' || !powerOfTwo(approved.length)) return original.generate(tournamentId);
    if (!App.state.user || App.state.user.role !== 'admin') {
      var error = new Error('Доступ только для администраторов');
      error.code = 'ADMIN_REQUIRED';
      throw error;
    }
    var accounts = await Data.accounts.list();
    var accountMap = {};
    accounts.forEach(function (account) { accountMap[String(account.login).toLowerCase()] = account; });
    var shuffled = api.shuffle(approved);
    var size = shuffled.length;
    var slots = shuffled.map(function (application) {
      return api.makeSlot(application, accountMap[String(application.accountLogin).toLowerCase()], tournament.format);
    });
    var firstRound = [];
    for (var index = 0; index < size / 2; index += 1) {
      firstRound.push(fixedMatch('r1-' + index, 1, index, slots[index], slots[size - 1 - index]));
    }
    var rounds = [firstRound];
    var roundNumber = 2;
    var currentCount = size / 2;
    while (currentCount > 1) {
      var matches = [];
      for (var matchIndex = 0; matchIndex < currentCount / 2; matchIndex += 1) {
        matches.push(sourcedMatch(
          'r' + roundNumber + '-' + matchIndex, roundNumber, matchIndex,
          winnerSource(roundNumber - 1, matchIndex * 2),
          winnerSource(roundNumber - 1, matchIndex * 2 + 1)
        ));
      }
      rounds.push(matches);
      currentCount /= 2;
      roundNumber += 1;
    }
    var losersRounds = buildLosersRounds(rounds);
    var grandFinal = sourcedMatch(
      'grand-final', 0, 0,
      winnerSource(rounds.length, 0),
      losersWinnerSource(losersRounds.length, 0)
    );
    var rematch = sourcedMatch('rematch', 0, 0, { type: 'GF', slot: 'a' }, { type: 'GF', slot: 'b' });
    rematch.required = false;
    var bracket = {
      tournamentId: tournamentId,
      size: size,
      rounds: rounds,
      losersRounds: losersRounds,
      grandFinal: grandFinal,
      rematch: rematch,
      champion: null,
      places: { first: null, second: null, third: null },
      doubleElimination: true,
      generatedAt: new Date().toISOString()
    };
    syncDouble(bracket);
    if (Data._internal && typeof Data._internal.generateBracket === 'function') {
      await Data._internal.generateBracket(tournamentId, bracket);
    } else await Data.brackets.set(tournamentId, bracket);
    await Data.tournaments.update(tournamentId, { status: 'live' });
    return bracket;
  }

  api.getMatch = function (bracket, ref, index) { return matchAt(bracket, ref, index); };
  api.applyResult = function (bracket, ref, index, scoreA, scoreB) {
    return isDouble(bracket) ? applyDoubleResult(bracket, ref, index, scoreA, scoreB) : original.applyResult(bracket, ref, index, scoreA, scoreB);
  };
  api.resetResult = function (bracket, ref, index) {
    return isDouble(bracket) ? resetDoubleResult(bracket, ref, index) : original.resetResult(bracket, ref, index);
  };
  api.hasDownstreamResults = function (bracket, ref, index) {
    return isDouble(bracket) ? hasDoubleDownstreamResults(bracket, ref, index) : original.hasDownstreamResults(bracket, ref, index);
  };
  api.isFinished = function (bracket) { return !!(bracket && bracket.champion); };
  api.generate = generateDoubleOrLegacy;
  api.syncDouble = syncDouble;
  api.buildLosersRounds = buildLosersRounds;
  api.doubleElimination = {
    sync: syncDouble,
    getMatch: matchAt,
    applyResult: applyDoubleResult,
    resetResult: resetDoubleResult,
    buildLosersRounds: buildLosersRounds
  };
})(window);
