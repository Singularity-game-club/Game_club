/* Personal cabinet with applications, invitations and password management. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var profileState = { tab: 'applications' };
  var profileTimer = null;

  App.stopProfileView = function () {
    if (profileTimer) {
      global.clearInterval(profileTimer);
      profileTimer = null;
    }
  };

  function rosterChips(roster) {
    return UI.rosterChips(roster);
  }

  function passwordField(labelText, id, name, autocomplete) {
    var input = UI.el('input', { attrs: { id: id, name: name, type: 'password', autocomplete: autocomplete, required: 'required' } });
    if (name !== 'oldPassword') input.setAttribute('minlength', '6');
    return {
      input: input,
      field: UI.el('div', { className: 'form-field' }, [UI.el('label', { attrs: { for: id }, text: labelText }), input])
    };
  }

  function invitationCard(invitation) {
    var isPending = invitation.status === 'pending';
    var actions = UI.el('div', { className: 'moderation-actions' });
    if (isPending) {
      actions.append(
        UI.button('Принять', 'btn btn-primary btn-small', function () { App.respondInvitation(invitation, true); }, { 'data-accept-invitation': invitation.id }),
        UI.button('Отклонить', 'btn btn-ghost btn-small', function () { App.respondInvitation(invitation, false); }, { 'data-reject-invitation': invitation.id })
      );
    }
    var teamHref = invitation.teamId ? '#/team/' + encodeURIComponent(invitation.teamId) : '#/tournaments';
    var tournamentHref = invitation.tournamentId ? '#/tournament/' + encodeURIComponent(invitation.tournamentId) : '#/tournaments';
    return UI.el('article', { className: 'invitation-item card', dataset: { invitationId: invitation.id } }, [
      UI.el('div', { className: 'invitation-person' }, [
        UI.avatar({ login: invitation.invitedLogin, firstName: invitation.invitedLogin, lastName: '' }),
        UI.el('div', {}, [
          UI.el('strong', { text: invitation.teamName || 'Команда' }),
          UI.el('span', { text: invitation.tournamentTitle || 'Турнир' })
        ])
      ]),
      UI.el('div', { className: 'invitation-meta' }, [
        App.teamUtils ? App.teamUtils.statusBadge(invitation.status) : UI.statusBadge(invitation.status),
        isPending ? UI.el('small', { className: 'invitation-timer', dataset: { profileExpiry: invitation.expiresAt }, text: App.teamUtils ? App.teamUtils.remainingText(invitation.expiresAt) : '' }) : null
      ]),
      invitation.reason ? UI.el('p', { className: 'invitation-reason', text: invitation.reason }) : null,
      UI.el('div', { className: 'invitation-links' }, [
        UI.link('Команда', teamHref, 'link-button'),
        UI.link('Турнир', tournamentHref, 'link-button')
      ]),
      actions
    ]);
  }

  function startProfileTimer() {
    var refreshing = false;
    function tick() {
      if (refreshing) return;
      var expired = false;
      document.querySelectorAll('[data-profile-expiry]').forEach(function (node) {
        var value = node.getAttribute('data-profile-expiry');
        if (App.teamUtils) node.textContent = App.teamUtils.remainingText(value);
        if (new Date(value).getTime() <= Date.now()) expired = true;
      });
      if (expired) {
        refreshing = true;
        Promise.resolve(Data.invitations.expire()).then(function () { return App.renderRoute(); }).catch(function () { refreshing = false; });
      }
    }
    tick();
    profileTimer = global.setInterval(tick, 1000);
  }

  App.pages.profile = {
    async render() {
      App.stopProfileView();
      var main = document.getElementById('app');
      var user = App.state ? App.state.user : null;
      if (!user) return;
      var results = await Promise.all([
        Data.applications.list({ accountLogin: user.login }),
        Data.tournaments.list(),
        Data.games.list(),
        Data.invitations.list({ playerLogin: user.login })
      ]);
      var applications = results[0].slice().sort(function (a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); });
      var tournaments = results[1], games = results[2], invitations = results[3];
      invitations.sort(function (a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); });
      var tournamentMap = {}, gameMap = {};
      tournaments.forEach(function (tournament) { tournamentMap[tournament.id] = tournament; });
      games.forEach(function (game) { gameMap[game.id] = game; });
      var roleLabel = user.role === 'admin' ? 'Администратор' : 'Игрок';

      var list = UI.el('ul', { className: 'applications-list' });
      applications.forEach(function (application) {
        var tournament = tournamentMap[application.tournamentId];
        var game = tournament ? gameMap[tournament.gameId] : null;
        var href = tournament ? '#/tournament/' + encodeURIComponent(tournament.id) : '#/tournaments';
        var content = UI.el('a', { className: 'application-main', attrs: { href: href } }, [
          UI.el('span', { className: 'application-game', text: (game ? game.emoji + ' ' : '') + (game ? game.name : 'Игра') }),
          UI.el('strong', { text: tournament ? tournament.title : 'Турнир недоступен' }),
          UI.el('span', { text: tournament ? tournament.format + ' · ' + UI.formatDate(tournament.startDate) : 'Данные турнира были удалены' })
        ]);
        if (application.teamName) {
          var teamContent = UI.el('div', { className: 'application-team' }, [
            application.teamId ? UI.link(application.teamName, '#/team/' + encodeURIComponent(application.teamId), 'team-profile-link') : UI.el('strong', { text: application.teamName }),
            rosterChips(application.roster)
          ]);
          content.appendChild(teamContent);
        }
        var actions = UI.el('div', { className: 'application-actions' });
        if (application.status === 'pending') {
          actions.appendChild(UI.button('Отозвать', 'btn btn-ghost btn-small', function () {
            App.withdrawApplication(application).catch(function (error) {
              UI.toast(UI.errorMessage(error, 'Не удалось отозвать заявку'), 'error');
            });
          }));
        } else if (application.status === 'rejected') {
          actions.append(
            UI.el('span', { className: 'reapply-hint', text: 'Можно подать снова' }),
            UI.link('К турниру', href, 'btn btn-ghost btn-small')
          );
        } else if (tournament) actions.appendChild(UI.link('К турниру', href, 'btn btn-ghost btn-small'));
        list.appendChild(UI.el('li', { className: 'application-item card' }, [content, UI.statusBadge(application.status), actions]));
      });
      if (!applications.length) {
        list.appendChild(UI.el('li', { className: 'empty-state card compact-empty' }, [
          UI.el('div', { className: 'empty-state-icon', text: '◇', attrs: { 'aria-hidden': 'true' } }),
          UI.el('h3', { text: 'Вы ещё не подавали заявок' }),
          UI.el('p', { text: 'Выберите турнир и забронируйте место на арене.' }),
          UI.link('К турнирам', '#/tournaments', 'btn btn-primary')
        ]));
      }

      var applicationsPanel = UI.el('section', { className: 'profile-section', attrs: { 'aria-labelledby': 'applications-title' } }, [
        UI.el('div', { className: 'section-heading compact reveal' }, [
          UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Твоя арена' }), UI.el('h2', { text: 'Мои заявки', attrs: { id: 'applications-title' } })]),
          UI.el('span', { className: 'section-count', text: applications.length })
        ]),
        list
      ]);
      var invitationList = UI.el('div', { className: 'invitation-list' });
      if (invitations.length) invitations.forEach(function (invitation) { invitationList.appendChild(invitationCard(invitation)); });
      else invitationList.appendChild(UI.el('p', { className: 'moderation-empty', text: 'Приглашений пока нет' }));
      var invitationsPanel = UI.el('section', { className: 'profile-section', attrs: { 'aria-labelledby': 'invitations-title' } }, [
        UI.el('div', { className: 'section-heading compact reveal' }, [
          UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Команды' }), UI.el('h2', { text: 'Приглашения', attrs: { id: 'invitations-title' } })]),
          UI.el('span', { className: 'section-count', text: invitations.length })
        ]),
        invitationList
      ]);
      var tabPanel = UI.el('div', { className: 'profile-tab-panel', attrs: { id: 'profile-tabpanel', role: 'tabpanel' } });
      var tabs = UI.tabBar([
        { id: 'applications', label: 'Мои заявки' },
        { id: 'invitations', label: 'Приглашения' }
      ], profileState.tab, function (tab) {
        profileState.tab = tab;
        drawTab();
      }, { idPrefix: 'profile-tab', panelId: 'profile-tabpanel', label: 'Разделы личного кабинета' });
      function drawTab() {
        UI.clear(tabPanel);
        tabPanel.setAttribute('aria-labelledby', 'profile-tab-' + profileState.tab);
        tabPanel.appendChild(profileState.tab === 'invitations' ? invitationsPanel : applicationsPanel);
      }
      drawTab();

      var oldField = passwordField('Старый пароль', 'old-password', 'oldPassword', 'current-password');
      var newField = passwordField('Новый пароль', 'new-password', 'newPassword', 'new-password');
      var confirmField = passwordField('Подтверждение', 'confirm-password', 'confirmation', 'new-password');
      newField.field.appendChild(UI.el('small', { text: 'Не менее 6 символов' }));
      var passwordError = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
      var passwordSubmit = UI.button('Сохранить пароль', 'btn btn-primary', null, { type: 'submit' });
      var passwordForm = UI.el('form', { className: 'password-form card reveal', attrs: { novalidate: 'novalidate' } }, [
        oldField.field, newField.field, confirmField.field, passwordError, passwordSubmit
      ]);
      passwordForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        passwordError.hidden = true;
        var oldPassword = oldField.input.value, newPassword = newField.input.value, confirmation = confirmField.input.value;
        function showError(message) { passwordError.textContent = message; passwordError.hidden = false; }
        if (!oldPassword || !newPassword || !confirmation) { showError('Заполните все поля.'); return; }
        if (newPassword.length < 6) { showError('Новый пароль должен содержать не менее 6 символов.'); return; }
        if (newPassword !== confirmation) { showError('Пароли не совпадают.'); return; }
        passwordSubmit.disabled = true;
        passwordSubmit.textContent = 'Сохраняю…';
        try {
          await Auth.changePassword(oldPassword, newPassword, confirmation);
          passwordForm.reset();
          UI.toast('Пароль успешно изменён', 'success');
        } catch (error) { showError(UI.errorMessage(error, 'Не удалось изменить пароль')); }
        finally { passwordSubmit.disabled = false; passwordSubmit.textContent = 'Сохранить пароль'; }
      });

      var profileCard = UI.el('article', { className: 'profile-card card reveal' }, [
        UI.avatar(user, 'profile-avatar'),
        UI.el('div', { className: 'profile-identity' }, [
          UI.el('div', { className: 'profile-name-row' }, [
            UI.el('h2', { text: user.firstName + ' ' + user.lastName }),
            UI.el('span', { className: 'role-badge role-' + (user.role === 'admin' ? 'admin' : 'player'), text: roleLabel })
          ]),
          UI.el('p', { text: user.grade + ' класс' }),
          UI.el('span', { className: 'profile-login', text: '@' + user.login })
        ]),
        UI.el('button', { className: 'btn btn-danger btn-ghost profile-logout', attrs: { type: 'button', 'data-action': 'logout' } }, [UI.icon('logout'), 'Выйти'])
      ]);
      var passwordPanel = UI.el('section', { className: 'profile-section', attrs: { 'aria-labelledby': 'password-title' } }, [
        UI.el('div', { className: 'section-heading compact reveal' }, [
          UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Безопасность' }), UI.el('h2', { text: 'Смена пароля', attrs: { id: 'password-title' } })])
        ]),
        passwordForm
      ]);
      var page = UI.el('section', { className: 'page-shell profile-page page-width' }, [
        UI.el('div', { className: 'page-heading reveal' }, [UI.el('span', { className: 'eyebrow', text: 'Личный кабинет' }), UI.el('h1', { className: 'gradient-title', text: 'Профиль' })]),
        profileCard,
        UI.el('div', { className: 'profile-layout' }, [
          UI.el('section', { className: 'profile-main-section' }, [tabs, tabPanel]),
          passwordPanel
        ])
      ]);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
      startProfileTimer();
    }
  };
})(window);
