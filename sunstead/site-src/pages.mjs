// The main pages: Home, Plans, How it works, FAQ, About, Contact (+ thanks) and the 404.
// Voice: plain and factual. "We" is Sunstead; Nick is named where a person does the work. Prices are
// stated plainly and come from the catalog. No texting, no promised lead numbers, no invented results.
import {
  P, TAG, html, esc, img, btn, glyph, page, closeBand, planCards, buildCards, faqList, faqSchema, breadcrumb,
  CTA_CHECK, CTA_BUILD, PLAN_CARDS, siteConfig, EMAIL, INSTAGRAM, CHEVRON, callButton, AMBITIOUS, WEBSITE_PAGES, OWN_WEBSITE, catalog,
  FREE_PREVIEW, FIRST_CHARGE, FIRST_CHARGE_PLANS, FILES_RULE, ANNUAL, LEADS_FORWARD, BUILD_ONLY,
} from './lib.mjs';

const { PLANS, BUILDS, EXTRAS } = catalog;

// ------------------------------------------------------------------- facts used more than once
const FREE_MONTH = FIRST_CHARGE;
const FD_BILLING = `Front Desk has no free month: ${P.frontDesk} a month starts the day your phone line goes live.`;
const AMBITIOUS_LINE = `An ${AMBITIOUS.name} (10 or more pages, custom animation, more than one location or integrations) is quoted free.`;
const LEADS_RULE = 'Form submissions count as leads. On Front Desk, answered calls tagged “New lead” count as phone leads. The two are always counted and reported separately, and spam is never counted.';

// ====================================================================== HOME
export function home() {
  // Industry cards (Dec 14, 2026): each card is the first screen of a Sunstead concept template, captured
  // with Playwright at 2x (desktop 1440x900, phone 390x844) and saved as WebP in /img/industries/. The
  // templates and their approved hero images are shown as they are: nothing regenerated or recoloured.
  // Slab Season spans two columns (the full width on phones) and shows its desktop and phone screens side
  // by side on its own black. Order (owner, Dec 14): Fairway leads, then Ridgeline, with NorthPeak directly
  // under Ridgeline at every column count. The rest alternate light and dark; with six light heroes and four
  // dark, one same-tone pair is unavoidable, so each column count puts it in the bottom row (3 columns has
  // none). The list is the phone order; `at` gives the place at 3, 4 and 6 columns (CSS order, see site.css).
  // No real clients here: Lincoln and Carone keep their own "Two sites we built" section.
  const industries = [
    { slug: 'card-shops', name: 'Card shops', wide: true, at: [0, 0, 0], alt: 'Slab Season home page on desktop and phone, a Sunstead concept site for a card shop' },
    { slug: 'lawn-care', name: 'Lawn care', at: [1, 1, 1], alt: 'Fairway Lawn Co. home page, a Sunstead concept site for a lawn care company' },
    { slug: 'roofing', name: 'Roofing', at: [2, 2, 2], alt: 'Ridgeline Roofing Co. home page, a Sunstead concept site for a roofer' },
    { slug: 'plumbing', name: 'Plumbing', at: [3, 3, 3], alt: 'Copper Line Plumbing home page, a Sunstead concept site for a plumber' },
    { slug: 'hvac', name: 'HVAC', at: [5, 6, 8], alt: 'NorthPeak Heating & Air home page, a Sunstead concept site for an HVAC company' },
    { slug: 'auto-repair', name: 'Auto repair', at: [4, 4, 4], alt: 'Torque & Co. Auto home page, a Sunstead concept site for an auto repair shop' },
    { slug: 'tattoo', name: 'Tattoo shops', href: '/tattoo-shop-websites-tampa/', at: [6, 5, 6], alt: 'Blackline Tattoo Co. home page, a Sunstead concept site for a tattoo shop' },
    { slug: 'med-spas', name: 'Med spas', at: [7, 7, 5], alt: 'Lumière Med Spa home page, a Sunstead concept site for a med spa' },
    { slug: 'martial-arts', name: 'Martial arts gyms', at: [9, 8, 9], alt: 'Ironhouse Fight Club home page, a Sunstead concept site for a martial arts gym' },
    { slug: 'pet-grooming', name: 'Pet grooming and daycare', at: [8, 9, 7], alt: 'The Pampered Pup home page, a Sunstead concept site for a dog groomer and daycare' },
    { slug: 'jewelers', name: 'Jewelers', at: [10, 10, 10], alt: 'Hartwell Jewelers home page, a Sunstead concept site for a jeweler' },
  ];
  // Phones (below 700px) get the phone screen; everything wider gets the desktop screen.
  const shot = (t) => {
    const d = (f) => `/img/industries/${f}.webp`;
    const pic = t.wide
      ? `<source media="(max-width: 699px)" srcset="${d('card-shops-wide-phone-600')} 600w, ${d('card-shops-wide-phone')} 1200w" sizes="calc(100vw - 2.5rem)" width="1200" height="600">`
        + `<img src="${d('card-shops-wide-1000')}" srcset="${d('card-shops-wide-1000')} 1000w, ${d('card-shops-wide')} 2000w" sizes="(min-width: 2200px) 33vw, (min-width: 1100px) 50vw, 66vw" width="2000" height="606"`
      : `<source media="(max-width: 699px)" srcset="${d(t.slug + '-phone-360')} 360w, ${d(t.slug + '-phone')} 540w" sizes="calc(50vw - 1.625rem)" width="540" height="1169">`
        + `<img src="${d(t.slug + '-desktop-720')}" srcset="${d(t.slug + '-desktop-720')} 720w, ${d(t.slug + '-desktop')} 1440w" sizes="(min-width: 2200px) 17vw, (min-width: 1100px) 25vw, 33vw" width="1440" height="900"`;
    return `<div class="ind-frame"><picture>${pic} alt="${esc(t.alt)}" loading="lazy" decoding="async"></picture></div>`
      + `<div class="ind-label"><h3>${t.name}</h3><span class="ind-tag" aria-hidden="true">Concept</span></div>`;
  };
  const industryCard = (t) => {
    const li = `<li class="ind-card${t.wide ? ' ind-card--wide' : ''}" style="--o3:${t.at[0]};--o4:${t.at[1]};--o6:${t.at[2]}">`;
    return t.href ? `${li}<a class="ind-link" href="${t.href}">${shot(t)}</a></li>` : `${li}${shot(t)}</li>`;
  };
  const body = html`
<section class="hero" aria-labelledby="hero-h">
  <div class="hero__art">${img('tampa-bay-sunset-illustration', '', { eager: true, sizes: '(min-width: 1440px) 100vw, (min-width: 1200px) 1440px, 100vw' })}</div>
  <div class="wrap hero__row">
    <div class="hero__card">
      <h1 id="hero-h"><span>Customers are searching for you right now.</span> <span>Can they find you?</span></h1>
      <p class="lead">We build your business website, keep it working, and forward quote requests to your email as they come in. From ${P.onePager}, then ${P.core} a month. First month free.</p>
      <div class="btn-row">${btn('/contact/?need=preview', 'See what yours could look like')}${callButton()}</div>
      <p class="small muted hero__note">Your preview is free, and nothing is charged until you approve it. Your domain is yours. Nick replies within one business day.</p>
    </div>
  </div>
</section>

<section class="section" id="builds" aria-labelledby="builds-h">
  <div class="wrap">
    <div class="head">
      <h2 id="builds-h">Three builds: two priced up front, one quoted free</h2>
      <p>Each goes live on your own domain with a quote form that forwards requests to your email as they come in. Your preview is free, and nothing is charged until you approve it.</p>
    </div>
    ${buildCards()}
  </div>
</section>

<section class="section section--alt" aria-labelledby="plans-h">
  <div class="wrap">
    <div class="head">
      <h2 id="plans-h">Three plans. Each one includes everything in the plan before it.</h2>
      <p>Every build goes live on one of these. Plans are software we set up once for your business, so the checks, alerts and follow-ups run on their own.</p>
    </div>
    ${planCards()}
    <div class="btn-row">${btn('/plans/', 'Compare the plans', 'secondary')}</div>
  </div>
</section>

<section class="section behind" aria-labelledby="nick-h">
  <div class="wrap behind__grid">
    <div class="behind__note">
      <h2 id="nick-h" class="visually-hidden">Who’s behind Sunstead</h2>
      <p class="behind__say">I put up metal roofs for a living. At night I build websites for trades like mine. You’ll deal with me, not a sales team.</p>
      <p>Nick</p>
      <p><a class="text-link" href="/about/#story">More about Nick</a></p>
    </div>
    <figure class="behind__photo behind__photo--day">
      <div class="photo">${nickImg(NICK_DAY, '(min-width: 1200px) 21vw, (min-width: 700px) 36vw, 100vw')}</div>
      <figcaption>7 AM, Tampa</figcaption>
    </figure>
    <figure class="behind__photo behind__photo--night">
      <div class="photo">${nickImg(NICK_NIGHT, '(min-width: 1200px) 37vw, (min-width: 700px) 62vw, 100vw')}</div>
      <figcaption>11 PM, same day</figcaption>
    </figure>
  </div>
</section>

<section class="section section--alt" aria-labelledby="trades-h">
  <div class="wrap wrap--full">
    <div class="head">
      <h2 id="trades-h">Built for businesses customers find online first</h2>
      <p>Card shops, lawn care, roofing, HVAC, tattoo shops, med spas — and any local business customers search for before they call or walk in. Each site puts your services and towns in writing, with a call, booking, or quote request one tap away.</p>
    </div>
    <ul class="ind-grid">${industries.map(industryCard)}</ul>
  </div>
</section>

<section class="section" aria-labelledby="work-h">
  <div class="wrap">
    <div class="head">
      <h2 id="work-h">Two sites we built</h2>
      <p>Both are live and looked after by Sunstead.</p>
    </div>
    <div class="work">${workItems()}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="how-h">
  <div class="wrap">
    <div class="head">
      <h2 id="how-h">From your first message to a live site</h2>
    </div>
    <ol class="steps steps--row">
      <li><div><h3>Free site check</h3><p>Send your website address. Nick tells you what’s working and what needs fixing. No site yet? Ask for a free preview.</p></div></li>
      <li><div><h3>See your free preview</h3><p>We build it first: $0, no card required. Request changes or walk away and you owe nothing.</p></div></li>
      <li><div><h3>Approve it, then pay</h3><p>On approval you pay the build fee, ${P.onePager} or ${P.website}, and start your plan. Ambitious builds are quoted free. Front Desk adds its ${P.phoneSetup} phone setup.</p></div></li>
      <li><div><h3>Go live</h3><p>Your finished site is ready for your review within 5 business days for a one-pager or 10 for a website. Then it goes live. On Core and Autopilot the first month is free.</p></div></li>
    </ol>
    <div class="btn-row">${btn('/how-it-works/', 'See every step', 'secondary')}</div>
  </div>
</section>

${closeBand()}`;
  return page({
    path: '/',
    title: 'Websites for service businesses | Sunstead Studio',
    ogTitle: 'Sunstead Studio — Websites for service businesses',
    ogDescription: `We build your site, keep it working, and answer the calls you’d miss. Free preview before you pay — websites from ${P.onePager} with a plan.`,
    description: `Websites for businesses customers find online first: a one-pager for ${P.onePager} or a website for ${P.website} one-time, then a plan from ${P.core} a month.`,
    body,
    preload: '<link rel="preload" as="image" href="/img/tampa-bay-sunset-illustration.webp" imagesrcset="/img/tampa-bay-sunset-illustration-640.webp 640w, /img/tampa-bay-sunset-illustration.webp 1600w" imagesizes="(min-width: 1440px) 100vw, (min-width: 1200px) 1440px, 100vw" fetchpriority="high">\n',
  });
}

