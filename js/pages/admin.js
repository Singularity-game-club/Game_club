/* Full administrator dashboard: overview, tournament CRUD and moderation. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var adminState = { tab: 'overview', accountQuery: '', applicationTournament: 'all', applicationStatus: 'pending' };
  var STATUS_OPTIONS = [
    { value: 'soon', label: 'Скоро' }, { value: 'registration', label: 'Регистрация' },
    { value: 'live', label: 'Идёт' }, { value: 'finished', label: 'Завершён' }
  ];

  function statCard(iconName, value, label) {
    return UI.el('article', { className: 'stat-card card reveal' }, [
      UI.el('span', { className: 'stat-icon' }, [UI.icon(iconName)]),
      UI.el('div', {}, [UI.el('strong', { text: '0', dataset: { count: value } }), UI.el('span', { text: label })])
    ]);
  }

  function gameChip(game) {
    return UI.el('span', { className: 'game-chip', text: game ? game.name : 'Игра', style: { '--game-color': UI.safeColor(game && game.color, '#7C3AED') } });
  }

  function rosterChips(roster) {
    var list = UI.el('div', { className: 'roster-chips' });
    String(roster || '').split(',').map(function (name) { return name.trim(); }).filter(Boolean).forEach(function (name) {
      list.appendChild(UI.el('span', { className: 'roster-chip', text: name }));
    });
    return list;
  }

  function cell(label, content, className) {
    return UI.el('td', { className: className || '', attrs: { 'data-label': label } }, content && content.nodeType ? [content] : (content || []));
  }

  function makeSelect(id, options, value, className) {
    var select = UI.el('select', { className: className || 'form-control', attrs: { id: id, name: id } });
    options.forEach(function (option) {
      var item = typeof option === 'object' ? option : { value: option, label: option };
      select.appendChild(UI.el('option', { text: item.label, props: { value: item.value } }));
    });
    select.value = value;
    return select;
  }

  function toLocalInput(value) {
    var date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    var local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  function showMutationError(error) {
    UI.toast(UI.errorMessage(error, 'Не удалось выполнить действие'), 'error');
  }

  async function openTournamentForm(tournament) {
    var games = await Data.games.list();
    if (!games.length) { UI.toast('Сначала добавьте игру', 'error'); return; }
    var editing = !!tournament;
    var selectedGame = tournament ? tournament.gameId : games[0].id;
    var game = games.find(function (item) { return item.id === selectedGame; }) || games[0];
    var form = UI.el('form', { className: 'tournament-form', attrs: { novalidate: 'novalidate' } });
    var errors = {}, touched = {};
    function field(labelText, control, key, hint) {
      var error = UI.el('small', { className: 'field-error', props: { hidden: true } });
      errors[key] = error;
      var children = [UI.el('label', { attrs: { for: control.id }, text: labelText }), control, error];
      if (hint) children.push(UI.el('small', { className: 'form-hint', text: hint }));
      return UI.el('div', { className: 'form-field field-' + key }, children);
    }
    var titleInput = UI.el('input', { attrs: { id: 'tournament-title', name: 'title', type: 'text', required: 'required', minlength: '3', maxlength: '60' }, props: { value: tournament ? tournament.title : '' } });
    var gameSelect = makeSelect('tournament-game', games.map(function (item) { return { value: item.id, label: item.name }; }), game.id);
    var formatSelect = makeSelect('tournament-format', (game.formats || []).map(function (format) { return { value: format, label: format }; }), tournament && (game.formats || []).indexOf(tournament.format) !== -1 ? tournament.format : (game.formats || [])[0]);
    var slotsSelect = makeSelect('tournament-max-slots', [4, 8, 16, 32].map(function (value) { return { value: value, label: String(value) }; }), String(tournament ? tournament.maxSlots : 8));
    var defaultDate = new Date(Date.now() + 7 * 86400000);
    var dateInput = UI.el('input', { attrs: { id: 'tournament-start-date', name: 'startDate', type: 'datetime-local', required: 'required' }, props: { value: tournament ? toLocalInput(tournament.startDate) : toLocalInput(defaultDate) } });
    var prizeInput = UI.el('input', { attrs: { id: 'tournament-prize', name: 'prize', type: 'text' }, props: { value: tournament ? (tournament.prize || '') : 'Грамота' } });
    var descriptionInput = UI.el('textarea', { attrs: { id: 'tournament-description', name: 'description', rows: '4' }, props: { value: tournament ? (tournament.description || '') : '' } });
    var statusSelect = makeSelect('tournament-status', STATUS_OPTIONS, tournament ? tournament.status : 'soon');
    form.append(
      field('Название', titleInput, 'title'),
      field('Игра', gameSelect, 'gameId'),
      field('Формат', formatSelect, 'format'),
      field('Максимум мест', slotsSelect, 'maxSlots'),
      field('Дата и время', dateInput, 'startDate'),
      field('Приз', prizeInput, 'prize'),
      field('Статус', statusSelect, 'status'),
      field('Описание', descriptionInput, 'description')
    );
    var formError = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var cancel = UI.button('Отмена', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button(editing ? 'Сохранить изменения' : 'Создать турнир', 'btn btn-primary', null, { type: 'submit' });
    form.append(formError, UI.el('div', { className: 'modal-actions' }, [cancel, submit]));

    function selectedGameRecord() { return games.find(function (item) { return item.id === gameSelect.value; }); }
    function validate(showEmpty) {
      var titleValid = titleInput.value.trim().length >= 3 && titleInput.value.trim().length <= 60;
      var currentGame = selectedGameRecord();
      var formatValid = !!currentGame && (currentGame.formats || []).indexOf(formatSelect.value) !== -1;
      var dateValid = !!dateInput.value && !Number.isNaN(new Date(dateInput.value).getTime());
      var statusValid = STATUS_OPTIONS.some(function (option) { return option.value === statusSelect.value; });
      var checks = {
        title: titleValid, gameId: !!currentGame, format: formatValid,
        maxSlots: [4, 8, 16, 32].indexOf(Number(slotsSelect.value)) !== -1,
        startDate: dateValid, status: statusValid
      };
      var messages = {
        title: 'Название должно содержать от 3 до 60 символов', gameId: 'Выберите игру', format: 'Выберите формат игры',
        maxSlots: 'Выберите количество мест', startDate: 'Укажите корректную дату и время', status: 'Выберите статус'
      };
      Object.keys(checks).forEach(function (key) {
        if (!errors[key]) return;
        errors[key].textContent = checks[key] ? '' : messages[key];
        errors[key].hidden = checks[key] || (!showEmpty && !touched[key]);
      });
      return Object.keys(checks).every(function (key) { return checks[key]; });
    }
    var controlKeys = {
      'tournament-title': 'title', 'tournament-game': 'gameId', 'tournament-format': 'format',
      'tournament-max-slots': 'maxSlots', 'tournament-start-date': 'startDate', 'tournament-status': 'status'
    };
    [titleInput, gameSelect, formatSelect, slotsSelect, dateInput, statusSelect].forEach(function (control) {
      function touchedInput() { touched[controlKeys[control.id]] = true; validate(false); }
      control.addEventListener('input', touchedInput);
      control.addEventListener('change', touchedInput);
    });
    gameSelect.addEventListener('change', function () {
      touched.gameId = true; touched.format = true;
      var nextGame = selectedGameRecord();
      UI.clear(formatSelect);
      (nextGame.formats || []).forEach(function (format) { formatSelect.appendChild(UI.el('option', { text: format, props: { value: format } })); });
      formatSelect.value = (nextGame.formats || [])[0] || '';
      validate(false);
    });
    var modal = UI.openModal({ title: editing ? 'Редактировать турнир' : 'Создать турнир', content: form, className: 'tournament-form-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled || !validate(true)) return;
      submit.disabled = true;
      formError.hidden = true;
      try {
        var payload = {
          title: titleInput.value.trim(), gameId: gameSelect.value, format: formatSelect.value,
          maxSlots: Number(slotsSelect.value), startDate: new Date(dateInput.value).toISOString(),
          prize: prizeInput.value.trim() || 'Грамота', description: descriptionInput.value.trim(), status: statusSelect.value
        };
        var savedTournament;
        if (editing) savedTournament = await Data.tournaments.update(tournament.id, payload);
        else {
          payload.createdBy = App.state.user.login;
          savedTournament = await Data.tournaments.create(payload);
        }
        modal.close();
        UI.toast(editing ? 'Турнир обновлён' : 'Турнир создан', 'success');
        if (savedTournament.status === 'live') {
          var approved = await Data._internal.countApproved(savedTournament.id);
          if (approved < 2) UI.toast('Мало участников для сетки', 'warning');
        }
        await App.renderRoute();
      } catch (error) {
        formError.textContent = UI.errorMessage(error, 'Не удалось сохранить турнир');
        formError.hidden = false;
      } finally { if (modal.element.isConnected) submit.disabled = false; }
    });
  }

  async function deleteTournament(tournament) {
    var snapshot = {
      tournament: JSON.parse(JSON.stringify(tournament)),
      applications: await Data.applications.list({ tournamentId: tournament.id }),
      bracket: await Data.brackets.get(tournament.id)
    };
    var accepted = await UI.confirmDialog({
      title: 'Удалить турнир?', message: 'Удалить турнир, все его заявки и турнирную сетку?', confirmText: 'Удалить', danger: true
    });
    if (!accepted) return false;
    try {
      await Data.tournaments.remove(tournament.id);
      UI.toast('Турнир удалён', 'info', 5000, {
        label: 'Отменить',
        onClick: async function () {
          await Data._internal.restoreTournament(snapshot);
          UI.toast('Турнир восстановлен', 'success');
          await App.renderRoute();
        }
      });
      if (App.state.route && App.state.route.name === 'tournament') App.navigate('#/admin');
      else await App.renderRoute();
      return true;
    } catch (error) { showMutationError(error); return false; }
  }

  App.openTournamentForm = openTournamentForm;
  App.deleteTournament = deleteTournament;

  App.pages.admin = {
    async render(context) {
      var main = document.getElementById('app');
      var results = await Promise.all([Data.accounts.list(), Data.tournaments.list(), Data.applications.list(), Data.games.list()]);
      var accounts = results[0], tournaments = results[1], applications = results[2], games = results[3];
      var accountMap = {}, tournamentMap = {}, gameMap = {};
      accounts.forEach(function (account) { accountMap[account.login] = account; });
      tournaments.forEach(function (tournament) { tournamentMap[tournament.id] = tournament; });
      games.forEach(function (game) { gameMap[game.id] = game; });
      var approvedCounts = {}, pendingCounts = {};
      applications.forEach(function (application) {
        if (application.status === 'approved') approvedCounts[application.tournamentId] = (approvedCounts[application.tournamentId] || 0) + 1;
        if (application.status === 'pending') pendingCounts[application.tournamentId] = (pendingCounts[application.tournamentId] || 0) + 1;
      });
      var tabContent = UI.el('div', { className: 'tab-panel', attrs: { role: 'tabpanel' } });
      var tabs = UI.tabBar([
        { id: 'overview', label: 'Обзор' }, { id: 'tournaments', label: 'Турниры' }, { id: 'applications', label: 'Заявки' }
      ], adminState.tab, function (tab) {
        adminState.tab = tab;
        tabs.querySelectorAll('.tab-button').forEach(function (button) {
          var selected = button.getAttribute('data-tab') === tab;
          button.classList.toggle('active', selected);
          button.setAttribute('aria-selected', String(selected));
        });
        drawTab();
      });
      var header = UI.el('div', { className: 'page-heading admin-heading reveal' }, [
        UI.el('div', {}, [
          UI.el('span', { className: 'eyebrow', text: 'Только для администрации' }),
          UI.el('h1', { className: 'gradient-title', text: 'Панель администратора' }),
          UI.el('p', { text: 'Турниры, заявки и демо-данные школы.' })
        ]),
        UI.el('span', { className: 'stage-badge', text: 'Этап 2: управление' })
      ]);
      var page = UI.el('section', { className: 'page-shell admin-page page-width' }, [header, tabs, tabContent]);
      UI.clear(main);
      main.appendChild(page);

      function drawTab() {
        UI.clear(tabContent);
        tabContent.classList.remove('tab-fade');
        void tabContent.offsetWidth;
        tabContent.classList.add('tab-fade');
        if (adminState.tab === 'tournaments') tabContent.appendChild(renderTournaments());
        else if (adminState.tab === 'applications') tabContent.appendChild(renderApplications());
        else tabContent.appendChild(renderOverview());
        UI.initAnimations(tabContent);
      }

      function renderOverview() {
        var wrapper = UI.el('div', { className: 'admin-tab-overview' });
        wrapper.appendChild(UI.el('div', { className: 'stats-grid admin-stats' }, [
          statCard('users', accounts.length, 'Аккаунтов'), statCard('trophy', tournaments.length, 'Турниров'),
          statCard('calendar', applications.filter(function (application) { return application.status === 'pending'; }).length, 'Ожидающих заявок'),
          statCard('gamepad', games.length, 'Игр')
        ]));
        var search = UI.el('input', { attrs: { id: 'account-search', type: 'search', autocomplete: 'off' }, props: { value: adminState.accountQuery } });
        var accountList = UI.el('div', { className: 'account-list' });
        function drawAccounts() {
          var query = adminState.accountQuery.trim().toLowerCase();
          var filtered = accounts.filter(function (account) {
            return !query || (account.login + ' ' + account.firstName + ' ' + account.lastName).toLowerCase().indexOf(query) !== -1;
          });
          UI.clear(accountList);
          if (!filtered.length) { accountList.appendChild(UI.emptyState('users', 'Аккаунты не найдены', 'Измените поисковый запрос.')); return; }
          var table = UI.el('table', { className: 'accounts-table data-table' }, [
            UI.el('thead', {}, [UI.el('tr', {}, ['Логин', 'ФИО', 'Класс', 'Роль'].map(function (label) { return UI.el('th', { text: label }); }))]),
            UI.el('tbody', {}, filtered.map(function (account) {
              return UI.el('tr', {}, [
                cell('Логин', UI.el('span', { className: 'table-login', text: '@' + account.login })),
                cell('ФИО', account.firstName + ' ' + account.lastName),
                cell('Класс', account.grade + ' класс'),
                cell('Роль', UI.el('span', { className: 'role-badge role-' + (account.role === 'admin' ? 'admin' : 'player'), text: account.role === 'admin' ? 'Администратор' : 'Игрок' }))
              ]);
            }))
          ]);
          accountList.appendChild(UI.el('div', { className: 'table-wrap card' }, [table]));
        }
        search.addEventListener('input', function () { adminState.accountQuery = search.value; drawAccounts(); });
        drawAccounts();
        var resetButton = UI.button('Сбросить демо-данные', 'btn btn-danger', async function () {
          var accepted = await UI.confirmDialog({ title: 'Сбросить демо-данные?', message: 'Все данные будут заменены исходными демо-данными. Сессия будет завершена.', confirmText: 'Сбросить данные', danger: true });
          if (!accepted) return;
          resetButton.disabled = true;
          try { await Data.reset(); UI.toast('Демо-данные сброшены', 'success'); setTimeout(function () { global.location.reload(); }, 650); }
          catch (error) { resetButton.disabled = false; showMutationError(error); }
        });
        resetButton.prepend(UI.icon('reset'));
        wrapper.append(
          UI.el('section', { className: 'admin-section' }, [
            UI.el('div', { className: 'section-heading compact' }, [
              UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Только для чтения' }), UI.el('h2', { text: 'Аккаунты' })]),
              UI.el('span', { className: 'section-count', text: accounts.length })
            ]),
            UI.el('div', { className: 'account-search card' }, [UI.icon('search'), search]),
            accountList
          ]),
          UI.el('section', { className: 'danger-zone card' }, [
            UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Демо-режим' }), UI.el('h2', { text: 'Сброс данных' }), UI.el('p', { text: 'Сброс вернёт исходные аккаунты, игры, турниры и заявки.' })]),
            resetButton
          ])
        );
        return wrapper;
      }

      function renderTournaments() {
        var wrapper = UI.el('div', { className: 'admin-tab-tournaments' });
        var createButton = UI.button('+ Создать турнир', 'btn btn-primary', function () { openTournamentForm().catch(showMutationError); });
        wrapper.appendChild(UI.el('div', { className: 'section-heading' }, [
          UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Управление' }), UI.el('h2', { text: 'Турниры' })]), createButton
        ]));
        if (!tournaments.length) {
          wrapper.appendChild(UI.emptyState('trophy', 'Турниров пока нет', 'Создайте первый турнир.', UI.button('+ Создать турнир', 'btn btn-primary', function () { openTournamentForm().catch(showMutationError); })));
          return wrapper;
        }
        var table = UI.el('table', { className: 'admin-tournaments-table data-table' }, [
          UI.el('thead', {}, [UI.el('tr', {}, ['Название', 'Игра', 'Формат', 'Статус', 'Слоты', 'Ожидающие', 'Дата', 'Действия'].map(function (label) { return UI.el('th', { text: label }); }))]),
          UI.el('tbody', {}, tournaments.map(function (tournament) {
            var approved = approvedCounts[tournament.id] || 0, pending = pendingCounts[tournament.id] || 0;
            var statusSelect = UI.inlineSelect(STATUS_OPTIONS, tournament.status, function (value) {
              App.changeTournamentStatus(tournament.id, value).catch(showMutationError);
            }, 'status-inline-select', { 'aria-label': 'Статус ' + tournament.title });
            var actions = UI.el('div', { className: 'table-actions' }, [
              UI.button('Редактировать', 'btn btn-ghost btn-small', function () { openTournamentForm(tournament).catch(showMutationError); }),
              UI.button('Удалить', 'btn btn-danger btn-small', function () { deleteTournament(tournament).catch(showMutationError); })
            ]);
            return UI.el('tr', {}, [
              cell('Название', UI.link(tournament.title, '#/tournament/' + encodeURIComponent(tournament.id), 'table-title-link')),
              cell('Игра', gameChip(gameMap[tournament.gameId])),
              cell('Формат', tournament.format),
              cell('Статус', statusSelect),
              cell('Слоты', (approved || 0) + ' / ' + tournament.maxSlots),
              cell('Ожидающие', UI.el('span', { className: 'pending-badge', text: String(pending) })),
              cell('Дата', UI.formatDateTimeShort(tournament.startDate)),
              cell('Действия', actions, 'table-actions-cell')
            ]);
          }))
        ]);
        wrapper.appendChild(UI.el('div', { className: 'table-wrap card' }, [table]));
        return wrapper;
      }

      function applicationCard(application) {
        var account = accountMap[application.accountLogin] || { login: application.accountLogin, firstName: application.accountLogin, lastName: '', grade: '—' };
        var tournament = tournamentMap[application.tournamentId];
        var person = UI.el('div', { className: 'application-person' }, [
          UI.avatar(account),
          UI.el('div', {}, [UI.el('strong', { text: account.firstName + ' ' + account.lastName }), UI.el('span', { text: account.grade + ' класс · @' + account.login })])
        ]);
        var tournamentLink = tournament ? UI.link(tournament.title, '#/tournament/' + encodeURIComponent(tournament.id), 'application-tournament-link') : UI.el('span', { text: 'Турнир недоступен' });
        var team = application.teamName ? UI.el('div', { className: 'application-team' }, [UI.el('strong', { text: application.teamName }), rosterChips(application.roster)]) : null;
        var actions = UI.el('div', { className: 'moderation-actions' });
        if (application.status === 'pending') {
          actions.append(
            UI.button('Одобрить', 'btn btn-primary btn-small', function () { App.moderateApplication(application, 'approved').catch(showMutationError); }),
            UI.button('Отклонить', 'btn btn-ghost btn-small', function () { App.moderateApplication(application, 'rejected').catch(showMutationError); })
          );
        } else actions.appendChild(UI.button('Вернуть в ожидание', 'btn btn-ghost btn-small', function () { App.moderateApplication(application, 'pending').catch(showMutationError); }));
        return UI.el('article', { className: 'admin-application-card card reveal' }, [
          UI.el('div', { className: 'admin-application-top' }, [person, UI.statusBadge(application.status)]),
          UI.el('div', { className: 'admin-application-info' }, [
            tournamentLink,
            UI.el('span', { text: 'Подана: ' + UI.formatDateTime(application.createdAt) })
          ]),
          team,
          actions
        ]);
      }

      function renderApplications() {
        var wrapper = UI.el('div', { className: 'admin-tab-applications' });
        var tournamentSelect = UI.inlineSelect([{ value: 'all', label: 'Все турниры' }].concat(tournaments.map(function (tournament) { return { value: tournament.id, label: tournament.title }; })), adminState.applicationTournament, function (value) {
          adminState.applicationTournament = value; drawList();
        }, 'application-tournament-filter', { 'aria-label': 'Фильтр по турниру' });
        var statusChips = UI.el('div', { className: 'filter-chips application-status-filter' });
        var list = UI.el('div', { className: 'admin-applications-list' });
        function drawStatusChips() {
          UI.clear(statusChips);
          [{ id: 'pending', label: 'На рассмотрении' }, { id: 'approved', label: 'Одобренные' }, { id: 'rejected', label: 'Отклоненные' }].forEach(function (status) {
            statusChips.appendChild(UI.el('button', {
              className: 'filter-chip' + (adminState.applicationStatus === status.id ? ' active' : ''), text: status.label,
              attrs: { type: 'button', 'aria-pressed': String(adminState.applicationStatus === status.id) },
              on: { click: function () { adminState.applicationStatus = status.id; drawStatusChips(); drawList(); } }
            }));
          });
        }
        function drawList() {
          var filtered = applications.filter(function (application) {
            return (adminState.applicationTournament === 'all' || application.tournamentId === adminState.applicationTournament) && application.status === adminState.applicationStatus;
          }).sort(function (a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); });
          UI.clear(list);
          if (!filtered.length) list.appendChild(UI.emptyState('users', 'Заявок нет', 'В этом разделе пока нет заявок.'));
          else filtered.forEach(function (application) { list.appendChild(applicationCard(application)); });
          UI.initAnimations(list);
        }
        drawStatusChips(); drawList();
        wrapper.append(
          UI.el('div', { className: 'application-filters card' }, [
            UI.el('label', { className: 'application-tournament-filter-label' }, [UI.el('span', { text: 'Турнир' }), tournamentSelect]),
            UI.el('div', {}, [UI.el('span', { className: 'filter-label', text: 'Статус' }), statusChips])
          ]),
          list
        );
        return wrapper;
      }

      drawTab();
    }
  };
})(window);
