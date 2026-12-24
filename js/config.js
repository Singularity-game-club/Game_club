/* Singularity Arena — runtime configuration.
 * Set USE_SUPABASE to false, or empty either credential, to use the local
 * demo adapter. The publishable key is intended for browser use; see README.
 */
(function (global) {
  'use strict';
  var App = global.App = global.App || {};
  var config = {
    SUPABASE_URL: 'https://gnwwimkygcgqkepeqozj.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_U09O01tC7VmlQvmg-_Vv-w_a_iKxYLU',
    USE_SUPABASE: true
  };
  App.config = config;
  // Keep the traditional global names available to simple static-host edits
  // and to older console-based diagnostics.
  global.SUPABASE_URL = config.SUPABASE_URL;
  global.SUPABASE_ANON_KEY = config.SUPABASE_ANON_KEY;
  global.USE_SUPABASE = config.USE_SUPABASE;
})(window);
