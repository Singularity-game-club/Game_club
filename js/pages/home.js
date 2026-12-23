/* Home page — hero, live statistics, tournaments, steps and games. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  App.pages.home = {
    async render() {
      var main = document.getElementById('app');
      var results = await Promise.all([
        Data.tournaments.list(),
        Data.games.list(),
        Data.accounts.list(),
        Data.applications.list()
      ]);
      var tournaments = results[0];
      var games = results[1];
      var accounts = results[2];
      var applications = results[3];
      var user = App.state ? App.state.user : null;
      var gameMap = {};
      games.forEach(function (game) { gameMap[game.id] = game; });
      var approvedCounts = {};
      applications.forEach(function (application) {
        if (application.status === 'approved') {
          approvedCounts[application.tournamentId] = (approvedCounts[application.tournamentId] || 0) + 1;
        }
      });
      var upcoming = tournaments.slice().sort(function (a, b) {
        return new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
      });
      var cards = upcoming.map(function (tournament) {
        return UI.tournamentCard(tournament, gameMap[tournament.gameId], approvedCounts[tournament.id] || 0);
      }).join('');
      var gameCards = games.map(UI.gameCard).join('');
      var primaryAction = user
        ? '<a class="btn btn-primary btn-large" href="#/profile">Мой кабинет ' + UI.icon('arrow') + '</a>'
        : '<button type="button" class="btn btn-primary btn-large" data-action="login">Войти ' + UI.icon('arrow') + '</button>';

      main.innerHTML = '' +
        '<section class="hero" aria-labelledby="hero-title">' +
          '<canvas id="bg-canvas" class="hero-canvas" aria-hidden="true"></canvas>' +
          '<div class="hero-grain" aria-hidden="true"></div>' +
          '<div class="hero-inner">' +
            '<div class="hero-content">' +
              '<span class="hero-badge"><span class="badge-dot"></span>Киберспорт школы Singularity</span>' +
              '<h1 id="hero-title" class="gradient-title">Турниры. Сетка. Чемпионы.</h1>' +
              '<p class="hero-subtitle">Платформа школьных кибертурниров для всех классов</p>' +
              '<div class="hero-actions">' +
                '<a class="btn btn-primary btn-large" href="#/tournaments">Смотреть турниры ' + UI.icon('arrow') + '</a>' +
                primaryAction +
              '</div>' +
              '<div class="hero-signal"><span></span>Сезон 2026 · Singularity Arena</div>' +
            '</div>' +
          '</div>' +
        '</section>' +
        '<section class="stats-section page-width" aria-label="Статистика платформы">' +
          '<div class="stats-grid">' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('trophy') + '</span><div><strong data-count="' + tournaments.length + '">0</strong><span>Турниры</span></div></article>' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('users') + '</span><div><strong data-count="' + accounts.length + '">0</strong><span>Участники</span></div></article>' +
            '<article class="stat-card card reveal"><span class="stat-icon">' + UI.icon('gamepad') + '</span><div><strong data-count="' + games.length + '">0</strong><span>Игры</span></div></article>' +
          '</div>' +
        '</section>' +
        '<section class="section page-width" aria-labelledby="upcoming-title">' +
          '<div class="section-heading reveal"><div><span class="eyebrow">Сезон уже здесь</span><h2 id="upcoming-title">Ближайшие турниры</h2></div><a class="text-link" href="#/tournaments">Все турниры ' + UI.icon('arrow') + '</a></div>' +
          '<div class="tournament-grid">' + cards + '</div>' +
        '</section>' +
        '<section class="section how-section" id="how-it-works" aria-labelledby="how-title">' +
          '<div class="page-width">' +
            '<div class="section-heading reveal"><div><span class="eyebrow">Три шага до сетки</span><h2 id="how-title">Как это работает</h2></div></div>' +
            '<div class="steps-grid">' +
              '<article class="step-card card reveal"><span class="step-number">01</span><span class="step-icon">' + UI.icon('user') + '</span><h3>Войди по выданному логину</h3><p>Администрация выдаёт доступ. Никакой свободной регистрации.</p></article>' +
              '<article class="step-card card reveal"><span class="step-number">02</span><span class="step-icon">' + UI.icon('plus') + '</span><h3>Подай заявку</h3><p>Выбери турнир, собери команду и отправь заявку на участие.</p></article>' +
              '<article class="step-card card reveal"><span class="step-number">03</span><span class="step-icon">' + UI.icon('trophy') + '</span><h3>Играй в сетке</h3><p>Следи за матчами, побеждай и становись чемпионом школы.</p></article>' +
            '</div>' +
          '</div>' +
        '</section>' +
        '<section class="section page-width games-section" id="games" aria-labelledby="games-title">' +
          '<div class="section-heading reveal"><div><span class="eyebrow">Выбери свою арену</span><h2 id="games-title">Наши игры</h2></div></div>' +
          '<div class="games-grid">' + gameCards + '</div>' +
        '</section>';

      if (typeof App.initHeroBackground === 'function') App.initHeroBackground();
      UI.initAnimations(main);
    }
  };
})(window);
