/* Tournament catalog with live search and game filters. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var catalogState = { query: '', gameId: 'all' };

  App.pages.tournaments = {
    async render() {
      var main = document.getElementById('app');
      var results = await Promise.all([Data.tournaments.list(), Data.games.list(), Data.applications.list()]);
      var tournaments = results[0];
      var games = results[1];
      var applications = results[2];
      var user = App.state ? App.state.user : null;
      var gameMap = {};
      games.forEach(function (game) { gameMap[game.id] = game; });
      var approvedCounts = {};
      applications.forEach(function (application) {
        if (application.status === 'approved') {
          approvedCounts[application.tournamentId] = (approvedCounts[application.tournamentId] || 0) + 1;
        }
      });

      function chipsMarkup() {
        var allActive = catalogState.gameId === 'all' ? ' active' : '';
        var html = '<button type="button" class="filter-chip chip-all' + allActive + '" data-game-filter="all">Все игры</button>';
        html += games.map(function (game) {
          var active = catalogState.gameId === game.id ? ' active' : '';
          return '<button type="button" class="filter-chip' + active + '" data-game-filter="' + UI.escapeHtml(game.id) + '" style="--chip-color:' + UI.safeColor(game.color, '#7C3AED') + '"><span class="chip-dot"></span>' + UI.escapeHtml(game.name) + '</button>';
        }).join('');
        return html;
      }

      main.innerHTML = '' +
        '<section class="page-shell catalog-page page-width">' +
          '<div class="page-heading reveal"><span class="eyebrow">Арена ждёт</span><h1 class="gradient-title">Турниры</h1><p>Найди свой следующий матч и забронируй место в сетке.</p></div>' +
          '<div class="catalog-toolbar card reveal">' +
            '<label class="search-field" for="tournament-search">' + UI.icon('search') + '<span class="visually-hidden">Поиск турниров</span><input id="tournament-search" type="search" autocomplete="off" value="' + UI.escapeHtml(catalogState.query) + '"></label>' +
            '<div class="filter-chips" id="catalog-chips" aria-label="Фильтр по играм">' + chipsMarkup() + '</div>' +
          '</div>' +
          '<div id="catalog-grid" class="tournament-grid catalog-grid" aria-live="polite"></div>' +
        '</section>';

      var search = main.querySelector('#tournament-search');
      var chips = main.querySelector('#catalog-chips');
      var grid = main.querySelector('#catalog-grid');

      function draw() {
        var query = catalogState.query.trim().toLowerCase();
        var filtered = tournaments.filter(function (tournament) {
          var matchesQuery = !query || String(tournament.title).toLowerCase().indexOf(query) !== -1;
          var matchesGame = catalogState.gameId === 'all' || tournament.gameId === catalogState.gameId;
          return matchesQuery && matchesGame;
        });
        if (!filtered.length) {
          var action = '';
          if (catalogState.query || catalogState.gameId !== 'all') {
            action += '<button type="button" class="btn btn-ghost" data-clear-filters>Сбросить фильтры</button>';
          }
          if (user && user.role === 'admin') {
            action += '<a class="btn btn-primary" href="#/admin">' + UI.icon('plus') + 'Создать</a>';
          }
          grid.innerHTML = UI.emptyState('⌕', 'Турниров пока нет', 'Попробуйте изменить запрос или выбрать другую игру.', action);
        } else {
          grid.innerHTML = filtered.map(function (tournament) {
            return UI.tournamentCard(tournament, gameMap[tournament.gameId], approvedCounts[tournament.id] || 0);
          }).join('');
        }
        UI.initAnimations(grid);
      }

      search.addEventListener('input', function () {
        catalogState.query = search.value;
        draw();
      });
      chips.addEventListener('click', function (event) {
        var button = event.target.closest('[data-game-filter]');
        if (!button) return;
        catalogState.gameId = button.getAttribute('data-game-filter');
        chips.innerHTML = chipsMarkup();
        draw();
      });
      grid.addEventListener('click', function (event) {
        if (!event.target.closest('[data-clear-filters]')) return;
        catalogState.query = '';
        catalogState.gameId = 'all';
        search.value = '';
        chips.innerHTML = chipsMarkup();
        draw();
        search.focus();
      });

      draw();
      UI.initAnimations(main);
    }
  };
})(window);
