/* Personal cabinet: identity, applications and password change. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  App.pages.profile = {
    async render() {
      var main = document.getElementById('app');
      var user = App.state ? App.state.user : null;
      if (!user) return;
      var results = await Promise.all([
        Data.applications.list({ accountLogin: user.login }),
        Data.tournaments.list(),
        Data.games.list()
      ]);
      var applications = results[0].slice().sort(function (a, b) {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
      var tournaments = results[1];
      var games = results[2];
      var tournamentMap = {};
      var gameMap = {};
      tournaments.forEach(function (tournament) { tournamentMap[tournament.id] = tournament; });
      games.forEach(function (game) { gameMap[game.id] = game; });
      var roleLabel = user.role === 'admin' ? 'Администратор' : 'Игрок';
      var applicationHtml = applications.map(function (application) {
        var tournament = tournamentMap[application.tournamentId];
        var game = tournament ? gameMap[tournament.gameId] : null;
        if (!tournament) {
          return '<li class="application-item card"><div><strong>Турнир недоступен</strong><span>Данные турнира были удалены</span></div>' + UI.statusBadge(application.status) + '</li>';
        }
        return '<li class="application-item card"><a href="#/tournament/' + encodeURIComponent(tournament.id) + '"><div class="application-game">' + UI.escapeHtml(game ? game.emoji : '🎮') + ' ' + UI.escapeHtml(game ? game.name : 'Игра') + '</div><strong>' + UI.escapeHtml(tournament.title) + '</strong><span>' + UI.escapeHtml(tournament.format) + ' · ' + UI.escapeHtml(UI.formatDate(tournament.startDate)) + '</span></a>' + UI.statusBadge(application.status) + '</li>';
      }).join('');
      if (!applicationHtml) {
        applicationHtml = '<li class="empty-state card compact-empty"><div class="empty-state-icon" aria-hidden="true">◇</div><h3>Вы ещё не подавали заявок</h3><p>Выберите турнир и забронируйте место на арене.</p><a class="btn btn-primary" href="#/tournaments">К турнирам ' + UI.icon('arrow') + '</a></li>';
      }

      main.innerHTML = '' +
        '<section class="page-shell profile-page page-width">' +
          '<div class="page-heading reveal"><span class="eyebrow">Личный кабинет</span><h1 class="gradient-title">Профиль</h1></div>' +
          '<article class="profile-card card reveal">' +
            UI.avatar(user, 'profile-avatar') +
            '<div class="profile-identity"><div class="profile-name-row"><h2>' + UI.escapeHtml(user.firstName + ' ' + user.lastName) + '</h2><span class="role-badge role-' + UI.escapeHtml(user.role) + '">' + roleLabel + '</span></div><p>' + UI.escapeHtml(user.grade) + ' класс</p><span class="profile-login">@' + UI.escapeHtml(user.login) + '</span></div>' +
            '<button type="button" class="btn btn-danger btn-ghost profile-logout" data-action="logout">' + UI.icon('logout') + 'Выйти</button>' +
          '</article>' +
          '<div class="profile-layout">' +
            '<section class="profile-section" aria-labelledby="applications-title"><div class="section-heading compact reveal"><div><span class="eyebrow">Твоя арена</span><h2 id="applications-title">Мои заявки</h2></div><span class="section-count">' + applications.length + '</span></div><ul class="applications-list">' + applicationHtml + '</ul></section>' +
            '<section class="profile-section" aria-labelledby="password-title"><div class="section-heading compact reveal"><div><span class="eyebrow">Безопасность</span><h2 id="password-title">Смена пароля</h2></div></div><form id="password-form" class="password-form card reveal" novalidate><div class="form-field"><label for="old-password">Старый пароль</label><input id="old-password" name="oldPassword" type="password" autocomplete="current-password" required></div><div class="form-field"><label for="new-password">Новый пароль</label><input id="new-password" name="newPassword" type="password" autocomplete="new-password" minlength="6" required><small>Не менее 6 символов</small></div><div class="form-field"><label for="confirm-password">Подтверждение</label><input id="confirm-password" name="confirmation" type="password" autocomplete="new-password" minlength="6" required></div><p class="form-error" id="password-error" role="alert" hidden></p><button type="submit" class="btn btn-primary">Сохранить пароль</button></form></section>' +
          '</div>' +
        '</section>';

      var form = main.querySelector('#password-form');
      var errorElement = main.querySelector('#password-error');
      function showError(message) {
        errorElement.textContent = message;
        errorElement.hidden = false;
      }
      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        errorElement.hidden = true;
        var oldPassword = form.elements.oldPassword.value;
        var newPassword = form.elements.newPassword.value;
        var confirmation = form.elements.confirmation.value;
        if (!oldPassword || !newPassword || !confirmation) {
          showError('Заполните все поля.');
          return;
        }
        if (newPassword.length < 6) {
          showError('Новый пароль должен содержать не менее 6 символов.');
          return;
        }
        if (newPassword !== confirmation) {
          showError('Пароли не совпадают.');
          return;
        }
        var submit = form.querySelector('button[type="submit"]');
        submit.disabled = true;
        submit.textContent = 'Сохраняю…';
        try {
          await Auth.changePassword(oldPassword, newPassword, confirmation);
          form.reset();
          UI.toast('Пароль успешно изменён', 'success');
        } catch (error) {
          showError(error.message || 'Не удалось изменить пароль');
        } finally {
          submit.disabled = false;
          submit.textContent = 'Сохранить пароль';
        }
      });
      UI.initAnimations(main);
    }
  };
})(window);
