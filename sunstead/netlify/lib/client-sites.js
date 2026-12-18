// The websites Sunstead runs, and the facts about each one that a machine can check: where it lives,
// which Google tag is its own (one GA4 property per client, never shared), which pages carry it, and
// which forms it has (the form names are the keys of netlify/lib/form-owners.js).
//
// Used by scripts/ga4-verify.cjs (does each page fire its own tag?) and by the per-client site checks.
// A tag ID is public: it is printed in the page's own source. A GA4 *property* ID (the number the daily
// pull needs) is per client in the database (Owner view → client → Google), never here.
const sites = {
  sunstead: {
    business: 'Sunstead Studio', house: true,
    origin: 'https://sunsteadstudio.com', ga4: 'G-FQL6ZLLMZ0',
    forms: ['sunstead-inquiry'],
    pages: ['/', '/plans/', '/how-it-works/', '/faq/', '/about/', '/contact/', '/ig/',
      '/barbershop-websites-tampa/', '/tattoo-shop-websites-tampa/', '/pressure-washing-websites-tampa/',
      '/small-business-websites-st-petersburg/', '/website-management-tampa/',
      '/terms/', '/privacy/', '/cancel/', '/welcome/', '/welcome/front-desk/', '/welcome/build/one-pager/',
      '/welcome/build/one-pager/front-desk/', '/welcome/build/website/', '/welcome/build/website/front-desk/',
      '/welcome/files/', '/welcome/files/one-pager/', '/welcome/files/website/'],
    // Pages whose address carries a private token get no tag at all (the tag reports the query string).
    untagged: ['/preview/'],
  },
  carone: {
    business: 'Carone Care Maintenance',
    origin: 'https://caronecarellc.com', ga4: 'G-FG87ZVBRTR',
    forms: ['carone-quote'],
    pages: ['/', '/privacy/'],
  },
  lincoln: {
    business: 'Lincoln Welding & Fabrication',
    origin: 'https://lincolnfabfl.com', ga4: 'G-F8J51JHYLX',
    forms: ['lincoln-quote', 'lincoln-crew', 'lincoln-subcontractor'],
    pages: ['/', '/about/', '/services/', '/work/', '/contact/', '/contact/crew/', '/contact/subcontractors/', '/contact/thanks/', '/privacy/'],
  },
};

// Client-kit clients that are live are added from the generated list (their tag is typed once, in
// their own client.json). Previews and samples never appear here: a preview carries no tag.
for (const [key, row] of Object.entries(require('./kit-clients').siteRows())) if (!sites[key]) sites[key] = row;

const TAG = /^G-[A-Z0-9]{6,14}$/;
// Every G- tag ID written in a page's HTML (the script address and the config call), without repeats.
function tagsIn(html) {
  return [...new Set((String(html || '').match(/\bG-[A-Z0-9]{6,14}\b/g) || []))];
}
function siteByHost(host) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  for (const [key, s] of Object.entries(sites)) if (new URL(s.origin).host === h) return { key, ...s };
  return null;
}

module.exports = { sites, tagsIn, siteByHost, TAG };
