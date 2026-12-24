/* Dedicated #/login route; the header modal remains available as a shortcut. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};
  App.pages = App.pages || {};

  App.pages.login = {
    async render() {
      var main = document.getElementById('app');
      var loginInput = UI.el('input', {
        attrs: { id: 'page-login', name: 'login', type: 'text', required: 'required', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' }
      });
      var passwordInput = UI.el('input', {
        attrs: { id: 'page-password', name: 'password', type: 'password', required: 'required', autocomplete: 'current-password' }
      });
      var errorElement = UI.el('p', { className: 'form-error', attrs: { role: 'alert' }, props: { hidden: true } });
      var submit = UI.button('Войти', 'btn btn-primary btn-large', null, { type: 'submit', 'data-action': 'login-submit' });
      function field(labelText, control) {
        return UI.el('div', { className: 'form-field' }, [
          UI.el('label', { attrs: { for: control.id }, text: labelText }), control
        ]);
      }
      var form = UI.el('form', { className: 'login-page-form card', attrs: { novalidate: 'novalidate' } }, [
        field('Логин', loginInput),
        field('Пароль', passwordInput),
        errorElement,
        submit,
        UI.el('p', { className: 'login-hint' }, [
          'Нет аккаунта? ', UI.link('Зарегистрироваться', '#/register', 'link-button')
        ]),
        UI.el('p', { className: 'form-hint', text: 'Забыли пароль? Обратитесь к администратору лично — самостоятельная смена пароля отключена.' })
      ]);
      form.addEventListener('submit', async function (event) {
        event.preventDefault();
        errorElement.hidden = true;
        if (submit.disabled) return;
        submit.disabled = true;
        submit.textContent = 'Вход…';
        try {
          var account = await Auth.login(loginInput.value, passwordInput.value);
          App.state.user = account;
          UI.toast('Привет, ' + account.firstName + '!', 'success');
          App.navigate('#/profile');
        } catch (error) {
          errorElement.textContent = UI.errorMessage(error, 'Неверный логин или пароль');
          errorElement.hidden = false;
        } finally {
          if (submit.isConnected) {
            submit.disabled = false;
            submit.textContent = 'Войти';
          }
        }
      });
      var page = UI.el('section', { className: 'page-shell login-page page-width' }, [
        UI.el('div', { className: 'page-heading reveal' }, [
          UI.el('span', { className: 'eyebrow', text: 'С возвращением' }),
          UI.el('h1', { className: 'gradient-title', text: 'Вход' })
        ]),
        form
      ]);
      UI.clear(main);
      main.appendChild(page);
      UI.initAnimations(main);
    }
  };
})(window);
