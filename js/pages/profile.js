/* Personal cabinet with application withdrawal and password management. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  function rosterChips(roster) {
    var list = UI.el('div', { className: 'roster-chips' });
    String(roster || '').split(',').map(function (name) { return name.trim(); }).filter(Boolean).forEach(function (name) {
      list.appendChild(UI.el('span', { className: 'roster-chip', text: name }));
    });
    return list;
  }

  function passwordField(labelText, id, name, autocomplete) {
    var input = UI.el('input', { attrs: { id: id, name: name, type: 'password', autocomplete: autocomplete, required: 'required' } });
    if (name !== 'oldPassword') input.setAttribute('minlength', '6');
    return {
      input: input,
      field: UI.el('div', { className: 'form-field' }, [UI.el('label', { attrs: { for: id }, text: labelText }), input])
    };
  }

  App.pages.profile = {
    async render() {
      var main = document.getElementById('app');
      var user = App.state ? App.state.user : null;
      if (!user) return;
      var results = await Promise.all([Data.applications.list({ accountLogin: user.login }), Data.tournaments.list(), Data.games.list()]);
      var applications = results[0].slice().sort(function (a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); });
      var tournaments = results[1], games = results[2];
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
          content.appendChild(UI.el('div', { className: 'application-team' }, [
            UI.el('strong', { text: application.teamName }), rosterChips(application.roster)
          ]));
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
      var page = UI.el('section', { className: 'page-shell profile-page page-width' }, [
        UI.el('div', { className: 'page-heading reveal' }, [UI.el('span', { className: 'eyebrow', text: 'Личный кабинет' }), UI.el('h1', { className: 'gradient-title', text: 'Профиль' })]),
        profileCard,
        UI.el('div', { className: 'profile-layout' }, [
          UI.el('section', { className: 'profile-section', attrs: { 'aria-labelledby': 'applications-title' } }, [
            UI.el('div', { className: 'section-heading compact reveal' }, [
              UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Твоя арена' }), UI.el('h2', { text: 'Мои заявки', attrs: { id: 'applications-title' } })]),
              UI.el('span', { className: 'section-count', text: applications.length })
            ]),
            list
          ]),
          UI.el('section', { className: 'profile-section', attrs: { 'aria-labelledby': 'password-title' } }, [
            UI.el('div', { className: 'section-heading compact reveal' }, [
              UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Безопасность' }), UI.el('h2', { text: 'Смена пароля', attrs: { id: 'password-title' } })])
            ]),
            passwordForm
          ])
        ])
      ]);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
    }
  };
})(window);