// The owner's own two phone photos (Dec 14, 2026), used on Home ("who's behind this") and About. Real photos
// only: never swap for stock or an AI person. The desk shot carries a shadow-only lift so Nick reads on a phone;
// the screens stay the light source.
const NICK_DAY = { name: 'nick-about-hardhat-dec14', alt: 'Nick in a white hard hat and orange safety vest under the steel framing of a metal roof', widths: [480, 800] };
const NICK_NIGHT = { name: 'nick-about-pc-darkroom-dec14', alt: 'Nick at a desk in a dark room, the Sunstead home page and the Slab Season concept site on the monitors', widths: [640, 1200] };
const nickImg = (p, sizes) => img(p.name, p.alt, { widths: p.widths, sizes });

function workItems() {
  return html`
  <article class="work-item" aria-labelledby="w-lincoln">
    <div class="stack-4">
      <h3 id="w-lincoln">Lincoln Welding &amp; Fabrication</h3>
      <p>A Tampa Bay crew that builds and erects metal buildings and does reroofs, metal roofs, gutters and trim. The rebuild puts their project photos up front with a quote request a tap away.</p>
      <ul class="tags"><li>Full redesign, Nov 2026</li><li>Services pages</li><li>Project gallery</li><li>Quote form</li><li>Job and subcontractor forms</li></ul>
      <p><a class="text-link" href="https://lincolnfabfl.com" target="_blank" rel="noopener">See the Lincoln Welding site<span class="visually-hidden"> (opens in a new tab)</span></a></p>
    </div>
    <a class="shot" href="https://lincolnfabfl.com" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${img('lincoln-welding-fabrication-website', 'The Lincoln Welding & Fabrication website home page', { sizes: '(min-width: 960px) 55vw, 100vw' })}</a>
  </article>
  <article class="work-item work-item--flip" aria-labelledby="w-carone">
    <div class="stack-4">
      <h3 id="w-carone">Carone Care Maintenance</h3>
      <p>One maintenance company in Fort Myers for pressure washing, painting, concrete, drywall, plumbing, handyman work and junk removal, with a before-and-after gallery and a form that takes quote requests.</p>
      <ul class="tags"><li>Five services</li><li>Results gallery</li><li>Quote form</li></ul>
      <p><a class="text-link" href="https://caronecarellc.com" target="_blank" rel="noopener">See the Carone Care site<span class="visually-hidden"> (opens in a new tab)</span></a></p>
    </div>
    <a class="shot" href="https://caronecarellc.com" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${img('carone-care-maintenance-website', 'The Carone Care Maintenance website home page', { sizes: '(min-width: 960px) 55vw, 100vw' })}</a>
  </article>`;
}

