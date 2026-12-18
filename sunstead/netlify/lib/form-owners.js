// Which business owns which client-site form — the routing table for the
// form-forward function (netlify/functions/form-forward.js).
//
// Adding a client is ONE row here: key = the exact Netlify form name on the
// client's site, value = the business name (used in email subjects/bodies)
// and the owner's inbox. `domains` is a fallback: if a payload arrives with
// an unrecognized form name but a known site domain, it still routes.
//
// A form with no row is NOT dropped — form-forward sends it to hello@ only,
// flagged as unconfigured, so a human adds the row. See
// ~/workspace/freelance/ops/form-forward-design.md.
//
// Autopilot (netlify/lib/autopilot.js) runs only for a row with `autopilot: true`, and only while
// AUTOPILOT_ENABLED=on is set in Netlify. A row without it gets the lead alert exactly as before.
// Autopilot rows also carry what the lead emails need: ownerFirstName (the sign-off), reviewUrl (the
// Google review link for the Job done email) and timezone (follow-ups go out in business hours).
// Rows may also carry:
//   house: true     Sunstead's own form. One email to the studio inbox (reply-to the person who wrote),
//                   no second copy, and nothing stored on a client's record.
//   ownerEmail: null  no alert address on file yet. The address saved in Owner view → client → Lead form
//                   routes is used when there is one; until then the studio inbox gets it, marked as
//                   not forwarded.
//   kit: true       a client-kit client, added from clients.generated.json (see kit-clients.js). Its alert
//                   subject is "New quote request: <service> - <name>". `preview: true` on such a row
//                   means the site isn't live: the studio inbox only, stored as a test, never counted,
//                   and no saved route can send it to an owner.
//   lead: false     a form that isn't a quote form (a job application, say). The owner still gets it at
//                   once; it is stored as `other` and never counted as a lead. `label` names the form
//                   in the alert.
const { OWNER: STUDIO } = require('./email');
const LINCOLN = 'Lincoln Welding & Fabrication';
const forms = {
  'carone-quote': {
    business: 'Carone Care Maintenance',
    ownerEmail: 'ccarone103@gmail.com',
    domains: ['caronecarellc.com', 'www.caronecarellc.com'],
  },
  'sunstead-inquiry': {
    business: 'Sunstead Studio',
    ownerEmail: STUDIO,
    domains: ['sunsteadstudio.com', 'www.sunsteadstudio.com'],
    house: true,
  },
  'lincoln-quote': { business: LINCOLN, ownerEmail: null, domains: ['lincolnfabfl.com', 'www.lincolnfabfl.com'] },
  'lincoln-crew': { business: LINCOLN, ownerEmail: null, domains: [], lead: false, label: 'Join the crew' },
  'lincoln-subcontractor': { business: LINCOLN, ownerEmail: null, domains: [], lead: false, label: 'Subcontractor sign-up' },
  // Sunstead's own test business for Autopilot. No website has this form, so the only way in is a
  // signed post to form-forward (FORM_FORWARD_SECRET). Every email it sends lands at hello@ or at the
  // test lead's own address. Not a client: is_test keeps it out of client reports.
  'sunstead-autopilot-test': {
    business: 'Sunstead Test Plumbing',
    ownerEmail: 'hello@sunsteadstudio.com',
    domains: [],
    autopilot: true,
    test: true,
    ownerFirstName: 'Nick',
    reviewUrl: 'https://example.com/sunstead-test-review',
    timezone: 'America/New_York',
  },
};

// Client-kit clients (clients/<slug>/client.json) are added from the generated list, never typed here.
// A row typed above always wins, so a kit client can never take over an existing form.
for (const [name, row] of Object.entries(require('./kit-clients').formRows())) if (!forms[name]) forms[name] = row;

function hostOf(urlOrHost) {
  if (!urlOrHost) return null;
  return String(urlOrHost).replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase() || null;
}

// Returns { formName, business, ownerEmail } or null when nothing matches.
function findOwner(formName, siteUrl) {
  if (formName && forms[formName]) return { formName, ...forms[formName] };
  const host = hostOf(siteUrl);
  if (host) {
    for (const [name, cfg] of Object.entries(forms)) {
      if ((cfg.domains || []).includes(host)) return { formName: name, ...cfg };
    }
  }
  return null;
}

// The row for a form name, or null. Used by the Autopilot follow-ups, which only know the lead's key.
function businessByKey(key) {
  return key && forms[key] ? { formName: key, ...forms[key] } : null;
}

module.exports = { forms, findOwner, businessByKey };
