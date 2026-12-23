/* Full tournament details, participants, moderation and stage-3 bracket teaser. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  function metaItem(iconName, label, value, progress) {
    var content = UI.el('span', {}, [UI.el('small', { text: label }), UI.el('strong', { text: value })]);
    if (progress) content.appendChild(progress);
    return UI.el('div', { className: 'meta-item' }, [UI.icon(iconName), content]);
  }

  function rosterChips(roster) {
    var list = UI.el('div', { className: 'roster-chips' });
    String(roster || '').split(',').map(function (name) { return name.trim(); }).filter(Boolean).forEach(function (name) {
      list.appendChild(UI.el('span', { className: 'roster-chip', text: name }));
    });
    return list;
  }

  function participantItem(application, account, format) {
    if (format !== '1v1' && application.teamName) {
      return UI.el('li', { className: 'team-participant' }, [
        UI.el('div', { className: 'team-participant-heading' }, [
          UI.el('span', { className: 'team-emoji', text: '🛡️', attrs: { 'aria-hidden': 'true' } }),
          UI.el('strong', { text: application.teamName })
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
      UI.el('div', { className: 'moderation-person' }, [
        UI.el('strong', { text: person.firstName + ' ' + person.lastName }),
        UI.el('span', { text: person.grade + ' класс' + (application.teamName ? ' · ' + application.teamName : '') })
      ]),
      actions
    ]);
  }

  App.pages.tournament = {
    async render(context) {
      var params = context && context.params ? context.params : (context || {});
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
      var results = await Promise.all([
        Data.games.get(tournament.gameId),
        Data.applications.list({ tournamentId: tournament.id }),
        Data.accounts.list()
      ]);
      var game = results[0] || { name: 'Игра', emoji: '🎮', color: '#7C3AED' };
      var applications = results[1], accounts = results[2];
      var user = context && context.user ? context.user : (App.state ? App.state.user : null);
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

      var actionCard = UI.el('article', { className: 'detail-card apply-card card reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Участие' }),
        UI.el('h2', { text: 'Забронируй место' }),
        UI.tournamentAction(tournament, user, applications, approved.length, {
          onLogin: function () { App.requestApplication(tournament.id); },
          onApply: function () { App.openApplication(tournament.id); },
          onWithdraw: function (application) { App.withdrawApplication(application); }
        })
      ]);
      var sidebar = UI.el('aside', { className: 'detail-sidebar' }, [actionCard]);
      sidebar.appendChild(UI.el('article', { className: 'detail-card card reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Правила арены' }),
        UI.el('h3', { text: 'Исключение после поражения' }),
        UI.el('p', { text: 'Один проигрыш — и ты вне сетки. Удачи!' })
      ]));
      if (tournament.status === 'live' || tournament.status === 'finished') {
        sidebar.appendChild(UI.el('article', { className: 'bracket-teaser card reveal' }, [
          UI.icon('grid'),
          UI.el('div', {}, [UI.el('h2', { text: 'Сетка' }), UI.el('p', { text: 'Турнирная сетка появится на этапе 3' })])
        ]));
      }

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
      var page = UI.el('section', { className: 'page-shell tournament-detail page-width' }, [
        back, hero, meta, layout,
        UI.el('p', { className: 'application-total', text: 'Всего заявок на турнир: ' + applications.length })
      ]);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
    }
  };
})(window);
