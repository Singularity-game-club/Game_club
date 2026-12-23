/* Tournament detail — stage 1 preview with approved participants. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  App.pages.tournament = {
    async render(context) {
      var params = context && context.params ? context.params : (context || {});
      var main = document.getElementById('app');
      var tournament = await Data.tournaments.get(params.id);
      if (!tournament) {
        main.innerHTML = '<section class="page-shell page-width">' + UI.emptyState('◇', 'Турнир не найден', 'Возможно, ссылка устарела или данные были сброшены.', '<a class="btn btn-primary" href="#/tournaments">К каталогу</a>') + '</section>';
        UI.initAnimations(main);
        return;
      }
      var results = await Promise.all([
        Data.games.get(tournament.gameId),
        Data.applications.list({ tournamentId: tournament.id, status: 'approved' }),
        Data.applications.list({ tournamentId: tournament.id })
      ]);
      var game = results[0] || { name: 'Игра', emoji: '🎮', color: '#7C3AED' };
      var approved = results[1];
      var allApplications = results[2];
      var user = App.state ? App.state.user : null;
      var participants = await Promise.all(approved.map(async function (application) {
        var account = await Data.accounts.get(application.accountLogin);
        return { application: application, account: account };
      }));
      var maxSlots = Number(tournament.maxSlots) || 0;
      var approvedCount = Math.min(approved.length, maxSlots || approved.length);
      var percent = maxSlots ? Math.min(100, Math.round((approvedCount / maxSlots) * 100)) : 0;
      var color = UI.safeColor(game.color, '#7C3AED');
      var participantHtml = participants.map(function (item) {
        var application = item.application;
        if (item.account) {
          return '<li class="participant-item">' + UI.avatar(item.account) + '<div><strong>' + UI.escapeHtml(item.account.firstName + ' ' + item.account.lastName) + '</strong><span>' + UI.escapeHtml(item.account.grade) + ' класс · @' + UI.escapeHtml(item.account.login) + '</span></div></li>';
        }
        return '<li class="participant-item">' + UI.avatar({ name: application.teamName || application.accountLogin }) + '<div><strong>' + UI.escapeHtml(application.teamName || application.accountLogin) + '</strong><span>' + UI.escapeHtml(application.roster || 'Участник команды') + '</span></div></li>';
      }).join('');
      if (!participantHtml) {
        participantHtml = '<li class="participants-empty">Одобренных участников пока нет. Следите за регистрацией.</li>';
      }

      var applyButton = '';
      var applyReason = '';
      var tournamentHash = '#/tournament/' + encodeURIComponent(tournament.id);
      if (tournament.status === 'registration') {
        if (!user) {
          applyButton = '<button type="button" class="btn btn-primary btn-large" data-action="login" data-redirect="' + UI.escapeHtml(tournamentHash) + '">Подать заявку ' + UI.icon('arrow') + '</button>';
          applyReason = 'Войдите, чтобы продолжить подачу заявки.';
        } else {
          applyButton = '<button type="button" class="btn btn-primary btn-large" data-action="stage2-apply">Подать заявку ' + UI.icon('arrow') + '</button>';
          applyReason = 'Приём заявок откроется на этапе 2.';
        }
      } else {
        var reasons = {
          soon: 'Регистрация откроется ближе к началу турнира.',
          live: 'Регистрация на этот турнир закрыта.',
          finished: 'Турнир завершён. Спасибо за игру!'
        };
        applyButton = '<button type="button" class="btn btn-primary btn-large" disabled>Подать заявку</button>';
        applyReason = reasons[tournament.status] || 'Заявки временно недоступны.';
      }
      var adminNote = user && user.role === 'admin'
        ? '<div class="admin-note">' + UI.icon('shield') + '<span>Управление турнирами появится на этапе 2</span></div>'
        : '';

      main.innerHTML = '' +
        '<section class="page-shell tournament-detail page-width">' +
          '<a class="back-link" href="#/tournaments">' + UI.icon('arrow') + 'Все турниры</a>' +
          '<div class="tournament-detail-hero card reveal" style="--game-color:' + color + '">' +
            '<div class="detail-cover"><span class="detail-emoji" aria-hidden="true">' + UI.escapeHtml(game.emoji) + '</span><span class="cover-orbit" aria-hidden="true"></span></div>' +
            '<div class="detail-heading"><div class="card-topline">' + UI.statusBadge(tournament.status) + '<span class="format-label">' + UI.escapeHtml(tournament.format) + '</span></div><h1 class="gradient-title">' + UI.escapeHtml(tournament.title) + '</h1><p class="detail-game">' + UI.escapeHtml(game.emoji) + ' ' + UI.escapeHtml(game.name) + '</p></div>' +
          '</div>' +
          '<div class="detail-layout">' +
            '<div class="detail-main">' +
              '<article class="detail-card card reveal"><span class="eyebrow">О турнире</span><h2>Описание</h2><p class="detail-description">' + UI.escapeHtml(tournament.description) + '</p><div class="detail-facts"><div>' + UI.icon('calendar') + '<span><small>Дата</small><strong>' + UI.escapeHtml(UI.formatDateTime(tournament.startDate)) + '</strong></span></div><div>' + UI.icon('gamepad') + '<span><small>Формат</small><strong>' + UI.escapeHtml(tournament.format) + '</strong></span></div><div>' + UI.icon('trophy') + '<span><small>Приз</small><strong>' + UI.escapeHtml(tournament.prize) + '</strong></span></div></div></article>' +
              '<article class="detail-card card reveal"><div class="section-heading compact"><div><span class="eyebrow">Состав арены</span><h2>Одобренные участники</h2></div><span class="slot-count">' + approvedCount + ' / ' + maxSlots + '</span></div><div class="slots-progress detail-progress" role="progressbar" aria-label="Занятые слоты" aria-valuemin="0" aria-valuemax="' + maxSlots + '" aria-valuenow="' + approvedCount + '"><span style="width:' + percent + '%"></span></div><ul class="participants-list">' + participantHtml + '</ul></article>' +
            '</div>' +
            '<aside class="detail-sidebar">' +
              '<article class="detail-card apply-card card reveal"><span class="eyebrow">Участие</span><h2>Забронируй место</h2><p>' + UI.escapeHtml(applyReason) + '</p>' + applyButton + adminNote + '</article>' +
              '<article class="detail-card card reveal"><span class="eyebrow">Правила арены</span><h3>Single elimination</h3><p>Один проигрыш — и ты вне сетки. Удачи!</p></article>' +
            '</aside>' +
          '</div>' +
          '<p class="application-total">Всего заявок на турнир: ' + allApplications.length + '</p>' +
        '</section>';
      UI.initAnimations(main);
    }
  };
})(window);
