/* Singularity Arena — authentication and session restoration. */
(function (global) {
  'use strict';

  var App = global.App = global.App || {};

  function makeError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function normalizeLogin(login) {
    return String(login || '').trim().toLowerCase();
  }

  var Auth = {
    async login(login, password) {
      var account = await Data.accounts.get(normalizeLogin(login));
      if (!account || !(await Data.verifyPassword(String(password || ''), account.passwordHash))) {
        throw makeError('INVALID_CREDENTIALS', 'Неверный логин или пароль');
      }
      await Data.session.set(account.login);
      return account;
    },

    async logout() {
      await Data.session.clear();
      return true;
    },

    async getSession() {
      return Data.session.get();
    },

    async getCurrentUser() {
      var session = await Data.session.get();
      if (!session || !session.login) return null;
      var account = await Data.accounts.get(session.login);
      if (!account) {
        await Data.session.clear();
        return null;
      }
      // Keep the role in the session aligned if an administrator changes it.
      if (session.role !== account.role) {
        await Data.session.set(account.login);
      }
      return account;
    },

    async changePassword(oldPassword, newPassword, confirmation) {
      var account = await this.getCurrentUser();
      if (!account) {
        throw makeError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
      }
      if (!(await Data.verifyPassword(String(oldPassword || ''), account.passwordHash))) {
        throw makeError('INVALID_OLD_PASSWORD', 'Неверный старый пароль');
      }
      var nextPassword = String(newPassword || '');
      if (nextPassword.length < 6) {
        throw makeError('PASSWORD_TOO_SHORT', 'Новый пароль должен содержать не менее 6 символов');
      }
      if (nextPassword !== String(confirmation || '')) {
        throw makeError('PASSWORD_MISMATCH', 'Пароли не совпадают');
      }
      var passwordHash = await Data.hashPassword(nextPassword);
      await Data.accounts.update(account.login, { passwordHash: passwordHash });
      // The existing session intentionally remains valid after a password change.
      return true;
    }
  };

  App.auth = Auth;
  global.Auth = Auth;
})(window);