// ===================================================================== PLANS
export function plans() {
  // Only built when site-config has the demo line's number (set, and cleared to go public):
  // no button, no placeholder number otherwise.
  const phone = String(siteConfig.SALES_PHONE || '').trim();
  const tel = phone.replace(/\D/g, '');
  const tryIt = tel.length === 10 ? html`
        <div class="tryit plan-block__try">
          <h3>Hear the line live</h3>
          <p class="tryit__n">${esc(phone)}</p>
          <p>That’s Sunstead’s own line, answered by an AI agent: the same kind Front Desk sets up for you. Call it and ask what your customers would ask. Nick gets the summary by email, just as you would.</p>
          <a class="btn btn--primary" href="tel:+1${esc(tel)}">Call the demo line${CHEVRON}</a>
        </div>` : '';

  // One plan = one composed block. Desktop: two equal columns and two rows of equal height. Row 1 is the
  // plan's head (name, price, who it's for, pinned to the foot of the column) beside a card; row 2 is
  // either one full-width card whose body lines up with the card above (Core, Autopilot) or two cards
  // side by side (Front Desk: what's included beside the live line). The source order never changes.
  const section = (p, { who, setup, billing, extra = '', layout = 'wide' }, alt) => html`
<section class="section${alt ? ' section--alt' : ''}" id="${p.id}" aria-labelledby="${p.id}-h">
  <div class="wrap plan-block plan-block--${layout}">
    <div class="plan-block__head">
      ${glyph(p.n)}
      <h2 id="${p.id}-h">${p.name}</h2>
      <p class="plan-block__tag">${p.tag}</p>
      <p class="price"><span class="price__n">${p.price}</span><span class="price__unit">a month</span></p>
      <p class="price-note">${billing}</p>
      <div class="plan-block__who">
        <h3>Who it’s for</h3>
        <p>${who}</p>
      </div>
    </div>
    <div class="box plan-block__inc">
      <h3>What’s included</h3>
      <ul class="checks">${p.carry ? `<li class="is-carry">${p.carry}</li>` : ''}${p.full.map((i) => `<li>${i}</li>`)}</ul>
    </div>
    <div class="box plan-block__setup">
      <h3>How setup works</h3>
      <div class="box__body">${setup}</div>
    </div>
    ${extra}
  </div>
</section>`;

  const [core, auto, fd] = PLAN_CARDS;
  core.full = ['A daily automatic check that your site is up and its forms work', 'Technical SEO built in: titles and descriptions for each service and town, LocalBusiness schema, and your sitemap submitted to Google', 'Your Google Business Profile set up correctly', 'Quote requests from your site forwarded to your email as they come in', 'Your lead count every month, real requests only', 'Up to 2 small updates a month', 'Hosting included'];
  auto.full = ['An instant reply email to every new lead, sent in your name within a minute', 'Two automatic quote follow-ups, on day 2 and day 7, that stop when you mark the job won or lost', 'An automatic review request when you mark a job done', 'Won and lost counts in your monthly report'];
  fd.full = ['An AI phone line that answers your missed calls: after hours, when you’re busy, and when nobody picks up', 'An email summary of every call it answers', 'You keep your existing number: calls you don’t answer forward to the line'];

  const compareRows = [
    ['Daily automatic site check', 1], ['Titles, descriptions and schema for each service and town', 1], ['Sitemap submitted to Google', 1],
    ['Google Business Profile set up correctly', 1], ['Quote requests forwarded to your email as they come in', 1], ['Monthly lead count', 1],
    ['Up to 2 small updates a month', 1], ['Hosting', 1],
    ['Reply email to every new lead within a minute', 2], ['Quote follow-ups on day\u00a02 and day\u00a07', 2], ['Review request when a job is done', 2],
    ['Won and lost counts in your report', 2],
    ['AI phone line for missed calls', 3], ['Email summary of every answered call', 3],
  ];
  const mark = (on) => (on ? '<span class="yes" role="img" aria-label="Included"></span>' : '<span class="no" aria-label="Not included">–</span>');

  const body = html`
<section class="page-hero" aria-labelledby="h1">
  <div class="wrap page-hero__grid page-hero__grid--media">
    <div class="page-hero__text">
      <h1 id="h1" class="h1--long">Three plans. Each one includes everything in the plan before it.</h1>
      <p class="lead">A one-pager is ${P.onePager} one-time, then your plan. A website is ${P.website} one-time, then your plan. Bigger or custom builds are quoted free. Don’t want a plan? Either build is available design-and-files-only at the price on its card. Plans aren’t sold on their own.</p>
      <dl class="facts facts--links">
        <div><dt><a href="#core">Core</a></dt><dd>${P.core}/mo</dd></div>
        <div><dt><a href="#autopilot">Autopilot</a></dt><dd>${P.autopilot}/mo</dd></div>
        <div><dt><a href="#front-desk">Front Desk</a></dt><dd>${P.frontDesk}/mo</dd></div>
      </dl>
      <p class="small-link"><a class="text-link" href="#compare">Compare the three plans side by side</a></p>
      <div class="btn-row">${CTA_CHECK()}${CTA_BUILD('build-website')}</div>
    </div>
    <figure class="browser">
      <div class="browser__bar" aria-hidden="true"><span class="browser__dots"><i></i><i></i><i></i></span><span class="browser__url">lincolnfabfl.com</span></div>
      <a class="browser__link" href="https://lincolnfabfl.com" target="_blank" rel="noopener">${img('lincoln-welding-live-website', 'The live Lincoln Welding & Fabrication website at lincolnfabfl.com, built and run by Sunstead', { eager: true, sizes: '(min-width: 960px) 45vw, 100vw' })}<span class="visually-hidden"> (opens in a new tab)</span></a>
    </figure>
  </div>
</section>

${section(core, {
    who: 'Owners who want a site that works every day, shows up when people search for their service and town, and forwards quote requests to their inbox as they come in.',
    setup: '<p>We set it up while we build your site: the daily check, the titles and descriptions for each service and town, the LocalBusiness schema, your sitemap and your Google Business Profile.</p><p>The email alerts go to the address you choose. There is nothing for you to install.</p>',
    billing: FREE_MONTH,
  }, true)}
${section(auto, {
    who: 'Owners who are often on a job when requests come in, and want every lead answered and followed up without doing it by hand.',
    setup: '<p>We write the reply and the two follow-ups with you, in your words and signed with your name, and connect the review request to your Google review link.</p><p>When you mark a job won or lost, its follow-ups stop. When you mark a job done, the review request goes out. Every message is an email: Autopilot never sends texts.</p>',
    billing: FREE_MONTH,
  })}
${section(fd, {
    who: 'Owners who miss calls while they’re working, after hours or on another line, and want every one of those calls answered.',
    setup: html`<p>The ${P.phoneSetup} phone setup is charged once, together with your build fee, when you approve your preview. It covers:</p>
        <ul class="checks"><li>A phone number for your Front Desk line</li><li>The phone agent, built on your business details: services, towns, hours and how you want calls handled</li><li>Call forwarding set up with your carrier, so calls you don’t answer go to the line</li><li>Live test calls before it answers any real calls</li></ul>`,
    billing: `Plus ${P.phoneSetup} one-time phone setup. ${FD_BILLING}`,
    extra: tryIt,
    layout: tryIt ? 'pair' : 'wide',
  }, true)}

<section class="section" id="builds" aria-labelledby="builds-h">
  <div class="wrap">
    <div class="head"><h2 id="builds-h">The builds</h2><p>Your site is built once and then runs on your plan. Your preview is free, and nothing is charged until you approve it.</p></div>
    ${buildCards()}
    <div class="box build-only" id="build-only">
      <div>
        <h3>Without a plan</h3>
        <dl class="build-only__prices">
          <div><dt>One-pager</dt><dd>${P.onePagerNoPlan}</dd></div>
          <div><dt>Website, up to ${WEBSITE_PAGES} pages</dt><dd>${P.websiteNoPlan}</dd></div>
        </dl>
      </div>
      <p>${BUILD_ONLY}</p>
    </div>
  </div>
</section>

<section class="section section--alt" id="compare" aria-labelledby="compare-h">
  <div class="wrap">
    <div class="head"><h2 id="compare-h">Compare what each plan does</h2></div>
    <div class="compare-wrap">
      <table class="compare">
        <caption class="visually-hidden">What each plan includes</caption>
        <thead><tr><th scope="col"><span class="visually-hidden">Feature</span></th><th scope="col">Core<span>${P.core}/mo</span></th><th scope="col">Autopilot<span>${P.autopilot}/mo</span></th><th scope="col">Front Desk<span>${P.frontDesk}/mo</span></th></tr></thead>
        <tbody>${compareRows.map(([label, from]) => `<tr><th scope="row">${label}</th><td>${mark(from <= 1)}</td><td>${mark(from <= 2)}</td><td>${mark(from <= 3)}</td></tr>`)}
          <tr><th scope="row">First month free</th><td>${mark(1)}</td><td>${mark(1)}</td><td>${mark(0)}</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</section>

<section class="section" id="the-fine-print" aria-labelledby="terms-h">
  <div class="wrap">
    <div class="head"><h2 id="terms-h">Billing, changes and ownership</h2><p>The short version of our <a href="/terms.html">terms</a>.</p></div>
    <dl class="terms terms--grid box">
      <div><dt>Free preview</dt><dd>${FREE_PREVIEW}</dd></div>
      <div><dt>Free month</dt><dd>${FIRST_CHARGE_PLANS} ${FD_BILLING}</dd></div>
      <div><dt>Annual billing</dt><dd>${ANNUAL} That’s ${P.coreYear} a year for Core and ${P.autopilotYear} for Autopilot.</dd></div>
      <div><dt>Changing plans</dt><dd>The new rate starts on your next billing cycle. If you move off Front Desk, phone answering ends at the end of the period you’ve paid for.</dd></div>
      <div><dt>Refund</dt><dd>Cancel within 30 days of your site going live and your build fee is refunded.</dd></div>
      <div><dt>Your domain</dt><dd>100% yours, forever: we register the one you pick, in your name, and if you ever leave it transfers back to you free.</dd></div>
      <div><dt>Your website</dt><dd>Built and run as part of your plan: that’s how the price works. ${FILES_RULE}</dd></div>
      <div><dt>How leads are counted</dt><dd>${LEADS_RULE}</dd></div>
    </dl>
  </div>
</section>

${closeBand()}`;
  return page({
    path: '/plans/',
    title: `Website plans: Core ${P.core}, Autopilot ${P.autopilot}, Front Desk ${P.frontDesk} a month`,
    description: `Core ${P.core}/mo, Autopilot ${P.autopilot}/mo, Front Desk ${P.frontDesk}/mo. Each includes the plan before it. Builds are ${P.onePager} or ${P.website} one-time, then your plan.`,
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Plans', path: '/plans/' }]), {
      '@type': 'OfferCatalog', name: 'Sunstead Studio plans and builds',
      // Every price from the catalog (netlify/lib/catalog.js), never typed here. The Ambitious Build has no
      // fixed price, so it is listed without one.
      itemListElement: [PLANS.core, PLANS.autopilot, PLANS.front_desk]
        .map((pl) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: `${pl.name} plan` }, priceSpecification: { '@type': 'UnitPriceSpecification', price: pl.cents / 100, priceCurrency: 'USD', unitCode: 'MON' } }))
        .concat([[`${BUILDS.one_pager_launch.name} build`, BUILDS.one_pager_launch.cents], [`${BUILDS.website_launch.name} build (up to ${WEBSITE_PAGES} pages)`, BUILDS.website_launch.cents],
          ['Extra page', EXTRAS.extra_page.cents], ['Front Desk phone setup', EXTRAS.phone_setup.cents]]
          .map(([name, cents]) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name }, price: cents / 100, priceCurrency: 'USD' })))
        .concat([{ '@type': 'Offer', itemOffered: { '@type': 'Service', name: AMBITIOUS.name, description: `Custom scope: ${AMBITIOUS.scope.join(', ').toLowerCase()}. Quoted free.` } }]),
    }],
  });
}

