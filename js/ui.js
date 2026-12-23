/* Singularity Arena — reusable UI components and interaction helpers. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  var revealObserver = null;
  var countObserver = null;
  var activeModal = null;

  function escapeHtml(value) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function safeColor(value, fallback) {
    var color = String(value || '');
    return /^#[0-9a-f]{3,8}$/i.test(color) ? color : (fallback || '#7C3AED');
  }

  function initials(person) {
    var firstName = '';
    var lastName = '';
    if (person && typeof person === 'object') {
      firstName = person.firstName || '';
      lastName = person.lastName || '';
      if (!firstName && !lastName && person.name) {
        var parts = String(person.name).trim().split(/\s+/);
        firstName = parts.shift() || '';
        lastName = parts.join(' ');
      }
    } else {
      var nameParts = String(person || '').trim().split(/\s+/);
      firstName = nameParts.shift() || '';
      lastName = nameParts.join(' ');
    }
    var result = (firstName.charAt(0) + lastName.charAt(0)).toUpperCase();
    return result || 'SA';
  }

  function avatarStyle(login) {
    var value = String(login || '');
    var hash = 0;
    for (var index = 0; index < value.length; index += 1) {
      hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
    }
    var palettes = [
      ['#7C3AED', '#22D3EE'],
      ['#E879F9', '#7C3AED'],
      ['#22D3EE', '#7C3AED'],
      ['#A3E635', '#22D3EE'],
      ['#FBBF24', '#E879F9'],
      ['#A855F7', '#E879F9']
    ];
    var palette = palettes[Math.abs(hash) % palettes.length];
    return 'background:linear-gradient(135deg,' + palette[0] + ',' + palette[1] + ')';
  }

  function avatar(person, extraClass) {
    var login = person && person.login ? person.login : (person && person.name ? person.name : '');
    return '<span class="avatar ' + escapeHtml(extraClass || '') + '" style="' + avatarStyle(login) + '" aria-hidden="true">' + escapeHtml(initials(person)) + '</span>';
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
    return '<span class="status-badge ' + item.className + '">' + escapeHtml(item.label) + '</span>';
  }

  var MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  function formatDate(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Дата уточняется';
    return date.getDate() + ' ' + MONTHS[date.getMonth()];
  }

  function formatDateTime(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Дата уточняется';
    var time = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    return formatDate(value) + ' ' + date.getFullYear() + ', ' + time;
  }

  function tournamentCard(tournament, game, approvedCount) {
    var color = safeColor(game && game.color, '#7C3AED');
    var emoji = game && game.emoji ? game.emoji : '🎮';
    var gameName = game && game.name ? game.name : 'Игра';
    var maxSlots = Number(tournament.maxSlots) || 0;
    var approved = Math.max(0, Number(approvedCount) || 0);
    var percent = maxSlots ? Math.min(100, Math.round((approved / maxSlots) * 100)) : 0;
    var id = encodeURIComponent(tournament.id);
    return '' +
      '<a class="tournament-card card reveal" href="#/tournament/' + escapeHtml(id) + '" style="--game-color:' + color + '">' +
        '<div class="tournament-cover">' +
          '<span class="tournament-emoji" aria-hidden="true">' + escapeHtml(emoji) + '</span>' +
          '<span class="cover-orbit" aria-hidden="true"></span>' +
        '</div>' +
        '<div class="tournament-card-body">' +
          '<div class="card-topline">' + statusBadge(tournament.status) + '<span class="format-label">' + escapeHtml(tournament.format) + '</span></div>' +
          '<h3>' + escapeHtml(tournament.title) + '</h3>' +
          '<p class="tournament-game">' + escapeHtml(emoji) + ' ' + escapeHtml(gameName) + '</p>' +
          '<div class="tournament-meta"><span>' + escapeHtml(formatDate(tournament.startDate)) + '</span><span>' + approved + ' / ' + maxSlots + ' слотов</span></div>' +
          '<div class="slots-progress" role="progressbar" aria-label="Занятые слоты" aria-valuemin="0" aria-valuemax="' + maxSlots + '" aria-valuenow="' + approved + '"><span style="width:' + percent + '%"></span></div>' +
        '</div>' +
      '</a>';
  }

  function gameCard(game) {
    var color = safeColor(game.color, '#7C3AED');
    var formats = Array.isArray(game.formats) ? game.formats : [];
    return '' +
      '<article class="game-card card reveal" style="--game-color:' + color + '">' +
        '<div class="game-color-bar"></div>' +
        '<div class="game-emoji" aria-hidden="true">' + escapeHtml(game.emoji) + '</div>' +
        '<h3>' + escapeHtml(game.name) + '</h3>' +
        '<div class="format-list">' + formats.map(function (format) { return '<span>' + escapeHtml(format) + '</span>'; }).join('') + '</div>' +
      '</article>';
  }

  function emptyState(icon, title, text, action) {
    return '<div class="empty-state card">' +
      '<div class="empty-state-icon" aria-hidden="true">' + escapeHtml(icon || '◇') + '</div>' +
      '<h3>' + escapeHtml(title) + '</h3>' +
      '<p>' + escapeHtml(text || '') + '</p>' +
      (action || '') +
    '</div>';
  }

  var ICONS = {
    user: '<path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4"/>',
    gamepad: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.3 5H6.7a4 4 0 0 0-3.9 3.1L2 15.5a3 3 0 0 0 5.2 2.6L9 16h6l1.8 2.1a3 3 0 0 0 5.2-2.6l-.8-7.4A4 4 0 0 0 17.3 5Z"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    logout: '<path d="M10 17l5-5-5-5M15 12H3M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.1 3.8M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4.1-.9"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>'
  };

  function icon(name, extraClass) {
    return '<svg class="icon ' + escapeHtml(extraClass || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.arrow) + '</svg>';
  }

  function toast(message, type, duration) {
    var container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    var kind = type || 'info';
    if (['success', 'error', 'info'].indexOf(kind) < 0) kind = 'info';
    var element = document.createElement('div');
    element.className = 'toast toast-' + kind;
    element.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    var text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = String(message);
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Закрыть уведомление');
    close.innerHTML = icon('close');
    element.appendChild(text);
    element.appendChild(close);
    container.appendChild(element);
    while (container.children.length > 5) container.removeChild(container.firstElementChild);
    var timer = null;
    var dismissed = false;
    function dismiss() {
      if (dismissed) return;
      dismissed = true;
      if (timer) clearTimeout(timer);
      element.classList.remove('show');
      setTimeout(function () {
        if (element.parentNode) element.parentNode.removeChild(element);
      }, 220);
    }
    close.addEventListener('click', dismiss);
    requestAnimationFrame(function () { element.classList.add('show'); });
    timer = setTimeout(dismiss, duration || 4000);
    return { dismiss: dismiss };
  }

  function focusableElements(container) {
    return Array.prototype.slice.call(container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter(function (element) { return !element.hidden && element.getAttribute('aria-hidden') !== 'true'; });
  }

  function openModal(options) {
    options = options || {};
    if (activeModal) activeModal.close();
    var root = document.getElementById('modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'modal-root';
      document.body.appendChild(root);
    }
    var previousFocus = document.activeElement;
    var overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    var titleId = 'modal-title-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    overlay.innerHTML = '' +
      '<section class="modal-card ' + escapeHtml(options.className || '') + '" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '" tabindex="-1">' +
        '<div class="modal-header"><h2 id="' + titleId + '">' + escapeHtml(options.title || '') + '</h2><button type="button" class="modal-close" aria-label="Закрыть"> ' + icon('close') + '</button></div>' +
        '<div class="modal-content"></div>' +
      '</section>';
    var content = overlay.querySelector('.modal-content');
    if (options.content instanceof Node) {
      content.appendChild(options.content);
    } else {
      content.innerHTML = options.content || '';
    }
    root.appendChild(overlay);
    var modalElement = overlay.querySelector('.modal-card');
    var closed = false;

    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeydown);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (activeModal && activeModal.overlay === overlay) activeModal = null;
      if (previousFocus && typeof previousFocus.focus === 'function' && document.contains(previousFocus)) {
        previousFocus.focus();
      }
      if (typeof options.onClose === 'function') options.onClose();
    }

    function onKeydown(event) {
      if (event.key === 'Escape') {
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

    overlay.querySelector('.modal-close').addEventListener('click', close);
    overlay.addEventListener('mousedown', function (event) {
      if (event.target === overlay) close();
    });
    document.addEventListener('keydown', onKeydown);
    activeModal = { overlay: overlay, close: close };
    var autofocus = modalElement.querySelector('[autofocus]');
    var focusable = focusableElements(modalElement);
    var target = autofocus || focusable[0] || modalElement;
    setTimeout(function () { target.focus(); }, 0);
    return { element: modalElement, overlay: overlay, close: close };
  }

  function confirmDialog(options) {
    options = options || {};
    return new Promise(function (resolve) {
      var settled = false;
      var content = '' +
        '<p class="confirm-message">' + escapeHtml(options.message || '') + '</p>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-ghost" data-confirm-cancel>Отмена</button>' +
          '<button type="button" class="btn ' + (options.danger ? 'btn-danger' : 'btn-primary') + '" data-confirm-accept>' + escapeHtml(options.confirmText || 'Подтвердить') + '</button>' +
        '</div>';
      var modal = openModal({
        title: options.title || 'Подтверждение',
        content: content,
        className: 'confirm-modal',
        onClose: function () {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        }
      });
      modal.element.querySelector('[data-confirm-cancel]').addEventListener('click', modal.close);
      modal.element.querySelector('[data-confirm-accept]').addEventListener('click', function () {
        settled = true;
        modal.close();
        resolve(true);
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
    escapeHtml: escapeHtml,
    safeColor: safeColor,
    initials: initials,
    avatarStyle: avatarStyle,
    avatar: avatar,
    statusBadge: statusBadge,
    formatDate: formatDate,
    formatDateTime: formatDateTime,
    tournamentCard: tournamentCard,
    gameCard: gameCard,
    emptyState: emptyState,
    icon: icon,
    toast: toast,
    openModal: openModal,
    confirmDialog: confirmDialog,
    initAnimations: initAnimations,
    countUp: countUp,
    prefersReducedMotion: prefersReducedMotion
  };

  App.ui = UI;
  global.UI = UI;
})(window);
