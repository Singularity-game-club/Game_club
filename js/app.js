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
  var heroCleanup = null;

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
    if (parts.length === 1 && parts[0] === 'profile') return { name: 'profile', path: path, params: {} };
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
    var tournamentActive = route.name === 'tournaments' || route.name === 'tournament';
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
      headerAuth.appendChild(UI.el('button', {
        className: 'btn btn-ghost login-button', text: 'Войти', attrs: { type: 'button', 'data-action': 'login' }
      }));
      mobileAuth.append(
        UI.el('button', { className: 'btn btn-primary mobile-login-button', attrs: { type: 'button', 'data-action': 'login' } }, ['Войти ', UI.icon('arrow')]),
        UI.el('p', { className: 'mobile-auth-hint', text: 'Аккаунты выдаёт администрация платформы' })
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
      UI.el('p', { className: 'login-hint', text: 'Аккаунты выдаёт администрация платформы' })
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
    setTimeout(function () { loginInput.focus(); }, 0);
  }

  function requestApplication(tournamentId) {
    if (!tournamentId) return;
    if (!App.state.user) {
      App.state.pendingAction = { type: 'apply', tournamentId: tournamentId };
      openLogin({ redirect: global.location.hash || '#/' });
      return;
    }
    App.openApplication(tournamentId);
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
    var mine = applications.find(function (application) {
      return application.accountLogin === user.login && (application.status === 'pending' || application.status === 'approved');
    });
    if (mine) return 'У вас уже есть активная заявка на этот турнир';
    if (tournament.status === 'soon') return 'Регистрация скоро откроется';
    if (tournament.status === 'live') return 'Регистрация на этот турнир закрыта';
    if (tournament.status === 'finished') return 'Турнир завершён';
    var approved = applications.filter(function (application) { return application.status === 'approved'; }).length;
    if (approved >= Number(tournament.maxSlots)) return 'Все слоты заняты';
    return '';
  }

  async function openApplication(tournamentId) {
    var user = App.state.user;
    if (!user) { requestApplication(tournamentId); return; }
    var tournament = await Data.tournaments.get(tournamentId);
    if (!tournament) { UI.toast('Турнир не найден', 'error'); return; }
    var applications = await Data.applications.list({ tournamentId: tournamentId });
    var blocked = applicationError(tournament, user, applications);
    if (blocked) { UI.toast(blocked, blocked === 'Все слоты заняты' ? 'error' : 'info'); return; }
    var form = UI.el('form', { className: 'application-form', attrs: { novalidate: 'novalidate' } });
    var errorElement = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var teamInput = null;
    var rosterInput = null;
    var teamError = null;
    var rosterError = null;
    if (tournament.format === '1v1') {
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
    var submit = UI.button(tournament.format === '1v1' ? 'Подать заявку' : 'Отправить заявку', 'btn btn-primary btn-large', null, { type: 'submit' });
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
      if (approved >= Number(tournament.maxSlots)) { UI.toast('Все слоты заняты', 'error'); return false; }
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
    if (typeof App.stopHeroBackground === 'function') App.stopHeroBackground();
    closeMobile();
    closeUserDropdown();
    var route = parseRoute();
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
    bindEvents(); setMobile(false); renderHeader(); await App.renderRoute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
