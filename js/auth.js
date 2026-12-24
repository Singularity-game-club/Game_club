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

  function remoteEnabled() {
    return !!(App.supabase && App.supabase.enabled);
  }

  var Auth = {
    async login(login, password) {
      var normalized = normalizeLogin(login);
      if (remoteEnabled()) {
        // The hash exists only in this closure and in App.supabase's memory.
        // It is never written to localStorage or returned by a public view.
        var passwordHash = await Data.hashPassword(String(password || ''));
        var remoteAccount = await Data._internal.verifyLoginHash(normalized, passwordHash);
        if (!remoteAccount) throw makeError('INVALID_CREDENTIALS', 'Неверный логин или пароль');
        App.supabase.setActor(remoteAccount.login, passwordHash);
        try {
          await Data.session.set(remoteAccount.login, remoteAccount);
        } catch (error) {
          App.supabase.clearActor();
          throw error;
        }
        return remoteAccount;
      }

      var account = await Data.accounts.get(normalized);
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
      if (!session || !session.login) {
        if (remoteEnabled()) App.supabase.clearActor();
        return null;
      }
      if (remoteEnabled()) {
        var actor = App.supabase.getActor();
        // A persistent browser session contains no credential by design. After
        // a reload the user must log in again before an authenticated RPC.
        if (!actor || actor.login !== normalizeLogin(session.login)) {
          await Data.session.clear();
          return null;
        }
      }
      var account = await Data.accounts.get(session.login);
      if (!account) {
        await Data.session.clear();
        return null;
      }
      // Keep the role in the session aligned if an administrator changes it.
      if (session.role !== account.role) {
        if (remoteEnabled()) {
          var currentActor = App.supabase.getActor();
          App.supabase.setActor(account.login, currentActor.passwordHash);
          await Data.session.set(account.login, account);
        } else await Data.session.set(account.login);
      }
      return account;
    },

    async changePassword(oldPassword, newPassword, confirmation) {
      var account = await this.getCurrentUser();
      if (!account) {
        throw makeError('NOT_AUTHENTICATED', 'Войдите, чтобы продолжить');
      }
      if (!remoteEnabled() && !(await Data.verifyPassword(String(oldPassword || ''), account.passwordHash))) {
        throw makeError('INVALID_OLD_PASSWORD', 'Неверный старый пароль');
      }
      var nextPassword = String(newPassword || '');
      if (nextPassword.length < 6) {
        throw makeError('PASSWORD_TOO_SHORT', 'Новый пароль должен содержать не менее 6 символов');
      }
      if (nextPassword !== String(confirmation || '')) {
        throw makeError('PASSWORD_MISMATCH', 'Пароли не совпадают');
      }
      if (remoteEnabled()) {
        var oldHash = await Data.hashPassword(String(oldPassword || ''));
        var newHash = await Data.hashPassword(nextPassword);
        await Data._internal.changePasswordHash(account.login, oldHash, newHash);
        // The existing session intentionally remains valid after a password change.
        return true;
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
