/* Full tournament details, participants, moderation and single-elimination bracket. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var bracketViewCleanup = null;
  var doubleBracketTab = 'winners';

  App.stopBracketView = function () {
    if (bracketViewCleanup) {
      bracketViewCleanup();
      bracketViewCleanup = null;
    }
  };

  function metaItem(iconName, label, value, progress) {
    var content = UI.el('span', {}, [UI.el('small', { text: label }), UI.el('strong', { text: value })]);
    if (progress) content.appendChild(progress);
    return UI.el('div', { className: 'meta-item' }, [UI.icon(iconName), content]);
  }

  function rosterChips(roster) {
    return UI.rosterChips(roster);
  }

  function participantItem(application, account, format) {
    if (format !== '1v1' && format !== 'solo' && application.teamName) {
      var teamTitle = UI.el('strong', { text: application.teamName });
      if (application.teamId) {
        teamTitle = UI.link(application.teamName, '#/team/' + encodeURIComponent(application.teamId), 'team-participant-link');
      }
      return UI.el('li', { className: 'team-participant' }, [
        UI.el('div', { className: 'team-participant-heading' }, [
          UI.el('span', { className: 'team-emoji', text: '🛡️', attrs: { 'aria-hidden': 'true' } }),
          teamTitle
        ]),
        rosterChips(application.roster)
      ]);
    }
    var person = account || { login: application.accountLogin, firstName: application.accountLogin, lastName: '', grade: '—' };
    return UI.el('li', { className: 'participant-item' }, [
      UI.avatar(person),
      UI.el('div', {}, [
        UI.el('strong', { text: person.firstName + ' ' + person.lastName }),
        UI.el('span', { text: person.grade + ' класс · @' + person.login })
      ])
    ]);
  }

  function moderationItem(application, account) {
    var person = account || { login: application.accountLogin, firstName: application.accountLogin, lastName: '', grade: '—' };
    var identity = UI.el('div', { className: 'moderation-person' }, [
      UI.el('strong', { text: person.firstName + ' ' + person.lastName }),
      UI.el('span', { text: person.grade + ' класс' + (application.teamName ? ' · ' + application.teamName : '') })
    ]);
    if (application.teamId) {
      identity.appendChild(UI.link('Открыть команду', '#/team/' + encodeURIComponent(application.teamId), 'link-button'));
      identity.appendChild(rosterChips(application.roster));
    }
    var actions = UI.el('div', { className: 'moderation-actions' }, [
      UI.button('Одобрить', 'btn btn-primary btn-small', function () {
        App.moderateApplication(application, 'approved').catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось одобрить заявку'), 'error'); });
      }),
      UI.button('Отклонить', 'btn btn-ghost btn-small', function () {
        App.moderateApplication(application, 'rejected').catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось отклонить заявку'), 'error'); });
      })
    ]);
    return UI.el('div', { className: 'moderation-item' }, [
      UI.avatar(person),
      identity,
      actions
    ]);
  }

  var BRACKET_ROUND_WIDTH = 250;
  var BRACKET_ROUND_GAP = 72;
  var BRACKET_MATCH_HEIGHT = 158;
  var BRACKET_BASE_GAP = 28;
  var BRACKET_PADDING = 24;
  var BRACKET_ROUND_HEADER = 42;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function bracketRoundName(roundIndex, roundCount) {
    var remaining = roundCount - roundIndex;
    if (remaining <= 1) return 'Финал';
    var denominator = Math.pow(2, remaining - 1);
    return '1/' + denominator + ' финала';
  }

  function bracketSlotNode(match, slot, side, user) {
    var isBye = match.status === 'bye';
    var hasResult = match.status === 'done' || isBye;
    var classes = 'bracket-slot';
    if (!slot) classes += isBye ? ' bracket-slot-bye' : ' bracket-slot-waiting';
    if (slot && hasResult && match.winner === side) classes += ' is-winner';
    if (slot && hasResult && match.winner && match.winner !== side) classes += ' is-loser';
    if (slot && user && UI.bracketSlotMatchesLogin(slot, user.login)) classes += ' is-current-slot';
    var node = UI.el('div', { className: classes, dataset: { side: side } });
    var score = side === 'a' ? match.scoreA : match.scoreB;

    if (!slot) {
      node.appendChild(UI.el('span', {
        className: 'bracket-empty-mark',
        text: isBye ? '∅' : '···',
        attrs: { 'aria-hidden': 'true' }
      }));
      node.appendChild(UI.el('span', {
        className: 'bracket-empty-label',
        text: isBye ? 'BYE' : 'Ожидание'
      }));
    } else {
      var identity;
      if (slot.teamName) {
        identity = UI.el('span', { className: 'bracket-team-avatar', attrs: { 'aria-hidden': 'true' } }, [
          UI.el('span', { className: 'bracket-team-emoji', text: '🛡️' }),
          UI.el('span', { className: 'bracket-team-initials', text: UI.initials(slot.teamName) })
        ]);
      } else {
        identity = UI.avatar(slot, 'bracket-avatar');
      }
      var text = UI.el('div', { className: 'bracket-slot-text' }, [
        UI.el('strong', { className: 'bracket-slot-name', text: UI.bracketSlotName(slot) }),
        UI.el('small', { className: 'bracket-slot-meta', text: UI.bracketSlotMeta(slot) })
      ]);
      node.append(identity, text);
    }
    node.appendChild(UI.el('span', {
      className: 'bracket-score-box',
      text: score === null || score === undefined ? '—' : String(score),
      attrs: { 'aria-label': 'Счёт: ' + (score === null || score === undefined ? 'не внесён' : score) }
    }));
    return node;
  }

  function bracketMatchNode(match, roundIndex, matchIndex, user, isAdmin, tournamentId, matchRef) {
    var current = !!(user && ((match.a && UI.bracketSlotMatchesLogin(match.a, user.login)) ||
      (match.b && UI.bracketSlotMatchesLogin(match.b, user.login))));
    var ready = match.status === 'pending' && !!match.a && !!match.b;
    var classes = 'bracket-match';
    if (current) classes += ' is-current';
    if (current && ready) classes += ' is-ready';
    if (match.status === 'done') classes += ' is-complete';
    if (match.status === 'bye') classes += ' is-bye';
    var node = UI.el('article', {
      className: classes,
      dataset: {
        matchId: match.id,
        round: String(roundIndex + 1),
        index: String(matchIndex),
        bracketMatch: 'true',
        tournamentId: tournamentId
      },
      attrs: { 'aria-label': 'Матч ' + (matchIndex + 1) + ', раунд ' + (roundIndex + 1) }
    });
    var statusText = match.status === 'bye' ? 'BYE' : (match.status === 'done' ? 'Завершён' : 'Ожидание');
    var header = UI.el('div', { className: 'bracket-match-header' }, [
      UI.el('span', { className: 'bracket-match-number', text: 'Матч ' + (matchIndex + 1) }),
      UI.el('span', { className: 'bracket-match-status', text: statusText })
    ]);
    node.append(header);
    node.appendChild(bracketSlotNode(match, match.a, 'a', user));
    node.appendChild(bracketSlotNode(match, match.b, 'b', user));

    if (isAdmin && match.a && match.b && match.status !== 'bye') {
      var openResult = function (event) {
        if (event) {
          event.preventDefault();
          event.stopPropagation();
        }
        Promise.resolve(App.openMatchResult(tournamentId, matchRef || roundIndex + 1, matchIndex)).catch(function (error) {
          UI.toast(UI.errorMessage(error, 'Не удалось открыть результат'), 'error');
        });
      };
      node.addEventListener('click', function (event) {
        if (event.target.closest('button, a, input, select, textarea')) return;
        openResult(event);
      });
      var editButton = UI.button(match.status === 'done' ? 'Изменить' : 'Внести результат', 'bracket-edit-button', openResult, {
        'data-result-match': match.id,
        'aria-label': (match.status === 'done' ? 'Изменить результат матча ' : 'Внести результат матча ') + (matchIndex + 1)
      });
      header.appendChild(editButton);
      node.classList.add('is-admin-match');
    }
    return node;
  }

  function bracketChampionBanner(bracket, tournament) {
    var slot = UI.bracketChampionSlot(bracket);
    if (!slot) return null;
    return UI.el('div', { className: 'champion-banner', attrs: { role: 'status' } }, [
      UI.el('span', { className: 'champion-trophy', text: '🏆', attrs: { 'aria-hidden': 'true' } }),
      UI.el('div', { className: 'champion-banner-text' }, [
        UI.el('span', { className: 'eyebrow', text: 'Чемпион турнира' }),
        UI.el('strong', { text: UI.bracketSlotName(slot) }),
        UI.el('small', { text: UI.bracketSlotMeta(slot) })
      ]),
      UI.el('span', { className: 'champion-complete', text: tournament.status === 'finished' ? 'Турнир завершён!' : 'Чемпион определён' })
    ]);
  }

  function doubleRoundsNode(rounds, kind, tournament, user, isAdmin) {
    var wrapper = UI.el('div', { className: 'double-bracket-rounds', dataset: { bracketPath: kind } });
    (rounds || []).forEach(function (matches, roundIndex) {
      var column = UI.el('section', { className: 'double-bracket-round card', dataset: { doubleRound: String(roundIndex + 1) } }, [
        UI.el('h3', { text: kind === 'F' ? (roundIndex === 0 ? 'Большой финал' : 'Реванш') : 'Раунд ' + (roundIndex + 1) })
      ]);
      var matchesNode = UI.el('div', { className: 'double-bracket-match-list' });
      (matches || []).forEach(function (match, matchIndex) {
        if (!match) return;
        var ref = kind === 'W' ? roundIndex + 1 : (kind === 'L' ? 'L' + (roundIndex + 1) : (roundIndex === 0 ? 'GF' : 'REMATCH'));
        var node = bracketMatchNode(match, roundIndex, matchIndex, user, isAdmin, tournament.id, ref);
        node.setAttribute('data-bracket-path', kind);
        node.setAttribute('data-match-ref', String(ref));
        matchesNode.appendChild(node);
      });
      if (!(matches || []).length) matchesNode.appendChild(UI.el('p', { className: 'moderation-empty', text: 'Пока нет матчей' }));
      column.appendChild(matchesNode);
      wrapper.appendChild(column);
    });
    return wrapper;
  }

  function doublePodium(bracket) {
    var places = bracket.places || {};
    var labels = { first: '1 место', second: '2 место', third: '3 место' };
    var podium = UI.el('div', { className: 'podium', attrs: { 'aria-label': 'Призовые места' } });
    ['first', 'second', 'third'].forEach(function (key, index) {
      var slot = places[key] || bracket[key + 'Place'];
      podium.appendChild(UI.el('article', {
        className: 'podium-place podium-place-' + (index + 1) + ' card', dataset: { place: String(index + 1) }
      }, [
        UI.el('span', { className: 'podium-rank', text: String(index + 1) }),
        UI.el('div', {}, [
          UI.el('span', { className: 'eyebrow', text: labels[key] }),
          UI.el('strong', { text: UI.bracketSlotName(slot) || 'Ожидается' }),
          UI.el('small', { text: UI.bracketSlotMeta(slot) || 'Место определится после финала' })
        ])
      ]));
    });
    return podium;
  }

  function createDoubleBracketSection(tournament, bracket, approvedCount, user) {
    var isAdmin = !!(user && user.role === 'admin');
    var section = UI.el('section', { className: 'bracket-section double-bracket-section card reveal', dataset: { bracketSection: 'double' } });
    var headerActions = UI.el('div', { className: 'bracket-header-actions' });
    if (isAdmin) {
      headerActions.appendChild(UI.button('Пересформировать сетку', 'btn btn-primary btn-small', function () {
        App.generateBracket(tournament.id).catch(function (error) {
          UI.toast(UI.errorMessage(error, 'Не удалось сформировать сетку'), 'error');
        });
      }, { 'data-action': 'generate-bracket' }));
    }
    section.appendChild(UI.el('div', { className: 'bracket-header' }, [
      UI.el('div', {}, [
        UI.el('span', { className: 'eyebrow', text: 'Двойное исключение · 3v3' }),
        UI.el('h2', { text: 'Турнирная сетка' }),
        UI.el('p', { text: 'Проигравшие продолжают в лузерах. Большой финал и реванш определяют 1–2 места.' })
      ]),
      headerActions
    ]));
    var champion = bracketChampionBanner(bracket, tournament);
    if (champion) section.appendChild(champion);
    var panel = UI.el('div', { className: 'double-bracket-panel', attrs: { role: 'tabpanel', id: 'double-bracket-panel' } });
    var tabs = UI.tabBar([
      { id: 'winners', label: 'Виннеры' }, { id: 'losers', label: 'Лузеры' },
      { id: 'final', label: 'Финал' }, { id: 'places', label: 'Места' }
    ], doubleBracketTab, function (tab) {
      doubleBracketTab = tab;
      draw();
    }, { idPrefix: 'double-bracket-tab', panelId: 'double-bracket-panel', label: 'Части двойной сетки' });
    function draw() {
      UI.clear(panel);
      panel.setAttribute('aria-labelledby', 'double-bracket-tab-' + doubleBracketTab);
      if (doubleBracketTab === 'losers') {
        panel.appendChild(doubleRoundsNode(bracket.losersRounds || [], 'L', tournament, user, isAdmin));
      } else if (doubleBracketTab === 'final') {
        var finalRounds = [[bracket.grandFinal]];
        if (bracket.rematch && bracket.rematch.required) finalRounds.push([bracket.rematch]);
        panel.appendChild(doubleRoundsNode(finalRounds, 'F', tournament, user, isAdmin));
        if (!bracket.rematch || !bracket.rematch.required) {
          panel.appendChild(UI.el('p', { className: 'form-hint', text: 'Реванш будет доступен, если победитель лузеров выиграет первый большой финал.' }));
        }
      } else if (doubleBracketTab === 'places') panel.appendChild(doublePodium(bracket));
      else panel.appendChild(doubleRoundsNode(bracket.rounds || [], 'W', tournament, user, isAdmin));
      UI.initAnimations(panel);
    }
    section.append(tabs, panel);
    draw();
    return { element: section, matchNodes: {}, positions: [], width: 0, height: 0, hasBracket: false };
  }

  function createBracketSection(tournament, bracket, approvedCount, user) {
    var isAdmin = !!(user && user.role === 'admin');
    var section = UI.el('section', { className: 'bracket-section card reveal', dataset: { bracketSection: 'true' } });
    var generateButton = null;
    if (isAdmin) {
      var enough = approvedCount >= 2;
      generateButton = UI.button('Сформировать сетку', 'btn btn-primary btn-small', function () {
        App.generateBracket(tournament.id).catch(function (error) {
          UI.toast(UI.errorMessage(error, 'Не удалось сформировать сетку'), 'error');
        });
      }, { 'data-action': 'generate-bracket' });
      if (!enough) {
        generateButton.textContent = 'Нужно минимум 2 одобренных участника';
        generateButton.setAttribute('disabled', 'disabled');
        generateButton.disabled = true;
      }
    }
    var headerActions = UI.el('div', { className: 'bracket-header-actions' });
    if (bracket && tournament.status === 'live') headerActions.appendChild(UI.statusBadge('live'));
    if (generateButton) headerActions.appendChild(generateButton);
    var emptyHeaderText = isAdmin ? 'Сформируйте сетку после одобрения участников.' : 'Сетка появится после формирования администратором.';
    var header = UI.el('div', { className: 'bracket-header' }, [
      UI.el('div', {}, [
        UI.el('span', { className: 'eyebrow', text: 'Исключение после поражения' }),
        UI.el('h2', { text: 'Турнирная сетка' }),
        UI.el('p', { text: bracket ? 'Победитель проходит дальше. BYE получает автоматический проход.' : emptyHeaderText })
      ]),
      headerActions
    ]);
    section.appendChild(header);

    if (!bracket) {
      section.appendChild(UI.emptyState('grid', 'Сетка ещё не сформирована', 'Нужно минимум 2 одобренных участника. Администратор может сформировать сетку здесь.'));
      return { element: section, matchNodes: {}, positions: [], width: 0, height: 0, hasBracket: false };
    }

    var champion = bracketChampionBanner(bracket, tournament);
    if (champion) section.appendChild(champion);

    var rounds = Array.isArray(bracket.rounds) ? bracket.rounds : [];
    var firstMatches = rounds[0] || [];
    var layerHeight = firstMatches.length * BRACKET_MATCH_HEIGHT + Math.max(0, firstMatches.length - 1) * BRACKET_BASE_GAP;
    var width = BRACKET_PADDING * 2 + rounds.length * BRACKET_ROUND_WIDTH + Math.max(0, rounds.length - 1) * BRACKET_ROUND_GAP;
    var height = BRACKET_PADDING * 2 + BRACKET_ROUND_HEADER + layerHeight;
    // Each next round doubles the vertical step and centres parents between children.
    // Retain every round's positions for SVG fallback geometry.
    var allPositions = [firstMatches.map(function (_, index) { return index * (BRACKET_MATCH_HEIGHT + BRACKET_BASE_GAP); })];
    for (var positionRound = 1; positionRound < rounds.length; positionRound += 1) {
      var previousPositions = allPositions[positionRound - 1];
      allPositions[positionRound] = (rounds[positionRound] || []).map(function (_, index) {
        var first = previousPositions[index * 2];
        var second = previousPositions[index * 2 + 1];
        if (first === undefined || second === undefined) return Math.max(0, (layerHeight - BRACKET_MATCH_HEIGHT) / 2);
        return (first + second) / 2;
      });
    }

    var matchNodes = {};
    var roundsNode = UI.el('div', { className: 'bracket-rounds' });
    rounds.forEach(function (matches, roundIndex) {
      var column = UI.el('section', {
        className: 'bracket-round',
        dataset: { bracketRound: String(roundIndex + 1) },
        style: { width: BRACKET_ROUND_WIDTH + 'px', flexBasis: BRACKET_ROUND_WIDTH + 'px' }
      }, [
        UI.el('h3', { className: 'bracket-round-title', text: bracketRoundName(roundIndex, rounds.length) }),
        UI.el('div', { className: 'bracket-round-matches', style: { height: layerHeight + 'px' } })
      ]);
      var matchesNode = column.querySelector('.bracket-round-matches');
      (matches || []).forEach(function (match, matchIndex) {
        var matchNode = bracketMatchNode(match, roundIndex, matchIndex, user, isAdmin, tournament.id);
        matchNode.style.top = allPositions[roundIndex][matchIndex] + 'px';
        matchNode.setAttribute('data-layout-top', String(allPositions[roundIndex][matchIndex]));
        matchesNode.appendChild(matchNode);
        matchNodes[roundIndex + ':' + matchIndex] = matchNode;
      });
      roundsNode.appendChild(column);
    });
    roundsNode.style.left = BRACKET_PADDING + 'px';
    roundsNode.style.top = BRACKET_PADDING + 'px';
    roundsNode.style.gap = BRACKET_ROUND_GAP + 'px';

    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'bracket-connectors');
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('aria-hidden', 'true');

    var content = UI.el('div', { className: 'bracket-content' }, [svg, roundsNode]);
    content.style.width = width + 'px';
    content.style.height = height + 'px';
    var scaler = UI.el('div', { className: 'bracket-scaler' }, [content]);
    var zoomValue = UI.el('output', { className: 'bracket-zoom-value', text: '100%', attrs: { 'aria-live': 'polite' } });
    var toolbar = UI.el('div', { className: 'bracket-toolbar' }, [
      UI.el('span', { className: 'bracket-toolbar-hint', text: 'Прокрутите сетку или измените масштаб' }),
      UI.el('div', { className: 'bracket-zoom', attrs: { role: 'group', 'aria-label': 'Масштаб сетки' } }, [
        UI.button('−', 'bracket-zoom-button', null, { 'data-bracket-zoom': 'out', 'aria-label': 'Уменьшить масштаб' }),
        zoomValue,
        UI.button('+', 'bracket-zoom-button', null, { 'data-bracket-zoom': 'in', 'aria-label': 'Увеличить масштаб' }),
        UI.button('По размеру', 'bracket-fit-button', null, { 'data-bracket-zoom': 'fit' })
      ])
    ]);
    var scroll = UI.el('div', { className: 'bracket-scroll', attrs: { tabindex: '0', 'aria-label': 'Турнирная сетка. Доступна горизонтальная прокрутка' } }, [scaler]);
    section.append(toolbar, scroll);
    return { element: section, matchNodes: matchNodes, positions: allPositions, width: width, height: height, hasBracket: true };
  }

  function setupBracketView(view) {
    var section = view.element;
    var scroll = section.querySelector('.bracket-scroll');
    var scaler = section.querySelector('.bracket-scaler');
    var content = section.querySelector('.bracket-content');
    var svg = section.querySelector('.bracket-connectors');
    var zoomValue = section.querySelector('.bracket-zoom-value');
    if (!scroll || !scaler || !content || !svg) return;
    var scale = 1;
    var fitMode = false;
    var disposed = false;
    var frame = null;
    var observer = null;

    function fallbackPoint(roundIndex, matchIndex, side) {
      var x = BRACKET_PADDING + roundIndex * (BRACKET_ROUND_WIDTH + BRACKET_ROUND_GAP);
      if (side === 'right') x += BRACKET_ROUND_WIDTH;
      var y = BRACKET_PADDING + BRACKET_ROUND_HEADER + view.positions[roundIndex][matchIndex] + BRACKET_MATCH_HEIGHT / 2;
      return { x: x, y: y };
    }

    function domPoint(node, roundIndex, matchIndex, side) {
      if (!node || typeof node.getBoundingClientRect !== 'function' || typeof content.getBoundingClientRect !== 'function') {
        return fallbackPoint(roundIndex, matchIndex, side);
      }
      var rect = node.getBoundingClientRect();
      var contentRect = content.getBoundingClientRect();
      if (!rect || !contentRect || !contentRect.width || (!rect.width && !rect.height)) return fallbackPoint(roundIndex, matchIndex, side);
      return {
        x: (rect.left - contentRect.left + (side === 'right' ? rect.width : 0)) / scale,
        y: (rect.top - contentRect.top + rect.height / 2) / scale
      };
    }

    function drawConnectors() {
      if (disposed) return;
      UI.clear(svg);
      var rounds = view.element.querySelectorAll('.bracket-round');
      for (var roundIndex = 0; roundIndex < rounds.length - 1; roundIndex += 1) {
        var matches = view.element.querySelectorAll('.bracket-round[data-bracket-round="' + (roundIndex + 1) + '"] .bracket-match');
        for (var matchIndex = 0; matchIndex < matches.length; matchIndex += 1) {
          var targetIndex = Math.floor(matchIndex / 2);
          var sourceNode = view.matchNodes[roundIndex + ':' + matchIndex];
          var targetNode = view.matchNodes[(roundIndex + 1) + ':' + targetIndex];
          if (!sourceNode || !targetNode) continue;
          var start = domPoint(sourceNode, roundIndex, matchIndex, 'right');
          var end = domPoint(targetNode, roundIndex + 1, targetIndex, 'left');
          var middle = start.x + (end.x - start.x) / 2;
          var path = document.createElementNS(SVG_NS, 'path');
          path.setAttribute('class', 'bracket-connector');
          path.setAttribute('d', 'M ' + start.x + ' ' + start.y + ' H ' + middle + ' V ' + end.y + ' H ' + end.x);
          path.setAttribute('fill', 'none');
          path.setAttribute('vector-effect', 'non-scaling-stroke');
          svg.appendChild(path);
        }
      }
    }

    function scheduleDraw() {
      if (disposed) return;
      if (frame !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(frame);
      if (typeof global.requestAnimationFrame === 'function') frame = global.requestAnimationFrame(drawConnectors);
      else drawConnectors();
    }

    function applyScale(next, fit) {
      if (disposed) return;
      scale = Math.max(0.5, Math.min(1.25, Number(next) || 1));
      fitMode = !!fit;
      content.style.transform = 'scale(' + scale + ')';
      scaler.style.width = (view.width * scale) + 'px';
      scaler.style.height = (view.height * scale) + 'px';
      if (zoomValue) zoomValue.textContent = Math.round(scale * 100) + '%';
      scheduleDraw();
    }

    function fitToWidth() {
      var available = scroll.clientWidth || (global.innerWidth ? global.innerWidth - 48 : view.width);
      var next = available > 0 ? available / view.width : 1;
      applyScale(next, true);
    }

    function onResize() {
      if (fitMode) fitToWidth();
      else scheduleDraw();
    }

    section.querySelectorAll('[data-bracket-zoom]').forEach(function (button) {
      button.addEventListener('click', function () {
        var action = button.getAttribute('data-bracket-zoom');
        if (action === 'fit') fitToWidth();
        else applyScale(scale + (action === 'in' ? 0.1 : -0.1), false);
      });
    });
    global.addEventListener('resize', onResize);
    if (typeof global.ResizeObserver === 'function') {
      observer = new global.ResizeObserver(onResize);
      observer.observe(scroll);
    }
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(scheduleDraw).catch(function () {
        if (!disposed) scheduleDraw();
      });
    }
    bracketViewCleanup = function () {
      if (disposed) return;
      disposed = true;
      if (frame !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(frame);
      global.removeEventListener('resize', onResize);
      if (observer) observer.disconnect();
      bracketViewCleanup = null;
    };
    applyScale(1, false);
  }

  App.pages.tournament = {
    async render(context) {
      var params = context && context.params ? context.params : (context || {});
      if (typeof App.stopBracketView === 'function') App.stopBracketView();
      var main = document.getElementById('app');
      var tournament = await Data.tournaments.get(params.id);
      if (!tournament) {
        UI.clear(main);
        main.appendChild(UI.el('section', { className: 'page-shell page-width' }, [
          UI.emptyState('grid', 'Турнир не найден', 'Возможно, ссылка устарела или данные были сброшены.', UI.link('К турнирам', '#/tournaments', 'btn btn-primary'))
        ]));
        UI.initAnimations(main);
        return;
      }
      var user = context && context.user ? context.user : (App.state ? App.state.user : null);
      var results = await Promise.all([
        Data.games.get(tournament.gameId),
        Data.applications.list({ tournamentId: tournament.id }),
        Data.accounts.list(),
        Data.brackets.get(tournament.id),
        Data.teams.list({ tournamentId: tournament.id }),
        user ? Data.invitations.list({ playerLogin: user.login }) : Promise.resolve([])
      ]);
      var game = results[0] || { name: 'Игра', emoji: '🎮', color: '#7C3AED' };
      var applications = results[1], accounts = results[2], bracket = results[3];
      var teams = results[4], invitations = results[5];
      var membership = App.teamUtils && user ? App.teamUtils.findMembership(teams, invitations, user, tournament.id) : null;
      var accountMap = {};
      accounts.forEach(function (account) { accountMap[account.login] = account; });
      var approved = applications.filter(function (application) { return application.status === 'approved'; });
      var pending = applications.filter(function (application) { return application.status === 'pending'; });
      var color = UI.safeColor(game.color, '#7C3AED');
      var back = UI.el('a', { className: 'back-link', attrs: { href: '#/tournaments' } }, [UI.icon('arrow'), 'Все турниры']);
      var cover = UI.el('div', { className: 'detail-cover', style: { '--game-color': color } }, [
        UI.el('span', { className: 'detail-emoji', text: game.emoji, attrs: { 'aria-hidden': 'true' } }),
        UI.el('div', { className: 'detail-grain', attrs: { 'aria-hidden': 'true' } }),
        UI.el('span', { className: 'cover-orbit', attrs: { 'aria-hidden': 'true' } })
      ]);
      var heading = UI.el('div', { className: 'detail-heading' }, [
        UI.el('div', { className: 'card-topline' }, [UI.statusBadge(tournament.status), UI.el('span', { className: 'format-label', text: tournament.format })]),
        UI.el('h1', { className: 'gradient-title', text: tournament.title }),
        UI.el('p', { className: 'detail-game', text: game.emoji + ' ' + game.name })
      ]);
      var hero = UI.el('article', { className: 'tournament-detail-hero card reveal', style: { '--game-color': color } }, [cover, heading]);
      var author = accountMap[tournament.createdBy];
      var meta = UI.el('div', { className: 'detail-facts card reveal' }, [
        metaItem('gamepad', 'Игра', game.name),
        metaItem('users', 'Формат', tournament.format),
        metaItem('calendar', 'Дата и время', UI.formatDateTime(tournament.startDate)),
        metaItem('trophy', 'Слоты', approved.length + ' / ' + tournament.maxSlots + ' мест', UI.progressBar(approved.length, tournament.maxSlots, 'detail-progress')),
        metaItem('shield', 'Приз', tournament.prize || 'Грамота'),
        metaItem('user', 'Автор', author ? author.firstName + ' ' + author.lastName : tournament.createdBy)
      ]);
      var description = UI.el('article', { className: 'detail-card card reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'О турнире' }),
        UI.el('h2', { text: 'Описание' }),
        UI.el('p', { className: 'detail-description', text: tournament.description || '' })
      ]);
      var participantsList = UI.el('ul', { className: 'participants-list' });
      if (approved.length) approved.forEach(function (application) { participantsList.appendChild(participantItem(application, accountMap[application.accountLogin], tournament.format)); });
      else participantsList.appendChild(UI.el('li', { className: 'participants-empty', text: 'Пока никто не одобрен' }));
      var participants = UI.el('article', { className: 'detail-card card reveal' }, [
        UI.el('div', { className: 'section-heading compact' }, [
          UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Состав арены' }), UI.el('h2', { text: 'Одобренные участники' })]),
          UI.el('span', { className: 'slot-count', text: approved.length + ' / ' + tournament.maxSlots })
        ]),
        UI.progressBar(approved.length, tournament.maxSlots, 'detail-progress'),
        participantsList
      ]);
      var mainColumn = UI.el('div', { className: 'detail-main' }, [description, participants]);

      var actionContent = [];
      if (membership) {
        var teamApplication = applications.find(function (application) { return application.teamId === membership.team.id; }) || null;
        actionContent.push(UI.el('div', { className: 'team-action-status' }, [
          App.teamUtils.statusBadge(teamApplication ? teamApplication.status : membership.team.status),
          UI.el('p', { text: membership.role === 'captain' ? 'Вы капитан этой команды' : 'Вы в составе этой команды' })
        ]));
        actionContent.push(UI.link('Открыть команду', '#/team/' + encodeURIComponent(membership.team.id), 'btn btn-primary btn-small'));
        if (membership.role === 'captain' && teamApplication && teamApplication.status === 'pending') {
          actionContent.push(UI.button('Отозвать заявку', 'btn btn-ghost btn-small', function () {
            App.withdrawApplication(teamApplication).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось отозвать заявку'), 'error'); });
          }));
        }
      } else {
        actionContent.push(UI.tournamentAction(tournament, user, applications, approved.length, {
          onLogin: function () { App.requestApplication(tournament.id); },
          onApply: function () { App.openApplication(tournament.id).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось открыть заявку'), 'error'); }); },
          onWithdraw: function (application) { App.withdrawApplication(application).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось отозвать заявку'), 'error'); }); }
        }));
      }
      var actionCard = UI.el('article', { className: 'detail-card apply-card card reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Участие' }),
        UI.el('h2', { text: 'Забронируй место' })
      ].concat(actionContent));
      var sidebar = UI.el('aside', { className: 'detail-sidebar' }, [actionCard]);
      sidebar.appendChild(UI.el('article', { className: 'detail-card card reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Правила арены' }),
        UI.el('h3', { text: 'Исключение после поражения' }),
        UI.el('p', { text: bracket && bracket.doubleElimination ? 'Два поражения — и ты вне сетки. Победители и лузеры играют отдельные ветки.' : 'Один проигрыш — и ты вне сетки. Удачи!' })
      ]));
      if (user && user.role === 'admin') {
        var statusSelect = UI.inlineSelect([
          { value: 'soon', label: 'Скоро' }, { value: 'registration', label: 'Регистрация' },
          { value: 'live', label: 'Идёт' }, { value: 'finished', label: 'Завершён' }
        ], tournament.status, function (value) {
          App.changeTournamentStatus(tournament.id, value).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось изменить статус'), 'error'); });
        }, 'admin-status-select', { 'aria-label': 'Статус турнира' });
        var pendingList = UI.el('div', { className: 'moderation-list' });
        if (pending.length) pending.forEach(function (application) { pendingList.appendChild(moderationItem(application, accountMap[application.accountLogin])); });
        else pendingList.appendChild(UI.el('p', { className: 'moderation-empty', text: 'Нет заявок на модерацию' }));
        var adminPanel = UI.el('article', { className: 'admin-panel card reveal' }, [
          UI.el('div', { className: 'admin-panel-heading' }, [
            UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Администрирование' }), UI.el('h2', { text: 'Управление турниром' })]),
            UI.el('span', { className: 'pending-badge', text: 'Ожидающих: ' + pending.length })
          ]),
          UI.el('div', { className: 'admin-panel-controls' }, [
            UI.el('label', {}, [UI.el('span', { text: 'Статус' }), statusSelect]),
            UI.button('Редактировать', 'btn btn-ghost btn-small', function () { App.openTournamentForm(tournament).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось открыть форму'), 'error'); }); }),
            UI.button('Удалить', 'btn btn-danger btn-small', function () {
              App.deleteTournament(tournament).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось удалить турнир'), 'error'); });
            })
          ]),
          UI.el('h3', { text: 'Заявки на модерацию' }),
          pendingList
        ]);
        mainColumn.appendChild(adminPanel);
      }

      var layout = UI.el('div', { className: 'detail-layout' }, [mainColumn, sidebar]);
      var bracketView = bracket && bracket.doubleElimination
        ? createDoubleBracketSection(tournament, bracket, approved.length, user)
        : createBracketSection(tournament, bracket, approved.length, user);
      var page = UI.el('section', { className: 'page-shell tournament-detail page-width' }, [
        back, hero, meta, layout, bracketView.element,
        UI.el('p', { className: 'application-total', text: 'Всего заявок на турнир: ' + applications.length })
      ]);
      UI.clear(main);
      main.appendChild(page);
      if (bracketView.hasBracket) setupBracketView(bracketView);
      UI.initAnimations(main);
      if (bracket && tournament.status === 'finished' && UI.bracketChampionSlot(bracket) && typeof App.showChampionConfetti === 'function') {
        App.showChampionConfetti();
      }
    }
  };
})(window);