// ============================================================== HOW IT WORKS
export function how() {
  const steps = [
    {
      t: 'Get your free site check',
      p: 'Send your website address through the form. Nick looks at it and replies within one business day with what’s working and what needs fixing. No website yet? Ask for a free preview instead.',
      side: '<p><strong>Costs:</strong> nothing.</p><p class="muted">You get the findings either way, with no obligation to go further.</p>',
    },
    {
      t: 'See your free preview',
      p: 'Your preview is free. We build it first — $0, no card required. Look at it on your phone and tell us what to change. Request changes or walk away before approval and you owe nothing.',
      side: '<p><strong>Costs:</strong> nothing. No card.</p><p class="muted">We build it from your Instagram, your Google profile and what you tell us.</p>',
    },
    {
      t: 'Approve it, then pay',
      p: `Nothing is charged until you approve the preview. On approval, you pay the build fee and start your plan. A one-pager is ${P.onePager} one-time, then your plan. A website is ${P.website} one-time, then your plan. ${AMBITIOUS_LINE} If you choose Front Desk, its ${P.phoneSetup} phone setup is charged at the same time.`,
      side: '<p><strong>You send:</strong> your business details, services, towns, hours, photos if you have them, and your domain if you own one.</p>',
    },
    {
      t: 'Review your finished site and go live',
      p: 'Your finished site is ready for your review within 5 business days for a one-pager or 10 for a website, counted from when we have everything we need. Two revision rounds are included. If your preview was already the finished site, it goes live the day you approve and pay. At go-live we submit your sitemap, set up your Google Business Profile correctly and switch on your plan: the daily check, the alerts, and on Autopilot the replies and follow-ups. On Front Desk we forward your calls only after live test calls.',
      side: `<p><strong>Billing:</strong> ${FIRST_CHARGE_PLANS} ${FD_BILLING}</p>`,
    },
    {
      t: 'Every month after',
      p: `The site is checked every day. ${LEADS_FORWARD} Your monthly report shows your lead count. Send up to 2 small updates a month from your dashboard and Nick makes them.`,
      side: '<p><strong>You do:</strong> answer your leads. On Autopilot and Front Desk, mark jobs won, lost or done so the follow-ups and review requests know when to go.</p>',
    },
  ];
  const body = html`
<section class="page-hero" aria-labelledby="h1">
  <div class="wrap page-hero__grid page-hero__grid--media">
    <div class="page-hero__text">
      <h1 id="h1" class="h1--long">How a Sunstead website gets built and goes live</h1>
      <p class="lead">Five steps from your first message to a live site, then the same things every month. Here is what happens at each step, what we need from you and what it costs.</p>
      <div class="btn-row">${CTA_CHECK()}${CTA_BUILD('build-website')}</div>
    </div>
    <div class="photo photo--54">${img('welder-sparks-fabrication-website', 'A welder in a helmet working with sparks', { eager: true, sizes: '(min-width: 960px) 45vw, 100vw' })}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="steps-h">
  <div class="wrap">
    <div class="head"><h2 id="steps-h">The five steps</h2></div>
    <ol class="steps steps--big">${steps.map((s) => `<li><div><h3>${s.t}</h3><p>${s.p}</p></div><div class="step__side stack-2">${s.side}</div></li>`)}</ol>
  </div>
</section>

<section class="section" aria-labelledby="leads-h">
  <div class="wrap split">
    <div class="stack-4">
      <h2 id="leads-h">How your leads are counted</h2>
      <p class="lead">${LEADS_RULE}</p>
      <p>We report what came in. We don’t promise a number of leads.</p>
    </div>
    <div class="photo photo--43">${img('site-worker-phone-call-website', 'A worker in a safety vest taking a call on site, a hard hat under her arm')}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="dash-h">
  <div class="wrap split split--flip">
    <div class="stack-4">
      <h2 id="dash-h">Your dashboard</h2>
      <p class="lead">Every client gets a sign-in at sunsteadstudio.com/portal. Send a change, see where it stands, upload photos and message Nick, all in one place.</p>
      <div class="btn-row">${btn('/portal/', 'Sign in to your dashboard', 'secondary')}</div>
    </div>
    <div class="photo photo--43">${img('plumber-fitting-pipe-plumbing-website', 'A plumber’s hands tightening a pipe fitting under a sink')}</div>
  </div>
</section>

${closeBand()}`;
  return page({
    path: '/how-it-works/',
    title: 'How a Sunstead website gets built and goes live | Sunstead Studio',
    description: 'Free site check, a free preview, approve and pay, go live, then every month. What happens at each step, what we need from you and what it costs.',
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'How it works', path: '/how-it-works/' }]), {
      '@type': 'HowTo', name: 'How a Sunstead website gets built and goes live',
      step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.t, text: s.p })),
    }],
  });
}

