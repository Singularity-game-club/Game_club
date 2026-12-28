/* Public self-registration: the user supplies their own identity and credentials. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  function field(labelText, control, hint) {
    var children = [UI.el('label', { attrs: { for: control.id }, text: labelText }), control];
    if (hint) children.push(UI.el('small', { className: 'form-hint', text: hint }));
    return UI.el('div', { className: 'form-field' }, children);
  }

  function normalizeLogin(value) {
    return String(value || '').trim().toLowerCase();
  }

  App.pages.register = {
    async render() {
      var main = document.getElementById('app');
      var firstNameInput = UI.el('input', {
        attrs: {
          id: 'register-first-name', name: 'firstName', type: 'text', required: 'required',
          maxlength: '60', autocomplete: 'given-name'
        }
      });
      var lastNameInput = UI.el('input', {
        attrs: {
          id: 'register-last-name', name: 'lastName', type: 'text', required: 'required',
          maxlength: '60', autocomplete: 'family-name'
        }
      });
      var gradeSelect = UI.el('select', {
        className: 'form-control',
        attrs: { id: 'register-grade', name: 'grade', required: 'required' }
      });
      gradeSelect.appendChild(UI.el('option', { text: 'Выберите класс', props: { value: '' } }));
      for (var grade = 1; grade <= 11; grade += 1) {
        gradeSelect.appendChild(UI.el('option', { text: grade + ' класс', props: { value: String(grade) } }));
      }
      gradeSelect.value = '';

      var loginInput = UI.el('input', {
        attrs: {
          id: 'register-login', name: 'login', type: 'text', required: 'required',
          minlength: '3', maxlength: '32', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false'
        }
      });
      var passwordInput = UI.el('input', {
        attrs: {
          id: 'register-password', name: 'password', type: 'password', required: 'required',
          minlength: '6', autocomplete: 'new-password'
        }
      });
      var confirmationInput = UI.el('input', {
        attrs: {
          id: 'register-confirmation', name: 'confirmation', type: 'password', required: 'required',
          minlength: '6', autocomplete: 'new-password'
        }
      });
      var adminCodeInput = UI.el('input', {
        attrs: {
          id: 'register-admin-code', name: 'adminCode', type: 'password',
          autocomplete: 'off', placeholder: 'Оставьте пустым, если вы не администратор'
        }
      });
      var acknowledgment = UI.el('input', {
        attrs: { id: 'register-acknowledgment', name: 'acknowledged', type: 'checkbox', required: 'required' }
      });
      var errorElement = UI.el('p', { className: 'form-error register-error', attrs: { role: 'alert' }, props: { hidden: true } });
      var loginStatus = UI.el('p', {
        className: 'form-hint register-status', attrs: { role: 'status', 'aria-live': 'polite' }, props: { hidden: true }
      });
      var submit = UI.button('Зарегистрироваться', 'btn btn-primary btn-large', null, { type: 'submit', 'data-action': 'register-submit' });
      var form = UI.el('form', { className: 'register-form card', attrs: { novalidate: 'novalidate' } }, [
        UI.el('div', { className: 'form-grid-two' }, [
          field('Имя', firstNameInput),
          field('Фамилия', lastNameInput)
        ]),
        field('Класс', gradeSelect, 'Выберите класс от 1 до 11.'),
        field('Логин', loginInput, '3–32 символа: латиница, цифры, точка, дефис или underscore. Уникален только логин.'),
        loginStatus,
        field('Пароль', passwordInput, 'Не менее 6 символов.'),
        field('Повторите пароль', confirmationInput),
        field('Код админа (если есть)', adminCodeInput, 'Если код не указан или неверен, будет создана роль игрока.'),
        UI.el('label', { className: 'register-acknowledgment', attrs: { for: 'register-acknowledgment' } }, [
          acknowledgment,
          UI.el('span', { text: 'Я понимаю, что логин нельзя изменить. Для сброса пароля обратитесь к администратору.' })
        ]),
        errorElement,
        submit,
        UI.el('p', { className: 'login-hint' }, [UI.link('Уже есть аккаунт? Войти', '#/login', 'link-button')])
      ]);

      function showError(message) {
        errorElement.textContent = message;
        errorElement.hidden = false;
      }

      async function isLoginTaken(login) {
        var accounts = await Data.accounts.list();
        return accounts.some(function (account) {
          return normalizeLogin(account.login) === login;
        });
      }

      var loginCheckSequence = 0;
      async function checkLoginAvailability() {
        var login = normalizeLogin(loginInput.value);
        var sequence = ++loginCheckSequence;
        if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(login)) {
          loginStatus.hidden = true;
          return;
        }
        loginStatus.textContent = 'Проверяем логин…';
        loginStatus.hidden = false;
        try {
          var taken = await isLoginTaken(login);
          if (sequence !== loginCheckSequence) return;
          loginStatus.textContent = taken ? 'Логин занят' : 'Логин доступен';
          loginStatus.hidden = false;
        } catch (error) {
          if (sequence === loginCheckSequence) loginStatus.hidden = true;
        }
      }

      loginInput.addEventListener('input', function () {
        loginCheckSequence += 1;
        loginStatus.hidden = true;
        errorElement.hidden = true;
      });
      loginInput.addEventListener('blur', checkLoginAvailability);

      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        errorElement.hidden = true;
        if (submit.disabled) return;

        var firstName = firstNameInput.value.trim();
        var lastName = lastNameInput.value.trim();
        var login = normalizeLogin(loginInput.value);
        var password = passwordInput.value;
        var confirmation = confirmationInput.value;
        var numericGrade = Number(gradeSelect.value);
        if (!firstName || !lastName) {
          showError('Имя и фамилия обязательны.');
          (firstName ? lastNameInput : firstNameInput).focus();
          return;
        }
        if (firstName.length > 60 || lastName.length > 60) {
          showError('Имя и фамилия должны содержать не более 60 символов.');
          firstNameInput.focus();
          return;
        }
        if (!Number.isInteger(numericGrade) || numericGrade < 1 || numericGrade > 11) {
          showError('Выберите класс от 1 до 11.');
          gradeSelect.focus();
          return;
        }
        if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(login)) {
          showError('Неверный формат логина: 3–32 символа; латиница, цифры, точка, дефис или underscore.');
          loginInput.focus();
          return;
        }
        if (password.length < 6) {
          showError('Пароль должен содержать не менее 6 символов.');
          passwordInput.focus();
          return;
        }
        if (password !== confirmation) {
          showError('Пароли не совпадают.');
          confirmationInput.focus();
          return;
        }
        if (!acknowledgment.checked) {
          showError('Подтвердите, что логин нельзя изменить и для сброса пароля нужно обратиться к администратору.');
          acknowledgment.focus();
          return;
        }

        submit.disabled = true;
        submit.textContent = 'Регистрация…';
        try {
          // Check in the browser as well as in SQL; the SQL check remains
          // authoritative when two browsers register the same login concurrently.
          if (await isLoginTaken(login)) {
            showError('Логин занят');
            loginInput.focus();
            return;
          }
          var account = await Auth.register({
            firstName: firstName,
            lastName: lastName,
            grade: numericGrade,
            login: login,
            password: password,
            confirmation: confirmation,
            adminCode: adminCodeInput.value.trim(),
            acknowledged: acknowledgment.checked
          });
          App.state.user = account;
          UI.toast('Регистрация завершена. Добро пожаловать, ' + account.firstName + '!', 'success');
          App.navigate('#/profile');
        } catch (error) {
          showError(UI.errorMessage(error, 'Не удалось зарегистрироваться'));
        } finally {
          if (submit.isConnected) {
            submit.disabled = false;
            submit.textContent = 'Зарегистрироваться';
          }
        }
      });

      var page = UI.el('section', { className: 'page-shell register-page page-width' }, [
        UI.el('div', { className: 'page-heading reveal' }, [
          UI.el('span', { className: 'eyebrow', text: 'Присоединяйся к школе' }),
          UI.el('h1', { className: 'gradient-title', text: 'Регистрация' }),
          UI.el('p', { text: 'Введите свои данные и создайте аккаунт. Одинаковые имена и классы допускаются.' })
        ]),
        form
      ]);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
    }
  };
})(window);
