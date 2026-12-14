/* Google Business Profile, shared by the browser and the server (netlify/lib/gbp.js requires this file).
   Three things live here so both sides agree:
     1. the details a client confirms (and the rules they are checked by),
     2. the status of a profile, and which of the client's three steps that is,
     3. the pack: every field ready to copy into Google, with the steps in order.

   The rules that never bend:
     - The client creates and verifies the profile on THEIR Google account. Google requires the owner
       to verify; Sunstead can't do it for them.
     - Sunstead is added as a Manager, never an Owner.
     - A profile counts as connected only when Sunstead has seen the access on its own Google account.
     - A business that travels to its customers never gives us a street address: nothing to store, nothing to leak.
     - No towns inside the business name or the service names, no links in the description, reviews only
       from real customers.
   Runs in the browser (window.SSGbpCore) and in Node (require). Depends on request-core for hours. */
(function (root, factory) {
  var node = typeof module === 'object' && module.exports;
  var api = factory(node ? require('./request-core.js') : root.SSRequestCore);
  if (node) module.exports = api;
  else root.SSGbpCore = api;
})(typeof self !== 'undefined' ? self : this, function (R) {
  'use strict';

  /* ---------------- fixed lists and sentences ---------------- */
  // Common primary categories, in Google's own wording. Google's picker has the final list: the
  // client picks the closest match there, and "Other" lets them type the one they use.
  var CATEGORIES = [
    'Auto repair shop', 'Barber shop', 'Beauty salon', 'Car detailing service', 'Carpet cleaning service',
    'Concrete contractor', 'Electrician', 'Fence contractor', 'Flooring contractor', 'General contractor',
    'Gutter cleaning service', 'Hair salon', 'Handyman/Handywoman/Handyperson', 'House cleaning service',
    'HVAC contractor', 'Junk removal service', 'Landscaper', 'Lawn care service', 'Locksmith',
    'Metal construction company', 'Metal fabricator', 'Mover', 'Nail salon', 'Painter', 'Pest control service',
    'Plumber', 'Pool cleaning service', 'Pressure washing service', 'Property maintenance', 'Remodeler',
    'Roofing contractor', 'Tattoo shop', 'Towing service', 'Tree service', 'Welder', 'Window cleaning service'
  ];
  var MAX = { name: 100, category: 80, services: 30, service: 80, areas: 20, area: 60, description: 750 };
  var EXISTING = { yes: 'Yes, Google already lists my business', no: 'No, it isn\'t on Google yet', unsure: 'I\'m not sure' };

  // Google's own pages. Nothing here is a Sunstead address.
  var LINKS = {
    create: 'https://business.google.com/create',
    claim: 'https://support.google.com/business/answer/2911778',
    verify: 'https://support.google.com/business/answer/7107242',
    access: 'https://support.google.com/business/answer/3403100',
    areas: 'https://support.google.com/business/answer/9157481',
    rules: 'https://support.google.com/business/answer/3038177'
  };

  var EXPECT = 'The first 30 to 60 days are quiet for most new or newly claimed profiles: Google is still checking the details and starting to show the profile. We set it up correctly and keep it accurate. Where and how often Google shows it is Google\'s decision, and nobody can promise that.';
  var MANAGER_RULE = 'Choose Manager, not Owner. You stay the owner of your profile, and you can remove us at any time.';
  var REVIEWS_RULE = 'Reviews come only from real customers. We never write, buy or trade reviews, and we never ask you to.';
  var VERIFY_RULE = 'Google decides how you verify: usually a short video of your work, sometimes a code by phone, email or postcard. Only you can do this step. We can\'t verify for you.';

  /* ---------------- status ---------------- */
  // The six stages of the spec, in order, plus one for access that worked and then stopped.
  var STATUS_WORDS = {
    not_started: 'Not started', info_complete: 'Info complete', verification_pending: 'Verification pending',
    manager_invited: 'Manager invited', connected: 'Connected', live_on_site: 'Live on site', access_lost: 'Access stopped working'
  };
  var STEPS = ['Confirm your details', 'Verify with Google', 'Done, we\'re managing it'];

  // row: the gbp_profiles row (or null). conn: the google_connections row (or null).
  // "Connected" needs Sunstead's own confirmation: the owner's confirm action, or a daily pull that
  // read the profile with Sunstead's Google account. What the client says never gets past "Manager invited".
  function status(row, conn) {
    row = row || {}; conn = conn || {};
    if (conn.gbp_status === 'error') return 'access_lost';
    var confirmed = !!row.manager_confirmed_at || conn.gbp_status === 'connected';
    if (confirmed) return row.on_site_at ? 'live_on_site' : 'connected';
    if (row.manager_added_at) return 'manager_invited';
    if (row.verifying_at) return 'verification_pending';
    if (row.details_confirmed_at) return 'info_complete';
    return 'not_started';
  }
  // Which of the client's three steps a status is (1, 2 or 3).
  function clientStep(s) {
    if (s === 'connected' || s === 'live_on_site' || s === 'access_lost') return 3;
    return s === 'not_started' ? 1 : 2;
  }
  // The card on Home, in the client's words.
  function card(s) {
    var step = clientStep(s);
    var lines = {
      not_started: 'Check the details Google will show for your business. It takes about five minutes.',
      info_complete: 'Your details are saved. Next, create or claim the profile on your own Google account and verify it with Google. Only you can do that part.',
      verification_pending: 'Google is verifying your business. When that is done, add Sunstead as a Manager.',
      manager_invited: 'Thanks. We are checking the Manager invite on our end. This changes to done once we have confirmed it.',
      connected: 'Sunstead has Manager access and keeps your profile accurate. You are the owner, and it stays yours.',
      live_on_site: 'Sunstead has Manager access and keeps your profile accurate, and your website links to it. You are the owner, and it stays yours.',
      access_lost: 'Our access to your profile stopped working. We have been alerted, and we will email you if we need you to add us again.'
    };
    var actions = {
      not_started: 'Confirm your details', info_complete: 'Open the steps', verification_pending: 'Open the steps',
      manager_invited: 'See the steps', connected: 'See your details', live_on_site: 'See your details', access_lost: 'See your details'
    };
    return { status: s, word: STATUS_WORDS[s] || STATUS_WORDS.not_started, step: step, title: s === 'access_lost' ? 'Google access stopped working' : STEPS[step - 1],
      line: lines[s] || lines.not_started, action: actions[s] || actions.not_started, done: s === 'connected' || s === 'live_on_site', bad: s === 'access_lost' };
  }

  /* ---------------- small helpers ---------------- */
  function str(v, max) { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max + 1) : ''; }
  function long(v, max) { return typeof v === 'string' ? v.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max + 1) : ''; }
  // A list typed one per line (or sent as an array): trimmed, no repeats, in the order given.
  function list(v, maxLen) {
    var raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|;/) : [];
    var seen = {}, out = [];
    raw.forEach(function (x) {
      var s = str(String(x == null ? '' : x).replace(/^[\s\-*•·]+/, ''), maxLen);
      var k = s.toLowerCase();
      if (s && !seen[k]) { seen[k] = true; out.push(s); }
    });
    return out;
  }
  function joinAnd(a) {
    if (a.length < 2) return a.join('');
    return a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  }
  function phoneDigits(v) { var d = String(v || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; }
  function fmtPhone(v) { var d = phoneDigits(v); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : str(v, 30); }
  function cleanSite(v) {
    var s = str(v, 200).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (!s) return '';
    if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/[^\s]*)?$/i.test(s)) return null;
    var cut = s.indexOf('/');
    return 'https://' + (cut === -1 ? s.toLowerCase() : s.slice(0, cut).toLowerCase() + s.slice(cut));
  }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function has(text, word) { return new RegExp('(^|[^a-z0-9])' + escRe(word.toLowerCase()) + '([^a-z0-9]|$)').test(String(text || '').toLowerCase()); }
  function count(text, word) { var m = String(text || '').toLowerCase().match(new RegExp('(^|[^a-z0-9])' + escRe(word.toLowerCase()) + '(?=[^a-z0-9]|$)', 'g')); return m ? m.length : 0; }
  // "Hillsborough County" and "Hillsborough" are the same place when looking for repeats.
  function placeWord(a) { return a.replace(/,.*$/, '').replace(/\s+(county|area|metro)$/i, '').trim(); }
  function categoryOf(d) { return d && d.category === 'other' ? (d.category_other || '') : ((d && d.category) || ''); }

  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var HYPE = /(^|[^a-z0-9])(near me|best|cheap|cheapest|affordable|#\s?1|number one|top[- ]rated)(?=[^a-z0-9]|$)/i;
  var LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|co|us|biz|info)\b)/i;

  /* ---------------- the details ---------------- */
  // An empty set of details, started from what the account already holds.
  function prefill(profile, extra) {
    profile = profile || {}; extra = extra || {};
    var d = {
      name: str(profile.business_name || '', MAX.name), category: '', category_other: '', services: [],
      phone: profile.phone ? fmtPhone(profile.phone) : '', website: cleanSite(profile.domain || '') || '',
      location_type: '', address: null, service_areas: [], hours: { mode: '', regular: null },
      description: '', owner_google_email: '', has_existing: '', existing_url: ''
    };
    if (extra.hours && extra.hours.regular) d.hours = { mode: 'set', regular: extra.hours.regular };
    return d;
  }

  // Checks the details. opts.final: everything Google needs must be there (the client is confirming).
  // Without it only what is present is checked (the owner filling in what the website already says).
  // opts.managerEmail: Sunstead's Google address, which may never be typed in as the owner's.
  // opts.accountName: the business name on the account, to notice a name with extra words in it.
  function validate(input, opts) {
    input = input && typeof input === 'object' ? input : {}; opts = opts || {};
    var fin = !!opts.final, errors = {}, warnings = [], d = {};
    var need = function (key, msg) { if (fin) errors[key] = msg; };

    d.name = str(input.name, MAX.name);
    if (!d.name) need('name', 'Add the business name.');
    else if (d.name.length > MAX.name) errors.name = 'Keep the name under ' + MAX.name + ' characters.';
    else if (/[|]|near me/i.test(d.name)) errors.name = 'Use the real business name only, as it is on your sign or paperwork. Google removes profiles with extra words in the name.';

    var cat = str(input.category, MAX.category);
    d.category = cat === 'other' || CATEGORIES.indexOf(cat) !== -1 ? cat : cat ? 'other' : '';
    d.category_other = d.category === 'other' ? str(cat === 'other' ? input.category_other : cat, MAX.category) : '';
    if (!d.category) need('category', 'Pick the category closest to your main work.');
    else if (d.category === 'other' && !d.category_other) errors.category = 'Type the category you use.';
    else if (d.category_other.length > MAX.category) errors.category = 'Keep the category under ' + MAX.category + ' characters.';

    d.location_type = input.location_type === 'storefront' || input.location_type === 'service_area' ? input.location_type : '';
    if (!d.location_type) need('location_type', 'Pick one: customers come to you, or you go to them.');

    d.service_areas = list(input.service_areas, MAX.area);
    if (d.service_areas.some(function (a) { return a.length > MAX.area; })) errors.service_areas = 'Keep each place under ' + MAX.area + ' characters.';
    else if (d.service_areas.length > MAX.areas) errors.service_areas = 'Google allows up to ' + MAX.areas + ' service areas. List only the places you really work: a list of every town gets profiles suspended.';
    else if (d.location_type === 'service_area' && !d.service_areas.length) need('service_areas', 'Add at least one place you travel to for work.');

    // A business that goes to its customers gives no street address here, whatever was sent.
    d.address = null;
    if (d.location_type === 'storefront') {
      var a = input.address && typeof input.address === 'object' ? input.address : {};
      var addr = { line1: str(a.line1, 120), line2: str(a.line2, 60), city: str(a.city, 60), state: str(a.state, 2).toUpperCase(), zip: str(a.zip, 10) };
      if (addr.line1 || addr.city || addr.state || addr.zip) {
        d.address = addr;
        if (!addr.line1 || !addr.city) errors.address = 'Add the street address and the city.';
        else if (!/^[A-Z]{2}$/.test(addr.state)) errors.address = 'Add the state as two letters, like FL.';
        else if (!/^\d{5}(-\d{4})?$/.test(addr.zip)) errors.address = 'Add the 5-digit ZIP code.';
      } else need('address', 'Add the address customers visit.');
    }
    var places = d.service_areas.map(placeWord).concat(d.address && d.address.city ? [d.address.city] : []).filter(function (p) { return p.length > 2; });

    d.services = list(input.services, MAX.service);
    if (d.services.some(function (s) { return s.length > MAX.service; })) errors.services = 'Keep each service under ' + MAX.service + ' characters.';
    else if (d.services.length > MAX.services) errors.services = 'Up to ' + MAX.services + ' services. List the main ones.';
    else if (!d.services.length) need('services', 'Add at least one service.');
    else {
      var stuffed = d.services.filter(function (s) { return HYPE.test(s) || places.some(function (p) { return has(s, p); }); })[0];
      if (stuffed) errors.services = 'List each service on its own, with no towns or sales words: "' + stuffed + '" needs changing.';
    }

    var digits = phoneDigits(input.phone);
    d.phone = digits.length === 10 ? fmtPhone(digits) : str(input.phone, 30);
    if (!str(input.phone, 30)) need('phone', 'Add the phone number customers call.');
    else if (digits.length !== 10) errors.phone = 'Add a 10-digit US phone number.';

    var site = cleanSite(input.website);
    d.website = site || '';
    if (site === null) errors.website = 'That doesn\'t look like a website address.';

    var h = input.hours && typeof input.hours === 'object' ? input.hours : {};
    d.hours = { mode: h.mode === 'set' || h.mode === 'none' ? h.mode : '', regular: null };
    if (!d.hours.mode) need('hours', 'Set your hours, or choose not to show hours.');
    else if (d.hours.mode === 'set') {
      var hv = R.validateHours({ regular: h.regular });
      d.hours.regular = hv.clean.regular;
      Object.keys(hv.errors).forEach(function (k) { if (k.indexOf('regular.') === 0) errors['hours.' + k.slice(8)] = hv.errors[k]; });
    }

    d.description = long(input.description, MAX.description);
    if (!d.description) need('description', 'Add a short description, or use "Write a draft for me".');
    else if (d.description.length > MAX.description) errors.description = 'Google\'s limit is ' + MAX.description + ' characters.';
    else if (LINK.test(d.description)) errors.description = 'Google doesn\'t allow links or web addresses in the description.';
    else {
      var rep = places.filter(function (p) { return count(d.description, p) > 2; })[0];
      if (rep) errors.description = '"' + rep + '" appears ' + count(d.description, rep) + ' times. Once is enough: repeating a place reads as spam to Google.';
    }

    d.owner_google_email = str(input.owner_google_email, 160).toLowerCase();
    if (!d.owner_google_email) need('owner_google_email', 'Add the Google account that will own the profile.');
    else if (!EMAIL.test(d.owner_google_email)) errors.owner_google_email = 'That doesn\'t look like an email address.';
    else if (opts.managerEmail && d.owner_google_email === String(opts.managerEmail).toLowerCase()) errors.owner_google_email = 'That is Sunstead\'s address. Use your own Google account: you are the owner of your profile.';

    d.has_existing = EXISTING[input.has_existing] ? input.has_existing : '';
    if (!d.has_existing) need('has_existing', 'Tell us whether Google already lists your business.');
    var ex = str(input.existing_url, 300);
    d.existing_url = '';
    if (ex && d.has_existing === 'yes') {
      if (/^https:\/\/[^\s]+$/i.test(ex) && ex.length <= 300) d.existing_url = ex; else errors.existing_url = 'Paste the link from Google Maps, starting with https://';
    }

    // A name that isn't the account's own name is the owner's to look at: extra words are how profiles get suspended.
    var acct = opts.accountName ? String(opts.accountName).trim() : '';
    if (d.name && acct && d.name.toLowerCase() !== acct.toLowerCase()) warnings.push('The name differs from the business name on the account ("' + acct + '").');
    var inName = places.filter(function (p) { return has(d.name, p) && !has(acct, p); })[0];
    if (d.name && inName) warnings.push('The name includes a place ("' + inName + '"). Keep it only if that is part of the real business name.');
    if (d.name && HYPE.test(d.name) && !HYPE.test(acct)) warnings.push('The name has a sales word in it. Keep it only if that is part of the real business name.');
    return { ok: !Object.keys(errors).length, errors: errors, warnings: warnings, clean: d };
  }

  // What is still missing before the details can be confirmed (the labels, for "needs your answer").
  var LABELS = {
    name: 'Business name', category: 'Primary category', location_type: 'Storefront or service area', address: 'Address',
    service_areas: 'Service areas', services: 'Services', phone: 'Phone', website: 'Website', hours: 'Hours',
    description: 'Description', owner_google_email: 'Owner\'s Google account', has_existing: 'Already on Google?'
  };
  function missing(details) {
    var v = validate(details || {}, { final: true }), seen = {}, out = [];
    Object.keys(v.errors).forEach(function (k) { var key = k.split('.')[0]; if (!seen[key] && LABELS[key]) { seen[key] = true; out.push(LABELS[key]); } });
    return out;
  }

  /* ---------------- the description draft ---------------- */
  // A plain first draft from the other answers. No sales words, each place once, no links.
  function draftDescription(d) {
    d = d || {};
    var name = str(d.name, MAX.name), cat = categoryOf(d).split('/')[0].toLowerCase();
    if (!name) return '';
    var areas = list(d.service_areas, MAX.area).slice(0, 5);
    var where = d.location_type === 'storefront' && d.address && d.address.city ? ' in ' + d.address.city + (d.address.state ? ', ' + d.address.state : '') : areas.length ? ' serving ' + joinAnd(areas) : '';
    var an = /^(a|e|i|o|u|hvac)/i.test(cat) ? 'an ' : 'a ';
    var out = name + (cat ? ' is ' + an + (cat === 'hvac contractor' ? 'HVAC contractor' : cat) : ' is a local business') + where + '.';
    var services = list(d.services, MAX.service).slice(0, 8).map(function (s) { return /^[A-Z]{2,}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1); });
    if (services.length) out += ' Services include ' + joinAnd(services) + '.';
    out += ' Call us or send a quote request through our website.';
    return out.slice(0, MAX.description);
  }

  /* ---------------- the pack ---------------- */
  function hoursLines(d) {
    var h = (d && d.hours) || {};
    if (h.mode === 'none') return ['Don\'t show hours (in Google: "Open with no main hours")'];
    if (h.mode !== 'set' || !h.regular) return [];
    return R.DAYS.map(function (day) { return R.DAY_NAMES[day] + ': ' + R.fmtSlot(h.regular[day]); });
  }
  function addressLines(a) {
    if (!a) return [];
    return [a.line1, a.line2, [a.city, a.state].filter(Boolean).join(', ') + (a.zip ? ' ' + a.zip : '')].filter(function (x) { return x && x.trim(); });
  }
  function field(label, value, o) {
    o = o || {};
    var lines = Array.isArray(value) ? value.filter(Boolean) : value ? [String(value)] : [];
    return { label: label, lines: lines, copy: o.copy === false ? '' : lines.join('\n'), note: o.note || '', missing: !lines.length && !o.optional, optional: !!o.optional };
  }

  // The pack: five steps, each with what to do, and the fields to copy where there are any.
  // opts.managerEmail is Sunstead's Google address (the server supplies it).
  function pack(details, opts) {
    opts = opts || {};
    var d = validate(details || {}, {}).clean, sa = d.location_type === 'service_area', exists = d.has_existing;
    var fields = [
      field('Business name', d.name, { note: 'Exactly as on your sign or paperwork. No towns or services added.' }),
      field('Primary category', categoryOf(d), { note: 'Type it into Google\'s box and pick the closest match from its list.' })
    ];
    if (d.location_type === 'storefront') fields.push(field('Address', addressLines(d.address), { note: 'This is shown on Google, so customers can find you.' }));
    else if (sa) fields.push(field('Location', 'No location customers can visit', { copy: false, note: 'When Google asks "Do you want to add a location customers can visit?", answer No. Your home address stays off your profile.' }));
    else fields.push(field('Storefront or service area', ''));
    if (sa || d.service_areas.length) fields.push(field('Service areas', d.service_areas, { optional: !sa, note: 'Only places you really travel to. Google allows up to ' + MAX.areas + '.' }));
    fields.push(field('Phone', d.phone));
    fields.push(field('Website', d.website, { optional: true }));
    fields.push(field('Hours', hoursLines(d)));
    fields.push(field('Services', d.services, { note: 'Add them one at a time under "Services".' }));
    fields.push(field('Description', d.description, { note: 'Up to ' + MAX.description + ' characters. No links.' }));

    var findText = exists === 'no'
      ? ['Open Google\'s page and type your business name. If Google shows a match after all, pick it and claim it: two profiles for one business get both suspended.']
      : ['Open Google\'s page and type your business name. If Google already lists it, pick it and claim it. Don\'t make a second profile: two profiles for one business get both suspended.',
        'If nothing matches, add it as a new business.'];
    var steps = [
      { key: 'signin', title: 'Sign in to the Google account that will own the profile',
        text: ['Use an account you will keep, and one that is yours. The profile belongs to whoever creates it.'],
        fields: [field('Google account', d.owner_google_email, { copy: false })] },
      { key: 'find', title: exists === 'no' ? 'Add your business to Google' : 'Find your business on Google, or add it',
        text: findText, fields: exists === 'yes' && d.existing_url ? [field('Your listing', d.existing_url)] : [],
        links: [{ href: LINKS.create, label: 'Open Google Business Profile' }, { href: LINKS.claim, label: 'Google\'s guide to adding or claiming' }] },
      { key: 'details', title: 'Copy your details in', text: ['Google asks for these one screen at a time. Each one has a copy button.'], fields: fields },
      { key: 'verify', title: 'Verify with Google', text: [VERIFY_RULE, 'It can take a few days for Google to review it.'],
        fields: [], links: [{ href: LINKS.verify, label: 'Google\'s guide to verifying' }], action: 'verifying' },
      { key: 'manager', title: 'Add Sunstead as a Manager',
        text: ['On your Business Profile: the three-dot menu, then Business Profile settings, then People and access. Select Add, enter the address below, choose Manager under Access, and select Invite.', MANAGER_RULE],
        fields: [field('Email to invite', opts.managerEmail || ''), field('Access', 'Manager', { copy: false })],
        links: [{ href: LINKS.access, label: 'Google\'s guide to owners and managers' }], action: 'manager_added' }
    ];
    var unknown = [];
    steps.forEach(function (s) { s.fields.forEach(function (f) { if (f.missing && f.label !== 'Email to invite') unknown.push(f.label); }); });
    return { name: d.name, steps: steps, unknown: unknown, expect: EXPECT, reviews: REVIEWS_RULE };
  }

  // The pack as HTML. esc is the caller's escaper. opts.state: { verifying: bool, manager_added: bool }
  // marks the two steps the client can tick; opts.buttons === false leaves the tick buttons out
  // (a printed pack, or a read-only view).
  function packHtml(p, esc, opts) {
    opts = opts || {};
    var st = opts.state || {};
    var fieldHtml = function (f) {
      var body = f.lines.length ? f.lines.map(function (l) { return '<span class="gp-line">' + esc(l) + '</span>'; }).join('') : '<span class="gp-line gp-missing">' + (f.optional ? 'None' : 'Needs your answer') + '</span>';
      return '<div class="gp-field' + (f.missing ? ' is-missing' : '') + '"><div class="gp-field-main"><span class="gp-label">' + esc(f.label) + '</span><span class="gp-value">' + body + '</span>' +
        (f.note ? '<span class="gp-note">' + esc(f.note) + '</span>' : '') + '</div>' +
        (f.copy ? '<button type="button" class="btn btn-ghost btn-sm gp-copy" data-copy="' + esc(f.copy) + '" aria-label="Copy ' + esc(f.label.toLowerCase()) + '"><span data-copy-label>Copy</span></button>' : '') + '</div>';
    };
    var acts = {
      verifying: { done: 'Verification started', ask: 'I\'ve started verification' },
      manager_added: { done: 'You told us Sunstead was added', ask: 'I\'ve added Sunstead as Manager' }
    };
    return '<ol class="gp-steps">' + p.steps.map(function (s, i) {
      var a = s.action && acts[s.action], ticked = a && st[s.action];
      return '<li class="gp-step' + (ticked ? ' is-done' : '') + '"><span class="gp-num" aria-hidden="true">' + (i + 1) + '</span><div class="gp-body"><h3>' + esc(s.title) + '</h3>' +
        s.text.map(function (t) { return '<p>' + esc(t) + '</p>'; }).join('') +
        (s.fields.length ? '<div class="gp-fields">' + s.fields.map(fieldHtml).join('') + '</div>' : '') +
        (s.links ? '<p class="gp-links">' + s.links.map(function (l) { return '<a class="link" href="' + esc(l.href) + '" target="_blank" rel="noopener">' + esc(l.label) + '<span class="sr-only"> (opens in a new tab)</span></a>'; }).join('') + '</p>' : '') +
        (a && opts.buttons !== false ? (ticked ? '<p class="gp-ticked">' + esc(a.done) + '</p>' : '<div class="actions"><button type="button" class="btn btn-sm" data-gbp-act="' + s.action + '">' + esc(a.ask) + '</button></div>') : '') +
        (a && opts.buttons === false && opts.after && opts.after[s.action] ? '<p class="gp-after">' + esc(opts.after[s.action]) + '</p>' : '') +
        '</div></li>';
    }).join('') + '</ol>';
  }

  return {
    CATEGORIES: CATEGORIES, MAX: MAX, EXISTING: EXISTING, LINKS: LINKS, LABELS: LABELS,
    EXPECT: EXPECT, MANAGER_RULE: MANAGER_RULE, REVIEWS_RULE: REVIEWS_RULE, VERIFY_RULE: VERIFY_RULE,
    STATUS_WORDS: STATUS_WORDS, STEPS: STEPS, status: status, clientStep: clientStep, card: card,
    prefill: prefill, validate: validate, missing: missing, draftDescription: draftDescription,
    categoryOf: categoryOf, hoursLines: hoursLines, addressLines: addressLines, fmtPhone: fmtPhone,
    pack: pack, packHtml: packHtml
  };
});
