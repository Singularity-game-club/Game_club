/* Full administrator dashboard: overview, tournament CRUD and moderation. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};
  var adminState = {
    tab: 'overview', accountQuery: '', accountGrade: 'all', accountRole: 'all',
    studentQuery: '', studentGrade: 'all', studentRegistration: 'all',
    applicationTournament: 'all', applicationStatus: 'pending'
  };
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
    return UI.rosterChips(roster);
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

  function cloneRecord(record) {
    return record === undefined || record === null ? record : JSON.parse(JSON.stringify(record));
  }

  function fullName(account) {
    return (String(account && account.firstName || '') + ' ' + String(account && account.lastName || '')).trim() || (account && account.login) || '';
  }

  function normalized(value) {
    return String(value || '').trim().toLowerCase();
  }

  function iconButton(iconName, label, className, onClick, extraAttrs) {
    var button = UI.button('', 'icon-button ' + (className || ''), onClick, Object.assign({
      'aria-label': label,
      title: label
    }, extraAttrs || {}));
    button.appendChild(UI.icon(iconName));
    button.appendChild(UI.el('span', { className: 'visually-hidden', text: label }));
    return button;
  }

  function fieldError(id) {
    return UI.el('small', { className: 'field-error', id: id, attrs: { role: 'alert' }, props: { hidden: true } });
  }

  function formField(labelText, control, error, hint, className) {
    var children = [UI.el('label', { attrs: { for: control.id }, text: labelText }), control];
    if (error) children.push(error);
    if (hint) children.push(UI.el('small', { className: 'form-hint', text: hint }));
    return UI.el('div', { className: 'form-field ' + (className || '') }, children);
  }

  function refreshAfterMutation() {
    if (typeof App.renderRoute === 'function') return App.renderRoute();
    return Promise.resolve();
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
    var timeoutSelect = makeSelect('tournament-invitation-timeout', [1, 2, 3, 5, 7].map(function (value) {
      return { value: String(value), label: value + ' дн.' };
    }), String(tournament && tournament.invitationTimeoutDays ? tournament.invitationTimeoutDays : 7));
    form.append(
      field('Название', titleInput, 'title'),
      field('Игра', gameSelect, 'gameId'),
      field('Формат', formatSelect, 'format'),
      field('Максимум мест', slotsSelect, 'maxSlots'),
      field('Дата и время', dateInput, 'startDate'),
      field('Приз', prizeInput, 'prize'),
      field('Статус', statusSelect, 'status'),
      field('Срок приглашения', timeoutSelect, 'invitationTimeoutDays', 'Доступны 1, 2, 3, 5 или 7 дней'),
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
        startDate: dateValid, status: statusValid,
        invitationTimeoutDays: [1, 2, 3, 5, 7].indexOf(Number(timeoutSelect.value)) !== -1
      };
      var messages = {
        title: 'Название должно содержать от 3 до 60 символов', gameId: 'Выберите игру', format: 'Выберите формат игры',
        maxSlots: 'Выберите количество мест', startDate: 'Укажите корректную дату и время', status: 'Выберите статус',
        invitationTimeoutDays: 'Выберите срок от 1 до 7 дней'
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
      'tournament-max-slots': 'maxSlots', 'tournament-start-date': 'startDate', 'tournament-status': 'status',
      'tournament-invitation-timeout': 'invitationTimeoutDays'
    };
    [titleInput, gameSelect, formatSelect, slotsSelect, dateInput, statusSelect, timeoutSelect].forEach(function (control) {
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
          prize: prizeInput.value.trim() || 'Грамота', description: descriptionInput.value.trim(), status: statusSelect.value,
          invitationTimeoutDays: Number(timeoutSelect.value)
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
    var snapshotTeams = await Data.teams.list({ tournamentId: tournament.id });
    var snapshotInvitationGroups = await Promise.all(snapshotTeams.map(function (team) {
      return Data.invitations.list({ teamId: team.id }).catch(function () { return []; });
    }));
    var snapshot = {
      tournament: JSON.parse(JSON.stringify(tournament)),
      applications: await Data.applications.list({ tournamentId: tournament.id }),
      teams: snapshotTeams,
      invitations: Array.prototype.concat.apply([], snapshotInvitationGroups),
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

  var GAME_EMOJIS = ['🌟', '👑', '⚔️', '🚀', '🐉️', '🏆', '🕹️', '🧙', '🔥'];
  var GAME_COLORS = ['#7C3AED', '#22D3EE', '#E879F9', '#FBBF24', '#A3E635', '#FF7A1A', '#4C8DFF', '#F87171'];
  var GAME_FORMATS = ['1v1', '3v3', '5v5', 'solo'];

  async function openGameForm(game) {
    var games = await Data.games.list();
    var editing = !!game;
    var original = game ? cloneRecord(game) : null;
    var initialColor = game && /^#[0-9a-f]{6}$/i.test(game.color || '') ? game.color : '#7C3AED';
    var selectedEmoji = game && game.emoji ? game.emoji : '🌟';
    var selectedColor = initialColor;
    var selectedFormats = game && Array.isArray(game.formats) && game.formats.length ? game.formats.slice() : ['1v1'];
    var emojiOptions = GAME_EMOJIS.slice();
    if (selectedEmoji && emojiOptions.indexOf(selectedEmoji) < 0) emojiOptions.unshift(selectedEmoji);
    var touched = {};
    var form = UI.el('form', { className: 'game-form admin-form', attrs: { novalidate: 'novalidate' } });
    var nameInput = UI.el('input', {
      attrs: { id: 'game-name', name: 'name', type: 'text', required: 'required', minlength: '2', maxlength: '40', autocomplete: 'off' },
      props: { value: game ? game.name : '' }
    });
    var nameError = fieldError('game-name-error');
    var emojiError = fieldError('game-emoji-error');
    var colorError = fieldError('game-color-error');
    var formatsError = fieldError('game-formats-error');
    var emojiPicker = UI.el('div', { className: 'emoji-picker', attrs: { role: 'group', 'aria-label': 'Эмодзи игры', 'aria-required': 'true' } });
    var emojiButtons = [];
    function updatePreview() {
      UI.clear(preview);
      var card = UI.gameCard({
        name: nameInput.value.trim() || 'Название игры', emoji: selectedEmoji,
        color: selectedColor, formats: selectedFormats
      });
      card.classList.add('visible');
      preview.appendChild(card);
    }
    function chooseEmoji(value) {
      selectedEmoji = value;
      emojiButtons.forEach(function (item) {
        var selected = item.value === value;
        item.button.classList.toggle('active', selected);
        item.button.setAttribute('aria-pressed', String(selected));
      });
      touched.emoji = true;
      updatePreview();
      validate(false);
    }
    emojiOptions.forEach(function (value) {
      var button = UI.button(value, 'emoji-choice' + (value === selectedEmoji ? ' active' : ''), function () { chooseEmoji(value); }, {
        'aria-label': 'Эмодзи ' + value,
        'aria-pressed': String(value === selectedEmoji),
        'data-emoji': value
      });
      emojiButtons.push({ value: value, button: button });
      emojiPicker.appendChild(button);
    });
    var colorInput = UI.el('input', {
      attrs: { id: 'game-color', name: 'color', type: 'color', required: 'required', 'aria-label': 'Цвет игры' },
      props: { value: selectedColor }
    });
    var colorPresets = UI.el('div', { className: 'color-presets', attrs: { role: 'group', 'aria-label': 'Готовые цвета' } });
    GAME_COLORS.forEach(function (color) {
      colorPresets.appendChild(UI.button('', 'color-preset', function () {
        selectedColor = color;
        colorInput.value = color;
        touched.color = true;
        colorPresets.querySelectorAll('.color-preset').forEach(function (item) {
          var active = normalized(item.getAttribute('data-color')) === normalized(selectedColor);
          item.classList.toggle('active', active);
          item.setAttribute('aria-pressed', String(active));
        });
        updatePreview();
        validate(false);
      }, { 'aria-label': 'Цвет ' + color, 'aria-pressed': String(color.toLowerCase() === selectedColor.toLowerCase()), 'data-color': color }));
      var preset = colorPresets.lastChild;
      preset.style.setProperty('background', color);
      if (color.toLowerCase() === selectedColor.toLowerCase()) preset.classList.add('active');
    });
    var formatsPicker = UI.el('div', { className: 'format-checkboxes', attrs: { role: 'group', 'aria-label': 'Форматы игры', 'aria-required': 'true' } });
    GAME_FORMATS.forEach(function (format) {
      var checkbox = UI.el('input', {
        attrs: { id: 'game-format-' + format, name: 'formats', type: 'checkbox', value: format },
        props: { checked: selectedFormats.indexOf(format) !== -1 }
      });
      checkbox.addEventListener('change', function () {
        if (checkbox.checked) {
          if (selectedFormats.indexOf(format) < 0) selectedFormats.push(format);
        } else selectedFormats = selectedFormats.filter(function (item) { return item !== format; });
        touched.formats = true;
        updatePreview();
        validate(false);
      });
      formatsPicker.appendChild(UI.el('label', { className: 'format-checkbox', attrs: { for: checkbox.id } }, [checkbox, UI.el('span', { text: format })]));
    });
    var preview = UI.el('div', { className: 'game-live-preview', attrs: { 'aria-label': 'Предпросмотр игры' } });
    var formError = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var cancel = UI.button('Отмена', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button(editing ? 'Сохранить игру' : 'Добавить игру', 'btn btn-primary', null, { type: 'submit' });
    form.append(
      formField('Название игры', nameInput, nameError, 'От 2 до 40 символов; название должно быть уникальным.', 'field-name'),
      UI.el('div', { className: 'form-field' }, [UI.el('span', { className: 'form-label', text: 'Эмодзи' }), emojiPicker, emojiError]),
      formField('Цвет', colorInput, colorError, 'Можно выбрать цвет в палитре или через цветовой инструмент.', 'field-color'),
      colorPresets,
      UI.el('div', { className: 'form-field' }, [UI.el('span', { className: 'form-label', text: 'Форматы' }), formatsPicker, formatsError]),
      UI.el('div', { className: 'form-field game-preview-field' }, [UI.el('span', { className: 'form-label', text: 'Живой предпросмотр' }), preview]),
      formError,
      UI.el('div', { className: 'modal-actions' }, [cancel, submit])
    );

    function validate(showEmpty) {
      var name = nameInput.value.trim();
      var nameLengthValid = name.length >= 2 && name.length <= 40;
      var duplicate = games.some(function (item) {
        return (!original || item.id !== original.id) && normalized(item.name) === normalized(name);
      });
      var nameValid = nameLengthValid && !duplicate;
      nameError.textContent = !nameLengthValid ? 'Название должно содержать от 2 до 40 символов' : (duplicate ? 'Игра с таким названием уже существует' : '');
      nameError.hidden = nameValid || (!showEmpty && !touched.name);
      var emojiValid = emojiOptions.indexOf(selectedEmoji) !== -1;
      emojiError.textContent = emojiValid ? '' : 'Выберите эмодзи игры';
      emojiError.hidden = emojiValid || (!showEmpty && !touched.emoji);
      var colorValid = /^#[0-9a-f]{6}$/i.test(selectedColor);
      colorError.textContent = colorValid ? '' : 'Выберите корректный цвет';
      colorError.hidden = colorValid || (!showEmpty && !touched.color);
      var formatsValid = selectedFormats.length > 0 && selectedFormats.every(function (format) { return GAME_FORMATS.indexOf(format) !== -1; });
      formatsError.textContent = formatsValid ? '' : 'Выберите хотя бы один формат';
      formatsError.hidden = formatsValid || (!showEmpty && !touched.formats);
      return nameValid && emojiValid && colorValid && formatsValid;
    }
    nameInput.addEventListener('input', function () { touched.name = true; updatePreview(); validate(false); });
    colorInput.addEventListener('input', function () {
      selectedColor = colorInput.value;
      touched.color = true;
      colorPresets.querySelectorAll('.color-preset').forEach(function (button) {
        var active = normalized(button.getAttribute('data-color')) === normalized(selectedColor);
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      updatePreview();
      validate(false);
    });
    var modal = UI.openModal({ title: editing ? 'Редактировать игру' : 'Добавить игру', content: form, className: 'game-form-modal admin-modal' });
    updatePreview();
    validate(false);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled || !validate(true)) return;
      submit.disabled = true;
      formError.hidden = true;
      try {
        var payload = { name: nameInput.value.trim(), emoji: selectedEmoji, color: selectedColor, formats: selectedFormats.slice() };
        if (editing) await Data.games.update(original.id, payload);
        else await Data.games.create(payload);
        modal.close();
        adminState.tab = 'games';
        UI.toast(editing ? 'Игра обновлена' : 'Игра добавлена', 'success');
        await refreshAfterMutation();
      } catch (error) {
        formError.textContent = UI.errorMessage(error, 'Не удалось сохранить игру');
        formError.hidden = false;
      } finally {
        if (modal.element.isConnected) submit.disabled = false;
      }
    });
  }

  async function deleteGame(game) {
    var count = await Data._internal.countTournamentsForGame(game.id);
    if (count) {
      UI.toast('Нельзя удалить игру: есть турниры (' + count + ')', 'error');
      return false;
    }
    var accepted = await UI.confirmDialog({
      title: 'Удалить игру?',
      message: 'Игра „' + game.name + '“ будет удалена. Действие можно отменить в течение 5 секунд.',
      confirmText: 'Удалить', danger: true
    });
    if (!accepted) return false;
    var snapshot = cloneRecord(game);
    try {
      await Data.games.remove(game.id);
      adminState.tab = 'games';
      UI.toast('Игра удалена', 'info', 5000, {
        label: 'Отменить',
        onClick: async function () {
          await Data._internal.restoreGame(snapshot);
          UI.toast('Игра восстановлена', 'success');
          await refreshAfterMutation();
        }
      });
      await refreshAfterMutation();
      return true;
    } catch (error) { showMutationError(error); return false; }
  }

  async function openAccountForm(account) {
    var accounts = await Data.accounts.list();
    var editing = !!account;
    var original = account ? cloneRecord(account) : null;
    var currentUser = App.state && App.state.user;
    var isSelf = !!(original && currentUser && normalized(currentUser.login) === normalized(original.login));
    var adminCount = accounts.filter(function (item) { return item.role === 'admin'; }).length;
    var form = UI.el('form', { className: 'account-form admin-form', attrs: { novalidate: 'novalidate' } });
    var loginInput = UI.el('input', {
      attrs: { id: 'account-login', name: 'login', type: 'text', required: 'required', minlength: '3', maxlength: '40', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' },
      props: { value: original ? original.login : '' }
    });
    var firstInput = UI.el('input', { attrs: { id: 'account-first-name', name: 'firstName', type: 'text', required: 'required', maxlength: '60', autocomplete: 'given-name' }, props: { value: original ? original.firstName : '' } });
    var lastInput = UI.el('input', { attrs: { id: 'account-last-name', name: 'lastName', type: 'text', required: 'required', maxlength: '60', autocomplete: 'family-name' }, props: { value: original ? original.lastName : '' } });
    var gradeSelect = makeSelect('account-grade', Array.from({ length: 11 }, function (_, index) { return { value: String(index + 1), label: String(index + 1) + ' класс' }; }), original ? String(original.grade) : '9');
    var roleSelect = makeSelect('account-role', [{ value: 'player', label: 'Игрок' }, { value: 'admin', label: 'Администратор' }], original ? original.role : 'player');
    var passwordInput = UI.el('input', { attrs: { id: 'account-password', name: 'password', type: 'password', autocomplete: 'new-password', minlength: '6' }, props: { value: '' } });
    var errors = { login: fieldError('account-login-error'), firstName: fieldError('account-first-name-error'), lastName: fieldError('account-last-name-error'), grade: fieldError('account-grade-error'), role: fieldError('account-role-error'), password: fieldError('account-password-error') };
    var touched = {};
    var formError = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var cancel = UI.button('Отмена', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button(editing ? 'Сохранить аккаунт' : 'Добавить аккаунт', 'btn btn-primary', null, { type: 'submit' });
    form.append(
      formField('Логин', loginInput, errors.login, editing ? 'При смене логина заявки, авторство и сетки будут обновлены.' : '3–40 символов: латинские буквы, цифры, точка, дефис или underscore.', 'field-login'),
      UI.el('div', { className: 'form-grid-two' }, [
        formField('Имя', firstInput, errors.firstName),
        formField('Фамилия', lastInput, errors.lastName)
      ]),
      UI.el('div', { className: 'form-grid-two' }, [
        formField('Класс', gradeSelect, errors.grade),
        formField('Роль', roleSelect, errors.role, isSelf ? 'Собственный аккаунт нельзя понизить.' : '')
      ]),
      editing ? null : formField('Пароль', passwordInput, errors.password, 'Минимум 6 символов. После создания пароль меняется только через административный сброс.', 'field-password'),
      formError,
      UI.el('div', { className: 'modal-actions' }, [cancel, submit])
    );

    function validate(showEmpty) {
      var login = normalized(loginInput.value);
      var loginFormatValid = /^[a-z0-9][a-z0-9._-]{2,39}$/.test(login);
      var duplicate = accounts.some(function (item) {
        return (!original || normalized(item.login) !== normalized(original.login)) && normalized(item.login) === login;
      });
      var loginValid = loginFormatValid && !duplicate;
      errors.login.textContent = !loginFormatValid ? 'Логин: 3–40 символов; латинские буквы, цифры, точка, дефис или underscore' : (duplicate ? 'Аккаунт с таким логином уже существует' : '');
      errors.login.hidden = loginValid || (!showEmpty && !touched.login);
      var firstValid = !!firstInput.value.trim() && firstInput.value.trim().length <= 60;
      var lastValid = !!lastInput.value.trim() && lastInput.value.trim().length <= 60;
      errors.firstName.textContent = firstValid ? '' : 'Введите имя (не более 60 символов)';
      errors.lastName.textContent = lastValid ? '' : 'Введите фамилию (не более 60 символов)';
      errors.firstName.hidden = firstValid || (!showEmpty && !touched.firstName);
      errors.lastName.hidden = lastValid || (!showEmpty && !touched.lastName);
      var gradeValid = Number.isInteger(Number(gradeSelect.value)) && Number(gradeSelect.value) >= 1 && Number(gradeSelect.value) <= 11;
      errors.grade.textContent = gradeValid ? '' : 'Выберите класс от 1 до 11';
      errors.grade.hidden = gradeValid || (!showEmpty && !touched.grade);
      var roleValid = roleSelect.value === 'player' || roleSelect.value === 'admin';
      var selfDemotion = !!(original && isSelf && original.role === 'admin' && roleSelect.value !== 'admin');
      var lastAdminDemotion = !!(original && original.role === 'admin' && roleSelect.value !== 'admin' && adminCount <= 1);
      if (selfDemotion) {
        roleValid = false;
        errors.role.textContent = 'Нельзя понизить самого себя';
      } else if (lastAdminDemotion) {
        roleValid = false;
        errors.role.textContent = 'Должен остаться хотя бы один админ';
      } else errors.role.textContent = roleValid ? '' : 'Выберите роль';
      errors.role.hidden = roleValid || (!showEmpty && !touched.role);
      var passwordValid = editing || (!!passwordInput.value && passwordInput.value.length >= 6);
      errors.password.textContent = passwordValid ? '' : 'Пароль должен содержать не менее 6 символов';
      errors.password.hidden = passwordValid || (!showEmpty && !touched.password);
      return loginValid && firstValid && lastValid && gradeValid && roleValid && passwordValid;
    }
    [
      [loginInput, 'login'], [firstInput, 'firstName'], [lastInput, 'lastName'],
      [gradeSelect, 'grade'], [roleSelect, 'role'], [passwordInput, 'password']
    ].forEach(function (item) {
      item[0].addEventListener('input', function () { touched[item[1]] = true; validate(false); });
      item[0].addEventListener('change', function () { touched[item[1]] = true; validate(false); });
    });
    var modal = UI.openModal({ title: editing ? 'Редактировать аккаунт' : 'Добавить аккаунт', content: form, className: 'account-form-modal admin-modal' });
    validate(false);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled || !validate(true)) return;
      submit.disabled = true;
      formError.hidden = true;
      try {
        var payload = {
          login: loginInput.value.trim(), firstName: firstInput.value.trim(), lastName: lastInput.value.trim(),
          grade: Number(gradeSelect.value), role: roleSelect.value
        };
        if (!editing && passwordInput.value) payload.password = passwordInput.value;
        if (editing) await Data.accounts.update(original.login, payload);
        else await Data.accounts.create(payload);
        modal.close();
        adminState.tab = 'accounts';
        UI.toast(editing ? 'Аккаунт обновлён' : 'Аккаунт добавлен; теперь можно войти', 'success');
        await refreshAfterMutation();
      } catch (error) {
        formError.textContent = UI.errorMessage(error, 'Не удалось сохранить аккаунт');
        formError.hidden = false;
      } finally {
        if (modal.element.isConnected) submit.disabled = false;
      }
    });
  }

  async function openPasswordReset(account) {
    var form = UI.el('form', { className: 'password-reset-form admin-form', attrs: { novalidate: 'novalidate' } });
    var passwordInput = UI.el('input', { attrs: { id: 'reset-password', name: 'password', type: 'password', required: 'required', minlength: '6', autocomplete: 'new-password', autofocus: 'autofocus' } });
    var confirmationInput = UI.el('input', { attrs: { id: 'reset-password-confirm', name: 'confirmation', type: 'password', required: 'required', minlength: '6', autocomplete: 'new-password' } });
    var passwordError = fieldError('reset-password-error');
    var confirmationError = fieldError('reset-password-confirm-error');
    var formError = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var cancel = UI.button('Отмена', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button('Сбросить пароль', 'btn btn-primary', null, { type: 'submit' });
    form.append(
      UI.el('p', { className: 'form-hint', text: 'Новый пароль для @' + account.login + '. Старый пароль перестанет работать.' }),
      formField('Новый пароль', passwordInput, passwordError, 'Минимум 6 символов.'),
      formField('Повторите пароль', confirmationInput, confirmationError),
      formError,
      UI.el('div', { className: 'modal-actions' }, [cancel, submit])
    );
    function validate(showEmpty) {
      var passwordValid = passwordInput.value.length >= 6;
      var confirmationValid = !!confirmationInput.value && passwordInput.value === confirmationInput.value;
      passwordError.textContent = passwordValid ? '' : 'Пароль должен содержать не менее 6 символов';
      confirmationError.textContent = confirmationValid ? '' : 'Пароли не совпадают';
      passwordError.hidden = passwordValid || (!showEmpty && !passwordInput.value);
      confirmationError.hidden = confirmationValid || (!showEmpty && !confirmationInput.value);
      return passwordValid && confirmationValid;
    }
    [passwordInput, confirmationInput].forEach(function (input) { input.addEventListener('input', function () { validate(false); }); });
    var modal = UI.openModal({ title: 'Сброс пароля', content: form, className: 'password-reset-modal admin-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled || !validate(true)) return;
      submit.disabled = true;
      try {
        if (!Data._internal || typeof Data._internal.resetPasswordByAdmin !== 'function') {
          throw new Error('Админский сброс пароля недоступен');
        }
        await Data._internal.resetPasswordByAdmin(account.login, passwordInput.value);
        modal.close();
        UI.toast('Пароль сброшен; старый пароль больше не работает', 'success');
        await refreshAfterMutation();
      } catch (error) {
        formError.textContent = UI.errorMessage(error, 'Не удалось сбросить пароль');
        formError.hidden = false;
      } finally { if (modal.element.isConnected) submit.disabled = false; }
    });
  }

  async function deleteAccount(account) {
    var remoteMode = !!(App.supabase && App.supabase.enabled);
    var currentUser = App.state && App.state.user;
    var accounts = await Data.accounts.list();
    if (account.role === 'admin' && accounts.filter(function (item) { return item.role === 'admin'; }).length <= 1) {
      UI.toast('Должен остаться хотя бы один админ', 'error');
      return false;
    }
    if (currentUser && normalized(currentUser.login) === normalized(account.login)) {
      UI.toast('Нельзя удалить собственный аккаунт', 'error');
      return false;
    }
    var references = await Data._internal.findAccountBracketReferences(account.login);
    if (references.length) {
      UI.toast('Участник в сетке турнира „' + references[0].title + '“. Сначала пересформируйте сетку', 'error');
      return false;
    }
    var snapshot = remoteMode ? {
      account: account,
      applications: await Data.applications.list({ accountLogin: account.login })
    } : await Data._internal.accountSnapshot(account.login);
    if (!snapshot) { UI.toast('Аккаунт не найден', 'error'); return false; }
    var accepted = await UI.confirmDialog({
      title: 'Удалить аккаунт?',
      message: 'Аккаунт @' + account.login + ' и все его заявки (' + snapshot.applications.length + ') будут удалены.' + (remoteMode ? '' : ' Действие можно отменить в течение 5 секунд.'),
      confirmText: 'Удалить', danger: true
    });
    if (!accepted) return false;
    try {
      await Data.accounts.remove(account.login);
      adminState.tab = 'accounts';
      UI.toast('Аккаунт и заявки удалены', 'info', 5000, remoteMode ? {} : {
        label: 'Отменить',
        onClick: async function () {
          await Data._internal.restoreAccount(snapshot);
          UI.toast('Аккаунт и заявки восстановлены', 'success');
          await refreshAfterMutation();
        }
      });
      await refreshAfterMutation();
      return true;
    } catch (error) { showMutationError(error); return false; }
  }

  async function importAccounts(records) {
    if (!Array.isArray(records)) throw new Error('JSON должен содержать массив аккаунтов');
    var added = 0, skipped = 0;
    for (var index = 0; index < records.length; index += 1) {
      try {
        var record = records[index];
        if (!record || typeof record !== 'object' || Array.isArray(record) || typeof record.password !== 'string') {
          throw new Error('Некорректная запись');
        }
        await Data.accounts.create({
          login: record.login, password: record.password, firstName: record.firstName,
          lastName: record.lastName, grade: record.grade, role: record.role
        });
        added += 1;
      } catch (error) {
        if (error && (error.code === 'NETWORK_ERROR' || error.code === 'NOT_AUTHENTICATED')) throw error;
        skipped += 1;
      }
    }
    return { added: added, skipped: skipped };
  }

  function accountsExportJSON(accounts) {
    return JSON.stringify((accounts || []).map(function (account) {
      return {
        login: account.login, firstName: account.firstName, lastName: account.lastName,
        grade: account.grade, role: account.role
      };
    }), null, 2);
  }

  async function exportAccounts() {
    var accounts = await Data.accounts.list();
    var json = accountsExportJSON(accounts);
    var anchor = UI.el('a', { attrs: { download: 'singularity-accounts.json' } });
    if (typeof global.Blob === 'function' && global.URL && typeof global.URL.createObjectURL === 'function') {
      var url = global.URL.createObjectURL(new global.Blob([json], { type: 'application/json;charset=utf-8' }));
      anchor.setAttribute('href', url);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(function () {
        if (typeof global.URL.revokeObjectURL === 'function') global.URL.revokeObjectURL(url);
      }, 0);
    } else {
      anchor.setAttribute('href', 'data:application/json;charset=utf-8,' + encodeURIComponent(json));
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }
    UI.toast('Экспорт JSON готов; пароли не включены', 'success');
    return json;
  }

  async function openAccountImport() {
    var form = UI.el('form', { className: 'account-import-form admin-form', attrs: { novalidate: 'novalidate' } });
    var fileInput = UI.el('input', { attrs: { id: 'account-import-file', name: 'file', type: 'file', accept: '.json,application/json' } });
    var textarea = UI.el('textarea', { attrs: { id: 'account-import-text', name: 'json', rows: '10', required: 'required', spellcheck: 'false', placeholder: '[{"login":"new.user","password":"secret1","firstName":"Новый","lastName":"Пользователь","grade":9,"role":"player"}]' } });
    var errorElement = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var result = UI.el('p', { className: 'import-result', attrs: { role: 'status', 'aria-live': 'polite' }, props: { hidden: true } });
    var cancel = UI.button('Закрыть', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button('Импортировать', 'btn btn-primary', null, { type: 'submit' });
    form.append(
      UI.el('p', { className: 'form-hint', text: 'Выберите JSON-файл или вставьте массив объектов. Дубли и ошибки пропускаются.' }),
      formField('JSON-файл', fileInput),
      formField('Или вставьте JSON', textarea),
      errorElement, result,
      UI.el('div', { className: 'modal-actions' }, [cancel, submit])
    );
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      errorElement.hidden = true;
      function loaded(text) { textarea.value = text; }
      function failed() { errorElement.textContent = 'Не удалось прочитать файл'; errorElement.hidden = false; }
      if (typeof file.text === 'function') file.text().then(loaded).catch(failed);
      else if (typeof global.FileReader === 'function') {
        var reader = new global.FileReader();
        reader.onload = function () { loaded(String(reader.result || '')); };
        reader.onerror = failed;
        reader.readAsText(file);
      } else failed();
    });
    var modal = UI.openModal({ title: 'Импорт аккаунтов JSON', content: form, className: 'account-import-modal admin-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      errorElement.hidden = true;
      result.hidden = true;
      var parsed;
      try { parsed = JSON.parse(textarea.value); }
      catch (error) { errorElement.textContent = 'Некорректный JSON'; errorElement.hidden = false; return; }
      if (!Array.isArray(parsed)) { errorElement.textContent = 'JSON должен содержать массив аккаунтов'; errorElement.hidden = false; return; }
      submit.disabled = true;
      try {
        var report = await importAccounts(parsed);
        var message = 'Добавлено ' + report.added + ', пропущено ' + report.skipped + ' (дубли/ошибки)';
        result.textContent = message;
        result.hidden = false;
        UI.toast(message, report.skipped ? 'warning' : 'success');
        adminState.tab = 'accounts';
        await refreshAfterMutation();
      } catch (error) {
        errorElement.textContent = UI.errorMessage(error, 'Не удалось импортировать аккаунты');
        errorElement.hidden = false;
      } finally { if (modal.element.isConnected) submit.disabled = false; }
    });
  }

  async function openStudentForm(student) {
    var editing = !!student;
    var original = editing ? cloneRecord(student) : null;
    var firstInput = UI.el('input', {
      attrs: { id: 'student-first-name', name: 'firstName', type: 'text', required: 'required', maxlength: '60' },
      props: { value: original ? original.firstName : '' }
    });
    var lastInput = UI.el('input', {
      attrs: { id: 'student-last-name', name: 'lastName', type: 'text', required: 'required', maxlength: '60' },
      props: { value: original ? original.lastName : '' }
    });
    var gradeSelect = makeSelect('student-grade', Array.from({ length: 11 }, function (_, index) {
      return { value: String(index + 1), label: String(index + 1) + ' класс' };
    }), original ? String(original.grade) : '9');
    var roleSelect = makeSelect('student-default-role', [
      { value: 'player', label: 'Игрок' }, { value: 'admin', label: 'Администратор' }
    ], original ? original.defaultRole : 'player');
    var formError = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var cancel = UI.button('Отмена', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button(editing ? 'Сохранить ученика' : 'Добавить ученика', 'btn btn-primary', null, { type: 'submit' });
    var form = UI.el('form', { className: 'student-form admin-form', attrs: { novalidate: 'novalidate' } }, [
      UI.el('div', { className: 'form-grid-two' }, [
        formField('Имя', firstInput), formField('Фамилия', lastInput)
      ]),
      UI.el('div', { className: 'form-grid-two' }, [
        formField('Класс', gradeSelect), formField('Роль по умолчанию', roleSelect, null, 'Роль наследуется при регистрации; существующий аккаунт не переназначается.')
      ]),
      formError,
      UI.el('div', { className: 'modal-actions' }, [cancel, submit])
    ]);
    var modal = UI.openModal({ title: editing ? 'Редактировать ученика' : 'Добавить ученика', content: form, className: 'student-form-modal admin-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      formError.hidden = true;
      if (!firstInput.value.trim() || !lastInput.value.trim()) {
        formError.textContent = 'Имя и фамилия обязательны'; formError.hidden = false; return;
      }
      submit.disabled = true;
      try {
        var payload = {
          firstName: firstInput.value.trim(), lastName: lastInput.value.trim(),
          grade: Number(gradeSelect.value), default_role: roleSelect.value
        };
        if (editing) await Data.students.update(original.id, payload);
        else await Data.students.create(payload);
        modal.close();
        adminState.tab = 'students';
        UI.toast(editing ? 'Ученик обновлён' : 'Ученик добавлен в список', 'success');
        await refreshAfterMutation();
      } catch (error) {
        formError.textContent = UI.errorMessage(error, editing ? 'Не удалось обновить ученика' : 'Не удалось добавить ученика');
        formError.hidden = false;
      } finally { if (modal.element.isConnected) submit.disabled = false; }
    });
  }

  async function deleteStudent(student) {
    if (!student) return false;
    var accepted = await UI.confirmDialog({
      title: 'Удалить ученика?',
      message: 'Удалить ' + student.firstName + ' ' + student.lastName + ' из школьного списка? Для зарегистрированного ученика сначала нужно удалить аккаунт.',
      confirmText: 'Удалить', danger: true
    });
    if (!accepted) return false;
    try {
      var removed = await Data.students.remove(student.id);
      if (!removed) throw new Error('Ученик не найден');
      adminState.tab = 'students';
      UI.toast('Ученик удалён из списка', 'success');
      await refreshAfterMutation();
      return true;
    } catch (error) {
      showMutationError(error);
      return false;
    }
  }

  async function openStudentImport() {
    var textarea = UI.el('textarea', {
      attrs: { id: 'student-import-text', name: 'json', rows: '10', required: 'required', spellcheck: 'false' },
      props: { placeholder: '[{"firstName":"Иван","lastName":"Петров","grade":9,"default_role":"player"}]' }
    });
    var fileInput = UI.el('input', { attrs: { id: 'student-import-file', name: 'file', type: 'file', accept: '.json,application/json' } });
    var errorElement = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
    var result = UI.el('p', { className: 'import-result', attrs: { role: 'status' }, props: { hidden: true } });
    var cancel = UI.button('Закрыть', 'btn btn-ghost', function () { modal.close(); });
    var submit = UI.button('Импортировать', 'btn btn-primary', null, { type: 'submit' });
    var form = UI.el('form', { className: 'student-import-form admin-form', attrs: { novalidate: 'novalidate' } }, [
      UI.el('p', { className: 'form-hint', text: 'Массив объектов: firstName, lastName, grade и необязательный default_role (player/admin).' }),
      formField('JSON-файл', fileInput), formField('Или вставьте JSON', textarea), errorElement, result,
      UI.el('div', { className: 'modal-actions' }, [cancel, submit])
    ]);
    fileInput.addEventListener('change', function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (typeof file.text === 'function') file.text().then(function (text) { textarea.value = text; }).catch(function () {
        errorElement.textContent = 'Не удалось прочитать файл'; errorElement.hidden = false;
      });
      else if (typeof global.FileReader === 'function') {
        var reader = new global.FileReader();
        reader.onload = function () { textarea.value = String(reader.result || ''); };
        reader.readAsText(file);
      }
    });
    var modal = UI.openModal({ title: 'Импорт учеников JSON', content: form, className: 'student-import-modal admin-modal' });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      var parsed;
      try { parsed = JSON.parse(textarea.value); }
      catch (error) { errorElement.textContent = 'Некорректный JSON'; errorElement.hidden = false; return; }
      if (!Array.isArray(parsed)) { errorElement.textContent = 'JSON должен содержать массив учеников'; errorElement.hidden = false; return; }
      submit.disabled = true;
      var added = 0, skipped = 0;
      try {
        for (var index = 0; index < parsed.length; index += 1) {
          try {
            var record = parsed[index];
            if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Некорректная запись');
            await Data.students.create({
              id: record.id, firstName: record.firstName, lastName: record.lastName, grade: record.grade,
              default_role: record.default_role || record.defaultRole || 'player'
            });
            added += 1;
          } catch (error) {
            if (error && (error.code === 'NETWORK_ERROR' || error.code === 'NOT_AUTHENTICATED' || error.code === 'ADMIN_REQUIRED')) throw error;
            skipped += 1;
          }
        }
        var message = 'Добавлено ' + added + ', пропущено ' + skipped;
        result.textContent = message; result.hidden = false;
        UI.toast(message, skipped ? 'warning' : 'success');
        adminState.tab = 'students';
        await refreshAfterMutation();
      } catch (error) {
        errorElement.textContent = UI.errorMessage(error, 'Не удалось импортировать учеников'); errorElement.hidden = false;
      } finally { if (modal.element.isConnected) submit.disabled = false; }
    });
  }

  function renderStudentsTab(students, accounts) {
    var wrapper = UI.el('div', { className: 'admin-tab-students' });
    var search = UI.el('input', {
      attrs: { id: 'student-search', type: 'search', placeholder: 'ФИО или ID', autocomplete: 'off' },
      props: { value: adminState.studentQuery }
    });
    var gradeSelect = makeSelect('student-grade-filter', [{ value: 'all', label: 'Все классы' }].concat(
      Array.from({ length: 11 }, function (_, index) { return { value: String(index + 1), label: String(index + 1) + ' класс' }; })
    ), adminState.studentGrade, 'form-control student-grade-filter');
    var registrationSelect = makeSelect('student-registration-filter', [
      { value: 'all', label: 'Все статусы' }, { value: 'registered', label: 'Зарегистрированы' },
      { value: 'unregistered', label: 'Не зарегистрированы' }
    ], adminState.studentRegistration, 'form-control student-registration-filter');
    var list = UI.el('div', { className: 'student-management-list' });
    var accountMap = {};
    accounts.forEach(function (account) { accountMap[account.studentId] = account; });
    function draw() {
      var query = normalized(adminState.studentQuery);
      var filtered = students.filter(function (student) {
        var account = accountMap[student.id];
        var registered = !!account || !!student.registered;
        return (!query || normalized(student.firstName + ' ' + student.lastName + ' ' + student.id).indexOf(query) !== -1) &&
          (adminState.studentGrade === 'all' || String(student.grade) === String(adminState.studentGrade)) &&
          (adminState.studentRegistration === 'all' ||
            (adminState.studentRegistration === 'registered' ? registered : !registered));
      }).sort(function (a, b) { return (a.lastName + ' ' + a.firstName).localeCompare(b.lastName + ' ' + b.firstName, 'ru'); });
      UI.clear(list);
      if (!filtered.length) {
        list.appendChild(UI.emptyState('users', 'Ученики не найдены', 'Измените фильтры или добавьте ученика.', UI.button('+ Добавить ученика', 'btn btn-primary', function () {
          openStudentForm().catch(showMutationError);
        })));
        return;
      }
      var table = UI.el('table', { className: 'students-table data-table' }, [
        UI.el('thead', {}, [UI.el('tr', {}, ['Ученик', 'Класс', 'Роль при регистрации', 'Статус', 'Аккаунт', 'Действия'].map(function (label) { return UI.el('th', { text: label }); }))]),
        UI.el('tbody', {}, filtered.map(function (student) {
          var account = accountMap[student.id];
          var registered = !!account || !!student.registered;
          return UI.el('tr', { dataset: { studentId: student.id, registration: registered ? 'registered' : 'unregistered' } }, [
            cell('Ученик', UI.el('div', {}, [UI.el('strong', { text: student.firstName + ' ' + student.lastName }), UI.el('small', { text: student.id })])),
            cell('Класс', student.grade + ' класс'),
            cell('Роль при регистрации', student.defaultRole === 'admin' ? 'Администратор' : 'Игрок'),
            cell('Статус', UI.statusBadge(registered ? 'approved' : 'pending')),
            cell('Аккаунт', account ? UI.el('span', { className: 'table-login', text: '@' + account.login }) : UI.el('span', { text: '—' })),
            cell('Действия', UI.el('div', { className: 'table-actions student-actions' }, [
              iconButton('edit', 'Редактировать ученика ' + student.firstName + ' ' + student.lastName, 'btn-ghost', function () {
                openStudentForm(student).catch(showMutationError);
              }, { 'data-student-edit': student.id }),
              iconButton('trash', 'Удалить ученика ' + student.firstName + ' ' + student.lastName, registered ? 'btn-ghost is-blocked' : 'btn-danger', function () {
                deleteStudent(student).catch(showMutationError);
              }, { 'data-student-delete': student.id, 'aria-disabled': String(registered) })
            ]), 'table-actions-cell')
          ]);
        }))
      ]);
      list.appendChild(UI.el('div', { className: 'table-wrap card' }, [table]));
    }
    search.addEventListener('input', function () { adminState.studentQuery = search.value; draw(); });
    gradeSelect.addEventListener('change', function () { adminState.studentGrade = gradeSelect.value; draw(); });
    registrationSelect.addEventListener('change', function () { adminState.studentRegistration = registrationSelect.value; draw(); });
    wrapper.append(
      UI.el('div', { className: 'section-heading account-management-heading' }, [
        UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Школьный список' }), UI.el('h2', { text: 'Ученики' }), UI.el('p', { text: 'Ученик исчезает из списка регистрации после создания аккаунта.' })]),
        UI.el('div', { className: 'account-management-actions' }, [
          UI.button('Импорт JSON', 'btn btn-ghost', function () { openStudentImport().catch(showMutationError); }, { 'data-action': 'import-students' }),
          UI.button('+ Добавить ученика', 'btn btn-primary', function () { openStudentForm().catch(showMutationError); }, { 'data-action': 'add-student' })
        ])
      ]),
      UI.el('div', { className: 'account-filters card student-filters' }, [
        UI.el('label', { className: 'account-search', attrs: { for: 'student-search' } }, [UI.icon('search'), search]),
        UI.el('label', {}, [UI.el('span', { text: 'Класс' }), gradeSelect]),
        UI.el('label', {}, [UI.el('span', { text: 'Регистрация' }), registrationSelect])
      ]),
      list
    );
    draw();
    return wrapper;
  }

  App.openStudentForm = openStudentForm;
  App.deleteStudent = deleteStudent;
  App.openStudentImport = openStudentImport;
  App.openTournamentForm = openTournamentForm;
  App.deleteTournament = deleteTournament;
  App.openGameForm = openGameForm;
  App.deleteGame = deleteGame;
  App.openAccountForm = openAccountForm;
  App.openPasswordReset = openPasswordReset;
  App.deleteAccount = deleteAccount;
  App.importAccounts = importAccounts;
  App.accountsExportJSON = accountsExportJSON;
  App.exportAccounts = exportAccounts;
  App.openAccountImport = openAccountImport;

  function renderGamesTab(games, tournaments) {
    var wrapper = UI.el('div', { className: 'admin-tab-games' });
    function addButton() {
      return UI.button('+ Добавить игру', 'btn btn-primary', function () {
        openGameForm().catch(showMutationError);
      }, { 'data-action': 'add-game' });
    }
    wrapper.appendChild(UI.el('div', { className: 'section-heading' }, [
      UI.el('div', {}, [
        UI.el('span', { className: 'eyebrow', text: 'Каталог арен' }),
        UI.el('h2', { text: 'Игры' }),
        UI.el('p', { text: 'Названия, цвета и форматы сразу обновляют все представления.' })
      ]),
      addButton()
    ]));
    if (!games.length) {
      wrapper.appendChild(UI.emptyState('gamepad', 'Игр пока нет', 'Добавьте первую игру, чтобы создать турнир.', addButton()));
      return wrapper;
    }
    var grid = UI.el('div', { className: 'admin-game-grid' });
    games.forEach(function (game) {
      var count = tournaments.filter(function (tournament) { return tournament.gameId === game.id; }).length;
      var color = UI.safeColor(game.color, '#7C3AED');
      var formats = UI.el('div', { className: 'format-list admin-game-formats' });
      (game.formats || []).forEach(function (format) { formats.appendChild(UI.el('span', { text: format })); });
      var actions = UI.el('div', { className: 'admin-game-actions' }, [
        iconButton('edit', 'Редактировать игру ' + game.name, 'btn-ghost', function () {
          openGameForm(game).catch(showMutationError);
        }, { 'data-game-edit': game.id }),
        iconButton('trash', 'Удалить игру ' + game.name, count ? 'is-blocked' : 'btn-danger', function () {
          deleteGame(game).catch(showMutationError);
        }, { 'data-game-delete': game.id, 'aria-disabled': String(count > 0) })
      ]);
      grid.appendChild(UI.el('article', {
        className: 'admin-game-card card reveal', dataset: { gameId: game.id },
        style: { '--game-color': color }
      }, [
        UI.el('div', { className: 'game-color-bar', attrs: { 'aria-hidden': 'true' } }),
        UI.el('div', { className: 'admin-game-card-top' }, [
          UI.el('span', { className: 'admin-game-emoji', text: game.emoji || '🎮', attrs: { 'aria-hidden': 'true' } }),
          UI.el('div', { className: 'admin-game-title' }, [
            UI.el('h3', { text: game.name }),
            UI.el('span', { className: 'tournament-count', text: 'Турниров: ' + count })
          ])
        ]),
        formats,
        actions
      ]));
    });
    wrapper.appendChild(grid);
    return wrapper;
  }

  function renderAccountsTab(accounts, applications) {
    var wrapper = UI.el('div', { className: 'admin-tab-accounts' });
    function addButton() {
      return UI.button('+ Добавить аккаунт', 'btn btn-primary', function () {
        openAccountForm().catch(showMutationError);
      }, { 'data-action': 'add-account' });
    }
    wrapper.appendChild(UI.el('div', { className: 'section-heading account-management-heading' }, [
      UI.el('div', {}, [
        UI.el('span', { className: 'eyebrow', text: 'Доступ и роли' }),
        UI.el('h2', { text: 'Аккаунты' }),
        UI.el('p', { text: 'Поиск, роли, пароли и импорт — все изменения сохраняются сразу.' })
      ]),
      UI.el('div', { className: 'account-management-actions' }, [
        UI.button('Импорт JSON', 'btn btn-ghost', function () { openAccountImport().catch(showMutationError); }, { 'data-action': 'import-accounts' }),
        UI.button('Экспорт JSON', 'btn btn-ghost', function () { exportAccounts().catch(showMutationError); }, { 'data-action': 'export-accounts' }),
        addButton()
      ])
    ]));

    var search = UI.el('input', {
      attrs: { id: 'account-search', type: 'search', autocomplete: 'off', placeholder: 'Логин или ФИО' },
      props: { value: adminState.accountQuery }
    });
    var searchLabel = UI.el('label', { className: 'account-search card', attrs: { for: 'account-search' } }, [
      UI.icon('search'), UI.el('span', { className: 'visually-hidden', text: 'Поиск по логину или ФИО' }), search
    ]);
    var grades = accounts.map(function (account) { return Number(account.grade); }).filter(function (grade) {
      return Number.isInteger(grade) && grade >= 1 && grade <= 11;
    }).filter(function (grade, index, all) { return all.indexOf(grade) === index; }).sort(function (a, b) { return a - b; });
    if (adminState.accountGrade !== 'all' && grades.indexOf(Number(adminState.accountGrade)) < 0) adminState.accountGrade = 'all';
    var gradeSelect = makeSelect('account-grade-filter', [{ value: 'all', label: 'Все классы' }].concat(grades.map(function (grade) {
      return { value: String(grade), label: grade + ' класс' };
    })), adminState.accountGrade, 'form-control account-grade-filter');
    var roleChips = UI.el('div', { className: 'filter-chips role-filter-chips', attrs: { role: 'group', 'aria-label': 'Фильтр по роли' } });
    var foundCount = UI.el('span', { className: 'account-found-count', attrs: { 'aria-live': 'polite' } });
    var list = UI.el('div', { className: 'account-management-list' });

    function resetFilters() {
      adminState.accountQuery = '';
      adminState.accountGrade = 'all';
      adminState.accountRole = 'all';
      search.value = '';
      gradeSelect.value = 'all';
      drawRoleChips();
      draw();
      search.focus();
    }
    function resetButton() {
      return UI.button('Сбросить фильтры', 'btn btn-ghost btn-small', resetFilters, { 'data-action': 'reset-account-filters' });
    }
    function drawRoleChips() {
      UI.clear(roleChips);
      [{ id: 'all', label: 'Все' }, { id: 'admin', label: 'Админы' }, { id: 'player', label: 'Игроки' }].forEach(function (role) {
        var active = adminState.accountRole === role.id;
        roleChips.appendChild(UI.el('button', {
          className: 'filter-chip' + (active ? ' active' : ''), text: role.label,
          attrs: { type: 'button', 'aria-pressed': String(active), 'data-role-filter': role.id },
          on: { click: function () { adminState.accountRole = role.id; drawRoleChips(); draw(); } }
        }));
      });
    }
    function draw() {
      var query = normalized(adminState.accountQuery);
      var filtered = accounts.filter(function (account) {
        var matchesQuery = !query || normalized(account.login + ' ' + account.firstName + ' ' + account.lastName).indexOf(query) !== -1;
        var matchesGrade = adminState.accountGrade === 'all' || String(account.grade) === String(adminState.accountGrade);
        var matchesRole = adminState.accountRole === 'all' || account.role === adminState.accountRole;
        return matchesQuery && matchesGrade && matchesRole;
      }).sort(function (a, b) { return String(a.login).localeCompare(String(b.login), 'ru'); });
      foundCount.textContent = 'Найдено: ' + filtered.length;
      UI.clear(list);
      if (!filtered.length) {
        list.appendChild(UI.emptyState('users', 'Аккаунты не найдены', 'Измените запрос или сбросьте фильтры.', [resetButton(), addButton()]));
        return;
      }
      var table = UI.el('table', { className: 'accounts-table data-table account-management-table' }, [
        UI.el('thead', {}, [UI.el('tr', {}, ['Участник', 'Логин', 'Класс', 'Роль', 'Заявки', 'Действия'].map(function (label) { return UI.el('th', { text: label }); }))]),
        UI.el('tbody', {}, filtered.map(function (account) {
          var count = applications.filter(function (application) { return normalized(application.accountLogin) === normalized(account.login); }).length;
          var actions = UI.el('div', { className: 'table-actions account-actions' }, [
            iconButton('edit', 'Редактировать аккаунт ' + fullName(account), 'btn-ghost', function () {
              openAccountForm(account).catch(showMutationError);
            }, { 'data-account-edit': account.login }),
            iconButton('key', 'Сбросить пароль ' + fullName(account), 'btn-ghost', function () {
              openPasswordReset(account).catch(showMutationError);
            }, { 'data-account-reset': account.login }),
            iconButton('trash', 'Удалить аккаунт ' + fullName(account), 'btn-danger', function () {
              deleteAccount(account).catch(showMutationError);
            }, { 'data-account-delete': account.login })
          ]);
          return UI.el('tr', { dataset: { accountRow: account.login } }, [
            cell('Участник', UI.el('div', { className: 'account-person' }, [
              UI.avatar(account),
              UI.el('div', {}, [UI.el('strong', { text: fullName(account) }), UI.el('small', { text: 'ID: ' + account.login })])
            ])),
            cell('Логин', UI.el('span', { className: 'table-login', text: '@' + account.login })),
            cell('Класс', account.grade + ' класс'),
            cell('Роль', UI.el('span', { className: 'role-badge role-' + (account.role === 'admin' ? 'admin' : 'player'), text: account.role === 'admin' ? 'Администратор' : 'Игрок' })),
            cell('Заявки', UI.el('span', { className: 'application-count-badge', text: String(count), attrs: { 'aria-label': 'Заявок: ' + count } })),
            cell('Действия', actions, 'table-actions-cell')
          ]);
        }))
      ]);
      list.appendChild(UI.el('div', { className: 'table-wrap card' }, [table]));
    }
    search.addEventListener('input', function () { adminState.accountQuery = search.value; draw(); });
    gradeSelect.addEventListener('change', function () { adminState.accountGrade = gradeSelect.value; draw(); });
    var filters = UI.el('div', { className: 'account-filters card' }, [
      searchLabel,
      UI.el('label', { className: 'account-grade-label' }, [UI.el('span', { text: 'Класс' }), gradeSelect]),
      UI.el('div', { className: 'account-role-filter' }, [UI.el('span', { className: 'filter-label', text: 'Роль' }), roleChips]),
      UI.el('div', { className: 'account-filter-meta' }, [foundCount, resetButton()])
    ]);
    wrapper.append(filters, list);
    drawRoleChips();
    draw();
    return wrapper;
  }

  App.pages.admin = {
    async render(context) {
      var main = document.getElementById('app');
      var results = await Promise.all([Data.accounts.list(), Data.tournaments.list(), Data.applications.list(), Data.games.list(), Data.students.list()]);
      var accounts = results[0], tournaments = results[1], applications = results[2], games = results[3], students = results[4];
      var accountMap = {}, tournamentMap = {}, gameMap = {};
      accounts.forEach(function (account) { accountMap[account.login] = account; });
      tournaments.forEach(function (tournament) { tournamentMap[tournament.id] = tournament; });
      games.forEach(function (game) { gameMap[game.id] = game; });
      var approvedCounts = {}, pendingCounts = {};
      applications.forEach(function (application) {
        if (application.status === 'approved') approvedCounts[application.tournamentId] = (approvedCounts[application.tournamentId] || 0) + 1;
        if (application.status === 'pending') pendingCounts[application.tournamentId] = (pendingCounts[application.tournamentId] || 0) + 1;
      });
      var tabContent = UI.el('div', {
        className: 'tab-panel', id: 'admin-tabpanel',
        attrs: { role: 'tabpanel', 'aria-labelledby': 'admin-tab-' + adminState.tab, tabindex: '0' }
      });
      var tabs = UI.tabBar([
        { id: 'overview', label: 'Обзор' }, { id: 'tournaments', label: 'Турниры' },
        { id: 'applications', label: 'Заявки' }, { id: 'games', label: 'Игры' }, { id: 'accounts', label: 'Аккаунты' },
        { id: 'students', label: 'Ученики' }
      ], adminState.tab, function (tab) {
        adminState.tab = tab;
        tabs.querySelectorAll('.tab-button').forEach(function (button) {
          var selected = button.getAttribute('data-tab') === tab;
          button.classList.toggle('active', selected);
          button.setAttribute('aria-selected', String(selected));
          button.setAttribute('tabindex', selected ? '0' : '-1');
        });
        tabContent.setAttribute('aria-labelledby', 'admin-tab-' + tab);
        drawTab();
      }, { idPrefix: 'admin-tab', panelId: 'admin-tabpanel', label: 'Разделы администратора' });
      var header = UI.el('div', { className: 'page-heading admin-heading reveal' }, [
        UI.el('div', {}, [
          UI.el('span', { className: 'eyebrow', text: 'Только для администрации' }),
          UI.el('h1', { className: 'gradient-title', text: 'Панель администратора' }),
          UI.el('p', { text: 'Игры, аккаунты, турниры и заявки школы.' })
        ]),
        UI.el('span', { className: 'stage-badge', text: 'Управление платформой' })
      ]);
      var page = UI.el('section', { className: 'page-shell admin-page page-width' }, [header, tabs, tabContent]);
      UI.clear(main);
      main.appendChild(page);

      function drawTab() {
        UI.clear(tabContent);
        tabContent.classList.remove('tab-fade');
        void tabContent.offsetWidth;
        tabContent.classList.add('tab-fade');
        tabContent.setAttribute('aria-labelledby', 'admin-tab-' + adminState.tab);
        if (adminState.tab === 'tournaments') tabContent.appendChild(renderTournaments());
        else if (adminState.tab === 'applications') tabContent.appendChild(renderApplications());
        else if (adminState.tab === 'games') tabContent.appendChild(renderGamesTab(games, tournaments));
        else if (adminState.tab === 'accounts') tabContent.appendChild(renderAccountsTab(accounts, applications));
        else if (adminState.tab === 'students') tabContent.appendChild(renderStudentsTab(students, accounts));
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
        var search = UI.el('input', { attrs: { id: 'account-search', type: 'search', autocomplete: 'off', 'aria-label': 'Поиск аккаунтов' }, props: { value: adminState.accountQuery } });
        var accountList = UI.el('div', { className: 'account-list' });
        function drawAccounts() {
          var query = adminState.accountQuery.trim().toLowerCase();
          var filtered = accounts.filter(function (account) {
            return !query || (account.login + ' ' + account.firstName + ' ' + account.lastName).toLowerCase().indexOf(query) !== -1;
          });
          UI.clear(accountList);
          if (!filtered.length) {
            accountList.appendChild(UI.emptyState('users', 'Аккаунты не найдены', 'Измените поисковый запрос.', UI.button('Сбросить поиск', 'btn btn-ghost btn-small', function () {
              adminState.accountQuery = '';
              search.value = '';
              drawAccounts();
            })));
            return;
          }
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
        var remoteMode = !!(App.supabase && App.supabase.enabled);
        var modeButton;
        if (remoteMode) {
          modeButton = UI.button('Экспорт JSON', 'btn btn-ghost', function () { exportAccounts().catch(showMutationError); }, { 'data-action': 'export-accounts' });
        } else {
          modeButton = UI.button('Сбросить демо-данные', 'btn btn-danger', async function () {
            var accepted = await UI.confirmDialog({ title: 'Сбросить демо-данные?', message: 'Все данные будут заменены исходными демо-данными. Сессия будет завершена.', confirmText: 'Сбросить данные', danger: true });
            if (!accepted) return;
            modeButton.disabled = true;
            try { await Data.reset(); UI.toast('Демо-данные сброшены', 'success'); setTimeout(function () { global.location.reload(); }, 650); }
            catch (error) { modeButton.disabled = false; showMutationError(error); }
          });
          modeButton.prepend(UI.icon('reset'));
        }
        wrapper.append(
          UI.el('section', { className: 'admin-section' }, [
            UI.el('div', { className: 'section-heading compact' }, [
              UI.el('div', {}, [UI.el('span', { className: 'eyebrow', text: 'Только для чтения' }), UI.el('h2', { text: 'Аккаунты' })]),
              UI.el('span', { className: 'section-count', text: accounts.length })
            ]),
            UI.el('div', { className: 'account-search card' }, [UI.icon('search'), search]),
            accountList
          ]),
          UI.el('section', { className: remoteMode ? 'admin-section card' : 'danger-zone card' }, [
            UI.el('div', {}, remoteMode ? [
              UI.el('span', { className: 'eyebrow', text: 'Общая база' }), UI.el('h2', { text: 'Экспорт данных' }),
              UI.el('p', { text: 'Скачайте аккаунты без паролей и хэшей.' })
            ] : [
              UI.el('span', { className: 'eyebrow', text: 'Демо-режим' }), UI.el('h2', { text: 'Сброс данных' }),
              UI.el('p', { text: 'Сброс вернёт исходные игры и школьный список, очистит пользовательские данные и завершит сессию.' })
            ]),
            modeButton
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
        var team = application.teamName ? UI.el('div', { className: 'application-team' }, [
          application.teamId ? UI.link(application.teamName, '#/team/' + encodeURIComponent(application.teamId), 'team-profile-link') : UI.el('strong', { text: application.teamName }),
          rosterChips(application.roster)
        ]) : null;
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
          [{ id: 'all', label: 'Все' }, { id: 'pending', label: 'На рассмотрении' }, { id: 'approved', label: 'Одобренные' }, { id: 'rejected', label: 'Отклоненные' }].forEach(function (status) {
            statusChips.appendChild(UI.el('button', {
              className: 'filter-chip' + (adminState.applicationStatus === status.id ? ' active' : ''), text: status.label,
              attrs: { type: 'button', 'aria-pressed': String(adminState.applicationStatus === status.id) },
              on: { click: function () { adminState.applicationStatus = status.id; drawStatusChips(); drawList(); } }
            }));
          });
        }
        function drawList() {
          var filtered = applications.filter(function (application) {
            return (adminState.applicationTournament === 'all' || application.tournamentId === adminState.applicationTournament) &&
              (adminState.applicationStatus === 'all' || application.status === adminState.applicationStatus);
          }).sort(function (a, b) { return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(); });
          UI.clear(list);
          if (!filtered.length) {
            list.appendChild(UI.emptyState('users', 'Заявок нет', 'В этом разделе пока нет заявок.', UI.button('Сбросить фильтры', 'btn btn-ghost btn-small', function () {
              adminState.applicationTournament = 'all';
              adminState.applicationStatus = 'all';
              tournamentSelect.value = 'all';
              drawStatusChips();
              drawList();
            })));
          } else filtered.forEach(function (application) { list.appendChild(applicationCard(application)); });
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
