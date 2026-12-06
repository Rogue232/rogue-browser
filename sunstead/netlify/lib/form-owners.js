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
const forms = {
  'carone-quote': {
    business: 'Carone Care Maintenance',
    ownerEmail: 'ccarone103@gmail.com',
    domains: ['caronecarellc.com', 'www.caronecarellc.com'],
  },
};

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

module.exports = { forms, findOwner };