// ======================================================================= FAQ
export const FAQ_GROUPS = [
  {
    title: 'Prices and billing', items: [
      { q: 'How much does a website cost?', a: [`With a plan, a one-pager is ${P.onePager} one-time and a website is ${P.website} one-time. Without a plan, a one-pager is ${P.onePagerNoPlan} and a website is ${P.websiteNoPlan}, design and files only. ${AMBITIOUS_LINE} The plans are Core at ${P.core} a month, Autopilot at ${P.autopilot} and Front Desk at ${P.frontDesk}. <a href="/plans/">See the plans</a>.`] },
      { q: 'Do I pay anything before I see my site?', a: [FREE_PREVIEW] },
      { q: 'Can I buy a website without a monthly plan?', a: [`Yes. A one-pager is ${P.onePagerNoPlan} and a website (up to ${WEBSITE_PAGES} pages) is ${P.websiteNoPlan}. ${BUILD_ONLY}`] },
      { q: 'Why is it cheaper with a plan?', a: [`With a plan, a one-pager is ${P.onePager} and a website is ${P.website}, because the plan is how the site keeps working: hosting, updates, lead alerts and someone responsible for it every month. The build price assumes that ongoing relationship.`] },
      { q: 'When does my plan start charging?', a: [`${FIRST_CHARGE_PLANS} ${FD_BILLING}`] },
      { q: `What is the ${P.phoneSetup} phone setup?`, a: [`It’s a one-time charge for Front Desk only, paid together with your build fee when you approve your preview. It covers your Front Desk phone number, the phone agent built on your business details, call forwarding set up with your carrier, and live test calls before the line answers real calls.`] },
      { q: 'Can I pay once a year?', a: [`Yes. ${ANNUAL} That’s ${P.coreYear} a year for Core and ${P.autopilotYear} for Autopilot.`] },
      { q: 'Can I buy a plan without a build?', a: ['No. Plans come with a Sunstead build and aren’t sold on their own. Already have a site somebody else built? Start with a free site check and we’ll tell you whether it can be moved or should be rebuilt.'] },
      { q: 'Can I change plans later?', a: ['Yes. The new rate starts on your next billing cycle. If you move off Front Desk, its phone answering ends at the end of the period you’ve already paid for.'] },
    ],
  },
  {
    title: 'Builds', items: [
      { q: 'Do you build for businesses outside Tampa Bay?', a: ['Yes. Sunstead is based in Tampa Bay and builds for service businesses anywhere in the United States. The site check, your preview, your updates and Nick’s replies all happen by email and through your dashboard, so it works the same wherever you are.'] },
      { q: 'What’s the difference between a one-pager and a website?', a: ['A one-pager is a single page: what you do, where you work, how to reach you and a quote form. A website has up to 6 pages: Home, Services, Gallery, About, Contact, and one page for the area you serve.'] },
      { q: `What if I need more than ${WEBSITE_PAGES} pages?`, a: [`Extra pages are ${P.extraPage} each. Ten pages or more, custom animation, more than one location or integrations: that’s an ${AMBITIOUS.name}, and Nick quotes it free. <a href="/contact/?need=${AMBITIOUS.need}">Fill out the form for a free quote</a>.`] },
      { q: 'How long does a build take?', a: ['Your free preview comes first, before you pay anything. Once you approve it and pay, your finished site is ready for your review within 5 business days for a one-pager or 10 for a website, counted from when we have your business details, services, towns, hours and domain. Two revision rounds are included.'] },
      { q: 'Can you build a client portal for my customers?', a: ['Ask us. Tell us what your customers need to do in it and we’ll reply with what it would take.'] },
    ],
  },
  {
    title: 'Plans, leads and the phone line', items: [
      { q: 'What counts as a small update?', a: ['An edit to your existing pages: new hours, a price, a photo, a service added to a list. Fixes such as a broken link or a typo are always included and never count. Extra pages, redesigns and new features are quoted before any work starts.'] },
      { q: 'Does any plan send text messages?', a: ['No. Alerts, replies, follow-ups and review requests all go out by email. Front Desk answers phone calls and emails you a summary of each one.'] },
      { q: 'How does the AI phone line work?', a: ['You keep your number. When you don’t pick up, after hours, when you’re busy or when nobody answers, the call forwards to your Front Desk line and the phone agent answers it using your business details. After each call you get an email summary.'] },
      { q: 'How are leads counted?', a: [LEADS_RULE] },
      { q: 'Can you promise me more leads?', a: ['No. What we can tell you is what each plan does: Core keeps your site working and set up to be found, Autopilot replies to every new lead and follows up, and Front Desk answers the calls you miss. Your monthly report shows what came in.'] },
    ],
  },
  {
    title: 'Ownership and cancelling', items: [
      { q: 'Do I own my domain?', a: ['Yes. Your domain is always yours.'] },
      { q: 'Do I own my website?', a: [OWN_WEBSITE] },
      { q: 'What if I cancel?', a: [`Cancel within 30 days of your site going live and your build fee is refunded. After that, monthly plans are month-to-month with no cancellation fees, and annual plans can be cancelled anytime before renewal. Your site stays online through the end of the period you’ve paid for. ${FILES_RULE} The <a href="/terms.html">terms</a> have the details.`] },
    ],
  },
  {
    title: 'The free site check', items: [
      { q: 'What is the free site check?', a: ['Send your website address and Nick replies within one business day with what’s working and what needs fixing. No website yet? Ask for a free preview of yours instead.'] },
      { q: 'Who will I be talking to?', a: [`Nick, who builds every Sunstead site. Email <a href="mailto:${EMAIL}">${EMAIL}</a> any time.`] },
    ],
  },
];

