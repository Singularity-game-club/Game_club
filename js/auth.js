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

    async register(payload) {
      payload = payload || {};
      var account = await Data.register({
        firstName: payload.firstName !== undefined ? payload.firstName : payload.first_name,
        lastName: payload.lastName !== undefined ? payload.lastName : payload.last_name,
        grade: payload.grade,
        login: payload.login,
        password: payload.password,
        confirmation: payload.confirmation,
        adminCode: payload.adminCode !== undefined ? payload.adminCode : payload.admin_code,
        acknowledged: payload.acknowledged !== undefined ? payload.acknowledged : payload.acknowledge
      });
      // Registration and login are separate operations: the database has already
      // created the account, and the normal login path establishes the session.
      return this.login(account.login, String(payload.password || ''));
    },

    async logout() {
      await Data.session.clear();
      if (remoteEnabled()) App.supabase.clearActor();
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
        if (remoteEnabled()) App.supabase.clearActor();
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
    }
  };

  App.auth = Auth;
  global.Auth = Auth;
})(window);
