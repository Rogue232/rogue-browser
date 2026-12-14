// The Google Business Profile packs for the two clients whose sites are live.
//
// Every value under `details` was read from the client's own website on Dec 14, 2026 (the pages are
// listed in netlify/lib/client-sites.js). Nothing was looked up anywhere else and nothing is a guess:
// what the website doesn't say is left empty and asked for under `ask`. Two values are suggestions
// rather than facts (the category, and storefront or service area); `suggested` says why, and the
// client decides.
//
// Used two ways: Owner view → client → Google profile → "Start from the pack" copies `details` into
// the client's card as a draft for them to confirm, and scripts/gbp-pack.cjs writes the standalone
// packs in client-site-kit/gbp/.
const packs = {
  lincoln: {
    business: 'Lincoln Welding & Fabrication',
    source: 'lincolnfabfl.com',
    readOn: 'December 14, 2026',
    details: {
      name: 'Lincoln Welding & Fabrication',
      category: 'Roofing contractor',
      services: ['Metal roofs and reroofs', 'New metal buildings', 'Re-skins and wall panels', 'Insulation', 'Gutters and trim', 'On-site welding'],
      phone: '(813) 927-1210',
      website: 'https://lincolnfabfl.com',
      location_type: 'service_area',
      service_areas: ['Hillsborough County', 'Pasco County', 'Pinellas County', 'Hernando County', 'Manatee County'],
      hours: { mode: '' },
      description: 'Lincoln Welding & Fabrication is a family-owned commercial metal roofing and metal building contractor, in business since 1994. Our crew installs metal roofs and reroofs, new metal buildings, re-skins and wall panels, insulation, gutters and trim, with on-site welding when a job needs it. We work with general contractors and directly with business and property owners across Hillsborough, Pasco, Pinellas, Hernando and Manatee counties.',
      owner_google_email: '',
      has_existing: 'unsure',
    },
    suggested: {
      'Primary category': 'Suggested because your website leads with commercial metal roofing. "Metal construction company" is the other close fit. Your call.',
      Location: 'Suggested because your website gives five counties and no street address. If customers visit a shop or yard, tell us and the address goes on instead.',
    },
    ask: [
      'Hours: your website doesn\'t list any. Which hours should Google show, or none?',
      'Do customers ever visit a shop or yard? If yes, we need that street address. If no, your profile shows the five counties and no address.',
      'Which Google account will own the profile? Use one the business will keep.',
      'In business since 1994, Google may already list you. Has anyone at Lincoln claimed a profile before? If so, which account?',
      'Photos: add your logo and at least three photos of your own finished jobs once the profile is verified. No stock photos.',
    ],
  },
  carone: {
    business: 'Carone Care Maintenance',
    source: 'caronecarellc.com',
    readOn: 'December 14, 2026',
    details: {
      name: 'Carone Care Maintenance LLC',
      category: 'Pressure washing service',
      services: ['Pressure washing', 'Painting', 'Concrete', 'Plumbing repairs', 'Drywall and handyman work', 'Junk removal'],
      phone: '',
      website: 'https://caronecarellc.com',
      location_type: 'service_area',
      service_areas: [],
      hours: { mode: '' },
      description: 'Carone Care Maintenance LLC does property maintenance for homes and businesses: pressure washing, painting, concrete work, plumbing repairs, drywall and handyman work, and junk removal, all from one crew. Pressure washing is where we started: driveways, brick pavers, house siding, pool decks, courts and commercial properties, with a soft wash for siding and delicate surfaces. Every quote is free, with no obligation.',
      owner_google_email: '',
      has_existing: 'unsure',
    },
    suggested: {
      'Business name': 'Google wants the name as customers know it. If your invoices and vehicle say "Carone Care Maintenance" without LLC, drop the LLC here.',
      'Primary category': 'Suggested because your website says pressure washing is where you started. Pick the trade that brings in most of your work.',
      Location: 'Suggested because the work happens at your customers\' properties. If customers do come to a shop of yours, tell us.',
    },
    ask: [
      'Phone: your website has no phone number. Which number should customers call from Google?',
      'Service areas: your website doesn\'t name any. Which cities or counties do you really travel to? List only those.',
      'Hours: which hours should Google show, or none?',
      'Which Google account will own the profile? Use one the business will keep.',
      'Has a Google profile for Carone Care ever been made or claimed? If so, which account?',
      'Photos: the photos on your website are illustrative examples. Don\'t upload those to Google. Use photos of your own jobs.',
    ],
  },
};

module.exports = { packs };
