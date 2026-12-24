/* Stage 8 — team creation, invitations and the team detail page. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var teamViewCleanup = null;

  function rosterValues(value) {
    if (Data._internal && typeof Data._internal.rosterValues === 'function') return Data._internal.rosterValues(value);
    var source = Array.isArray(value) ? value : String(value || '').split(',');
    var result = [];
    source.forEach(function (item) {
      var login = String(item || '').trim();
      if (login && !result.some(function (old) { return old.toLowerCase() === login.toLowerCase(); })) result.push(login);
    });
    return result;
  }

  function isTeamFormat(format) { return format === '3v3' || format === '5v5'; }
  function isSoloFormat(format) { return format === '1v1' || format === 'solo'; }
  function normalize(value) { return String(value || '').trim().toLowerCase(); }
  function fullName(account) {
    return account ? (String(account.firstName || '') + ' ' + String(account.lastName || '')).trim() || account.login : '';
  }

  function teamRoster(team, invitations) {
    if (!team) return [];
    var accepted = (invitations || []).filter(function (item) {
      return item.teamId === team.id && item.status === 'accepted';
    }).sort(function (a, b) {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }).map(function (item) { return item.invitedLogin; });
    return rosterValues([team.captainLogin].concat(accepted));
  }

  function limits(format) {
    if (format === '3v3') return { min: 2, max: 3 };
    if (format === '5v5') return { min: 4, max: 5 };
    return { min: 1, max: 1 };
  }

  function statusBadge(status) {
    var labels = {
      assembling: 'Сбор команды', submitted: 'Заявка отправлена', approved: 'Одобрена',
      rejected: 'Отклонена', accepted: 'Принято', expired: 'Истёк', pending: 'Ожидает ответа'
    };
    var classes = {
      assembling: 'status-pending', submitted: 'status-pending', approved: 'status-approved',
      rejected: 'status-rejected', accepted: 'status-approved', expired: 'status-finished', pending: 'status-pending'
    };
    return UI.el('span', { className: 'status-badge ' + (classes[status] || 'status-finished'), text: labels[status] || status || 'Неизвестно' });
  }

  function accountList(accounts) {
    var map = {};
    (accounts || []).forEach(function (account) { map[normalize(account.login)] = account; });
    return map;
  }

  function rosterChips(roster, accounts, captainLogin) {
    var map = accountList(accounts);
    var list = UI.el('div', { className: 'roster-chips team-roster-chips' });
    rosterValues(roster).forEach(function (login) {
      var account = map[normalize(login)];
      var label = account ? fullName(account) + ' (@' + account.login + ')' : login;
      list.appendChild(UI.el('span', { className: 'roster-chip' + (normalize(login) === normalize(captainLogin) ? ' is-captain' : ''), text: label + (normalize(login) === normalize(captainLogin) ? ' · капитан' : '') }));
    });
    return list;
  }

  function remainingText(value) {
    var difference = new Date(value).getTime() - Date.now();
    if (!Number.isFinite(difference) || difference <= 0) return 'Истёк';
    var seconds = Math.floor(difference / 1000);
    var days = Math.floor(seconds / 86400);
    var hours = Math.floor((seconds % 86400) / 3600);
    var minutes = Math.floor((seconds % 3600) / 60);
    var secs = seconds % 60;
    if (days) return days + ' дн. ' + hours + ' ч.';
    if (hours) return hours + ' ч. ' + minutes + ' мин.';
    return minutes + ' мин. ' + String(secs).padStart(2, '0') + ' с.';
  }

  function showError(error, fallback) {
    UI.toast(UI.errorMessage(error, fallback), 'error');
  }

  function findMembership(teams, invitations, user, tournamentId) {
    if (!user) return null;
    var captain = teams.find(function (team) {
      return team.tournamentId === tournamentId && normalize(team.captainLogin) === normalize(user.login);
    });
    if (captain) return { team: captain, role: 'captain' };
    var team = teams.find(function (item) {
      return item.tournamentId === tournamentId && (invitations || []).some(function (invitation) {
        return invitation.teamId === item.id && invitation.status === 'accepted' &&
          normalize(invitation.invitedLogin) === normalize(user.login);
      });
    });
    return team ? { team: team, role: 'member' } : null;
  }

  App.teamUtils = {
    rosterValues: rosterValues,
    isTeamFormat: isTeamFormat,
    isSoloFormat: isSoloFormat,
    teamRoster: teamRoster,
    limits: limits,
    statusBadge: statusBadge,
    rosterChips: rosterChips,
    fullName: fullName,
    remainingText: remainingText,
    findMembership: findMembership
  };

  App.stopTeamView = function () {
    if (teamViewCleanup) {
      teamViewCleanup();
      teamViewCleanup = null;
    }
  };

  function playerChoices(accounts, user, invitations, team) {
    var accepted = (invitations || []).filter(function (item) { return item.status === 'accepted'; }).map(function (item) { return normalize(item.invitedLogin); });
    var pending = (invitations || []).filter(function (item) { return item.status === 'pending'; }).map(function (item) { return normalize(item.invitedLogin); });
    var choices = UI.el('div', { className: 'team-player-choices' });
    var available = 0;
    (accounts || []).forEach(function (account) {
      if (normalize(account.login) === normalize(user.login) || normalize(account.login) === normalize(team.captainLogin)) return;
      var isAccepted = accepted.indexOf(normalize(account.login)) >= 0;
      var isPending = pending.indexOf(normalize(account.login)) >= 0;
      if (isAccepted) return;
      var input = UI.el('input', {
        attrs: { type: 'checkbox', value: account.login, disabled: isPending ? 'disabled' : null },
        dataset: { playerChoice: account.login }
      });
      if (isPending) input.disabled = true;
      var label = UI.el('label', { className: 'team-player-choice' + (isPending ? ' is-pending' : '') }, [
        input,
        UI.el('span', {}, [
          UI.el('strong', { text: fullName(account) }),
          UI.el('small', { text: '@' + account.login + (isPending ? ' · приглашение уже отправлено' : '') })
        ])
      ]);
      choices.appendChild(label);
      if (!isPending) available += 1;
    });
    if (!available && !choices.children.length) choices.appendChild(UI.el('p', { className: 'form-hint', text: 'Нет доступных игроков для приглашения.' }));
    return { element: choices, available: available };
  }

  function selectedPlayers(form) {
    return Array.prototype.slice.call(form.querySelectorAll('[data-player-choice]:checked')).map(function (input) { return input.value; });
  }

  App.openInvitePlayers = async function (team) {
    if (!team) return;
    var user = App.state.user;
    var results = await Promise.all([Data.accounts.list(), Data.invitations.list({ teamId: team.id })]);
    var choices = playerChoices(results[0], user, results[1], team);
    if (!choices.available) { UI.toast('Нет доступных игроков для приглашения', 'info'); return; }
    var form = UI.el('form', { className: 'team-invite-form' });
    var error = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var submit = UI.button('Отправить приглашения', 'btn btn-primary', null, { type: 'submit' });
    form.append(UI.el('p', { className: 'form-hint', text: 'Выберите игроков. Приглашение будет активно в течение срока турнира.' }), choices.element, error, submit);
    var modal = UI.openModal({ title: 'Пригласить в ' + team.name, content: form, className: 'team-invite-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      var selected = selectedPlayers(form);
      if (!selected.length) { error.textContent = 'Выберите хотя бы одного игрока'; error.hidden = false; return; }
      submit.disabled = true;
      error.hidden = true;
      try {
        for (var index = 0; index < selected.length; index += 1) {
          await Data.invitations.create({ teamId: team.id, invitedLogin: selected[index] });
        }
        modal.close();
        UI.toast('Приглашения отправлены', 'success');
        await App.renderRoute();
      } catch (mutationError) {
        error.textContent = UI.errorMessage(mutationError, 'Не удалось отправить приглашения');
        error.hidden = false;
        submit.disabled = false;
      }
    });
  };

  App.openTeamApplication = async function (tournament) {
    var user = App.state.user;
    if (!user || !tournament) return;
    var results = await Promise.all([
      Data.teams.list({ tournamentId: tournament.id }),
      Data.invitations.list({ playerLogin: user.login }),
      Data.accounts.list()
    ]);
    var membership = findMembership(results[0], results[1], user, tournament.id);
    if (membership) {
      App.navigate('#/team/' + encodeURIComponent(membership.team.id));
      return;
    }
    var form = UI.el('form', { className: 'team-create-form' });
    var nameInput = UI.el('input', {
      attrs: { id: 'team-name', name: 'name', type: 'text', required: 'required', minlength: '2', maxlength: '60', autocomplete: 'off' }
    });
    var choices = playerChoices(results[2], user, [], { captainLogin: user.login });
    var error = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var submit = UI.button('Создать команду', 'btn btn-primary btn-large', null, { type: 'submit' });
    form.append(
      UI.el('p', { className: 'application-identity', text: 'Создайте команду для ' + tournament.title + '. Вы будете капитаном.' }),
      UI.el('div', { className: 'form-field' }, [
        UI.el('label', { attrs: { for: 'team-name' }, text: 'Название команды' }), nameInput,
        UI.el('small', { className: 'form-hint', text: 'От 2 до 60 символов' })
      ]),
      UI.el('span', { className: 'form-label', text: 'Пригласить игроков (необязательно)' }), choices.element,
      UI.el('small', { className: 'form-hint', text: 'Для ' + tournament.format + ' нужно ' + limits(tournament.format).min + '–' + limits(tournament.format).max + ' игроков включая капитана.' }),
      error, submit
    );
    var modal = UI.openModal({ title: 'Новая команда', content: form, className: 'team-create-modal' });
    var createdTeam = null;
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      var name = nameInput.value.trim();
      if (name.length < 2 || name.length > 60) { error.textContent = 'Название должно содержать от 2 до 60 символов'; error.hidden = false; return; }
      submit.disabled = true;
      error.hidden = true;
      try {
        createdTeam = await Data.teams.create({ tournamentId: tournament.id, name: name });
        var selected = selectedPlayers(form);
        for (var index = 0; index < selected.length; index += 1) {
          await Data.invitations.create({ teamId: createdTeam.id, invitedLogin: selected[index] });
        }
        modal.close();
        UI.toast('Команда создана', 'success');
        App.navigate('#/team/' + encodeURIComponent(createdTeam.id));
      } catch (mutationError) {
        if (createdTeam) {
          modal.close();
          App.navigate('#/team/' + encodeURIComponent(createdTeam.id));
        }
        showError(mutationError, 'Не удалось создать команду');
        if (modal.element.isConnected) submit.disabled = false;
      }
    });
  };

  App.submitTeamApplication = async function (team) {
    if (!team || !App.state.user) return;
    var user = App.state.user;
    var results = await Promise.all([
      Data.tournaments.get(team.tournamentId), Data.invitations.list({ teamId: team.id }),
      Data.applications.list({ tournamentId: team.tournamentId }), Data.accounts.list()
    ]);
    var tournament = results[0];
    var invitations = results[1];
    var roster = teamRoster(team, invitations);
    var limitsForFormat = limits(tournament.format);
    if (roster.length < limitsForFormat.min || roster.length > limitsForFormat.max) {
      UI.toast('Размер команды должен быть от ' + limitsForFormat.min + ' до ' + limitsForFormat.max + ' игроков', 'error');
      return;
    }
    var note = UI.el('textarea', { attrs: { id: 'team-roster-note', name: 'rosterNote', rows: '3', placeholder: 'Комментарий для администратора (необязательно)' } });
    var error = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var submit = UI.button('Отправить заявку', 'btn btn-primary', null, { type: 'submit' });
    var form = UI.el('form', { className: 'team-submit-form' }, [
      UI.el('p', { className: 'application-identity', text: 'Состав: ' + roster.length + ' игроков. Капитан и принятые игроки будут включены в заявку.' }),
      rosterChips(roster, results[3], team.captainLogin),
      UI.el('label', { attrs: { for: 'team-roster-note' }, text: 'Комментарий' }), note, error, submit
    ]);
    var modal = UI.openModal({ title: 'Заявка команды ' + team.name, content: form, className: 'team-submit-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      error.hidden = true;
      try {
        await Data.applications.submit({
          tournamentId: tournament.id, accountLogin: user.login, teamId: team.id,
          teamName: team.name, captainLogin: team.captainLogin, roster: roster,
          rosterNote: note.value.trim()
        });
        modal.close();
        UI.toast('Заявка команды отправлена', 'success');
        await App.renderRoute();
      } catch (mutationError) {
        error.textContent = UI.errorMessage(mutationError, 'Не удалось отправить заявку');
        error.hidden = false;
        submit.disabled = false;
      }
    });
  };

  App.respondInvitation = async function (invitation, accept) {
    if (!invitation) return;
    try {
      var result = await Data.invitations.respond(invitation.id, accept);
      UI.toast(accept ? 'Приглашение принято' : 'Приглашение отклонено', accept ? 'success' : 'info');
      if (result && result.rejectedInvitations && result.rejectedInvitations.length) {
        UI.toast('Другие приглашения автоматически отклонены: вы уже в команде', 'info', 6000);
      }
      await App.renderRoute();
      return result;
    } catch (error) {
      showError(error, 'Не удалось ответить на приглашение');
      return null;
    }
  };

  App.cancelInvitation = async function (invitation) {
    if (!invitation) return;
    try {
      await Data.invitations.cancel(invitation.id);
      UI.toast('Приглашение отменено', 'info');
      await App.renderRoute();
    } catch (error) { showError(error, 'Не удалось отменить приглашение'); }
  };

  function invitationItem(invitation, user, team, accounts, tournament) {
    var account = accounts[normalize(invitation.invitedLogin)];
    var isCaptain = normalize(team.captainLogin) === normalize(user && user.login);
    var isOwner = normalize(invitation.invitedLogin) === normalize(user && user.login);
    var actions = UI.el('div', { className: 'moderation-actions' });
    if (invitation.status === 'pending' && isOwner) {
      actions.append(
        UI.button('Принять', 'btn btn-primary btn-small', function () { App.respondInvitation(invitation, true); }, { 'data-accept-invitation': invitation.id }),
        UI.button('Отклонить', 'btn btn-ghost btn-small', function () { App.respondInvitation(invitation, false); }, { 'data-reject-invitation': invitation.id })
      );
    } else if (invitation.status === 'pending' && isCaptain) {
      actions.appendChild(UI.button('Отменить', 'btn btn-ghost btn-small', function () { App.cancelInvitation(invitation); }, { 'data-cancel-invitation': invitation.id }));
    }
    var expiry = invitation.status === 'pending' ? UI.el('small', { className: 'invitation-timer', dataset: { expiry: invitation.expiresAt }, text: remainingText(invitation.expiresAt) }) : null;
    return UI.el('article', { className: 'invitation-item card', dataset: { invitationId: invitation.id } }, [
      UI.el('div', { className: 'invitation-person' }, [
        UI.avatar(account || { login: invitation.invitedLogin, firstName: invitation.invitedLogin, lastName: '' }),
        UI.el('div', {}, [
          UI.el('strong', { text: account ? fullName(account) : invitation.invitedLogin }),
          UI.el('span', { text: '@' + invitation.invitedLogin })
        ])
      ]),
      UI.el('div', { className: 'invitation-meta' }, [statusBadge(invitation.status), expiry]),
      invitation.reason ? UI.el('p', { className: 'invitation-reason', text: invitation.reason }) : null,
      actions
    ]);
  }

  function startTimers() {
    var expired = false;
    function tick() {
      if (expired) return;
      var shouldRefresh = false;
      document.querySelectorAll('[data-expiry]').forEach(function (node) {
        var value = node.getAttribute('data-expiry');
        node.textContent = remainingText(value);
        if (new Date(value).getTime() <= Date.now()) shouldRefresh = true;
      });
      if (shouldRefresh && !expired) {
        expired = true;
        Promise.resolve(Data.invitations.expire()).then(function () { return App.renderRoute(); }).catch(function () { expired = false; });
      }
    }
    tick();
    var timer = global.setInterval(tick, 1000);
    teamViewCleanup = function () { global.clearInterval(timer); };
  }

  App.pages.team = {
    async render(context) {
      App.stopTeamView();
      var main = document.getElementById('app');
      var params = context && context.params ? context.params : {};
      var team = await Data.teams.get(params.id);
      if (!team) {
        UI.clear(main);
        main.appendChild(UI.el('section', { className: 'page-shell page-width' }, [UI.emptyState('users', 'Команда не найдена', 'Ссылка могла устареть.', UI.link('К турнирам', '#/tournaments', 'btn btn-primary'))]));
        return;
      }
      var user = context && context.user ? context.user : App.state.user;
      var results = await Promise.all([
        Data.tournaments.get(team.tournamentId), Data.applications.list({ tournamentId: team.tournamentId }), Data.accounts.list()
      ]);
      var tournament = results[0], applications = results[1], accountRows = results[2];
      var accounts = accountList(accountRows);
      var isAdmin = !!(user && user.role === 'admin');
      var isCaptain = !!(user && normalize(user.login) === normalize(team.captainLogin));
      var invitations = [];
      if (user && (isAdmin || isCaptain)) invitations = await Data.invitations.list({ teamId: team.id });
      else if (user) {
        var own = await Data.invitations.list({ playerLogin: user.login });
        invitations = own.filter(function (item) { return item.teamId === team.id; });
        if (invitations.some(function (item) { return item.status === 'accepted' && normalize(item.invitedLogin) === normalize(user.login); })) {
          invitations = await Data.invitations.list({ teamId: team.id });
        }
      }
      var isMember = isCaptain || invitations.some(function (item) { return item.status === 'accepted' && normalize(item.invitedLogin) === normalize(user && user.login); });
      var application = applications.find(function (item) { return item.teamId === team.id; }) || null;
      var canSeeInvitations = isMember || isAdmin;
      var roster = application && (application.status === 'pending' || application.status === 'approved') && rosterValues(application.roster).length
        ? rosterValues(application.roster)
        : (canSeeInvitations ? teamRoster(team, invitations) : rosterValues(team.roster && team.roster.length ? team.roster : [team.captainLogin]));
      if (!roster.length) roster = [team.captainLogin];
      var limitsForFormat = limits(tournament.format);
      var canAssemble = isCaptain && (team.status === 'assembling' || team.status === 'rejected') && tournament.status === 'registration';
      var back = UI.link('← ' + tournament.title, '#/tournament/' + encodeURIComponent(tournament.id), 'back-link');
      var heading = UI.el('div', { className: 'page-heading team-heading reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Команда · ' + tournament.format }),
        UI.el('h1', { className: 'gradient-title', text: team.name }),
        UI.el('p', { text: tournament.title + ' · таймаут приглашений: ' + (tournament.invitationTimeoutDays || 7) + ' дн.' })
      ]);
      var rosterCard = UI.el('article', { className: 'detail-card card reveal team-roster-card' }, [
        UI.el('div', { className: 'section-heading compact' }, [
          UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Состав' }), UI.el('h2', { text: roster.length + ' из ' + limitsForFormat.max + ' игроков' })]),
          statusBadge(team.status)
        ]),
        rosterChips(roster, accountRows, team.captainLogin),
        application && application.rosterNote ? UI.el('p', { className: 'form-hint', text: 'Комментарий: ' + application.rosterNote }) : null
      ]);
      var actions = UI.el('article', { className: 'detail-card apply-card card reveal' }, [
        UI.el('span', { className: 'eyebrow', text: 'Управление' }), UI.el('h2', { text: 'Действия команды' })
      ]);
      if (canAssemble) {
        actions.append(
          UI.button('Пригласить игроков', 'btn btn-primary', function () { App.openInvitePlayers(team).catch(function (error) { showError(error, 'Не удалось открыть приглашения'); }); }, { 'data-action': 'invite-players' }),
          UI.button('Отправить заявку', 'btn btn-ghost', function () { App.submitTeamApplication(team).catch(function (error) { showError(error, 'Не удалось отправить заявку'); }); }, { 'data-action': 'submit-team' }),
          UI.el('p', { className: 'form-hint', text: 'Нужно от ' + limitsForFormat.min + ' до ' + limitsForFormat.max + ' игроков включая капитана.' })
        );
      }
      if (isCaptain && application && application.status === 'pending') {
        actions.appendChild(UI.button('Отозвать заявку', 'btn btn-danger btn-ghost', function () { App.withdrawApplication(application).catch(function (error) { showError(error, 'Не удалось отозвать заявку'); }); }));
      }
      if (isAdmin && application && application.status === 'pending') {
        actions.append(
          UI.button('Одобрить заявку', 'btn btn-primary btn-small', function () { App.moderateApplication(application, 'approved').catch(function (error) { showError(error, 'Не удалось одобрить заявку'); }); }),
          UI.button('Отклонить заявку', 'btn btn-ghost btn-small', function () { App.moderateApplication(application, 'rejected').catch(function (error) { showError(error, 'Не удалось отклонить заявку'); }); })
        );
      }
      if (!actions.querySelector('button, a')) actions.appendChild(UI.el('p', { className: 'form-hint', text: isMember || isAdmin ? 'Изменения состава доступны капитану до отправки заявки.' : 'Статус и состав команды.' }));
      var content = [back, heading, UI.el('div', { className: 'detail-layout' }, [UI.el('div', { className: 'detail-main' }, [rosterCard]), UI.el('aside', { className: 'detail-sidebar' }, [actions])])];
      if (canSeeInvitations || invitations.length) {
        var invitationList = UI.el('div', { className: 'invitation-list' });
        if (invitations.length) invitations.forEach(function (invitation) { invitationList.appendChild(invitationItem(invitation, user, team, accounts, tournament)); });
        else invitationList.appendChild(UI.el('p', { className: 'moderation-empty', text: 'Приглашений пока нет' }));
        content.push(UI.el('article', { className: 'detail-card card reveal invitations-card' }, [
          UI.el('div', { className: 'section-heading compact' }, [UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Приглашения' }), UI.el('h2', { text: 'Сбор состава' })]), UI.el('span', { className: 'section-count', text: invitations.length })]),
          invitationList
        ]));
      }
      var page = UI.el('section', { className: 'page-shell team-page page-width' }, content);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
      startTimers();
    }
  };
})(window);