export function faq() {
  const all = FAQ_GROUPS.flatMap((g) => g.items);
  const body = html`
<section class="page-hero page-hero--text page-hero--split" aria-labelledby="h1">
  <div class="wrap">
    <div class="page-hero__text">
      <h1 id="h1">Questions about Sunstead websites and plans</h1>
      <p class="lead">Prices, billing, builds, the phone line and what you own. Something missing? Email <a href="mailto:${EMAIL}">${EMAIL}</a> and Nick replies within one business day.</p>
    </div>
  </div>
</section>
<section class="section section--alt" aria-label="Questions and answers">
  <div class="wrap">
    ${FAQ_GROUPS.map((g, i) => html`<div class="faq-group faq-layout">
      <h2 id="faq-${i}">${g.title}</h2>
      ${faqList(g.items)}
    </div>`)}
  </div>
</section>
${closeBand()}`;
  return page({
    path: '/faq/',
    title: 'Questions about Sunstead websites and plans | Sunstead Studio',
    description: `Answers on prices, billing, builds, the Front Desk phone line, how leads are counted and what you own. Builds from ${P.onePager} one-time.`,
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'FAQ', path: '/faq/' }]), faqSchema(all)],
  });
}

// ===================================================================== ABOUT
export function about() {
  const body = html`
<section class="page-hero" aria-labelledby="h1">
  <div class="wrap page-hero__grid page-hero__grid--media">
    <div class="page-hero__text">
      <h1 id="h1" class="h1--long">Sunstead Studio builds and runs websites for service businesses</h1>
      <p class="lead">A founder-led studio. Nick builds your site and looks after it personally — no account managers, no call center, no hand-offs. Sunstead is based in Tampa Bay and works with owners anywhere in the United States who get their work from people searching Google, then calling or sending a request.</p>
      <div class="btn-row">${CTA_CHECK()}${CTA_BUILD('build-website')}</div>
    </div>
    <div class="photo photo--54">${img('tampa-skyline-small-business-websites', 'Downtown Tampa towers above palm trees and a park', { eager: true, sizes: '(min-width: 960px) 45vw, 100vw' })}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="nick-h">
  <div class="wrap founder">
    <h2 id="nick-h" class="founder__h">Built by someone who knows both sides of the job</h2>
    <div class="prose lead founder__text">
      <p>I’m Nick. During the day I build commercial metal roofs and do fabrication. When I clock out, I build websites for small businesses, putting my advertising degree from the University of Florida to work.</p>
      <p>Three years on jobsites taught me how contractors and small crews actually run: the phone ringing while your hands are full, the quote that never gets followed up, the good work nobody online ever sees. I’ve heard the same stories from crew after crew, and it’s almost never the work that’s the problem. It’s being found, and being reachable.</p>
      <p>That’s what Sunstead fixes. No agency bloat, no account managers, no fluff. You deal directly with me, from your free preview to every update down the road.</p>
    </div>
    <figure class="founder__photo founder__photo--day">
      <div class="photo">${nickImg(NICK_DAY, '(min-width: 700px) 36vw, 100vw')}</div>
      <figcaption>I build commercial metal roofs by day.</figcaption>
    </figure>
    <figure class="founder__photo founder__photo--night">
      <div class="photo">${nickImg(NICK_NIGHT, '(min-width: 700px) 62vw, 100vw')}</div>
      <figcaption>Sunstead builds the websites at night.</figcaption>
    </figure>
    <!-- The owner's own story (Dec 15, 2026): exact text, never reword. Home's "More about Nick" links here. -->
    <h3 id="story" class="founder__h founder__story-h">A Little About Me</h3>
    <div class="prose lead founder__text founder__story">
      <p>I’m Nick. I put on boots and work on roofs during the day. At night, I build websites for contractors and small businesses.</p>
      <p>I’ve always been building something on the side. After college I tried the traditional route for a while, but it never sat right with me. I liked working with my hands, being outside, and seeing something real at the end of a long day.</p>
      <p>So I went into the trades.</p>
      <p>I’ve spent more than three years in roofing. I know the long days, the physical work, the customer calls, and the satisfaction of doing a job right. I also noticed something along the way.</p>
      <p>A lot of the contractors I worked around were incredibly good at what they did, but their websites didn’t show it. Some were outdated. Some didn’t exist. Plenty were paying for services that were more complicated and expensive than they needed to be.</p>
      <p>Good work deserves to be seen. So I started building sites for people in an industry I actually understand. I use modern AI tools to build faster, the same way a good crew uses the best equipment. But every site is planned, designed, and checked by me, line by line, around how your business actually gets customers. No templates with your name dropped in.</p>
      <p>That became Sunstead Studio.</p>
      <p>I’m not an agency with a sales team and account managers between you and the work. It’s just me. You’ll know who’s building your site, who’s answering your questions, and who’s keeping it running.</p>
      <p>If you’re good at what you do, your website should say so. That’s what I’m here for.</p>
      <p>— Nick, Founder of Sunstead Studio</p>
    </div>
  </div>
</section>

<section class="section" aria-labelledby="work-h">
  <div class="wrap">
    <div class="head"><h2 id="work-h">Sites we built</h2><p>Both are live and looked after by Sunstead.</p></div>
    <div class="work">${workItems()}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="promise-h">
  <div class="wrap promise">
    <h2 id="promise-h">What you can count on</h2>
    <div class="pledges">
      <article class="pledge"><h3>Prices stated plainly</h3><p>${P.onePager} or ${P.website} one-time for the build, then your plan at ${P.core}, ${P.autopilot} or ${P.frontDesk} a month. Bigger builds get a free quote first. The price on the page is the price.</p></article>
      <article class="pledge"><h3>Your domain stays yours</h3><p>100% yours, forever, registered in your name. The website is built and run as part of your plan. ${FILES_RULE}</p></article>
      <article class="pledge"><h3>A refund window</h3><p>Cancel within 30 days of your site going live and your build fee is refunded.</p></article>
    </div>
  </div>
</section>

${closeBand()}`;
  return page({
    path: '/about/',
    title: 'About Sunstead Studio, websites for service businesses',
    description: 'Sunstead Studio is founder-led: Nick builds and runs websites for service businesses across the US from Tampa Bay. How plans work and the sites we built.',
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'About', path: '/about/' }]), { '@type': 'AboutPage', name: 'About Sunstead Studio', about: { '@id': 'https://sunsteadstudio.com/#business' } }],
  });
}

// =================================================================== CONTACT
const INDUSTRIES = ['Barbershop or salon', 'Tattoo shop', 'Pressure washing', 'Lawn care or landscaping', 'Pool service', 'HVAC', 'Roofing', 'Plumbing', 'Electrical', 'Welding or fabrication', 'Auto detailing', 'Cleaning', 'Handyman or home repair', 'Painting', 'Other'];

const errorSlot = (name) => `<p class="field__error" data-error-for="${name}" id="${name}-error" hidden><span></span></p>`;

