/* Singularity Arena — DOM-based reusable UI components. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  var revealObserver = null;
  var countObserver = null;
  var activeModal = null;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, options, children) {
    options = options || {};
    var node = document.createElement(tag);
    if (options.id) node.id = options.id;
    if (options.className || options.class) node.className = options.className || options.class;
    if (options.text !== undefined && options.text !== null) node.textContent = String(options.text);
    if (options.attrs) {
      Object.keys(options.attrs).forEach(function (key) {
        var value = options.attrs[key];
        if (value !== undefined && value !== null) node.setAttribute(key, String(value));
      });
    }
    if (options.dataset) {
      Object.keys(options.dataset).forEach(function (key) {
        if (options.dataset[key] !== undefined && options.dataset[key] !== null) {
          node.setAttribute('data-' + key.replace(/[A-Z]/g, function (letter) { return '-' + letter.toLowerCase(); }), String(options.dataset[key]));
        }
      });
    }
    if (options.style) {
      if (typeof options.style === 'string') node.style.cssText = options.style;
      else Object.keys(options.style).forEach(function (key) { node.style.setProperty(key, options.style[key]); });
    }
    if (options.props) Object.keys(options.props).forEach(function (key) { node[key] = options.props[key]; });
    if (options.on) {
      Object.keys(options.on).forEach(function (eventName) {
        if (typeof options.on[eventName] === 'function') node.addEventListener(eventName, options.on[eventName]);
      });
    }
    var childList = children === undefined ? (options.children || []) : children;
    if (!Array.isArray(childList)) childList = [childList];
    childList.forEach(function (child) {
      if (child === undefined || child === null) return;
      node.appendChild(child && child.nodeType ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function clear(node) {
    if (!node) return node;
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function button(label, className, onClick, attrs) {
    var options = {
      className: className || 'btn',
      text: label,
      attrs: Object.assign({ type: 'button' }, attrs || {})
    };
    if (onClick) options.on = { click: onClick };
    return el('button', options);
  }

  function link(label, href, className, attrs) {
    return el('a', {
      className: className || '',
      text: label,
      attrs: Object.assign({ href: href }, attrs || {})
    });
  }

  function safeColor(value, fallback) {
    var color = String(value || '');
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : (fallback || '#7C3AED');
  }

  function errorMessage(error, fallback) {
    var code = error && error.code;
    var codeMessages = {
      DUPLICATE_APPLICATION: 'У вас уже есть активная заявка на этот турнир',
      SLOT_LIMIT: 'Все слоты заняты',
      INVALID_CREDENTIALS: 'Неверный логин или пароль',
      INVALID_OLD_PASSWORD: 'Неверный старый пароль',
      PASSWORD_TOO_SHORT: 'Новый пароль должен содержать не менее 6 символов',
      PASSWORD_MISMATCH: 'Пароли не совпадают',
      NOT_AUTHENTICATED: 'Войдите, чтобы продолжить',
      NETWORK_ERROR: 'Нет связи с сервером',
      ADMIN_REQUIRED: 'Доступ только для администраторов',
      LAST_ADMIN: 'Должен остаться хотя бы один админ',
      ACCOUNT_SELF_DELETE: 'Нельзя удалить собственный аккаунт',
      ACCOUNT_SELF_DEMOTION: 'Нельзя понизить самого себя',
      ACCOUNT_HAS_TOURNAMENTS: 'Нельзя удалить аккаунт: он указан автором турниров',
      PASSWORD_REQUIRED: 'Пароль обязателен'
    };
    if (code && codeMessages[code]) return codeMessages[code];
    var message = error && error.message ? String(error.message) : '';
    var knownMessages = {
      'Tournament not found': 'Турнир не найден',
      'Application not found': 'Заявка не найдена',
      'Team not found': 'Команда не найдена',
      'Invitation not found': 'Приглашение не найдено',
      'Account not found': 'Аккаунт не найден',
      'Tournament and account are required': 'Турнир и аккаунт обязательны',
      'Active application already exists': 'У вас уже есть активная заявка на этот турнир'
    };
    if (knownMessages[message]) return knownMessages[message];
    if (message && /[\u0400-\u04ff]/.test(message)) return message;
    return fallback || 'Не удалось выполнить действие';
  }

  function initials(person) {
    var firstName = '';
    var lastName = '';
    if (person && typeof person === 'object') {
      firstName = person.firstName || '';
      lastName = person.lastName || '';
      if (!firstName && !lastName && (person.name || person.FIO)) {
        var parts = String(person.name || person.FIO).trim().split(/\s+/);
        firstName = parts.shift() || '';
        lastName = parts.join(' ');
      }
    } else {
      var nameParts = String(person || '').trim().split(/\s+/);
      firstName = nameParts.shift() || '';
      lastName = nameParts.join(' ');
    }
    return (firstName.charAt(0) + lastName.charAt(0)).toUpperCase() || 'SA';
  }

  function avatarStyle(login) {
    var value = String(login || '');
    var hash = 0;
    for (var index = 0; index < value.length; index += 1) hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
    var palettes = [
      ['#7C3AED', '#22D3EE'], ['#E879F9', '#7C3AED'], ['#22D3EE', '#7C3AED'],
      ['#A3E635', '#22D3EE'], ['#FBBF24', '#E879F9'], ['#A855F7', '#E879F9']
    ];
    var palette = palettes[Math.abs(hash) % palettes.length];
    return 'linear-gradient(135deg,' + palette[0] + ',' + palette[1] + ')';
  }

  function avatar(person, extraClass) {
    var login = person && person.login ? person.login : (person && (person.name || person.FIO) ? (person.name || person.FIO) : '');
    var node = el('span', {
      className: 'avatar ' + (extraClass || ''),
      text: initials(person),
      attrs: { 'aria-hidden': 'true' },
      style: { background: avatarStyle(login) }
    });
    return node;
  }

  function bracketSlotName(slot) {
    if (!slot) return '';
    if (slot.teamName) return String(slot.teamName);
    if (slot.name) return String(slot.name);
    if (slot.FIO) return String(slot.FIO);
    if (slot.firstName || slot.lastName) return (String(slot.firstName || '') + ' ' + String(slot.lastName || '')).trim();
    return slot.login ? String(slot.login) : '';
  }

  function bracketSlotMeta(slot) {
    if (!slot) return '';
    if (slot.teamName) return slot.roster ? String(slot.roster) : '';
    if (slot.grade !== undefined && slot.grade !== null && slot.grade !== '' && slot.grade !== '—') return String(slot.grade) + ' класс';
    return slot.login ? '@' + slot.login : '';
  }

  function bracketChampionSlot(bracket) {
    if (!bracket || !bracket.champion) return null;
    if (typeof bracket.champion === 'object') return bracket.champion.slot || bracket.champion;
    if (bracket.champion !== 'a' && bracket.champion !== 'b') return { name: String(bracket.champion) };
    var rounds = Array.isArray(bracket.rounds) ? bracket.rounds : [];
    var finalRound = rounds[rounds.length - 1];
    var finalMatch = finalRound && finalRound[0];
    return finalMatch ? (finalMatch[bracket.champion] || null) : null;
  }

  function bracketChampionName(bracket) {
    return bracketSlotName(bracketChampionSlot(bracket));
  }

  function bracketSlotMatchesLogin(slot, login) {
    if (!slot || !login) return false;
    var normalized = String(login).trim().toLowerCase();
    var candidate = slot.teamName ? slot.captainLogin : slot.login;
    return String(candidate || '').trim().toLowerCase() === normalized;
  }

  function rosterValues(roster) {
    var source = Array.isArray(roster) ? roster : String(roster || '').split(',');
    var result = [];
    source.forEach(function (item) {
      var value = String(item === undefined || item === null ? '' : item).trim();
      if (value && !result.some(function (old) { return old.toLowerCase() === value.toLowerCase(); })) result.push(value);
    });
    return result;
  }

  function rosterChips(roster) {
    var list = el('div', { className: 'roster-chips' });
    rosterValues(roster).forEach(function (name) {
      list.appendChild(el('span', { className: 'roster-chip', text: name }));
    });
    return list;
  }

  var STATUS = {
    soon: { label: 'Скоро', className: 'status-soon' },
    registration: { label: 'Регистрация открыта', className: 'status-registration' },
    live: { label: 'Идёт', className: 'status-live' },
    finished: { label: 'Завершён', className: 'status-finished' },
    pending: { label: 'На рассмотрении', className: 'status-pending' },
    approved: { label: 'Одобрена', className: 'status-approved' },
    rejected: { label: 'Отклонена', className: 'status-rejected' }
  };

  function statusBadge(status) {
    var item = STATUS[status] || { label: status || 'Неизвестно', className: 'status-finished' };
    return el('span', { className: 'status-badge ' + item.className, text: item.label });
  }

  var MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  function dateParts(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return {
      date: date,
      day: String(date.getDate()),
      month: MONTHS[date.getMonth()],
      time: String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
    };
  }

  function formatDate(value) {
    var parts = dateParts(value);
    return parts ? parts.day + ' ' + parts.month : 'Дата уточняется';
  }

  function formatDateTime(value) {
    var parts = dateParts(value);
    return parts ? parts.day + ' ' + parts.month + ' ' + parts.date.getFullYear() + ', ' + parts.time : 'Дата уточняется';
  }

  function formatDateTimeShort(value) {
    var parts = dateParts(value);
    return parts ? parts.day + ' ' + parts.month + ', ' + parts.time : 'Дата уточняется';
  }

  function getTournamentAction(tournament, user, applications, approvedCount) {
    var mine = null;
    if (user) {
      var ownApplications = (applications || []).filter(function (application) {
        return application.tournamentId === tournament.id && application.accountLogin === user.login;
      });
      mine = ownApplications.find(function (application) { return application.status === 'pending'; }) ||
        ownApplications.find(function (application) { return application.status === 'approved'; }) ||
        ownApplications[ownApplications.length - 1] || null;
    }
    if (!user) return { type: 'login', label: 'Войти' };
    if (tournament.status === 'soon') return { type: 'disabled', label: 'Скоро откроется' };
    if (tournament.status === 'live') return { type: 'disabled', label: 'Турнир идёт' };
    if (tournament.status === 'finished') return { type: 'disabled', label: 'Завершён' };
    if (mine && mine.status === 'approved') return { type: 'approved', label: 'Вы участник', application: mine };
    if (mine && mine.status === 'pending') return { type: 'pending', label: 'На рассмотрении', application: mine };
    if (mine && mine.status === 'rejected') return { type: 'apply', label: 'Подать снова', application: mine, rejected: true };
    if (Number(approvedCount) >= Number(tournament.maxSlots)) return { type: 'disabled', label: 'Мест нет' };
    return { type: 'apply', label: 'Подать заявку', application: mine || null };
  }

  function tournamentAction(tournament, user, applications, approvedCount, handlers) {
    handlers = handlers || {};
    var action = getTournamentAction(tournament, user, applications, approvedCount);
    var wrapper = el('div', { className: 'tournament-action' });
    function run(handler, application) {
      return function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (typeof handler === 'function') handler(tournament, application || action.application || null);
      };
    }
    if (action.type === 'login') {
      wrapper.appendChild(button(action.label, 'btn btn-ghost btn-small', run(handlers.onLogin), { 'data-action': 'tournament-login' }));
    } else if (action.type === 'disabled') {
      wrapper.appendChild(button(action.label, 'btn btn-ghost btn-small', null, { disabled: 'disabled' }));
      wrapper.lastChild.disabled = true;
    } else if (action.type === 'approved') {
      wrapper.appendChild(el('span', { className: 'participant-badge', text: action.label }));
    } else if (action.type === 'pending') {
      wrapper.appendChild(statusBadge('pending'));
      wrapper.appendChild(button('Отозвать', 'link-button withdraw-link', run(handlers.onWithdraw, action.application), { 'data-action': 'withdraw-application' }));
    } else {
      if (action.rejected) wrapper.appendChild(statusBadge('rejected'));
      wrapper.appendChild(button(action.label, 'btn btn-primary btn-small', run(handlers.onApply), { 'data-action': 'apply-tournament' }));
    }
    return wrapper;
  }

  function progressBar(approved, maxSlots, extraClass) {
    var max = Number(maxSlots) || 0;
    var approvedNumber = Math.max(0, Number(approved) || 0);
    var percent = max ? Math.min(100, Math.round((approvedNumber / max) * 100)) : 0;
    var bar = el('div', {
      className: 'slots-progress ' + (extraClass || ''),
      attrs: {
        role: 'progressbar', 'aria-label': 'Занятые места', 'aria-valuemin': '0',
        'aria-valuemax': String(max), 'aria-valuenow': String(approvedNumber)
      }
    });
    bar.appendChild(el('span', { style: { width: percent + '%' } }));
    return bar;
  }

  function tournamentCard(tournament, game, approvedCount, options) {
    options = options || {};
    var color = safeColor(game && game.color, '#7C3AED');
    var emoji = game && game.emoji ? game.emoji : '🎮';
    var gameName = game && game.name ? game.name : 'Игра';
    var maxSlots = Number(tournament.maxSlots) || 0;
    var approved = Math.max(0, Number(approvedCount) || 0);
    var card = el('article', {
      className: 'tournament-card card reveal',
      dataset: { tournamentId: tournament.id },
      style: { '--game-color': color }
    });
    card.addEventListener('click', function (event) {
      if (event.target.closest('button, a, input, select, textarea')) return;
      if (typeof options.onOpen === 'function') options.onOpen(tournament.id);
      else if (typeof App.navigate === 'function') App.navigate('#/tournament/' + encodeURIComponent(tournament.id));
    });
    var cover = el('div', { className: 'tournament-cover' }, [
      el('span', { className: 'tournament-emoji', text: emoji, attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'cover-pattern', attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'cover-orbit', attrs: { 'aria-hidden': 'true' } })
    ]);
    var title = el('h3');
    title.appendChild(link(tournament.title, '#/tournament/' + encodeURIComponent(tournament.id), 'tournament-title-link'));
    var body = el('div', { className: 'tournament-card-body' }, [
      el('div', { className: 'card-topline' }, [statusBadge(tournament.status), el('span', { className: 'format-label', text: tournament.format })]),
      title,
      el('p', { className: 'tournament-game', text: emoji + ' ' + gameName }),
      el('div', { className: 'tournament-meta' }, [
        el('span', { text: options.shortDate ? formatDate(tournament.startDate) : formatDateTimeShort(tournament.startDate) }),
        el('span', { text: approved + ' / ' + maxSlots + ' мест' })
      ]),
      progressBar(approved, maxSlots)
    ]);
    var championName = '';
    if (options.champion) championName = typeof options.champion === 'string' ? options.champion : bracketSlotName(options.champion);
    else if (options.bracket) championName = bracketChampionName(options.bracket);
    if (championName) body.appendChild(el('p', { className: 'tournament-champion', text: '🏆 Чемпион — ' + championName }));
    if (options.showAction !== false) {
      body.appendChild(tournamentAction(tournament, options.user || null, options.applications || [], approved, options.handlers || {}));
    }
    card.append(cover, body);
    return card;
  }

  function gameCard(game) {
    var color = safeColor(game.color, '#7C3AED');
    var formats = Array.isArray(game.formats) ? game.formats : [];
    var formatList = el('div', { className: 'format-list' });
    formats.forEach(function (format) { formatList.appendChild(el('span', { text: format })); });
    return el('article', { className: 'game-card card reveal', style: { '--game-color': color } }, [
      el('div', { className: 'game-color-bar' }),
      el('div', { className: 'game-emoji', text: game.emoji, attrs: { 'aria-hidden': 'true' } }),
      el('h3', { text: game.name }),
      formatList
    ]);
  }

  function emptyState(iconName, title, text, action) {
    var iconNode;
    if (iconName && ICONS[iconName]) iconNode = icon(iconName);
    else iconNode = el('span', { text: iconName || '◇' });
    var node = el('div', { className: 'empty-state card' }, [
      el('div', { className: 'empty-state-icon', attrs: { 'aria-hidden': 'true' } }, [iconNode]),
      el('h3', { text: title }),
      el('p', { text: text || '' })
    ]);
    if (action) {
      if (Array.isArray(action)) action.forEach(function (item) { if (item) node.appendChild(item); });
      else node.appendChild(action);
    }
    return node;
  }

  var ICONS = {
    user: [['path', { d: 'M20 21a8 8 0 0 0-16 0' }], ['circle', { cx: '12', cy: '7', r: '4' }]],
    trophy: [['path', { d: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z' }], ['path', { d: 'M7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4' }]],
    gamepad: [['path', { d: 'M6 11h4M8 9v4M15 12h.01M18 10h.01' }], ['path', { d: 'M17.3 5H6.7a4 4 0 0 0-3.9 3.1L2 15.5a3 3 0 0 0 5.2 2.6L9 16h6l1.8 2.1a3 3 0 0 0 5.2-2.6l-.8-7.4A4 4 0 0 0 17.3 5Z' }]],
    arrow: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
    search: [['circle', { cx: '11', cy: '11', r: '7' }], ['path', { d: 'm20 20-4-4' }]],
    logout: [['path', { d: 'M10 17l5-5-5-5M15 12H3M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4' }]],
    reset: [['path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }], ['path', { d: 'M3 3v5h5' }]],
    plus: [['path', { d: 'M12 5v14M5 12h14' }]],
    check: [['path', { d: 'm5 12 4 4L19 6' }]],
    close: [['path', { d: 'm6 6 12 12M18 6 6 18' }]],
    eye: [['path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z' }], ['circle', { cx: '12', cy: '12', r: '3' }]],
    eyeOff: [['path', { d: 'm3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.1 3.8M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4.1-.9' }]],
    shield: [['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z' }], ['path', { d: 'm9 12 2 2 4-4' }]],
    calendar: [['rect', { x: '3', y: '5', width: '18', height: '16', rx: '2' }], ['path', { d: 'M16 3v4M8 3v4M3 11h18' }]],
    users: [['path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }], ['circle', { cx: '9', cy: '7', r: '4' }], ['path', { d: 'M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8' }]],
    grid: [['rect', { x: '3', y: '3', width: '7', height: '7', rx: '1' }], ['rect', { x: '14', y: '3', width: '7', height: '7', rx: '1' }], ['rect', { x: '3', y: '14', width: '7', height: '7', rx: '1' }], ['rect', { x: '14', y: '14', width: '7', height: '7', rx: '1' }]],
    edit: [['path', { d: 'M12 20h9' }], ['path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z' }]],
    trash: [['path', { d: 'M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6' }]],
    filter: [['path', { d: 'M3 5h18l-7 8v6l-4 2v-8Z' }]],
    key: [['circle', { cx: '8', cy: '15', r: '4' }], ['path', { d: 'm11 12 8-8M15 8l3 3M18 5l2 2' }]],
    upload: [['path', { d: 'M12 16V4M7 9l5-5 5 5M4 15v5h16v-5' }]],
    download: [['path', { d: 'M12 4v12M7 11l5 5 5-5M4 20h16' }]],
    userPlus: [['path', { d: 'M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2' }], ['circle', { cx: '8', cy: '7', r: '4' }], ['path', { d: 'M19 8v6M16 11h6' }]]
  };

  function icon(name, extraClass) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon ' + (extraClass || ''));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    (ICONS[name] || ICONS.arrow).forEach(function (definition) {
      var child = document.createElementNS(SVG_NS, definition[0]);
      Object.keys(definition[1]).forEach(function (key) { child.setAttribute(key, definition[1][key]); });
      svg.appendChild(child);
    });
    return svg;
  }

  function tabBar(tabs, active, onChange, options) {
    options = options || {};
    var bar = el('div', { className: 'tab-bar', attrs: { role: 'tablist', 'aria-label': options.label || 'Разделы администратора' } });
    var buttons = [];
    function activate(tab, focus) {
      buttons.forEach(function (item) {
        var selected = item.tab.id === tab.id;
        item.button.classList.toggle('active', selected);
        item.button.setAttribute('aria-selected', String(selected));
        item.button.setAttribute('tabindex', selected ? '0' : '-1');
      });
      if (focus) {
        var target = buttons.find(function (item) { return item.tab.id === tab.id; });
        if (target) target.button.focus();
      }
      if (onChange) onChange(tab.id);
    }
    tabs.forEach(function (tab) {
      var selected = tab.id === active;
      var button = el('button', {
        className: 'tab-button' + (selected ? ' active' : ''),
        text: tab.label,
        attrs: {
          type: 'button', role: 'tab', 'aria-selected': String(selected), 'data-tab': tab.id,
          id: (options.idPrefix || 'tab') + '-' + tab.id,
          'aria-controls': options.panelId || ('tab-panel-' + tab.id),
          tabindex: selected ? '0' : '-1'
        },
        on: { click: function () { activate(tab, false); } }
      });
      buttons.push({ tab: tab, button: button });
      bar.appendChild(button);
    });
    bar.addEventListener('keydown', function (event) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(event.key) < 0 || !buttons.length) return;
      if (typeof event.preventDefault === 'function') event.preventDefault();
      var current = buttons.findIndex(function (item) { return item.button === document.activeElement; });
      if (current < 0) current = buttons.findIndex(function (item) { return item.button.getAttribute('aria-selected') === 'true'; });
      if (current < 0) current = 0;
      var next = current;
      if (event.key === 'ArrowRight') next = (current + 1) % buttons.length;
      if (event.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = buttons.length - 1;
      activate(buttons[next].tab, true);
    });
    return bar;
  }

  function inlineSelect(options, value, onChange, extraClass, attrs) {
    var select = el('select', { className: 'inline-select ' + (extraClass || ''), attrs: attrs || {} });
    options.forEach(function (option) {
      var item = typeof option === 'object' ? option : { value: option, label: option };
      select.appendChild(el('option', { text: item.label, props: { value: item.value } }));
    });
    select.value = value;
    select.addEventListener('click', function (event) { event.stopPropagation(); });
    select.addEventListener('change', function (event) {
      event.stopPropagation();
      if (onChange) onChange(select.value, event);
    });
    return select;
  }

  function toast(message, type, duration, action) {
    var container = document.getElementById('toast-container');
    if (!container) {
      container = el('div', { id: 'toast-container', className: 'toast-container', attrs: { 'aria-live': 'polite', 'aria-atomic': 'false' } });
      document.body.appendChild(container);
    }
    var kind = type || 'info';
    if (['success', 'error', 'info', 'warning'].indexOf(kind) < 0) kind = 'info';
    var element = el('div', { className: 'toast toast-' + kind, attrs: { role: kind === 'error' ? 'alert' : 'status' } });
    element.appendChild(el('span', { className: 'toast-text', text: String(message) }));
    var dismissed = false;
    var timer = null;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      if (timer) clearTimeout(timer);
      element.classList.remove('show');
      setTimeout(function () { if (element.parentNode) element.parentNode.removeChild(element); }, 220);
    }
    if (action && action.label) {
      element.appendChild(button(action.label, 'toast-action', function (event) {
        event.preventDefault();
        dismiss();
        if (typeof action.onClick === 'function') {
          Promise.resolve().then(action.onClick).catch(function (error) {
            toast(errorMessage(error, 'Не удалось выполнить действие'), 'error');
          });
        }
      }));
    }
    element.appendChild(button('', 'toast-close', dismiss, { 'aria-label': 'Закрыть уведомление' }));
    var closeButton = element.lastChild;
    closeButton.appendChild(icon('close'));
    container.appendChild(element);
    while (container.children.length > 4) container.removeChild(container.firstElementChild);
    requestAnimationFrame(function () { element.classList.add('show'); });
    timer = setTimeout(dismiss, duration === undefined ? 4000 : duration);
    return { dismiss: dismiss };
  }

  function focusableElements(container) {
    return Array.prototype.slice.call(container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter(function (element) { return !element.hidden && !element.disabled && element.getAttribute('aria-hidden') !== 'true'; });
  }

  function openModal(options) {
    options = options || {};
    if (activeModal) activeModal.close();
    var root = document.getElementById('modal-root');
    if (!root) {
      root = el('div', { id: 'modal-root' });
      document.body.appendChild(root);
    }
    var previousFocus = document.activeElement;
    var dismissible = options.dismissible !== false;
    var escapeEnabled = options.escape !== false && dismissible;
    var showClose = options.showClose !== false && dismissible;
    var titleId = 'modal-title-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    var overlay = el('div', { className: 'modal-overlay' });
    var modalElement = el('section', {
      className: 'modal-card ' + (options.className || ''),
      attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' }
    });
    var header = el('div', { className: 'modal-header' }, [el('h2', { id: titleId, text: options.title || '' })]);
    if (showClose) {
      var closeButton = button('', 'modal-close', close, { 'aria-label': 'Закрыть' });
      closeButton.appendChild(icon('close'));
      header.appendChild(closeButton);
    }
    var content = el('div', { className: 'modal-content' });
    if (options.content && options.content.nodeType) content.appendChild(options.content);
    else if (options.content !== undefined && options.content !== null) content.textContent = String(options.content);
    modalElement.append(header, content);
    overlay.appendChild(modalElement);
    root.appendChild(overlay);
    var closed = false;

    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeydown);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (activeModal && activeModal.overlay === overlay) activeModal = null;
      if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) previousFocus.focus();
      if (typeof options.onClose === 'function') options.onClose();
    }

    function onKeydown(event) {
      if (event.key === 'Escape' && escapeEnabled) {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      var focusable = focusableElements(modalElement);
      if (!focusable.length) {
        event.preventDefault();
        modalElement.focus();
        return;
      }
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === modalElement)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    if (dismissible) {
      var closeOnScrim = function (event) { if (event.target === overlay) close(); };
      overlay.addEventListener('mousedown', closeOnScrim);
      overlay.addEventListener('click', closeOnScrim);
    }
    document.addEventListener('keydown', onKeydown);
    activeModal = { overlay: overlay, close: close };
    var autofocus = modalElement.querySelector('[autofocus]');
    var focusable = focusableElements(modalElement);
    var target = autofocus || focusable[0] || modalElement;
    setTimeout(function () { if (target.isConnected) target.focus(); }, 0);
    return { element: modalElement, overlay: overlay, close: close };
  }

  function closeModal() {
    if (!activeModal) return false;
    activeModal.close();
    return true;
  }

  function confirmDialog(options) {
    options = options || {};
    return new Promise(function (resolve) {
      var settled = false;
      var content = el('div', { className: 'confirm-content' }, [
        el('p', { className: 'confirm-message', text: options.message || '' }),
        el('div', { className: 'modal-actions' }, [
          button('Отмена', 'btn btn-ghost', function () { modal.close(); }, { 'data-confirm-cancel': 'true' }),
          button(options.confirmText || 'Подтвердить', 'btn ' + (options.danger ? 'btn-danger' : 'btn-primary'), function () {
            settled = true;
            modal.close();
            resolve(true);
          }, { 'data-confirm-accept': 'true' })
        ])
      ]);
      var modal = openModal({
        title: options.title || 'Подтверждение',
        content: content,
        className: 'confirm-modal',
        dismissible: !options.danger,
        escape: !options.danger,
        showClose: !options.danger,
        onClose: function () {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }
      });
    });
  }

  function prefersReducedMotion() {
    return global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function countUp(element, target, duration) {
    var end = Math.max(0, Number(target) || 0);
    if (prefersReducedMotion()) {
      element.textContent = String(end);
      return;
    }
    var start = null;
    var length = duration || 1100;
    function frame(timestamp) {
      if (start === null) start = timestamp;
      var progress = Math.min(1, (timestamp - start) / length);
      var eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = String(Math.round(end * eased));
      if (progress < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function initAnimations(root) {
    var scope = root || document;
    var reveals = Array.prototype.slice.call(scope.querySelectorAll('.reveal:not(.visible)'));
    var counters = Array.prototype.slice.call(scope.querySelectorAll('[data-count]:not([data-counted])'));
    if (prefersReducedMotion() || !('IntersectionObserver' in global)) {
      reveals.forEach(function (element) { element.classList.add('visible'); });
      counters.forEach(function (element) {
        element.setAttribute('data-counted', 'true');
        countUp(element, element.getAttribute('data-count'), 0);
      });
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            revealObserver.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -30px 0px' });
    }
    reveals.forEach(function (element, index) {
      element.style.setProperty('--reveal-delay', Math.min(index * 70, 350) + 'ms');
      revealObserver.observe(element);
    });
    if (!countObserver) {
      countObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            var element = entry.target;
            element.setAttribute('data-counted', 'true');
            countUp(element, element.getAttribute('data-count'), 1100);
            countObserver.unobserve(element);
          }
        });
      }, { threshold: 0.35 });
    }
    counters.forEach(function (element) { countObserver.observe(element); });
  }

  var UI = {
    el: el,
    clear: clear,
    button: button,
    link: link,
    rosterValues: rosterValues,
    rosterChips: rosterChips,
    safeColor: safeColor,
    errorMessage: errorMessage,
    initials: initials,
    avatarStyle: avatarStyle,
    avatar: avatar,
    bracketSlotName: bracketSlotName,
    bracketSlotMeta: bracketSlotMeta,
    bracketChampionSlot: bracketChampionSlot,
    bracketChampionName: bracketChampionName,
    bracketSlotMatchesLogin: bracketSlotMatchesLogin,
    statusBadge: statusBadge,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    formatDateTimeShort: formatDateTimeShort,
    getTournamentAction: getTournamentAction,
    tournamentAction: tournamentAction,
    progressBar: progressBar,
    tournamentCard: tournamentCard,
    gameCard: gameCard,
    emptyState: emptyState,
    icon: icon,
    tabBar: tabBar,
    inlineSelect: inlineSelect,
    toast: toast,
    openModal: openModal,
    closeModal: closeModal,
    confirmDialog: confirmDialog,
    initAnimations: initAnimations,
    countUp: countUp,
    prefersReducedMotion: prefersReducedMotion
  };

  App.ui = UI;
  global.UI = UI;
})(window);
