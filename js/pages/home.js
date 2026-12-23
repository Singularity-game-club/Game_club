/* Home page — hero, live statistics, tournaments, steps and games. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  function sectionHeading(eyebrow, title, link) {
    var heading = UI.el('div', { className: 'section-heading reveal' }, [
      UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: eyebrow }), UI.el('h2', { text: title })])
    ]);
    if (link) heading.appendChild(link);
    return heading;
  }

  function statCard(iconName, value, label) {
    return UI.el('article', { className: 'stat-card card reveal' }, [
      UI.el('span', { className: 'stat-icon' }, [UI.icon(iconName)]),
      UI.el('div', {}, [
        UI.el('strong', { text: '0', dataset: { count: value } }),
        UI.el('span', { text: label })
      ])
    ]);
  }

  App.pages.home = {
    async render() {
      var main = document.getElementById('app');
      var results = await Promise.all([Data.tournaments.list(), Data.games.list(), Data.accounts.list(), Data.applications.list()]);
      var tournaments = results[0], games = results[1], accounts = results[2], applications = results[3];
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
      var upcoming = tournaments.slice().sort(function (a, b) { return new Date(a.startDate).getTime() - new Date(b.startDate).getTime(); });
      var cards = upcoming.map(function (tournament) {
        return UI.tournamentCard(tournament, gameMap[tournament.gameId], approvedCounts[tournament.id] || 0, {
          showAction: false,
          shortDate: true,
          bracket: bracketMap[tournament.id],
          onOpen: function (id) { App.navigate('#/tournament/' + encodeURIComponent(id)); }
        });
      });
      var primaryAction;
      if (user) primaryAction = UI.link('Мой кабинет', '#/profile', 'btn btn-primary btn-large');
      else primaryAction = UI.el('button', { className: 'btn btn-primary btn-large', text: 'Войти', attrs: { type: 'button', 'data-action': 'login' } });
      primaryAction.appendChild(UI.icon('arrow'));

      var hero = UI.el('section', { className: 'hero', attrs: { 'aria-labelledby': 'hero-title' } }, [
        UI.el('canvas', { className: 'hero-canvas', attrs: { id: 'bg-canvas', 'aria-hidden': 'true' } }),
        UI.el('div', { className: 'hero-grain', attrs: { 'aria-hidden': 'true' } }),
        UI.el('div', { className: 'hero-inner' }, [
          UI.el('div', { className: 'hero-content' }, [
            UI.el('span', { className: 'hero-badge' }, [UI.el('span', { className: 'badge-dot' }), 'Киберспорт школы Singularity']),
            UI.el('h1', { className: 'gradient-title', text: 'Турниры. Сетка. Чемпионы.', attrs: { id: 'hero-title' } }),
            UI.el('p', { className: 'hero-subtitle', text: 'Платформа школьных кибертурниров для всех классов' }),
            UI.el('div', { className: 'hero-actions' }, [
              UI.el('a', { className: 'btn btn-primary btn-large', attrs: { href: '#/tournaments' } }, ['Смотреть турниры ', UI.icon('arrow')]),
              primaryAction
            ]),
            UI.el('div', { className: 'hero-signal' }, [UI.el('span'), 'Сезон ' + new Date().getFullYear() + ' · Singularity Arena'])
          ])
        ])
      ]);
      var stats = UI.el('section', { className: 'stats-section page-width', attrs: { 'aria-label': 'Статистика платформы' } }, [
        UI.el('div', { className: 'stats-grid' }, [
          statCard('trophy', tournaments.length, 'Турниры'),
          statCard('users', accounts.length, 'Участники'),
          statCard('gamepad', games.length, 'Игры')
        ])
      ]);
      var upcomingSection = UI.el('section', { className: 'section page-width', attrs: { 'aria-labelledby': 'upcoming-title' } }, [
        sectionHeading('Сезон уже здесь', 'Ближайшие турниры', UI.link('Все турниры', '#/tournaments', 'text-link')),
        UI.el('div', { className: 'tournament-grid' }, cards)
      ]);
      upcomingSection.querySelector('h2').id = 'upcoming-title';
      var steps = [
        { number: '01', icon: 'user', title: 'Войди по выданному логину', text: 'Администрация выдаёт доступ. Никакой свободной регистрации.' },
        { number: '02', icon: 'plus', title: 'Подай заявку', text: 'Выбери турнир, собери команду и отправь заявку на участие.' },
        { number: '03', icon: 'trophy', title: 'Играй в сетке', text: 'Следи за матчами, побеждай и становись чемпионом школы.' }
      ];
      var stepCards = steps.map(function (step) {
        return UI.el('article', { className: 'step-card card reveal' }, [
          UI.el('span', { className: 'step-number', text: step.number }),
          UI.el('span', { className: 'step-icon' }, [UI.icon(step.icon)]),
          UI.el('h3', { text: step.title }),
          UI.el('p', { text: step.text })
        ]);
      });
      var howSection = UI.el('section', { className: 'section how-section', id: 'how-it-works', attrs: { 'aria-labelledby': 'how-title' } }, [
        UI.el('div', { className: 'page-width' }, [
          sectionHeading('Три шага до сетки', 'Как это работает'),
          UI.el('div', { className: 'steps-grid' }, stepCards)
        ])
      ]);
      howSection.querySelector('h2').id = 'how-title';
      var gameCards = games.map(function (game) { return UI.gameCard(game); });
      var gamesSection = UI.el('section', { className: 'section page-width games-section', id: 'games', attrs: { 'aria-labelledby': 'games-title' } }, [
        sectionHeading('Выбери свою арену', 'Наши игры'),
        UI.el('div', { className: 'games-grid' }, gameCards)
      ]);
      gamesSection.querySelector('h2').id = 'games-title';
      UI.clear(main);
      main.append(hero, stats, upcomingSection, howSection, gamesSection);
      if (typeof App.initHeroBackground === 'function') App.initHeroBackground();
      UI.initAnimations(main);
    }
  };
})(window);