export function contact() {
  const yesNo = (name, legend, hint = '') => html`
        <fieldset class="field">
          <legend id="${name}-legend">${legend}</legend>
          ${hint ? `<p class="hint" id="${name}-hint">${hint}</p>` : ''}
          <div class="choices" data-group="${name}" role="radiogroup" aria-labelledby="${name}-legend" aria-describedby="${name}-error${hint ? ` ${name}-hint` : ''}">
            <label class="choice"><input type="radio" name="${name}" value="yes" required><span>Yes</span></label>
            <label class="choice"><input type="radio" name="${name}" value="no"><span>No</span></label>
          </div>
          ${errorSlot(name)}
        </fieldset>`;

  const body = html`
<section class="page-hero" aria-labelledby="h1" style="padding-bottom:var(--section)">
  <div class="wrap form-layout">
    <div class="form-intro page-hero__text">
      <h1 id="h1">Get your free site check</h1>
      <p class="lead">Tell us about your business. Nick replies within one business day.</p>
    </div>
    <div class="form-notes">
      <ul class="checks">
        <li>Have a site? You get what’s working and what needs fixing.</li>
        <li>No site yet? Ask for a free preview of yours.</li>
        <li>Ready to build? A one-pager is ${P.onePager} one-time, then your plan. A website is ${P.website} one-time, then your plan. Something bigger? Ask for an ${AMBITIOUS.name} quote, free.</li>
      </ul>
      <p class="small muted">Prefer email? <a href="mailto:${EMAIL}">${EMAIL}</a></p>
    </div>

    <form class="form" name="sunstead-inquiry" method="POST" action="/contact/thanks/" data-netlify="true" netlify-honeypot="bot-field" data-quote>
      <input type="hidden" name="form-name" value="sunstead-inquiry">
      <input type="hidden" name="source" value="contact">
      <p class="visually-hidden" aria-hidden="true"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>

      <div class="field">
        <label for="need">What would you like?</label>
        <select id="need" name="need" autocomplete="off" required aria-describedby="need-error">
          <option value="check" selected>A free site check (I have a website)</option>
          <option value="preview">A free preview (no website yet)</option>
          <option value="build-onepager">A one-pager build, ${P.onePager} one-time</option>
          <option value="build-website">A website build, ${P.website} one-time</option>
          <option value="${AMBITIOUS.need}">${AMBITIOUS.name} (custom — free quote)</option>
          <option value="portal">A client portal</option>
          <option value="unsure">Not sure yet</option>
        </select>
        ${errorSlot('need')}
      </div>

      <div class="form-row form-row--2">
        <div class="field">
          <label for="business">Business name</label>
          <input id="business" name="business" type="text" autocomplete="organization" required aria-describedby="business-error">
          ${errorSlot('business')}
        </div>
        <div class="field">
          <label for="name">Your name</label>
          <input id="name" name="name" type="text" autocomplete="name" required aria-describedby="name-error">
          ${errorSlot('name')}
        </div>
      </div>

      <div class="form-row form-row--2">
        <div class="field">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="email" inputmode="email" spellcheck="false" required aria-describedby="email-error">
          ${errorSlot('email')}
        </div>
        <div class="field">
          <label for="phone">Phone <span class="opt">(optional)</span></label>
          <input id="phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" pattern="[0-9 \\(\\)\\+\\.\\-]{10,20}" aria-describedby="phone-error">
          ${errorSlot('phone')}
        </div>
      </div>

      <div class="field">
        <label for="services">Services you offer</label>
        <textarea id="services" name="services" rows="3" autocomplete="off" required aria-describedby="services-hint services-error" placeholder="Driveway cleaning, roof soft wash, house wash…"></textarea>
        <p class="hint" id="services-hint">A short list is enough.</p>
        ${errorSlot('services')}
      </div>

      <div class="form-row form-row--2">
        <div class="field">
          <label for="industry">Your trade</label>
          <select id="industry" name="industry" autocomplete="off" required aria-describedby="industry-error">
            <option value="" selected disabled>Choose one</option>
            ${INDUSTRIES.map((i) => `<option>${i}</option>`)}
          </select>
          ${errorSlot('industry')}
        </div>
        <div class="field">
          <label for="towns">Towns you serve</label>
          <input id="towns" name="towns" type="text" required aria-describedby="towns-error" placeholder="Tampa, Brandon, Riverview">
          ${errorSlot('towns')}
        </div>
      </div>

      ${yesNo('domain', 'Do you own a domain?', 'A web address like yourbusiness.com.')}
      <div class="field reveal" data-reveal="domain" hidden>
        <label for="link">Your website address <span class="opt">(optional)</span></label>
        <input id="link" name="link" type="text" inputmode="url" spellcheck="false" autocapitalize="off" autocomplete="url" placeholder="yourbusiness.com" pattern="[ ]*(https?://)?[^ .]+[.][^ ]{2,}[ ]*" aria-describedby="link-error">
        ${errorSlot('link')}
      </div>
      ${yesNo('gbp', 'Do you have a Google Business Profile?', 'The listing that shows your business on Google Maps.')}

      <div class="field">
        <label for="details">Anything else? <span class="opt">(optional)</span></label>
        <textarea id="details" name="details" rows="3" autocomplete="off"></textarea>
      </div>

      <div class="form__foot">
        <button class="btn btn--primary btn--full" type="submit" data-label="Send my request"><span class="btn__label">Send my request</span>${CHEVRON}</button>
        <p class="field__error" data-send-error role="alert" hidden></p>
        <p class="small">Nick replies within one business day at the email you give. By submitting, you agree Sunstead Studio may contact you about your request. We use your details only to reply; see our <a href="/privacy.html">privacy policy</a>.</p>
      </div>
    </form>
  </div>
</section>`;
  return page({
    path: '/contact/',
    title: 'Get your free site check | Sunstead Studio',
    description: `Send your details for a free site check or to start your build: ${P.onePager} for a one-pager or ${P.website} for a website, one-time. Nick replies within one business day.`,
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Contact', path: '/contact/' }]), { '@type': 'ContactPage', name: 'Get your free site check', about: { '@id': 'https://sunsteadstudio.com/#business' } }],
  });
}

export function thanks() {
  const body = html`
<section class="page-hero page-hero--text page-hero--next" aria-labelledby="h1">
  <div class="wrap">
    <div class="page-hero__text">
      <h1 id="h1">Thanks, your request is in</h1>
      <p class="lead">Nick replies within one business day at the email you gave. If it’s not in your inbox by then, check spam for a message from ${EMAIL}.</p>
    </div>
    <h2 class="visually-hidden">What happens next</h2>
    <ol class="steps steps--next">
      <li><div><h3>Nick reads your request</h3><p>A site check comes back with what’s working and what needs fixing. If you asked for a preview or a build, Nick replies with what we’d build and what we need from you, then builds your free preview.</p></div></li>
      <li><div><h3>You decide</h3><p>Nothing is charged until you approve your preview. A one-pager is ${P.onePager} one-time, then your plan. A website is ${P.website} one-time, then your plan. An ${AMBITIOUS.name} comes with its free quote first.</p></div></li>
    </ol>
    <div class="btn-row">${btn('/plans/', 'See the plans', 'secondary')}${btn('/', 'Back to the home page', 'secondary')}</div>
  </div>
</section>`;
  return page({
    path: '/contact/thanks/', current: '/contact/',
    title: 'Request received | Sunstead Studio',
    description: 'Your request is in. Nick from Sunstead Studio replies within one business day.',
    body, noindex: true,
  });
}

