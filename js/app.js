/* Singularity Arena — hash router, application shell and hero background. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  App.state = App.state || { user: null, route: { name: 'home', path: '/' } };
  App.state.user = App.state.user || null;
  App.state.route = App.state.route || { name: 'home', path: '/' };

  var routeSequence = 0;
  var eventsBound = false;
  var heroCleanup = null;
  var mobileCloseTimer = null;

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

  function navLink(href, label, active, extraClass) {
    return '<a class="nav-link ' + (extraClass || '') + (active ? ' active' : '') + '" href="' + href + '"' + (active ? ' aria-current="page"' : '') + '>' + label + '</a>';
  }

  function navigationMarkup(mobile) {
    var route = App.state.route || { name: 'home' };
    var user = App.state.user;
    var tournamentActive = route.name === 'tournaments' || route.name === 'tournament';
    var html = navLink('#/', 'Главная', route.name === 'home', mobile ? 'mobile-nav-link' : '');
    html += navLink('#/tournaments', 'Турниры', tournamentActive, mobile ? 'mobile-nav-link' : '');
    if (user && user.role === 'admin') html += navLink('#/admin', 'Админка', route.name === 'admin', mobile ? 'mobile-nav-link' : '');
    if (user) html += navLink('#/profile', 'Кабинет', route.name === 'profile', mobile ? 'mobile-nav-link' : '');
    return html;
  }

  function userChip(user) {
    return '' +
      '<div class="user-menu">' +
        '<button type="button" class="user-chip" data-action="toggle-user-menu" aria-expanded="false" aria-haspopup="true">' +
          UI.avatar(user, 'header-avatar') +
          '<span class="user-chip-name">' + UI.escapeHtml(user.firstName) + '</span>' +
          '<span class="chip-chevron" aria-hidden="true">⌄</span>' +
        '</button>' +
        '<div class="user-dropdown" hidden>' +
          '<a href="#/profile">' + UI.icon('user') + 'Кабинет</a>' +
          '<button type="button" data-action="logout">' + UI.icon('logout') + 'Выйти</button>' +
        '</div>' +
      '</div>';
  }

  function renderHeader() {
    var desktopNav = document.getElementById('desktop-nav');
    var headerAuth = document.getElementById('header-auth');
    var mobileNav = document.getElementById('mobile-nav');
    var mobileAuth = document.getElementById('mobile-auth');
    if (!desktopNav || !headerAuth || !mobileNav || !mobileAuth) return;
    var user = App.state.user;
    desktopNav.innerHTML = navigationMarkup(false);
    mobileNav.innerHTML = navigationMarkup(true);
    if (user) {
      headerAuth.innerHTML = userChip(user);
      mobileAuth.innerHTML = '' +
        '<div class="mobile-user">' + UI.avatar(user) + '<div><strong>' + UI.escapeHtml(user.firstName + ' ' + user.lastName) + '</strong><span>@' + UI.escapeHtml(user.login) + '</span></div></div>' +
        '<button type="button" class="btn btn-ghost mobile-login-button" data-action="logout">' + UI.icon('logout') + 'Выйти</button>';
    } else {
      headerAuth.innerHTML = '<button type="button" class="btn btn-ghost login-button" data-action="login">Войти</button>';
      mobileAuth.innerHTML = '<button type="button" class="btn btn-primary mobile-login-button" data-action="login">Войти ' + UI.icon('arrow') + '</button><p class="mobile-auth-hint">Аккаунты выдаёт администрация платформы</p>';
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
    if (mobileCloseTimer) {
      clearTimeout(mobileCloseTimer);
      mobileCloseTimer = null;
    }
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

  function closeMobile() {
    setMobile(false);
  }

  function goHome() {
    if (global.location.hash === '#/' || global.location.hash === '') {
      App.renderRoute();
    } else {
      App.navigate('#/');
    }
  }

  async function logout() {
    try {
      await Auth.logout();
    } catch (error) {
      UI.toast(error.message || 'Не удалось выйти', 'error');
      return;
    }
    App.state.user = null;
    closeMobile();
    closeUserDropdown();
    renderHeader();
    UI.toast('Вы вышли', 'info');
    goHome();
  }

  function openLogin(options) {
    options = options || {};
    var redirect = options.redirect || null;
    var content = '' +
      '<form id="login-form" class="login-form" novalidate>' +
        '<div class="form-field"><label for="login-input">Логин</label><input id="login-input" name="login" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required autofocus></div>' +
        '<div class="form-field"><label for="password-input">Пароль</label><div class="password-input-wrap"><input id="password-input" name="password" type="password" autocomplete="current-password" required><button type="button" class="eye-toggle" aria-label="Показать пароль" aria-pressed="false">' + UI.icon('eye') + '</button></div></div>' +
        '<p class="login-error" id="login-error" role="alert" hidden>Неверный логин или пароль</p>' +
        '<button type="submit" class="btn btn-primary btn-large login-submit">Войти ' + UI.icon('arrow') + '</button>' +
        '<p class="login-hint">Аккаунты выдаёт администрация платформы</p>' +
      '</form>';
    var modal = UI.openModal({ title: 'Вход в Singularity Arena', content: content, className: 'login-modal' });
    var form = modal.element.querySelector('#login-form');
    var loginInput = form.elements.login;
    var passwordInput = form.elements.password;
    var errorElement = form.querySelector('#login-error');
    var submit = form.querySelector('.login-submit');
    var eyeButton = form.querySelector('.eye-toggle');

    eyeButton.addEventListener('click', function () {
      var show = passwordInput.type === 'password';
      passwordInput.type = show ? 'text' : 'password';
      eyeButton.setAttribute('aria-pressed', String(show));
      eyeButton.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
      eyeButton.innerHTML = UI.icon(show ? 'eyeOff' : 'eye');
      passwordInput.focus();
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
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
        errorElement.textContent = error.code === 'INVALID_CREDENTIALS' ? 'Неверный логин или пароль' : (error.message || 'Не удалось войти');
        errorElement.hidden = false;
        form.classList.remove('shake');
        void form.offsetWidth;
        form.classList.add('shake');
        passwordInput.focus();
        passwordInput.select();
      } finally {
        if (modal.element.isConnected) {
          submit.disabled = false;
          submit.innerHTML = 'Войти ' + UI.icon('arrow');
        }
      }
    });
    setTimeout(function () { loginInput.focus(); }, 0);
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
      if (action === 'logout') {
        event.preventDefault();
        logout();
        return;
      }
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
      if (action === 'close-mobile') {
        event.preventDefault();
        closeMobile();
        return;
      }
      if (action === 'stage2-apply') {
        event.preventDefault();
        UI.toast('Заявки откроются на этапе 2', 'info');
        return;
      }
      if (action === 'retry') {
        event.preventDefault();
        App.renderRoute();
        return;
      }
    }
    var scrollLink = event.target.closest('[data-scroll-to]');
    if (scrollLink) {
      event.preventDefault();
      var id = scrollLink.getAttribute('data-scroll-to');
      if (currentPath() !== '/') {
        App.navigate('#/');
        setTimeout(function () { scrollToSection(id); }, 350);
      } else {
        scrollToSection(id);
      }
      return;
    }
    if (!event.target.closest('.user-menu')) closeUserDropdown();
  }

  function handleGlobalKeydown(event) {
    if (event.key === 'Escape') {
      closeMobile();
      closeUserDropdown();
    }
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
    main.innerHTML = '<section class="page-shell page-width"><div class="error-page">' + UI.emptyState('!', 'Что-то пошло не так', error && error.message ? error.message : 'Попробуйте обновить страницу.', '<button type="button" class="btn btn-primary" data-action="retry">Повторить</button>') + '</div></section>';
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
      if (typeof global.scrollTo === 'function') {
        global.scrollTo({ top: 0, behavior: 'auto' });
      }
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

  // Hero canvas: stars, an accretion ring and three Lissajous light orbs.
  App.stopHeroBackground = function () {
    if (heroCleanup) {
      heroCleanup();
      heroCleanup = null;
    }
  };

  App.initHeroBackground = function () {
    App.stopHeroBackground();
    var canvas = document.getElementById('bg-canvas');
    if (!canvas) return;
    var context = canvas.getContext && canvas.getContext('2d');
    if (!context) return;
    var motionQuery = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var reduced = motionQuery ? motionQuery.matches : false;
    var width = 1;
    var height = 1;
    var ratio = 1;
    var frameRequest = null;
    var running = false;
    var stars = [];
    var disposed = false;

    function makeStars() {
      stars = [];
      for (var index = 0; index < 120; index += 1) {
        stars.push({
          x: Math.random(),
          y: Math.random(),
          radius: 0.45 + Math.random() * 1.35,
          seed: Math.random() * Math.PI * 2,
          speed: 0.45 + Math.random() * 1.2
        });
      }
    }

    function drawOrb(time, index) {
      var x = width * (0.5 + 0.37 * Math.sin(time * (0.075 + index * 0.012) + index * 2.1));
      var y = height * (0.5 + 0.31 * Math.cos(time * (0.09 + index * 0.01) + index * 1.7));
      var radius = Math.min(width, height) * (0.12 + index * 0.025);
      var colors = [
        ['rgba(124,58,237,0.24)', 'rgba(124,58,237,0)'],
        ['rgba(34,211,238,0.18)', 'rgba(34,211,238,0)'],
        ['rgba(232,121,249,0.16)', 'rgba(232,121,249,0)']
      ];
      var gradient = context.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, colors[index][0]);
      gradient.addColorStop(1, colors[index][1]);
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }

    function draw(timestamp) {
      var time = reduced ? 0 : timestamp / 1000;
      context.clearRect(0, 0, width, height);
      stars.forEach(function (star) {
        var twinkle = reduced ? 0.65 : 0.28 + 0.62 * ((Math.sin(time * star.speed + star.seed) + 1) / 2);
        context.globalAlpha = twinkle;
        context.fillStyle = star.seed > Math.PI ? '#22D3EE' : '#F1EEFF';
        context.beginPath();
        context.arc(star.x * width, star.y * height, star.radius, 0, Math.PI * 2);
        context.fill();
      });
      context.globalAlpha = 1;
      var base = Math.min(width, height);
      var centerX = width * (width < 600 ? 0.7 : 0.74);
      var centerY = height * 0.49;
      context.save();
      context.translate(centerX, centerY);
      context.rotate(reduced ? -0.22 : -0.22 + time * 0.035);
      var ringGradient = context.createLinearGradient(-base * 0.42, 0, base * 0.42, 0);
      ringGradient.addColorStop(0, '#7C3AED');
      ringGradient.addColorStop(0.5, '#22D3EE');
      ringGradient.addColorStop(1, '#E879F9');
      context.strokeStyle = ringGradient;
      context.lineWidth = Math.max(2, base * 0.007);
      context.shadowColor = '#7C3AED';
      context.shadowBlur = 22;
      context.beginPath();
      context.ellipse(0, 0, base * 0.34, base * 0.115, -0.18, 0, Math.PI * 2);
      context.stroke();
      context.globalAlpha = 0.32;
      context.lineWidth = 1;
      context.beginPath();
      context.ellipse(0, 0, base * 0.39, base * 0.145, -0.18, 0, Math.PI * 2);
      context.stroke();
      context.restore();
      context.globalAlpha = 1;
      for (var index = 0; index < 3; index += 1) drawOrb(time, index);
    }

    function loop(timestamp) {
      if (!running || disposed) return;
      draw(timestamp);
      frameRequest = global.requestAnimationFrame(loop);
    }

    function stopFrame() {
      running = false;
      if (frameRequest !== null && global.cancelAnimationFrame) global.cancelAnimationFrame(frameRequest);
      frameRequest = null;
    }

    function start() {
      if (disposed) return;
      if (reduced || document.hidden) {
        stopFrame();
        draw(0);
        return;
      }
      if (running) return;
      running = true;
      frameRequest = global.requestAnimationFrame(loop);
    }

    function resize() {
      if (disposed) return;
      var rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width || canvas.clientWidth || 1);
      height = Math.max(1, rect.height || canvas.clientHeight || 1);
      ratio = Math.min(global.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw(0);
    }

    function visibilityChanged() {
      if (document.hidden) stopFrame();
      else start();
    }

    function motionChanged() {
      reduced = motionQuery.matches;
      if (reduced) {
        stopFrame();
        draw(0);
      } else start();
    }

    makeStars();
    resize();
    global.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', visibilityChanged);
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', motionChanged);
      else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(motionChanged);
    }
    heroCleanup = function () {
      disposed = true;
      stopFrame();
      global.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibilityChanged);
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') motionQuery.removeEventListener('change', motionChanged);
        else if (typeof motionQuery.removeListener === 'function') motionQuery.removeListener(motionChanged);
      }
    };
    start();
  };

  async function init() {
    bindEvents();
    setMobile(false);
    renderHeader();
    await App.renderRoute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
