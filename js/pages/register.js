/* Public student self-registration. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  function field(labelText, control, hint) {
    var children = [UI.el('label', { attrs: { for: control.id }, text: labelText }), control];
    if (hint) children.push(UI.el('small', { className: 'form-hint', text: hint }));
    return UI.el('div', { className: 'form-field' }, children);
  }

  App.pages.register = {
    async render() {
      var main = document.getElementById('app');
      var gradeSelect = UI.el('select', {
        className: 'form-control', attrs: { id: 'register-grade', name: 'grade', required: 'required' }
      });
      for (var grade = 1; grade <= 11; grade += 1) {
        gradeSelect.appendChild(UI.el('option', { text: grade + ' класс', props: { value: String(grade) } }));
      }
      gradeSelect.value = '9';
      var studentSelect = UI.el('select', {
        className: 'form-control', attrs: { id: 'register-student', name: 'studentId', required: 'required' },
        props: { disabled: true }
      });
      studentSelect.appendChild(UI.el('option', { text: 'Загрузка…', props: { value: '' } }));
      var loginInput = UI.el('input', {
        attrs: { id: 'register-login', name: 'login', type: 'text', required: 'required', minlength: '3', maxlength: '32', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' }
      });
      var passwordInput = UI.el('input', {
        attrs: { id: 'register-password', name: 'password', type: 'password', required: 'required', minlength: '6', autocomplete: 'new-password' }
      });
      var confirmationInput = UI.el('input', {
        attrs: { id: 'register-confirmation', name: 'confirmation', type: 'password', required: 'required', minlength: '6', autocomplete: 'new-password' }
      });
      var acknowledgment = UI.el('input', {
        attrs: { id: 'register-acknowledgment', name: 'acknowledged', type: 'checkbox', required: 'required' }
      });
      var errorElement = UI.el('p', { className: 'form-error register-error', attrs: { role: 'alert' }, props: { hidden: true } });
      var submit = UI.button('Зарегистрироваться', 'btn btn-primary btn-large', null, { type: 'submit', 'data-action': 'register-submit' });
      var status = UI.el('p', { className: 'form-hint register-status', attrs: { role: 'status', 'aria-live': 'polite' }, text: 'Выберите класс и незарегистрированного ученика.' });
      var form = UI.el('form', { className: 'register-form card', attrs: { novalidate: 'novalidate' } }, [
        field('Класс', gradeSelect, 'Список обновляется после выбора класса.'),
        field('Ученик', studentSelect, 'Показаны только ученики без аккаунта.'),
        field('Логин', loginInput, '3–32 символа: латиница, цифры, точка, дефис или underscore.'),
        field('Пароль', passwordInput, 'Не менее 6 символов.'),
        field('Повторите пароль', confirmationInput),
        UI.el('label', { className: 'register-acknowledgment', attrs: { for: 'register-acknowledgment' } }, [
          acknowledgment,
          UI.el('span', { text: 'Я подтверждаю, что регистрация необратима и данные будут связаны с моим аккаунтом.' })
        ]),
        errorElement,
        status,
        submit,
        UI.el('p', { className: 'login-hint' }, [UI.link('Уже есть аккаунт? Войти', '#/login', 'link-button')])
      ]);

      function showError(message) {
        errorElement.textContent = message;
        errorElement.hidden = false;
      }

      async function loadStudents() {
        studentSelect.disabled = true;
        UI.clear(studentSelect);
        studentSelect.appendChild(UI.el('option', { text: 'Загрузка…', props: { value: '' } }));
        status.textContent = 'Загружаем незарегистрированных учеников…';
        try {
          var students = await Data.students.available(Number(gradeSelect.value));
          UI.clear(studentSelect);
          if (!students.length) {
            studentSelect.appendChild(UI.el('option', { text: 'Нет доступных учеников', props: { value: '' } }));
            status.textContent = 'В этом классе все ученики уже зарегистрированы или список пуст.';
            return;
          }
          studentSelect.appendChild(UI.el('option', { text: 'Выберите ученика', props: { value: '' } }));
          students.forEach(function (student) {
            studentSelect.appendChild(UI.el('option', {
              text: student.firstName + ' ' + student.lastName + ' · ' + student.grade + ' класс',
              props: { value: student.id }
            }));
          });
          studentSelect.disabled = false;
          status.textContent = 'Найдено доступных учеников: ' + students.length;
        } catch (error) {
          studentSelect.appendChild(UI.el('option', { text: 'Не удалось загрузить', props: { value: '' } }));
          status.textContent = UI.errorMessage(error, 'Не удалось загрузить список учеников');
        }
      }

      gradeSelect.addEventListener('change', loadStudents);
      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        errorElement.hidden = true;
        if (submit.disabled) return;
        var login = loginInput.value.trim().toLowerCase();
        var password = passwordInput.value;
        var confirmation = confirmationInput.value;
        if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(login)) {
          showError('Логин: 3–32 символа; латиница, цифры, точка, дефис или underscore.');
          loginInput.focus();
          return;
        }
        if (!studentSelect.value) {
          showError('Выберите незарегистрированного ученика.');
          studentSelect.focus();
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
          showError('Подтвердите, что регистрация необратима.');
          acknowledgment.focus();
          return;
        }
        submit.disabled = true;
        submit.textContent = 'Регистрация…';
        try {
          var account = await Auth.register({
            login: login,
            password: password,
            confirmation: confirmation,
            acknowledged: acknowledgment.checked,
            studentId: studentSelect.value
          });
          App.state.user = account;
          UI.toast('Регистрация завершена. Добро пожаловать, ' + account.firstName + '!', 'success');
          App.navigate('#/profile');
        } catch (error) {
          showError(UI.errorMessage(error, 'Не удалось зарегистрироваться'));
          if (error && (error.code === 'STUDENT_ALREADY_REGISTERED' || error.code === 'LOGIN_TAKEN')) loadStudents();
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
          UI.el('p', { text: 'Выберите себя в школьном списке и создайте аккаунт.' })
        ]),
        form
      ]);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
      await loadStudents();
    }
  };
})(window);
