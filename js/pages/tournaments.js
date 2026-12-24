/* Full tournament catalog with combinable filters and application actions. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var catalogState = { query: '', gameIds: [], status: 'all', sort: 'date-asc' };

  function chip(label, active, color, onClick, pressed) {
    return UI.el('button', {
      className: 'filter-chip' + (active ? ' active' : ''),
      text: label,
      attrs: { type: 'button', 'aria-pressed': String(!!pressed) },
      style: color ? { '--chip-color': color } : {},
      on: { click: onClick }
    });
  }

  App.pages.tournaments = {
    async render() {
      var main = document.getElementById('app');
      var results = await Promise.all([Data.tournaments.list(), Data.games.list(), Data.applications.list()]);
      var tournaments = results[0], games = results[1], applications = results[2];
      var bracketResults = await Promise.all(tournaments.map(function (tournament) { return Data.brackets.get(tournament.id); }));
      var bracketMap = {};
      bracketResults.forEach(function (bracket, index) { bracketMap[tournaments[index].id] = bracket; });
      var user = App.state ? App.state.user : null;
      var gameMap = {};
      games.forEach(function (game) { gameMap[game.id] = game; });
      var approvedCounts = {};
      applications.forEach(function (application) {
        if (application.status === 'approved') approvedCounts[application.tournamentId] = (approvedCounts[application.tournamentId] || 0) + 1;
      });

      var foundCount = UI.el('span', { className: 'catalog-count' });
      var heading = UI.el('div', { className: 'page-heading reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Арена ждёт' }),
        UI.el('h1', { className: 'gradient-title', text: 'Турниры' }),
        UI.el('p', { text: 'Найди свой следующий матч и забронируй место в сетке.' }),
        foundCount
      ]);
      var search = UI.el('input', {
        attrs: { id: 'tournament-search', type: 'search', autocomplete: 'off' },
        props: { value: catalogState.query }
      });
      var searchLabel = UI.el('label', { className: 'search-field', attrs: { for: 'tournament-search' } }, [
        UI.icon('search'), UI.el('span', { className: 'visually-hidden', text: 'Поиск турниров' }), search
      ]);
      var gameChips = UI.el('div', { className: 'filter-chips game-filter-chips', attrs: { 'aria-label': 'Фильтр по играм' } });
      var statusChips = UI.el('div', { className: 'filter-chips status-filter-chips', attrs: { 'aria-label': 'Фильтр по статусу' } });
      var sortSelect = UI.inlineSelect([
        { value: 'date-asc', label: 'По дате ↑' },
        { value: 'date-desc', label: 'По дате ↓' },
        { value: 'fill-desc', label: 'По заполненности ↓' },
        { value: 'title-asc', label: 'По названию А-Я' }
      ], catalogState.sort, function (value) { catalogState.sort = value; draw(); }, 'catalog-sort-select', { 'aria-label': 'Сортировка турниров' });
      var toolbar = UI.el('div', { className: 'catalog-toolbar card reveal' }, [
        searchLabel,
        UI.el('div', { className: 'catalog-filter-group' }, [UI.el('span', { className: 'filter-label', text: 'Игры' }), gameChips]),
        UI.el('div', { className: 'catalog-filter-group' }, [UI.el('span', { className: 'filter-label', text: 'Статус' }), statusChips]),
        UI.el('label', { className: 'catalog-sort' }, [UI.el('span', { text: 'Сортировка' }), sortSelect])
      ]);
      var grid = UI.el('div', { className: 'tournament-grid catalog-grid', attrs: { 'aria-live': 'polite' } });
      var page = UI.el('section', { className: 'page-shell catalog-page page-width' }, [heading, toolbar, grid]);
      UI.clear(main);
      main.appendChild(page);

      function renderGameChips() {
        UI.clear(gameChips);
        gameChips.appendChild(chip('Все игры', catalogState.gameIds.length === 0, null, function () {
          catalogState.gameIds = []; renderGameChips(); draw();
        }, catalogState.gameIds.length === 0));
        games.forEach(function (game) {
          var selected = catalogState.gameIds.indexOf(game.id) !== -1;
          gameChips.appendChild(chip(game.name, selected, UI.safeColor(game.color, '#7C3AED'), function () {
            var index = catalogState.gameIds.indexOf(game.id);
            if (index === -1) catalogState.gameIds.push(game.id);
            else catalogState.gameIds.splice(index, 1);
            renderGameChips(); draw();
          }, selected));
        });
      }

      function renderStatusChips() {
        UI.clear(statusChips);
        var statuses = [
          { id: 'all', label: 'Все' }, { id: 'soon', label: 'Скоро' }, { id: 'registration', label: 'Регистрация' },
          { id: 'live', label: 'Идёт' }, { id: 'finished', label: 'Завершён' }
        ];
        statuses.forEach(function (status) {
          statusChips.appendChild(chip(status.label, catalogState.status === status.id, null, function () {
            catalogState.status = status.id; renderStatusChips(); draw();
          }, catalogState.status === status.id));
        });
      }

      function resetFilters() {
        catalogState.query = '';
        catalogState.gameIds = [];
        catalogState.status = 'all';
        catalogState.sort = 'date-asc';
        search.value = '';
        sortSelect.value = 'date-asc';
        renderGameChips(); renderStatusChips(); draw();
        search.focus();
      }

      function draw() {
        var query = catalogState.query.trim().toLowerCase();
        var filtered = tournaments.filter(function (tournament) {
          var matchesQuery = !query || String(tournament.title).toLowerCase().indexOf(query) !== -1;
          var matchesGame = catalogState.gameIds.length === 0 || catalogState.gameIds.indexOf(tournament.gameId) !== -1;
          var matchesStatus = catalogState.status === 'all' || tournament.status === catalogState.status;
          return matchesQuery && matchesGame && matchesStatus;
        });
        filtered.sort(function (a, b) {
          if (catalogState.sort === 'date-desc') return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
          if (catalogState.sort === 'fill-desc') {
            var aFill = a.maxSlots ? (approvedCounts[a.id] || 0) / a.maxSlots : 0;
            var bFill = b.maxSlots ? (approvedCounts[b.id] || 0) / b.maxSlots : 0;
            return bFill - aFill;
          }
          if (catalogState.sort === 'title-asc') return String(a.title).localeCompare(String(b.title), 'ru');
          return new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
        });
        foundCount.textContent = 'Найдено: ' + filtered.length;
        UI.clear(grid);
        if (!filtered.length) {
          var emptyActions = [UI.button('Сбросить фильтры', 'btn btn-ghost', resetFilters)];
          if (user && user.role === 'admin') emptyActions.push(UI.link('Создать', '#/admin', 'btn btn-primary'));
          grid.appendChild(UI.emptyState('search', 'Турниров пока нет', 'Попробуйте изменить запрос или фильтры.', emptyActions));
        } else {
          filtered.forEach(function (tournament) {
            grid.appendChild(UI.tournamentCard(tournament, gameMap[tournament.gameId], approvedCounts[tournament.id] || 0, {
              user: user,
              applications: applications,
              bracket: bracketMap[tournament.id],
              onOpen: function (id) { App.navigate('#/tournament/' + encodeURIComponent(id)); },
              handlers: {
                onLogin: function () { App.requestApplication(tournament.id); },
                onApply: function () { App.openApplication(tournament.id).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось открыть заявку'), 'error'); }); },
                onWithdraw: function (application) { App.withdrawApplication(application).catch(function (error) { UI.toast(UI.errorMessage(error, 'Не удалось отозвать заявку'), 'error'); }); }
              }
            }));
          });
        }
        UI.initAnimations(grid);
      }

      var debounceTimer = null;
      search.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () {
          catalogState.query = search.value;
          draw();
        }, 150);
      });
      renderGameChips();
      renderStatusChips();
      draw();
      UI.initAnimations(page);
    }
  };
})(window);
