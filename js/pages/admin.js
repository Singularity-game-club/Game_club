/* Administrator dashboard — read-only accounts and demo data controls. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  App.pages.admin = {
    async render() {
      var main = document.getElementById('app');
      var results = await Promise.all([
        Data.accounts.list(),
        Data.tournaments.list(),
        Data.applications.list(),
        Data.games.list()
      ]);
      var accounts = results[0];
      var tournaments = results[1];
      var applications = results[2];
      var games = results[3];
      var pending = applications.filter(function (application) { return application.status === 'pending'; }).length;
      var rows = accounts.map(function (account) {
        var role = account.role === 'admin' ? 'Администратор' : 'Игрок';
        return '<tr><td><span class="table-login">@' + UI.escapeHtml(account.login) + '</span></td><td>' + UI.escapeHtml(account.firstName + ' ' + account.lastName) + '</td><td>' + UI.escapeHtml(account.grade) + ' класс</td><td><span class="role-badge role-' + UI.escapeHtml(account.role) + '">' + role + '</span></td></tr>';
      }).join('');

      main.innerHTML = '' +
        '<section class="page-shell admin-page page-width">' +
          '<div class="page-heading admin-heading reveal"><div><span class="eyebrow">Только для администрации</span><h1 class="gradient-title">Панель администратора</h1><p>Фундамент платформы и демо-данные школы.</p></div><span class="stage-badge">Этап 1: фундамент</span></div>' +
          '<div class="stats-grid admin-stats">' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('users') + '</span><div><strong data-count="' + accounts.length + '">0</strong><span>Аккаунтов</span></div></article>' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('trophy') + '</span><div><strong data-count="' + tournaments.length + '">0</strong><span>Турниров</span></div></article>' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('calendar') + '</span><div><strong data-count="' + pending + '">0</strong><span>Заявок pending</span></div></article>' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('gamepad') + '</span><div><strong data-count="' + games.length + '">0</strong><span>Игр</span></div></article>' +
          '</div>' +
          '<section class="admin-section" aria-labelledby="accounts-title"><div class="section-heading compact reveal"><div><span class="eyebrow">Read-only</span><h2 id="accounts-title">Аккаунты</h2></div><span class="section-count">' + accounts.length + '</span></div><div class="table-wrap card reveal"><table class="accounts-table"><thead><tr><th>Логин</th><th>ФИО</th><th>Класс</th><th>Роль</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>' +
          '<section class="admin-section danger-zone card reveal"><div><span class="eyebrow">Демо-режим</span><h2>Сброс данных</h2><p>Управление турнирами, играми и заявками появится на этапах 2–4.</p></div><button type="button" class="btn btn-danger" id="reset-demo">' + UI.icon('reset') + 'Сбросить демо-данные</button></section>' +
        '</section>';

      var resetButton = main.querySelector('#reset-demo');
      resetButton.addEventListener('click', async function () {
        var accepted = await UI.confirmDialog({
          title: 'Сбросить демо-данные?',
          message: 'Все аккаунты, турниры, заявки и сетки будут заменены исходными демо-данными. Сессия будет завершена.',
          confirmText: 'Сбросить данные',
          danger: true
        });
        if (!accepted) return;
        resetButton.disabled = true;
        try {
          await Data.reset();
          UI.toast('Демо-данные сброшены', 'success');
          setTimeout(function () { global.location.reload(); }, 650);
        } catch (error) {
          resetButton.disabled = false;
          UI.toast(error.message || 'Не удалось сбросить данные', 'error');
        }
      });
      UI.initAnimations(main);
    }
  };
})(window);
