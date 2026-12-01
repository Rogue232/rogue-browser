/* Portal configuration: defaults, validation, theming and wording.
   Runs in the browser (window.SSConfigCore) and in Node tests (require). No dependencies. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SSConfigCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MODULES = ['overview', 'analytics', 'requests', 'messages', 'files', 'billing', 'settings'];
  var INDUSTRIES = ['general', 'detailing', 'barbers', 'med_spa', 'food_drink', 'home_services', 'fitness', 'retail', 'bloggers', 'professional'];

  var DEFAULTS = {
    mode: 'sunstead',
    brand: {
      name: 'Sunstead Studio',
      shortName: 'Sunstead',
      logoUrl: '',
      colors: { primary: '#1D7F71', accent: '#F2C230', ink: '#292420', surface: '#FAF3E3', teal: '#2FB3A1' }
    },
    supportEmail: 'hello@sunsteadstudio.com',
    industry: 'general',
    terms: { customer: 'client', customers: 'clients' },
    modules: { overview: true, analytics: true, requests: true, messages: true, files: true, billing: true, settings: true },
    poweredBy: true
  };

  var HEX = /^#([0-9a-f]{6})$/i;
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function str(v, fallback, max) {
    return typeof v === 'string' && v.trim() ? v.trim().slice(0, max || 120) : fallback;
  }

  // Merges a raw config object over the defaults. Anything invalid falls back to the default,
  // so a typo in config.js can never take the portal down. Supabase keys are passed through.
  function resolveConfig(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var b = raw.brand && typeof raw.brand === 'object' ? raw.brand : {};
    var c = b.colors && typeof b.colors === 'object' ? b.colors : {};
    var mode = raw.mode === 'whitelabel' ? 'whitelabel' : 'sunstead';
    var colors = {};
    Object.keys(DEFAULTS.brand.colors).forEach(function (k) {
      colors[k] = typeof c[k] === 'string' && HEX.test(c[k].trim()) ? c[k].trim().toUpperCase() : DEFAULTS.brand.colors[k];
    });
    var logo = str(b.logoUrl, '', 500);
    if (logo && !/^(https:\/\/|\/)/i.test(logo)) logo = '';
    var t = raw.terms && typeof raw.terms === 'object' ? raw.terms : {};
    var customer = str(t.customer, DEFAULTS.terms.customer, 30).toLowerCase();
    var customers = str(t.customers, customer === DEFAULTS.terms.customer ? DEFAULTS.terms.customers : customer + 's', 30).toLowerCase();
    var m = raw.modules && typeof raw.modules === 'object' ? raw.modules : {};
    var modules = {};
    MODULES.forEach(function (k) {
      // Billing sells Sunstead plans, so it only exists in Sunstead mode.
      var def = k === 'billing' ? mode === 'sunstead' : DEFAULTS.modules[k];
      modules[k] = typeof m[k] === 'boolean' ? m[k] : def;
    });
    if (mode !== 'sunstead') modules.billing = false;
    modules.overview = true; // the home screen can't be switched off
    var name = str(b.name, DEFAULTS.brand.name, 80);
    return {
      SUPABASE_URL: raw.SUPABASE_URL || '',
      SUPABASE_ANON_KEY: raw.SUPABASE_ANON_KEY || '',
      mode: mode,
      brand: { name: name, shortName: str(b.shortName, mode === 'sunstead' ? DEFAULTS.brand.shortName : name, 40), logoUrl: logo, colors: colors },
      supportEmail: typeof raw.supportEmail === 'string' && EMAIL.test(raw.supportEmail.trim()) ? raw.supportEmail.trim() : DEFAULTS.supportEmail,
      industry: INDUSTRIES.indexOf(raw.industry) !== -1 ? raw.industry : DEFAULTS.industry,
      terms: { customer: customer, customers: customers },
      modules: modules,
      // Sunstead branding stays on in Sunstead mode; white-label instances can switch the line off.
      poweredBy: mode === 'sunstead' ? false : raw.poweredBy !== false
    };
  }

  function hexToRgb(hex) {
    var n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) { var h = Math.max(0, Math.min(255, Math.round(v))).toString(16); return h.length === 1 ? '0' + h : h; }).join('').toUpperCase();
  }
  // Mixes toward black by `amount` (0..1): used for the darker "-ink" variants that keep text readable.
  function darken(hex, amount) {
    return rgbToHex(hexToRgb(hex).map(function (v) { return v * (1 - amount); }));
  }
  function lighten(hex, amount) {
    return rgbToHex(hexToRgb(hex).map(function (v) { return v + (255 - v) * amount; }));
  }

  // CSS custom properties for the theme. With Sunstead's default colours this reproduces portal.css exactly.
  function themeVars(cfg) {
    var c = cfg.brand.colors;
    var ink = hexToRgb(c.ink).join(',');
    var defaults = DEFAULTS.brand.colors;
    return {
      '--orange': c.primary,
      '--orange-ink': c.primary === defaults.primary ? '#165F55' : darken(c.primary, 0.22),
      '--yellow': c.accent,
      '--teal': c.teal,
      '--teal-ink': c.teal === defaults.teal ? '#1D7F71' : darken(c.teal, 0.36),
      '--ink': c.ink,
      '--ink-2': 'rgba(' + ink + ',.78)',
      '--ink-3': 'rgba(' + ink + ',.7)',
      '--line': 'rgba(' + ink + ',.12)',
      '--line-2': 'rgba(' + ink + ',.24)',
      '--cream': c.surface,
      '--cream-2': c.surface === defaults.surface ? '#F4EAD3' : darken(c.surface, 0.035),
      '--cream-3': c.surface === defaults.surface ? '#EDE0C4' : darken(c.surface, 0.07),
      '--paper': c.surface === defaults.surface ? '#FFFBF2' : lighten(c.surface, 0.55)
    };
  }

  // "client" / "clients" (or "patient", "member"…), optionally capitalised.
  function noun(cfg, plural, capital) {
    var w = plural ? cfg.terms.customers : cfg.terms.customer;
    return capital ? w.charAt(0).toUpperCase() + w.slice(1) : w;
  }

  function moduleOn(cfg, key) {
    return !!(cfg.modules && cfg.modules[key]);
  }

  return { DEFAULTS: DEFAULTS, MODULES: MODULES, INDUSTRIES: INDUSTRIES, resolveConfig: resolveConfig, themeVars: themeVars, noun: noun, moduleOn: moduleOn, darken: darken };
});
