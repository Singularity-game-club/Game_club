/* Singularity Arena — hash router, application shell, flows and hero background. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  App.state = App.state || {};
  App.state.user = App.state.user || null;
  App.state.route = App.state.route || { name: 'home', path: '/' };
  App.state.pendingAction = App.state.pendingAction || null;

  var routeSequence = 0;
  var eventsBound = false;
  var realtimeStarted = false;
  var realtimeTimer = null;
  var heroCleanup = null;
  var confettiCleanup = null;

  function currentPath() {
    return App.state.route && App.state.route.path ? App.state.route.path : '/';
  }

  function parseRoute() {
    var hash = global.location.hash || '#/';
    var path = hash.charAt(0) === '#' ? hash.slice(1) : hash;
    if (!path || path === '/') return { name: 'home', path: '/', params: {} };
    if (path.charAt(0) !== '/') return { name: 'unknown', path: path, params: {} };
    var parts = path.split('/').filter(function (part) { return part.length > 0; });
    if (parts.length === 1 && parts[0] === 'tournaments') return { name: 'tournaments', path: path, params: {} };
    if (parts.length === 2 && parts[0] === 'tournament') {
      var id = '';
      try { id = decodeURIComponent(parts[1]); } catch (error) { id = parts[1]; }
      return { name: 'tournament', path: path, params: { id: id } };
    }
    if (parts.length === 2 && parts[0] === 'team') {
      var teamId = '';
      try { teamId = decodeURIComponent(parts[1]); } catch (error) { teamId = parts[1]; }
      return { name: 'team', path: path, params: { id: teamId } };
    }
    if (parts.length === 1 && parts[0] === 'profile') return { name: 'profile', path: path, params: {} };
    if (parts.length === 1 && parts[0] === 'login') return { name: 'login', path: path, params: {} };
    if (parts.length === 1 && parts[0] === 'register') return { name: 'register', path: path, params: {} };
    if (parts.length === 1 && parts[0] === 'admin') return { name: 'admin', path: path, params: {} };
    return { name: 'unknown', path: path, params: {} };
  }

  function navLink(href, label, active, mobile) {
    var classes = 'nav-link' + (mobile ? ' mobile-nav-link' : '') + (active ? ' active' : '');
    return UI.link(label, href, classes, active ? { 'aria-current': 'page' } : {});
  }

  function renderNavigation(container, mobile) {
    UI.clear(container);
    var route = App.state.route || { name: 'home' };
    var user = App.state.user;
    var tournamentActive = route.name === 'tournaments' || route.name === 'tournament' || route.name === 'team';
    container.appendChild(navLink('#/', 'Главная', route.name === 'home', mobile));
    container.appendChild(navLink('#/tournaments', 'Турниры', tournamentActive, mobile));
    if (user && user.role === 'admin') container.appendChild(navLink('#/admin', 'Админка', route.name === 'admin', mobile));
    if (user) container.appendChild(navLink('#/profile', 'Кабинет', route.name === 'profile', mobile));
  }

  function userChip(user) {
    var chip = UI.el('button', {
      className: 'user-chip',
      attrs: { type: 'button', 'data-action': 'toggle-user-menu', 'aria-expanded': 'false', 'aria-haspopup': 'true' }
    }, [
      UI.avatar(user, 'header-avatar'),
      UI.el('span', { className: 'user-chip-name', text: user.firstName }),
      UI.el('span', { className: 'chip-chevron', text: '⌄', attrs: { 'aria-hidden': 'true' } })
    ]);
    var dropdown = UI.el('div', { className: 'user-dropdown', props: { hidden: true } }, [
      UI.el('a', { attrs: { href: '#/profile' } }, [UI.icon('user'), 'Кабинет']),
      UI.el('button', { attrs: { type: 'button', 'data-action': 'logout' } }, [UI.icon('logout'), 'Выйти'])
    ]);
    return UI.el('div', { className: 'user-menu' }, [chip, dropdown]);
  }

  function renderHeader() {
    var desktopNav = document.getElementById('desktop-nav');
    var headerAuth = document.getElementById('header-auth');
    var mobileNav = document.getElementById('mobile-nav');
    var mobileAuth = document.getElementById('mobile-auth');
    if (!desktopNav || !headerAuth || !mobileNav || !mobileAuth) return;
    var user = App.state.user;
    renderNavigation(desktopNav, false);
    renderNavigation(mobileNav, true);
    UI.clear(headerAuth);
    UI.clear(mobileAuth);
    if (user) {
      headerAuth.appendChild(userChip(user));
      var mobileUser = UI.el('div', { className: 'mobile-user' }, [
        UI.avatar(user),
        UI.el('div', {}, [
          UI.el('strong', { text: user.firstName + ' ' + user.lastName }),
          UI.el('span', { text: '@' + user.login })
        ])
      ]);
      mobileAuth.append(mobileUser, UI.el('button', {
        className: 'btn btn-ghost mobile-login-button',
        attrs: { type: 'button', 'data-action': 'logout' }
      }, [UI.icon('logout'), 'Выйти']));
    } else {
      headerAuth.append(
        UI.el('button', {
          className: 'btn btn-ghost login-button', text: 'Войти', attrs: { type: 'button', 'data-action': 'login' }
        }),
        UI.link('Регистрация', '#/register', 'btn btn-ghost register-header-link')
      );
      mobileAuth.append(
        UI.el('button', { className: 'btn btn-primary mobile-login-button', attrs: { type: 'button', 'data-action': 'login' } }, ['Войти ', UI.icon('arrow')]),
        UI.link('Создать аккаунт', '#/register', 'btn btn-ghost'),
        UI.el('p', { className: 'mobile-auth-hint', text: 'Введите свои данные и создайте аккаунт' })
      );
    }
  }

  function closeUserDropdown() {
    document.querySelectorAll('.user-dropdown').forEach(function (dropdown) { dropdown.hidden = true; });
    document.querySelectorAll('[data-action="toggle-user-menu"]').forEach(function (button) { button.setAttribute('aria-expanded', 'false'); });
  }

  function setMobile(open) {
    var panel = document.getElementById('mobile-panel');
    var scrim = document.getElementById('mobile-scrim');
    var burger = document.getElementById('burger');
    if (!panel || !scrim || !burger) return;
    if (open) {
      scrim.hidden = false;
      panel.classList.add('open');
      panel.setAttribute('aria-hidden', 'false');
      panel.inert = false;
      burger.setAttribute('aria-expanded', 'true');
      burger.setAttribute('aria-label', 'Закрыть меню');
      document.body.classList.add('menu-open');
      var firstLink = panel.querySelector('a, button');
      if (firstLink) setTimeout(function () { firstLink.focus(); }, 80);
    } else {
      panel.classList.remove('open');
      panel.setAttribute('aria-hidden', 'true');
      panel.inert = true;
      burger.setAttribute('aria-expanded', 'false');
      burger.setAttribute('aria-label', 'Открыть меню');
      document.body.classList.remove('menu-open');
      scrim.hidden = true;
    }
  }

  function closeMobile() { setMobile(false); }

  function goHome() {
    if (global.location.hash === '#/' || global.location.hash === '') App.renderRoute();
    else App.navigate('#/');
  }

  async function logout() {
    try { await Auth.logout(); }
    catch (error) { UI.toast(UI.errorMessage(error, 'Не удалось выйти'), 'error'); return; }
    App.state.user = null;
    App.state.pendingAction = null;
    closeMobile();
    closeUserDropdown();
    renderHeader();
    UI.toast('Вы вышли', 'info');
    goHome();
  }

  function openLogin(options) {
    options = options || {};
    // The registration page and the login modal are mutually exclusive. If a
    // login action is requested while #/register is active, use the login route
    // instead of stacking a modal on top of the registration form.
    if (parseRoute().name === 'register') {
      App.navigate('#/login');
      return;
    }
    var redirect = options.redirect || null;
    var form = UI.el('form', { className: 'login-form', attrs: { novalidate: 'novalidate' } });
    var loginInput = UI.el('input', {
      attrs: { id: 'login-input', name: 'login', type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: 'required', autofocus: 'autofocus' }
    });
    var passwordInput = UI.el('input', {
      attrs: { id: 'password-input', name: 'password', type: 'password', autocomplete: 'current-password', required: 'required' }
    });
    var eyeButton = UI.button('', 'eye-toggle', function () {
      var show = passwordInput.type === 'password';
      passwordInput.type = show ? 'text' : 'password';
      eyeButton.setAttribute('aria-pressed', String(show));
      eyeButton.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
      UI.clear(eyeButton);
      eyeButton.appendChild(UI.icon(show ? 'eyeOff' : 'eye'));
      passwordInput.focus();
    }, { 'aria-label': 'Показать пароль', 'aria-pressed': 'false' });
    eyeButton.appendChild(UI.icon('eye'));
    var errorElement = UI.el('p', { className: 'login-error', text: 'Неверный логин или пароль', attrs: { role: 'alert' }, props: { hidden: true } });
    var submit = UI.button('Войти', 'btn btn-primary btn-large login-submit', null, { type: 'submit' });
    submit.appendChild(UI.icon('arrow'));
    form.append(
      UI.el('div', { className: 'form-field' }, [UI.el('label', { attrs: { for: 'login-input' }, text: 'Логин' }), loginInput]),
      UI.el('div', { className: 'form-field' }, [
        UI.el('label', { attrs: { for: 'password-input' }, text: 'Пароль' }),
        UI.el('div', { className: 'password-input-wrap' }, [passwordInput, eyeButton])
      ]),
      errorElement,
      submit,
      UI.el('p', { className: 'login-hint' }, [
        'Нет аккаунта? ', UI.link('Зарегистрироваться', '#/register', 'link-button')
      ]),
      UI.el('p', { className: 'form-hint', text: 'Забыли пароль? Обратитесь к администратору лично.' })
    );
    var modal = UI.openModal({
      title: 'Вход в Singularity Arena',
      content: form,
      className: 'login-modal',
      onClose: function () { if (!App.state.user) App.state.pendingAction = null; }
    });
    var loginError = form.querySelector('#login-error');
    loginError = errorElement;
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      errorElement.hidden = true;
      form.classList.remove('shake');
      submit.disabled = true;
      submit.textContent = 'Вход…';
      try {
        var account = await Auth.login(loginInput.value, passwordInput.value);
        if (!modal.element.isConnected) return;
        App.state.user = account;
        renderHeader();
        modal.close();
        UI.toast('Привет, ' + account.firstName + '!', 'success');
        if (redirect) App.navigate(redirect);
        else App.renderRoute();
      } catch (error) {
        if (!modal.element.isConnected) return;
        errorElement.textContent = UI.errorMessage(error, 'Не удалось войти');
        errorElement.hidden = false;
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
        passwordInput.focus();
        passwordInput.select();
      } finally {
        if (modal.element.isConnected) {
          submit.disabled = false;
          UI.clear(submit);
          submit.append(document.createTextNode('Войти '), UI.icon('arrow'));
        }
      }
    });
    setTimeout(function () { if (loginInput.isConnected) loginInput.focus(); }, 0);
  }

  function requestApplication(tournamentId) {
    if (!tournamentId) return;
    if (!App.state.user) {
      App.state.pendingAction = { type: 'apply', tournamentId: tournamentId };
      openLogin({ redirect: global.location.hash || '#/' });
      return;
    }
    App.openApplication(tournamentId).catch(function (error) {
      UI.toast(UI.errorMessage(error, 'Не удалось открыть заявку'), 'error');
    });
  }

  async function consumePendingAction(sequence) {
    var action = App.state.pendingAction;
    if (!action || !App.state.user || (sequence !== undefined && sequence !== routeSequence)) return;
    App.state.pendingAction = null;
    if (action.type === 'apply') {
      try { await App.openApplication(action.tournamentId); }
      catch (error) { UI.toast(UI.errorMessage(error, 'Не удалось открыть заявку'), 'error'); }
    }
  }

  function applicationError(tournament, user, applications) {
    var login = String(user.login || '').toLowerCase();
    var mine = applications.find(function (application) {
      var applicationLogin = String(application.accountLogin || application.captainLogin || '').toLowerCase();
      return applicationLogin === login && (application.status === 'pending' || application.status === 'approved');
    });
    if (mine) return 'У вас уже есть активная заявка на этот турнир';
    if (tournament.status === 'soon') return 'Регистрация скоро откроется';
    if (tournament.status === 'finished') return 'Турнир завершён';
    if (tournament.status === 'live' ||
      (tournament.status && tournament.status !== 'registration')) return 'Регистрация на этот турнир закрыта';
    var approved = applications.filter(function (application) { return application.status === 'approved'; }).length;
    if (approved >= Number(tournament.maxSlots)) return 'Все слоты заняты';
    return '';
  }

  async function openApplication(tournamentId) {
    var user = App.state.user;
    if (!user) { requestApplication(tournamentId); return; }
    var tournament = await Data.tournaments.get(tournamentId);
    if (!tournament) { UI.toast('Турнир не найден', 'error'); return; }
    var results = await Promise.all([
      Data.applications.list({ tournamentId: tournamentId }),
      Data.teams.list({ tournamentId: tournamentId }),
      Data.invitations.list({ playerLogin: user.login })
    ]);
    var applications = results[0], teams = results[1], invitations = results[2];
    var membership = App.teamUtils.findMembership(teams, invitations, user, tournamentId);
    if (membership) { App.navigate('#/team/' + encodeURIComponent(membership.team.id)); return; }
    var blocked = applicationError(tournament, user, applications);
    if (blocked) { UI.toast(blocked, blocked === 'Все слоты заняты' ? 'error' : 'info'); return; }
    if (App.teamUtils.isTeamFormat(tournament.format)) {
      await App.openTeamApplication(tournament);
      return;
    }
    var form = UI.el('form', { className: 'application-form', attrs: { novalidate: 'novalidate' } });
    var errorElement = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var teamInput = null;
    var rosterInput = null;
    var teamError = null;
    var rosterError = null;
    if (App.teamUtils.isSoloFormat(tournament.format)) {
      form.appendChild(UI.el('p', { className: 'application-identity', text: 'Вы участвуете как ' + user.firstName + ' ' + user.lastName + ', ' + user.grade + ' класс' }));
    } else {
      teamInput = UI.el('input', { attrs: { id: 'application-team-name', name: 'teamName', type: 'text', required: 'required', maxlength: '24' } });
      rosterInput = UI.el('textarea', { attrs: { id: 'application-roster', name: 'roster', required: 'required', rows: '4' } });
      teamError = UI.el('small', { className: 'field-error', props: { hidden: true } });
      rosterError = UI.el('small', { className: 'field-error', props: { hidden: true } });
      form.append(
        UI.el('div', { className: 'form-field' }, [
          UI.el('label', { attrs: { for: 'application-team-name' }, text: 'Название команды' }), teamInput, teamError
        ]),
        UI.el('div', { className: 'form-field' }, [
          UI.el('label', { attrs: { for: 'application-roster' }, text: 'Состав команды' }), rosterInput,
          UI.el('small', { className: 'form-hint', text: 'ФИО участников через запятую, включая вас' }), rosterError
        ])
      );
      var validate = function (showEmpty) {
        var teamValid = teamInput.value.trim().length >= 2 && teamInput.value.trim().length <= 24;
        var rosterValid = rosterInput.value.trim().length > 0 && rosterInput.value.split(',').every(function (part) { return part.trim().length > 0; });
        teamError.textContent = teamValid ? '' : 'Название должно содержать от 2 до 24 символов';
        teamError.hidden = teamValid || (!showEmpty && !teamInput.value);
        rosterError.textContent = rosterValid ? '' : 'Укажите ФИО участников через запятую';
        rosterError.hidden = rosterValid || (!showEmpty && !rosterInput.value);
        return teamValid && rosterValid;
      };
      teamInput.addEventListener('input', function () { validate(false); });
      rosterInput.addEventListener('input', function () { validate(false); });
      form._validateApplication = function () { return validate(true); };
    }
    var submit = UI.button(App.teamUtils.isSoloFormat(tournament.format) ? 'Подать заявку' : 'Отправить заявку', 'btn btn-primary btn-large', null, { type: 'submit' });
    form.append(errorElement, submit);
    var modal = UI.openModal({ title: 'Заявка на ' + tournament.title, content: form, className: 'application-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      if (form._validateApplication && !form._validateApplication()) return;
      errorElement.hidden = true;
      submit.disabled = true;
      try {
        var payload = { tournamentId: tournament.id, accountLogin: user.login, status: 'pending' };
        if (teamInput && rosterInput) {
          payload.teamName = teamInput.value.trim();
          payload.roster = rosterInput.value.trim();
        }
        await Data.applications.create(payload);
        modal.close();
        UI.toast('Заявка отправлена', 'success');
        await App.renderRoute();
      } catch (error) {
        errorElement.textContent = UI.errorMessage(error, 'Не удалось отправить заявку');
        errorElement.hidden = false;
      } finally {
        if (modal.element.isConnected) submit.disabled = false;
      }
    });
  }

  function cloneRecord(record) { return JSON.parse(JSON.stringify(record)); }

  async function withdrawApplication(application) {
    if (!application || application.status !== 'pending') return;
    var accepted = await UI.confirmDialog({
      title: 'Отозвать заявку?',
      message: 'Заявка будет удалена. Вы сможете отменить действие в течение 5 секунд.',
      confirmText: 'Отозвать',
      danger: true
    });
    if (!accepted) return;
    var snapshot = cloneRecord(application);
    await Data.applications.remove(application.id);
    UI.toast('Заявка отозвана', 'info', 5000, {
      label: 'Отменить',
      onClick: async function () {
        await Data._internal.restoreApplication(snapshot);
        UI.toast('Заявка восстановлена', 'success');
        await App.renderRoute();
      }
    });
    await App.renderRoute();
  }

  async function moderateApplication(application, status) {
    if (!application) return false;
    if (status === 'approved') {
      var tournament = await Data.tournaments.get(application.tournamentId);
      if (!tournament) { UI.toast('Турнир не найден', 'error'); return false; }
      var approved = await Data._internal.countApproved(application.tournamentId);
      if (application.status !== 'approved' && approved >= Number(tournament.maxSlots)) {
        UI.toast('Все слоты заняты', 'error');
        return false;
      }
      await Data.applications.update(application.id, { status: 'approved' });
      UI.toast('Заявка одобрена', 'success');
    } else if (status === 'rejected') {
      var snapshot = cloneRecord(application);
      await Data.applications.update(application.id, { status: 'rejected' });
      UI.toast('Заявка отклонена', 'info', 5000, {
        label: 'Отменить',
        onClick: async function () {
          await Data._internal.restoreApplication(snapshot);
          UI.toast('Заявка восстановлена', 'success');
          await App.renderRoute();
        }
      });
    } else if (status === 'pending') {
      await Data.applications.update(application.id, { status: 'pending' });
      UI.toast('Заявка возвращена в ожидание', 'success');
    } else return false;
    await App.renderRoute();
    return true;
  }

  async function changeTournamentStatus(tournamentId, status) {
    var tournament = await Data.tournaments.get(tournamentId);
    if (!tournament) { UI.toast('Турнир не найден', 'error'); return; }
    await Data.tournaments.update(tournamentId, { status: status });
    UI.toast('Статус турнира обновлён', 'success');
    if (status === 'live') {
      var approved = await Data._internal.countApproved(tournamentId);
      if (approved < 2) UI.toast('Мало участников для сетки', 'warning');
    }
    await App.renderRoute();
  }

  function scrollToSection(id) {
    var element = document.getElementById(id);
    if (!element) return;
    element.scrollIntoView({ behavior: UI.prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }

  function handleGlobalClick(event) {
    var actionElement = event.target.closest('[data-action]');
    if (actionElement) {
      var action = actionElement.getAttribute('data-action');
      if (action === 'login') {
        event.preventDefault();
        closeMobile();
        openLogin({ redirect: actionElement.getAttribute('data-redirect') || null });
        return;
      }
      if (action === 'logout') { event.preventDefault(); logout(); return; }
      if (action === 'toggle-user-menu') {
        event.preventDefault();
        var dropdown = actionElement.parentElement.querySelector('.user-dropdown');
        var willOpen = dropdown.hidden;
        closeUserDropdown();
        dropdown.hidden = !willOpen;
        actionElement.setAttribute('aria-expanded', String(willOpen));
        return;
      }
      if (action === 'toggle-mobile') {
        event.preventDefault();
        setMobile(!document.getElementById('mobile-panel').classList.contains('open'));
        return;
      }
      if (action === 'close-mobile') { event.preventDefault(); closeMobile(); return; }
      if (action === 'retry') { event.preventDefault(); App.renderRoute(); return; }
    }
    var scrollLink = event.target.closest('[data-scroll-to]');
    if (scrollLink) {
      event.preventDefault();
      var id = scrollLink.getAttribute('data-scroll-to');
      if (currentPath() !== '/') {
        App.navigate('#/');
        setTimeout(function () { scrollToSection(id); }, 350);
      } else scrollToSection(id);
      return;
    }
    if (!event.target.closest('.user-menu')) closeUserDropdown();
  }

  function handleGlobalKeydown(event) {
    if (event.key === 'Escape') { closeMobile(); closeUserDropdown(); }
  }

  function bindEvents() {
    if (eventsBound) return;
    eventsBound = true;
    global.addEventListener('hashchange', function () { App.renderRoute(); });
    document.addEventListener('click', handleGlobalClick);
    document.addEventListener('keydown', handleGlobalKeydown);
    var scrim = document.getElementById('mobile-scrim');
    if (scrim) scrim.addEventListener('click', closeMobile);
    var year = document.getElementById('footer-year');
    if (year) year.textContent = String(new Date().getFullYear());
    var mode = document.getElementById('footer-mode');
    if (mode) mode.textContent = App.supabase && App.supabase.enabled ? 'Общая база' : 'Демо-режим (локально)';
  }

  function scheduleRealtimeRender() {
    if (realtimeTimer) global.clearTimeout(realtimeTimer);
    realtimeTimer = global.setTimeout(function () {
      realtimeTimer = null;
      if (typeof App.renderRoute === 'function') App.renderRoute();
    }, 140);
  }

  function startRealtimeSubscriptions() {
    if (realtimeStarted || !App.supabase || !App.supabase.enabled || typeof Data.subscribe !== 'function') return;
    realtimeStarted = true;
    // accounts is deliberately not published: its RLS policy and public view
    // are hash-free, but realtime events must not expose account rows.
    ['games', 'tournaments', 'applications', 'teams', 'invitations', 'brackets'].forEach(function (table) {
      Data.subscribe(table, scheduleRealtimeRender);
    });
  }

  function renderError(error) {
    var main = document.getElementById('app');
    if (!main) return;
    UI.clear(main);
    var retry = UI.button('Повторить', 'btn btn-primary', function () { App.renderRoute(); }, { 'data-action': 'retry' });
    var section = UI.el('section', { className: 'page-shell page-width' }, [
      UI.el('div', { className: 'error-page' }, [UI.emptyState('!', 'Что-то пошло не так', UI.errorMessage(error, 'Попробуйте обновить страницу.'), retry)])
    ]);
    main.appendChild(section);
    UI.initAnimations(main);
  }

  App.renderRoute = async function () {
    var sequence = ++routeSequence;
    var route = parseRoute();
    // Closing through the modal API removes the overlay, restores focus and
    // unregisters the modal keydown/focus trap. Merely clearing #modal-root
    // would leave that trap active.
    if ((route.name === 'register' || route.name === 'login') && typeof UI.closeModal === 'function') {
      UI.closeModal();
    }
    if (typeof App.stopBracketView === 'function') App.stopBracketView();
    if (typeof App.stopTeamView === 'function') App.stopTeamView();
    if (typeof App.stopProfileView === 'function') App.stopProfileView();
    if (typeof App.stopChampionConfetti === 'function') App.stopChampionConfetti();
    if (typeof App.stopHeroBackground === 'function') App.stopHeroBackground();
    closeMobile();
    closeUserDropdown();
    if (route.name === 'unknown') {
      if (global.location.hash !== '#/') global.location.hash = '#/';
      return;
    }
    App.state.route = route;
    try {
      var user = await Auth.getCurrentUser();
      if (sequence !== routeSequence) return;
      App.state.user = user;
      renderHeader();
      if ((route.name === 'profile' || route.name === 'admin') && !user) {
        UI.toast('Войдите, чтобы продолжить', 'info');
        goHome();
        return;
      }
      if (route.name === 'admin' && user.role !== 'admin') {
        UI.toast('Доступ только для администраторов', 'error');
        goHome();
        return;
      }
      var page = App.pages[route.name];
      if (!page || typeof page.render !== 'function') throw new Error('Страница не найдена');
      await page.render({ params: route.params, user: user, route: route });
      if (sequence !== routeSequence) return;
      renderHeader();
      if (typeof global.scrollTo === 'function') global.scrollTo({ top: 0, behavior: 'auto' });
      await consumePendingAction(sequence);
    } catch (error) {
      if (sequence === routeSequence) renderError(error);
    }
  };

  App.navigate = function (hash) {
    var target = hash || '#/';
    if (global.location.hash === target) App.renderRoute();
    else global.location.hash = target;
  };
  App.openLogin = openLogin;
  App.logout = logout;
  App.refresh = App.renderRoute;
  App.requestApplication = requestApplication;
  App.openApplication = openApplication;
  App.withdrawApplication = withdrawApplication;
  App.moderateApplication = moderateApplication;
  App.changeTournamentStatus = changeTournamentStatus;

  // Stage 3 — single-elimination bracket domain and administrator actions.
  function bracketClone(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  function bracketError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function assertBracketAdmin() {
    if (!App.state.user || App.state.user.role !== 'admin') {
      throw bracketError('ADMIN_REQUIRED', 'Доступ только для администраторов');
    }
  }

  function nextBracketSize(value) {
    var number = Math.max(0, Number(value) || 0);
    var size = 1;
    while (size < number) size *= 2;
    return size;
  }

  function shuffleBracketItems(items, random) {
    var result = (items || []).slice();
    var source = typeof random === 'function' ? random : Math.random;
    for (var index = result.length - 1; index > 0; index -= 1) {
      var target = Math.min(index, Math.floor(source() * (index + 1)));
      var temporary = result[index];
      result[index] = result[target];
      result[target] = temporary;
    }
    return result;
  }

  function makeBracketSlot(application, account, format) {
    if (format === '1v1' || format === 'solo') {
      var fullName = account ? (String(account.firstName || '') + ' ' + String(account.lastName || '')).trim() : '';
      return {
        login: application.accountLogin,
        name: fullName || application.accountLogin,
        FIO: fullName || application.accountLogin,
        grade: account && account.grade !== undefined ? account.grade : '—'
      };
    }
    return {
      teamName: application.teamName || application.accountLogin,
      roster: application.roster || '',
      captainLogin: application.accountLogin
    };
  }

  function makeBracketMatch(round, index, a, b, status) {
    return {
      id: 'r' + round + '-' + index,
      round: round,
      index: index,
      a: a ? bracketClone(a) : null,
      b: b ? bracketClone(b) : null,
      scoreA: null,
      scoreB: null,
      winner: null,
      status: status || 'pending'
    };
  }

  function findBracketMatch(bracket, round, index) {
    if (!bracket || !Array.isArray(bracket.rounds)) return null;
    var matches = bracket.rounds[round - 1];
    return matches && matches[index] ? matches[index] : null;
  }

  function clearBracketMatchResult(match) {
    if (!match) return;
    match.scoreA = null;
    match.scoreB = null;
    match.winner = null;
    match.status = 'pending';
  }

  function clearBracketDownstream(bracket, round, index) {
    var nextRound = round + 1;
    var nextIndex = Math.floor(index / 2);
    var side = index % 2;
    while (nextRound <= bracket.rounds.length) {
      var parent = bracket.rounds[nextRound - 1][nextIndex];
      if (parent) {
        if (side === 0) parent.a = null;
        else parent.b = null;
        clearBracketMatchResult(parent);
      }
      side = nextIndex % 2;
      nextIndex = Math.floor(nextIndex / 2);
      nextRound += 1;
    }
    bracket.champion = null;
  }

  function propagateBracketWinner(bracket, round, index, winner) {
    var match = findBracketMatch(bracket, round, index);
    var nextRound = round + 1;
    if (!match || nextRound > bracket.rounds.length) return;
    var nextIndex = Math.floor(index / 2);
    var next = findBracketMatch(bracket, nextRound, nextIndex);
    if (!next) return;
    var slot = winner === 'a' ? match.a : match.b;
    clearBracketMatchResult(next);
    if (index % 2 === 0) next.a = bracketClone(slot);
    else next.b = bracketClone(slot);
  }

  function hasBracketDownstreamResults(bracket, round, index) {
    if (!bracket || !Array.isArray(bracket.rounds)) return false;
    var nextRound = round + 1;
    var nextIndex = Math.floor(index / 2);
    while (nextRound <= bracket.rounds.length) {
      var match = bracket.rounds[nextRound - 1][nextIndex];
      if (match && (match.status === 'done' || match.status === 'bye' || match.winner ||
        (match.scoreA !== null && match.scoreA !== undefined) ||
        (match.scoreB !== null && match.scoreB !== undefined))) return true;
      nextIndex = Math.floor(nextIndex / 2);
      nextRound += 1;
    }
    return false;
  }

  function applyBracketResult(bracket, round, index, scoreA, scoreB) {
    var match = findBracketMatch(bracket, round, index);
    if (!match) throw bracketError('MATCH_NOT_FOUND', 'Матч не найден');
    if (!match.a || !match.b || match.status === 'bye') {
      throw bracketError('MATCH_NOT_READY', 'Для этого матча нужны два участника');
    }
    scoreA = Number(scoreA);
    scoreB = Number(scoreB);
    if (!Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0 || scoreA > 99 || scoreB > 99) {
      throw bracketError('INVALID_SCORE', 'Счёт должен быть целым числом от 0 до 99');
    }
    if (scoreA === scoreB) throw bracketError('DRAW', 'Ничья невозможна — определите победителя');
    clearBracketDownstream(bracket, round, index);
    match.scoreA = scoreA;
    match.scoreB = scoreB;
    match.winner = scoreA > scoreB ? 'a' : 'b';
    match.status = 'done';
    if (round === bracket.rounds.length) bracket.champion = match.winner;
    else propagateBracketWinner(bracket, round, index, match.winner);
    return bracket;
  }

  function resetBracketResult(bracket, round, index) {
    var match = findBracketMatch(bracket, round, index);
    if (!match) throw bracketError('MATCH_NOT_FOUND', 'Матч не найден');
    if (match.status === 'bye') throw bracketError('MATCH_NOT_READY', 'BYE-матч нельзя сбросить');
    clearBracketMatchResult(match);
    clearBracketDownstream(bracket, round, index);
    bracket.champion = null;
    return bracket;
  }

  async function generateBracketRecord(tournamentId) {
    assertBracketAdmin();
    var tournament = await Data.tournaments.get(tournamentId);
    if (!tournament) throw bracketError('TOURNAMENT_NOT_FOUND', 'Турнир не найден');
    var results = await Promise.all([
      Data.applications.list({ tournamentId: tournamentId, status: 'approved' }),
      Data.accounts.list()
    ]);
    var approved = results[0];
    if (approved.length < 2) throw bracketError('NOT_ENOUGH_PARTICIPANTS', 'Нужно минимум 2 одобренных участника');
    var accountMap = {};
    results[1].forEach(function (account) { accountMap[String(account.login).toLowerCase()] = account; });
    var shuffled = shuffleBracketItems(approved);
    var size = nextBracketSize(shuffled.length);
    var slots = [];
    for (var slotIndex = 0; slotIndex < size; slotIndex += 1) slots.push(null);
    shuffled.forEach(function (application, index) {
      slots[index] = makeBracketSlot(application, accountMap[String(application.accountLogin).toLowerCase()], tournament.format);
    });

    var firstRound = [];
    var firstCount = size / 2;
    for (var index = 0; index < firstCount; index += 1) {
      var a = slots[index] || null;
      var b = slots[size - 1 - index] || null;
      if (!a && !b) throw bracketError('INVALID_BRACKET', 'Некорректное распределение BYE');
      var match = makeBracketMatch(1, index, a, b, 'pending');
      if (!a || !b) {
        match.status = 'bye';
        match.winner = a ? 'a' : 'b';
      }
      firstRound.push(match);
    }
    var rounds = [firstRound];
    var roundNumber = 2;
    var currentCount = firstCount;
    while (currentCount > 1) {
      var matchCount = currentCount / 2;
      var round = [];
      for (var matchIndex = 0; matchIndex < matchCount; matchIndex += 1) {
        round.push(makeBracketMatch(roundNumber, matchIndex, null, null, 'pending'));
      }
      rounds.push(round);
      roundNumber += 1;
      currentCount = matchCount;
    }
    var bracket = {
      tournamentId: tournamentId,
      size: size,
      rounds: rounds,
      champion: null,
      generatedAt: new Date().toISOString()
    };
    firstRound.forEach(function (match) {
      if (match.status === 'bye') propagateBracketWinner(bracket, 1, match.index, match.winner);
    });
    assertBracketAdmin();
    if (Data._internal && typeof Data._internal.generateBracket === 'function') {
      await Data._internal.generateBracket(tournamentId, bracket);
    } else await Data.brackets.set(tournamentId, bracket);
    await Data.tournaments.update(tournamentId, { status: 'live' });
    return bracket;
  }

  var bracketApi = {
    nextSize: nextBracketSize,
    shuffle: shuffleBracketItems,
    makeSlot: makeBracketSlot,
    getMatch: findBracketMatch,
    hasDownstreamResults: hasBracketDownstreamResults,
    applyResult: applyBracketResult,
    resetResult: resetBracketResult,
    generate: generateBracketRecord,
    championSlot: function (bracket) { return UI.bracketChampionSlot(bracket); },
    championName: function (bracket) { return UI.bracketChampionName(bracket); }
  };
  App.bracket = bracketApi;

  async function persistBracket(tournamentId, bracket, status, resultMutation) {
    assertBracketAdmin();
    if (!bracket.doubleElimination && resultMutation && Data._internal && typeof Data._internal.setMatchResult === 'function') {
      await Data._internal.setMatchResult(
        tournamentId, bracket, resultMutation.round, resultMutation.index,
        resultMutation.scoreA, resultMutation.scoreB, !!resultMutation.reset
      );
    } else await Data.brackets.set(tournamentId, bracket);
    await Data.tournaments.update(tournamentId, { status: status });
  }

  function bracketUndoToast(message, tournamentId, bracketSnapshot, tournamentSnapshot) {
    UI.toast(message, 'success', 5000, {
      label: 'Отменить',
      onClick: async function () {
        assertBracketAdmin();
        await Data.brackets.set(tournamentId, bracketSnapshot);
        await Data.tournaments.update(tournamentId, { status: tournamentSnapshot ? tournamentSnapshot.status : 'live' });
        UI.toast('Предыдущее состояние восстановлено', 'success');
        await App.renderRoute();
      }
    });
  }

  App.generateBracket = async function (tournamentId) {
    try {
      assertBracketAdmin();
      var tournament = await Data.tournaments.get(tournamentId);
      if (!tournament) throw bracketError('TOURNAMENT_NOT_FOUND', 'Турнир не найден');
      var approved = await Data.applications.list({ tournamentId: tournamentId, status: 'approved' });
      if (approved.length < 2) throw bracketError('NOT_ENOUGH_PARTICIPANTS', 'Нужно минимум 2 одобренных участника');
      var existing = await Data.brackets.get(tournamentId);
      var message = 'Сформировать сетку из ' + approved.length + ' участников? Порядок случайный. Турнир перейдёт в статус „Идёт“.';
      if (existing) message += ' Текущая сетка и все результаты будут удалены.';
      var accepted = await UI.confirmDialog({
        title: existing ? 'Пересформировать сетку?' : 'Сформировать сетку?',
        message: message,
        confirmText: existing ? 'Пересформировать' : 'Сформировать',
        danger: !!existing
      });
      if (!accepted) return false;
      var bracket = await bracketApi.generate(tournamentId);
      UI.toast(existing ? 'Сетка пересформирована' : 'Сетка сформирована', 'success');
      await App.renderRoute();
      return bracket;
    } catch (error) {
      UI.toast(UI.errorMessage(error, 'Не удалось сформировать сетку'), 'error');
      return false;
    }
  };

  App.openMatchResult = async function (tournamentId, round, index) {
    if (!App.state.user || App.state.user.role !== 'admin') {
      UI.toast('Доступ только для администраторов', 'error');
      return null;
    }
    var bracket = await Data.brackets.get(tournamentId);
    var match = bracketApi.getMatch(bracket, round, index);
    if (!match || !match.a || !match.b || match.status === 'bye') {
      UI.toast('Результат можно внести только для матча с двумя участниками', 'info');
      return null;
    }

    var form = UI.el('form', { className: 'bracket-result-form', attrs: { novalidate: 'novalidate' } });
    var errorElement = UI.el('p', { className: 'form-error bracket-result-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var controlA = null;
    var controlB = null;
    var save = null;

    function readScore(input) {
      if (input.value === '') return null;
      var value = Number(input.value);
      return Number.isInteger(value) && value >= 0 && value <= 99 ? value : null;
    }

    function validate() {
      if (!controlA || !controlB) return;
      var a = readScore(controlA.input);
      var b = readScore(controlB.input);
      var valid = a !== null && b !== null;
      var tie = valid && a === b;
      if (tie) errorElement.textContent = 'Ничья невозможна — определите победителя';
      else if (!valid) errorElement.textContent = 'Счёт должен быть целым числом от 0 до 99';
      else errorElement.textContent = '';
      errorElement.hidden = valid && !tie;
      if (save) save.disabled = !valid || tie;
      controlA.minus.disabled = a === null || a <= 0;
      controlA.plus.disabled = a === null || a >= 99;
      controlB.minus.disabled = b === null || b <= 0;
      controlB.plus.disabled = b === null || b >= 99;
    }

    function makeScoreControl(slot, initial) {
      var input = UI.el('input', {
        className: 'bracket-score-input',
        attrs: { type: 'number', min: '0', max: '99', step: '1', value: String(initial), 'aria-label': 'Счёт: ' + UI.bracketSlotName(slot) },
        props: { value: String(initial) }
      });
      var minus = UI.button('−', 'bracket-stepper', null, { 'aria-label': 'Уменьшить счёт' });
      var plus = UI.button('+', 'bracket-stepper', null, { 'aria-label': 'Увеличить счёт' });
      var wrap = UI.el('div', { className: 'bracket-stepper-control' }, [minus, input, plus]);
      function current() {
        var value = Number(input.value);
        return Number.isFinite(value) ? value : 0;
      }
      function set(value) {
        input.value = String(Math.max(0, Math.min(99, Math.round(value))));
        validate();
      }
      minus.addEventListener('click', function () { set(current() - 1); });
      plus.addEventListener('click', function () { set(current() + 1); });
      input.addEventListener('input', function () {
        if (input.value !== '') {
          var value = Number(input.value);
          if (value < 0) input.value = '0';
          if (value > 99) input.value = '99';
        }
        validate();
      });
      input.addEventListener('change', function () {
        if (input.value !== '') set(Number(input.value));
        else validate();
      });
      return { element: wrap, input: input, minus: minus, plus: plus };
    }

    function resultRow(slot, control) {
      return UI.el('div', { className: 'bracket-result-row' }, [
        UI.el('div', { className: 'bracket-result-name' }, [
          UI.el('strong', { text: UI.bracketSlotName(slot) }),
          UI.el('small', { text: UI.bracketSlotMeta(slot) })
        ]),
        control.element
      ]);
    }

    controlA = makeScoreControl(match.a, match.scoreA === null || match.scoreA === undefined ? 0 : match.scoreA);
    controlB = makeScoreControl(match.b, match.scoreB === null || match.scoreB === undefined ? 0 : match.scoreB);
    var resetButton = null;
    if (match.status === 'done' ||
      (match.scoreA !== null && match.scoreA !== undefined) ||
      (match.scoreB !== null && match.scoreB !== undefined)) {
      resetButton = UI.button('Сбросить результат', 'btn btn-danger', function () {
        App.resetMatchResult(tournamentId, round, index).catch(function (error) {
          UI.toast(UI.errorMessage(error, 'Не удалось сбросить результат'), 'error');
        });
      }, { 'data-reset-result': 'true' });
    }
    var cancelButton = UI.button('Отмена', 'btn btn-ghost', function () { modal.close(); });
    save = UI.button('Сохранить результат', 'btn btn-primary', null, { type: 'submit' });
    var resultActions = [cancelButton, save];
    if (resetButton) resultActions.unshift(resetButton);
    form.append(
      resultRow(match.a, controlA),
      resultRow(match.b, controlB),
      errorElement,
      UI.el('div', { className: 'modal-actions bracket-result-actions' }, resultActions)
    );
    var modal = UI.openModal({ title: 'Результат матча', content: form, className: 'bracket-result-modal' });
    validate();

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      validate();
      var a = readScore(controlA.input);
      var b = readScore(controlB.input);
      if (a === null || b === null || a === b || save.disabled) return;
      save.disabled = true;
      try {
        var currentBracket = await Data.brackets.get(tournamentId);
        var currentMatch = bracketApi.getMatch(currentBracket, round, index);
        if (!currentMatch || !currentMatch.a || !currentMatch.b || currentMatch.status === 'bye') {
          throw bracketError('MATCH_NOT_READY', 'Для этого матча нужны два участника');
        }
        var unchanged = currentMatch.status === 'done' && currentMatch.scoreA === a && currentMatch.scoreB === b &&
          currentMatch.winner === (a > b ? 'a' : 'b');
        if (unchanged) {
          if (modal.element.isConnected !== false) modal.close();
          return;
        }
        if (bracketApi.hasDownstreamResults(currentBracket, round, index)) {
          var accepted = await UI.confirmDialog({
            title: 'Изменить результат?',
            message: 'Результаты следующих раундов будут сброшены',
            confirmText: 'Сохранить',
            danger: true
          });
          if (!accepted) return;
        }
        var bracketSnapshot = bracketClone(currentBracket);
        var tournamentSnapshot = bracketClone(await Data.tournaments.get(tournamentId));
        bracketApi.applyResult(currentBracket, round, index, a, b);
        var finished = bracketApi.isFinished ? bracketApi.isFinished(currentBracket) : round === currentBracket.rounds.length;
        await persistBracket(tournamentId, currentBracket, finished ? 'finished' : 'live', {
          round: round, index: index, scoreA: a, scoreB: b, reset: false
        });
        if (modal.element.isConnected !== false) modal.close();
        bracketUndoToast(finished ? 'Турнир завершён!' : 'Результат матча сохранён', tournamentId, bracketSnapshot, tournamentSnapshot);
        await App.renderRoute();
      } catch (error) {
        if (modal.element.isConnected !== false) {
          errorElement.textContent = UI.errorMessage(error, 'Не удалось сохранить результат');
          errorElement.hidden = false;
          save.disabled = false;
          validate();
        } else UI.toast(UI.errorMessage(error, 'Не удалось сохранить результат'), 'error');
      }
    });
    return modal;
  };

  App.resetMatchResult = async function (tournamentId, round, index) {
    try {
      assertBracketAdmin();
      var bracket = await Data.brackets.get(tournamentId);
      var match = bracketApi.getMatch(bracket, round, index);
      if (!match || match.status === 'bye') throw bracketError('MATCH_NOT_FOUND', 'Матч не найден');
      var accepted = await UI.confirmDialog({
        title: 'Сбросить результат?',
        message: 'Результат матча и результаты следующих раундов будут удалены.',
        confirmText: 'Сбросить',
        danger: true
      });
      if (!accepted) return false;
      var bracketSnapshot = bracketClone(bracket);
      var tournamentSnapshot = bracketClone(await Data.tournaments.get(tournamentId));
      bracketApi.resetResult(bracket, round, index);
      await persistBracket(tournamentId, bracket, 'live', { round: round, index: index, reset: true });
      bracketUndoToast('Результат матча сброшен', tournamentId, bracketSnapshot, tournamentSnapshot);
      await App.renderRoute();
      return true;
    } catch (error) {
      UI.toast(UI.errorMessage(error, 'Не удалось сбросить результат'), 'error');
      return false;
    }
  };

  App.stopChampionConfetti = function () {
    if (confettiCleanup) {
      confettiCleanup();
      confettiCleanup = null;
    }
  };

  App.showChampionConfetti = function () {
    App.stopChampionConfetti();
    if (UI.prefersReducedMotion()) return;
    var canvas = UI.el('canvas', { className: 'champion-confetti', attrs: { 'aria-hidden': 'true' } });
    document.body.appendChild(canvas);
    var context = canvas.getContext && canvas.getContext('2d');
    if (!context) {
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      return;
    }
    var width = 1, height = 1, ratio = 1, frame = null, start = null, previous = null, disposed = false;
    var particles = [];
    var palette = ['#7C3AED', '#22D3EE', '#A3E635', '#FBBF24', '#E879F9'];

    function makeParticles() {
      particles = [];
      for (var index = 0; index < 120; index += 1) {
        particles.push({
          x: Math.random() * width,
          y: -20 - Math.random() * height * 0.35,
          vx: (Math.random() - 0.5) * 5,
          vy: 2 + Math.random() * 4,
          size: 4 + Math.random() * 7,
          color: palette[index % palette.length],
          rotation: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 0.25
        });
      }
    }

    function resize() {
      if (disposed) return;
      var rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width || global.innerWidth || 1);
      height = Math.max(1, rect.height || global.innerHeight || 1);
      ratio = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (!particles.length) makeParticles();
    }

    function cleanup() {
      if (disposed) return;
      disposed = true;
      if (frame !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(frame);
      global.removeEventListener('resize', resize);
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      if (confettiCleanup === cleanup) confettiCleanup = null;
    }

    function draw(timestamp) {
      if (disposed) return;
      if (start === null) { start = timestamp; previous = timestamp; }
      var delta = Math.min(34, Math.max(1, timestamp - previous));
      previous = timestamp;
      context.clearRect(0, 0, width, height);
      particles.forEach(function (particle) {
        particle.x += particle.vx * delta / 16;
        particle.y += particle.vy * delta / 16;
        particle.vy += 0.035 * delta / 16;
        particle.rotation += particle.spin * delta / 16;
        context.save();
        context.translate(particle.x, particle.y);
        context.rotate(particle.rotation);
        context.fillStyle = particle.color;
        context.fillRect(-particle.size / 2, -particle.size / 3, particle.size, particle.size * 0.66);
        context.restore();
      });
      if (timestamp - start < 2500) frame = global.requestAnimationFrame(draw);
      else cleanup();
    }

    confettiCleanup = cleanup;
    resize();
    global.addEventListener('resize', resize);
    frame = global.requestAnimationFrame(draw);
  };

  // Hero canvas: stars, an accretion ring and three Lissajous light orbs.
  App.stopHeroBackground = function () {
    if (heroCleanup) { heroCleanup(); heroCleanup = null; }
  };

  App.initHeroBackground = function () {
    App.stopHeroBackground();
    var canvas = document.getElementById('bg-canvas');
    if (!canvas) return;
    var context = canvas.getContext && canvas.getContext('2d');
    if (!context) return;
    var motionQuery = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reduced = motionQuery ? motionQuery.matches : false;
    var width = 1, height = 1, ratio = 1, frameRequest = null, running = false, disposed = false;
    var stars = [];
    function makeStars() {
      stars = [];
      for (var index = 0; index < 120; index += 1) stars.push({ x: Math.random(), y: Math.random(), radius: 0.45 + Math.random() * 1.35, seed: Math.random() * Math.PI * 2, speed: 0.45 + Math.random() * 1.2 });
    }
    function drawOrb(time, index) {
      var x = width * (0.5 + 0.37 * Math.sin(time * (0.075 + index * 0.012) + index * 2.1));
      var y = height * (0.5 + 0.31 * Math.cos(time * (0.09 + index * 0.01) + index * 1.7));
      var radius = Math.min(width, height) * (0.12 + index * 0.025);
      var colors = [['rgba(124,58,237,0.24)', 'rgba(124,58,237,0)'], ['rgba(34,211,238,0.18)', 'rgba(34,211,238,0)'], ['rgba(232,121,249,0.16)', 'rgba(232,121,249,0)']];
      var gradient = context.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, colors[index][0]); gradient.addColorStop(1, colors[index][1]);
      context.fillStyle = gradient; context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
    }
    function draw(timestamp) {
      var time = reduced ? 0 : timestamp / 1000;
      context.clearRect(0, 0, width, height);
      stars.forEach(function (star) {
        var twinkle = reduced ? 0.65 : 0.28 + 0.62 * ((Math.sin(time * star.speed + star.seed) + 1) / 2);
        context.globalAlpha = twinkle; context.fillStyle = star.seed > Math.PI ? '#22D3EE' : '#F1EEFF';
        context.beginPath(); context.arc(star.x * width, star.y * height, star.radius, 0, Math.PI * 2); context.fill();
      });
      context.globalAlpha = 1;
      var base = Math.min(width, height), centerX = width * (width < 600 ? 0.7 : 0.74), centerY = height * 0.49;
      context.save(); context.translate(centerX, centerY); context.rotate(reduced ? -0.22 : -0.22 + time * 0.035);
      var ringGradient = context.createLinearGradient(-base * 0.42, 0, base * 0.42, 0);
      ringGradient.addColorStop(0, '#7C3AED'); ringGradient.addColorStop(0.5, '#22D3EE'); ringGradient.addColorStop(1, '#E879F9');
      context.strokeStyle = ringGradient; context.lineWidth = Math.max(2, base * 0.007); context.shadowColor = '#7C3AED'; context.shadowBlur = 22;
      context.beginPath(); context.ellipse(0, 0, base * 0.34, base * 0.115, -0.18, 0, Math.PI * 2); context.stroke();
      context.globalAlpha = 0.32; context.lineWidth = 1; context.beginPath(); context.ellipse(0, 0, base * 0.39, base * 0.145, -0.18, 0, Math.PI * 2); context.stroke(); context.restore(); context.globalAlpha = 1;
      for (var index = 0; index < 3; index += 1) drawOrb(time, index);
    }
    function loop(timestamp) { if (!running || disposed) return; draw(timestamp); frameRequest = global.requestAnimationFrame(loop); }
    function stopFrame() { running = false; if (frameRequest !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(frameRequest); frameRequest = null; }
    function start() {
      if (disposed) return;
      if (reduced || document.hidden) { stopFrame(); draw(0); return; }
      if (running) return;
      running = true; frameRequest = global.requestAnimationFrame(loop);
    }
    function resize() {
      if (disposed) return;
      var rect = canvas.getBoundingClientRect(); width = Math.max(1, rect.width || canvas.clientWidth || 1); height = Math.max(1, rect.height || canvas.clientHeight || 1);
      ratio = Math.min(global.devicePixelRatio || 1, 2); canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); context.setTransform(ratio, 0, 0, ratio, 0, 0); draw(0);
    }
    function visibilityChanged() { if (document.hidden) stopFrame(); else start(); }
    function motionChanged() { reduced = motionQuery.matches; if (reduced) { stopFrame(); draw(0); } else start(); }
    makeStars(); resize(); global.addEventListener('resize', resize); document.addEventListener('visibilitychange', visibilityChanged);
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', motionChanged);
      else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(motionChanged);
    }
    heroCleanup = function () {
      disposed = true; stopFrame(); global.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', visibilityChanged);
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') motionQuery.removeEventListener('change', motionChanged);
        else if (typeof motionQuery.removeListener === 'function') motionQuery.removeListener(motionChanged);
      }
    };
    start();
  };

  async function init() {
    bindEvents(); setMobile(false); renderHeader();
    await App.renderRoute();
    startRealtimeSubscriptions();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