// After a Stripe checkout (each Payment Link redirects to its page). Payment happens when the client
// approves their preview, so the site goes live (DNS) within the hour. Payment is the signup: the
// account and its one-time sign-in link are emailed by the Stripe webhook.
function welcomePage({ path, h1, lead, steps, title }) {
  const body = html`
<section class="page-hero page-hero--text page-hero--next" aria-labelledby="h1">
  <div class="wrap">
    <div class="page-hero__text">
      <h1 id="h1">${h1}</h1>
      <p class="lead">${lead}</p>
    </div>
    <h2 class="visually-hidden">What happens next</h2>
    <ol class="steps steps--next">
      ${steps.map(([h, p]) => `<li><div><h3>${h}</h3><p>${p}</p></div></li>`).join('\n      ')}
    </ol>
    <div class="btn-row">${btn('/portal/', 'Go to sign-in')}${btn('/', 'Back to the home page', 'secondary')}</div>
  </div>
</section>`;
  return page({ path, current: '', title, description: 'Payment received. What happens next, and how to sign in to your Sunstead dashboard.', body, noindex: true });
}
const SIGN_IN_STEP = ['Check your email for your sign-in link', `We’ve emailed you a one-time link to your Sunstead dashboard. Not there in a few minutes? Check spam for a message from ${EMAIL}, or open the sign-in page and use “Forgot your password?” to get a new link by email.`];
const LEAD = 'Payment received. Stripe emails your receipt separately.';
const LIVE_STEP = ['Your site goes live', 'We point your domain at the site you approved. It’s live within 1\u00a0hour.'];
const FREE_MONTH_STEP = ['Your plan starts with a free month', 'The free month starts when your site goes live. Your first monthly charge lands about day 31 after that, and we’ll email you the exact date a few days before. Your dashboard shows your leads, your monthly report and your change requests.'];
const PHONE_STEP = ['Your phone line is set up next', `Nick sets up call forwarding with your carrier and runs live test calls before the line answers real calls. Front Desk has no free month: ${P.frontDesk} a month starts the day your line goes live.`];
const SEND_STEP = ['Send us what you have', 'Your logo if you have one, photos of your work, and your services list with the areas you serve. Reply to our email or add them in your dashboard. It doesn’t need to be perfect.'];
// The approved preview is the finished site: it goes live within the hour.
export function welcome() {
  return welcomePage({
    path: '/welcome/', title: 'You’re in | Sunstead Studio',
    h1: 'You’re in. Your site is being launched\u00a0— live within 1\u00a0hour.', lead: LEAD,
    steps: [LIVE_STEP, SIGN_IN_STEP, FREE_MONTH_STEP],
  });
}
export function welcomeFrontDesk() {
  return welcomePage({
    path: '/welcome/front-desk/', title: 'You’re in | Sunstead Studio',
    h1: 'You’re in. Your site is being launched\u00a0— live within 1\u00a0hour.', lead: LEAD,
    steps: [LIVE_STEP, SIGN_IN_STEP, PHONE_STEP],
  });
}
export function welcomeFiles() {
  return welcomePage({
    path: '/welcome/files/', title: 'You’re in | Sunstead Studio',
    h1: 'You’re in. Your design and files are on the way.', lead: LEAD,
    steps: [
      ['Nick sends your files', 'You bought the design-and-files-only build: Nick emails you your design and site files. There’s no plan, so no hosting, updates, lead alerts or phone answering.'],
      SIGN_IN_STEP,
    ],
  });
}

// The approved preview was a mockup: the build starts now (the same promise as the "what we need
// from you" email). The review days are the preview's own (netlify/lib/previews.js REVIEW_DAYS);
// a test checks these pages against it. One page per build, and per Front Desk.
const BUILD_PAGES = {
  'one-pager': { word: 'one-pager', days: 5, noPlan: P.onePagerNoPlan },
  website: { word: 'website', days: 10, noPlan: P.websiteNoPlan },
};
const reviewStep = (b, extra = '') => [`Your finished ${b.word} is ready for review within ${b.days} business days`, `The ${b.days} business days start once we have everything we need from you. We email you the moment it’s ready to look at.${extra}`];
function welcomeBuildPage(slug, frontDesk) {
  const b = BUILD_PAGES[slug];
  return welcomePage({
    path: `/welcome/build/${slug}/${frontDesk ? 'front-desk/' : ''}`, title: 'You’re in | Sunstead Studio',
    h1: 'You’re in. Here’s what we need to build your site.', lead: LEAD,
    steps: [SEND_STEP, reviewStep(b), SIGN_IN_STEP, frontDesk ? ['Your phone line is set up once your site is live', PHONE_STEP[1]] : FREE_MONTH_STEP],
  });
}
function welcomeFilesPage(slug) {
  const b = BUILD_PAGES[slug];
  return welcomePage({
    path: `/welcome/files/${slug}/`, title: 'Your build-only site is confirmed | Sunstead Studio',
    h1: `Your <span class="nowrap">build-only</span> <span class="nowrap">${b.word}</span> is confirmed.`, lead: `Paid in full at ${b.noPlan}. Stripe emails your receipt separately.`,
    steps: [
      SEND_STEP,
      reviewStep(b, ' Two revision rounds are included.'),
      ['Your files are delivered to you', 'When you approve the final version, the design and the complete site files are yours. Hosting, updates, lead alerts and phone answering come with a monthly plan, which this build doesn’t include.'],
      SIGN_IN_STEP,
    ],
  });
}
export const welcomeBuildOnePager = () => welcomeBuildPage('one-pager', false);
export const welcomeBuildWebsite = () => welcomeBuildPage('website', false);
export const welcomeBuildOnePagerFrontDesk = () => welcomeBuildPage('one-pager', true);
export const welcomeBuildWebsiteFrontDesk = () => welcomeBuildPage('website', true);
export const welcomeFilesOnePager = () => welcomeFilesPage('one-pager');
export const welcomeFilesWebsite = () => welcomeFilesPage('website');

// The link a client is sent for their free preview: /preview/?p=<token>. The page itself knows
// nothing; preview-bar.js asks the server what the token is for and draws the summary and the two
// buttons (Approve & launch, Request changes). A link that isn't active says so.
export function previewPage() {
  const body = html`
<section class="page-hero page-hero--text page-hero--next" aria-labelledby="h1">
  <div class="wrap">
    <div class="page-hero__text">
      <h1 id="h1" data-preview-title>Your free preview</h1>
      <p class="lead" data-preview-lead>${FREE_PREVIEW}</p>
    </div>
    <div class="pv-card" data-preview-card aria-live="polite">
      <p class="pv-card__wait">Loading your preview…</p>
      <noscript><p>This page needs JavaScript to load your preview. You can also reply to our email and we’ll send it another way.</p></noscript>
    </div>
  </div>
</section>
<script src="/preview-bar.js" data-preview-page defer></script>`;
  return page({ path: '/preview/', current: '', title: 'Your free preview | Sunstead Studio', description: 'Your free website preview from Sunstead Studio. Nothing is charged until you approve it.', body, noindex: true, tokenInUrl: true });
}

export function notFound() {
  const body = html`
<section class="page-hero page-hero--text page-hero--next" aria-labelledby="h1">
  <div class="wrap">
    <div class="page-hero__text">
      <h1 id="h1">This page isn’t here</h1>
      <p class="lead">The address may have changed when the site was rebuilt. One of these should get you where you were going.</p>
    </div>
    <ul class="link-list">
      <li><a class="text-link" href="/">Home</a></li><li><a class="text-link" href="/plans/">Plans and prices</a></li><li><a class="text-link" href="/how-it-works/">How it works</a></li>
      <li><a class="text-link" href="/faq/">Questions</a></li><li><a class="text-link" href="/about/">About</a></li><li><a class="text-link" href="/contact/">Get your free site check</a></li>
    </ul>
  </div>
</section>`;
  return page({ path: '/404.html', current: '', title: 'Page not found | Sunstead Studio', description: 'This page is not here. Find plans, prices and the free site check from the links on this page.', body, noindex: true });
}
