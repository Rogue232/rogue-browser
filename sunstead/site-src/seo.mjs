// The five trade-and-town pages and the Instagram landing page (/ig/), plus their thanks page.
// Their compact form keeps the live wiring: form "sunstead-inquiry", fields source, business, city,
// contact (and website on website-management-tampa), honeypot bot-field, posting to /ig/thanks/.
import { P, html, img, btn, page, planCards, faqList, faqSchema, breadcrumb, SEO_PAGES, EMAIL, INSTAGRAM, CHEVRON, ORIGIN, OWN_WEBSITE } from './lib.mjs';

const PRICE_LINE = `A one-pager is ${P.onePager} one-time, then your plan. A website is ${P.website} one-time, then your plan. Plans start at ${P.core} a month.`;
const OWN = { q: 'Do I own my website?', a: [OWN_WEBSITE] };
const CANCEL = { q: 'What if I cancel?', a: [`Cancel within 30 days of your site going live and your build fee is refunded. After that, monthly plans are month-to-month with no cancellation fees, and annual plans can be cancelled anytime before renewal: cancel from your dashboard or by emailing ${EMAIL}, and your site stays online through the end of the period you’ve paid for.`] };

function compactForm({ source, nameLabel, button, website = false }) {
  return html`<form class="form" name="sunstead-inquiry" method="POST" action="/ig/thanks/" data-netlify="true" netlify-honeypot="bot-field" id="form">
      <input type="hidden" name="form-name" value="sunstead-inquiry">
      <input type="hidden" name="source" value="${source}">
      <p class="visually-hidden" aria-hidden="true"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off"></label></p>
      <div class="field"><label for="f-business">${nameLabel}</label><input id="f-business" name="business" type="text" autocomplete="organization" required></div>
      <div class="field"><label for="f-city">City</label><input id="f-city" name="city" type="text" autocomplete="address-level2" required></div>
      ${website ? '<div class="field"><label for="f-website">Your current website</label><input id="f-website" name="website" type="text" inputmode="url" spellcheck="false" autocapitalize="off" autocomplete="url" placeholder="yourbusiness.com" pattern="[ ]*(https?://)?[^ .]+[.][^ ]{2,}[ ]*" required></div>' : ''}
      <div class="field"><label for="f-contact">Phone or email</label><input id="f-contact" name="contact" type="text" autocomplete="email" required></div>
      <div class="form__foot">
        <button class="btn btn--primary btn--full" type="submit" data-label="${button}"><span class="btn__label">${button}</span>${CHEVRON}</button>
        <p class="field__error" data-send-error role="alert" hidden></p>
        <p class="small">Nick replies within one business day. ${website ? 'You get the findings either way, with no obligation to switch.' : 'The preview costs nothing, and there’s no obligation to launch it.'}</p>
        <p class="small">By submitting, you agree Sunstead Studio may contact you about your request. <a href="/privacy.html">Privacy policy</a></p>
      </div>
    </form>`;
}

function landing(c) {
  const others = SEO_PAGES.filter((p) => p.href !== c.path);
  const body = html`
<section class="page-hero" aria-labelledby="h1">
  <div class="wrap page-hero__grid page-hero__grid--media" style="align-items:start">
    <div class="page-hero__text stack-5">
      <h1 id="h1">${c.h1}</h1>
      <div class="prose lead">${c.intro.map((p) => `<p>${p}</p>`)}</div>
      ${compactForm(c.form)}
    </div>
    <div class="photo photo--tall">${img(c.photo, c.photoAlt, { eager: true, sizes: '(min-width: 960px) 45vw, 100vw', cls: c.photoPos || '' })}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="list-h">
  <div class="wrap split split--top">
    <div class="stack-4">
      <h2 id="list-h">${c.listTitle}</h2>
      <p class="lead muted">${c.listIntro}</p>
      ${c.photo2 ? `<div class="photo photo--43" style="margin-top:1.5rem">${img(c.photo2, c.photo2Alt)}</div>` : ''}
    </div>
    <ul class="checks lead">${c.list.map(([b, t]) => `<li><strong>${b}:</strong> ${t}</li>`)}</ul>
  </div>
</section>

${c.sections.map((s, i) => html`
<section class="section${i % 2 ? ' section--alt' : ''}" aria-labelledby="s${i}-h">
  <div class="wrap split split--top">
    <div><h2 id="s${i}-h">${s.title}</h2></div>
    <div class="prose lead">${s.html || s.paras.map((p) => `<p>${p}</p>`).join('')}</div>
  </div>
</section>`)}

<section class="section section--alt" aria-labelledby="cost-h">
  <div class="wrap">
    <div class="head">
      <h2 id="cost-h">What it costs</h2>
      <p>${c.costIntro || 'The same prices as the plans page, whichever page you found us on.'} ${PRICE_LINE} Cancel within 30 days of your site going live and your build fee is refunded.</p>
    </div>
    ${planCards()}
  </div>
</section>

<section class="section" aria-labelledby="faq-h">
  <div class="wrap faq-layout">
    <h2 id="faq-h">Questions before you start</h2>
    ${faqList(c.faq)}
  </div>
</section>

<section class="section section--alt" aria-labelledby="more-h">
  <div class="wrap">
    <div class="head"><h2 id="more-h">Websites by trade and town</h2></div>
    <ul class="grid grid--3 grid--wrap2">${others.map((o) => `<li><a class="card" href="${o.href}"><h3>${o.label}</h3></a></li>`)}<li><a class="card" href="/ig/"><h3>A free website preview from your Instagram</h3></a></li></ul>
    <div class="btn-row">${btn('#form', c.form.button)}${btn('/plans/', 'Compare the plans', 'secondary')}</div>
  </div>
</section>`;
  return page({
    path: c.path, current: '', title: c.title, description: c.description, body, local: true,
    schema: [
      breadcrumb([{ name: 'Home', path: '/' }, { name: c.crumb, path: c.path }]),
      { '@type': 'Service', name: c.crumb, serviceType: c.serviceType, provider: { '@id': ORIGIN + '/#business' }, areaServed: c.areas.map((name) => ({ '@type': 'City', name })), url: ORIGIN + c.path },
      faqSchema(c.faq),
    ],
  });
}

// ---------------------------------------------------------------- pages
export const barbershop = () => landing({
  path: '/barbershop-websites-tampa/', crumb: 'Barbershop websites in Tampa', serviceType: 'Website design and management for barbershops',
  areas: ['Tampa', 'Ybor City', 'Seminole Heights', 'South Tampa', 'St. Petersburg'],
  title: 'Barbershop Websites in Tampa · Book Online | Sunstead',
  description: 'Websites for Tampa barbershops and independent barbers: prices, barbers and a Book button that works at midnight. Free preview first.',
  h1: 'Websites for Tampa barbershops and barbers',
  intro: [
    'If your Booksy or Square profile is booking you fine, a website doesn’t replace it. It sits in front of it: the site is the page you own, with your prices and your barbers in one place, and it sends people into the booking app you already use, including the ones looking for a cut at midnight.',
    `See a free preview of yours first. ${PRICE_LINE}`,
  ],
  form: { source: 'barbershop-websites-tampa', nameLabel: 'Shop or barber name', button: 'Get my free preview' },
  photo: 'barber-scissors-barbershop-website', photoAlt: 'Barber scissors hanging at a barbershop station', photoPos: 'focus-right',
  listTitle: 'What’s on it', listIntro: 'The things a new client checks before they ever sit in the chair.',
  photo2: 'barbershop-chair-barber-website', photo2Alt: 'A barber chair and clippers at a barbershop station',
  list: [
    ['Services and prices, up front', 'cuts, beard work, designs and what each one costs, so nobody has to DM to find out'],
    ['Every barber with their own Book link', 'each chair’s button goes straight to that barber’s page in your booking app'],
    ['Cut photos', 'your work from Instagram, organized by the shop instead of buried in a feed'],
    ['Hours and walk-in policy', 'stated once, kept current, matching your Google profile'],
    ['Parking and how to find you', 'the garage, the street spots, the door that’s actually yours'],
    ['Tap-to-call', 'one thumb, from the search result to your phone ringing'],
  ],
  sections: [
    { title: 'Getting found on Google', paras: [
      '“Barber near me” is answered by the map pack, and the shops in it have complete profiles: primary category set to Barber shop, photos of the shop and the work, and reviews that mention cuts by name, a fade or a beard trim, instead of just “great service.” Your booking app’s profile can’t do that for you; it isn’t yours, and it doesn’t rank your shop’s name.',
      'On every plan, the site and your Google Business Profile get set up together, with the same hours and phone number on both, and the site carries the titles, descriptions and schema for your services and neighborhoods, from Ybor City to Seminole Heights to South Tampa.',
    ] },
    { title: 'What your free preview shows', paras: [
      'A preview is a concept of your shop’s site, built from your Instagram before you pay anything, and it’s labeled a concept until you say yes. The first screen is your shop: your name, your best cut photo, your prices one scroll down. Then your barbers, each with their photo and their own Book button. Then hours, walk-ins, parking and the map.',
      'If a section doesn’t sound like your shop, it gets changed before launch.',
    ] },
  ],
  faq: [
    { q: 'Does it work with Booksy, Square or Vagaro?', a: ['Yes. Your site links straight to your booking page in whichever app you use, and each barber’s button can point at their own booking page. Your appointments, reminders and payments stay where they are.'] },
    { q: 'I rent a booth. Can I have my own page?', a: ['Yes, two ways: your own page on the shop’s site, with your photos and your Book link, or your own site on your own domain, which stays yours if you ever move chairs.'] },
    OWN, CANCEL,
  ],
});

export const tattoo = () => landing({
  path: '/tattoo-shop-websites-tampa/', crumb: 'Tattoo shop websites in Tampa', serviceType: 'Website design and management for tattoo shops',
  areas: ['Tampa', 'Ybor City', 'Seminole Heights', 'St. Petersburg'],
  title: 'Tattoo Shop Websites, Tampa · Booking Built In | Sunstead',
  description: 'Websites for Tampa tattoo shops and artists: artist pages, flash, deposit policy and booking requests in one place. Free preview first.',
  h1: 'Websites for Tampa tattoo shops and artists',
  intro: [
    'DMs work until a flash drop buries the booking questions, a client <span class="nowrap">no-shows</span> because the deposit policy lived in a story, and the aftercare instructions are in a highlight nobody can find. A site puts your artists, your flash and your booking rules in one place that Google can find too.',
    `See a free preview of yours first. ${PRICE_LINE}`,
  ],
  form: { source: 'tattoo-shop-websites-tampa', nameLabel: 'Shop or artist name', button: 'Get my free preview' },
  photo: 'tattoo-artist-tattoo-shop-website', photoAlt: 'A tattoo artist in blue gloves working on an arm',
  listTitle: 'What the site includes', listIntro: 'Built from the work you’ve already posted. Your Instagram stays the portfolio; the site organizes it.',
  list: [
    ['A page for every artist', 'their portfolio, their styles and their own booking path'],
    ['A flash page', 'available designs in one place, so “is this still available?” has an answer that isn’t you, at midnight'],
    ['A booking request form that asks the right questions', 'which artist, placement, approximate size and a reference photo'],
    ['Your deposit policy in plain words', 'on the page, next to the form, where a client reads it before they book'],
    ['An aftercare page', 'one link to send instead of typing the same instructions every week'],
    ['Walk-ins and shop hours', 'whether you take them and when, said once so nobody drives over to find out'],
  ],
  sections: [
    { title: 'Getting found on Google', paras: [
      'When someone nearby searches “tattoo shop near me,” Google answers with the map pack first. Shops land there with a complete Business Profile and a site that backs it up: primary category set to Tattoo shop (with Tattoo artist or Piercing shop added only if you do those), your styles named on the site the way clients search them, such as fine line, traditional and blackwork, and reviews that mention the work by name.',
      'Tampa’s shops run from Ybor City to Seminole Heights, and the ones that show up are the ones whose information is complete and consistent in both places. On every plan, the site and the profile get set up together, with the same hours, phone number and artist names on both.',
    ] },
  ],
  faq: [
    { q: 'Can each artist have their own booking?', a: ['Yes. Every artist gets their own page, and the booking form lets the client pick which artist they’re asking for, so a request lands with the placement, size and reference photo already attached.'] },
    { q: 'Can I take deposits on the site?', a: ['Your deposit policy is written on the booking page in plain words, and the form can send clients to wherever you already take deposits: your Square, Venmo or shop payment link. The policy sits next to the form, so the client sees it before money moves.'] },
    { q: 'Do I have to give up Instagram or my booking app?', a: ['No. Your Instagram stays as it is; the site is built from it and links back to it. If you book through an app, the site links straight to it.'] },
    OWN,
  ],
});

export const pressureWashing = () => landing({
  path: '/pressure-washing-websites-tampa/', crumb: 'Pressure washing websites in Tampa Bay', serviceType: 'Website design and management for pressure washing businesses',
  areas: ['Tampa', 'Brandon', 'Riverview', 'Wesley Chapel', 'St. Petersburg', 'Clearwater', 'Largo'],
  title: 'Pressure Washing Websites in Tampa Bay | Quotes Built In',
  description: 'Websites for Tampa Bay pressure washing crews: before-and-afters, your service area, and a quote form that takes photos. Free preview first.',
  h1: 'Websites for Tampa\u00a0Bay pressure washing businesses',
  intro: [
    'A site puts your before-and-afters where people can see them, your services and areas in writing, and a quote form that asks for the address and the photos up front, so the first message from a customer already has the job in it.',
    `See a free preview of yours first. ${PRICE_LINE}`,
  ],
  form: { source: 'pressure-washing-websites-tampa', nameLabel: 'Business name', button: 'Get my free preview' },
  photo: 'pressure-washing-house-siding-website', photoAlt: 'A worker in a yellow rain jacket and face shield pressure washing the siding of a house',
  listTitle: 'What’s on it', listIntro: 'Built from the jobs you’ve already photographed.',
  list: [
    ['Before-and-after galleries', 'your best driveways, roofs and pool cages paired up so a customer can compare them in seconds'],
    ['Your services, listed plainly', 'driveways and sidewalks, soft-wash roofs, house wash, pavers, pool cages and lanais, fences, storefronts'],
    ['The areas you work', 'named on the page, so a homeowner in Riverview knows you’ll come to Riverview'],
    ['A quote form that takes photos', 'the customer sends the address and pictures of the job with the request'],
    ['Your insurance and licensing info', 'if you carry it, it’s on the page where a careful homeowner looks for it'],
    ['Tap-to-call', 'for the customers who still want to talk, one thumb from the search result'],
  ],
  sections: [
    { title: 'A client site, live now', html: `<a class="shot" href="https://caronecarellc.com" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true" style="aspect-ratio:16/11">${img('carone-care-maintenance-website', 'The Carone Care Maintenance website home page')}</a><p><strong>Carone Care Maintenance</strong> is a client site, not a concept: pressure washing and home services in Fort Myers. The site lists the services and takes quote requests through a form, so the first message from a customer already has the job details in it.</p><p><a class="text-link" href="https://caronecarellc.com" target="_blank" rel="noopener">See the Carone Care site<span class="visually-hidden"> (opens in a new tab)</span></a></p>` },
    { title: 'Service areas, done the way Google likes', paras: [
      'Exterior cleaning is a service-area business: you go to the customer, so your Google Business Profile should be set up that way too, with your home address hidden and the cities you serve listed instead. For most Tampa Bay crews that’s one list: Tampa, Brandon, Riverview, Wesley Chapel, St. Petersburg, Clearwater, Largo and the neighborhoods in between.',
      'One page that names the towns you serve beats a dozen thin pages with the city swapped out. Your site names the areas once, properly, and your profile matches it.',
    ] },
  ],
  faq: [
    { q: 'Can customers send photos with a quote request?', a: ['Yes. The quote form on your site can take photos of the job along with the address and the service they want, so your first look at the job is the actual driveway.'] },
    { q: 'Can the site answer leads while I’m on a job?', a: [`On Autopilot (${P.autopilot} a month), every new lead gets a reply email in your name within a minute, and two follow-ups go out on day 2 and day 7 until you mark the job won or lost. On Front Desk (${P.frontDesk} a month), an AI phone line answers the calls you miss and emails you a summary of each one.`] },
    OWN, CANCEL,
  ],
});

export const stPete = () => landing({
  path: '/small-business-websites-st-petersburg/', crumb: 'Small business websites in St. Petersburg', serviceType: 'Website design and management for small businesses',
  areas: ['St. Petersburg', 'Gulfport', 'Pinellas Park', 'Seminole'],
  title: 'Small Business Websites in St. Petersburg, FL | Sunstead',
  description: `Websites for St. Pete service businesses. See a free preview first, then ${P.onePager} one-time for a one-pager or ${P.website} for a website, then your plan.`,
  h1: 'Websites for St.\u00a0Petersburg small businesses, preview first',
  intro: [
    'We build a free preview of your website first, with your photos, your services and your prices. If you like it, you choose a build and a plan. If you don’t, you’ve spent nothing.',
    PRICE_LINE,
  ],
  form: { source: 'small-business-websites-st-petersburg', nameLabel: 'Business name', button: 'Get my free preview' },
  photo: 'st-petersburg-pelican-small-business-websites', photoAlt: 'A brown pelican on a seawall in St. Petersburg',
  listTitle: 'What a St. Pete site needs', listIntro: 'The parts that decide whether Google sends you people who don’t already know your name.',
  list: [
    ['Service-area wording that matches how people search', 'St. Petersburg, Gulfport, Pinellas Park, Seminole and the neighborhoods you really work, named on the page'],
    ['Your Google Business Profile set up correctly', 'the site and the profile point at each other, with the same hours and phone number on both'],
    ['Built for phones', 'tap-to-call and your booking or quote button work with one thumb'],
    ['Your photos and prices', 'the work you’ve already posted, organized where a customer can find it at 11pm'],
  ],
  sections: [
    { title: 'Three steps, no sales call', html: `<ol class="steps"><li><div><h3>You send the form</h3><p>We work from your Instagram and your Google profile and build a preview of your site. It costs you nothing.</p></div></li><li><div><h3>You see your site</h3><p>Yours, not a template with somebody else’s business in it. Tell us what to change and we’ll revise it. Two rounds are included.</p></div></li><li><div><h3>You decide</h3><p>Want it live? Pay the build fee and it goes live on your own domain on your plan. Don’t want it? The preview goes away. Nothing is charged until you approve the preview.</p></div></li></ol>` },
    { title: 'Who this fits in St. Pete', paras: [
      'St. Pete’s service economy runs on small, owner-run shops: salons and barbers along Central Avenue and in the Grand Central District, tattoo studios, mobile detailers crossing the bridges all day, and home-service crews, from pressure washing to lawn care to junk removal, working St. Pete, Gulfport, Pinellas Park and Seminole.',
      'It fits less well if you need an online store with hundreds of products or a custom booking system built from scratch. We’ll tell you that on the first exchange rather than sell you the wrong thing.',
    ] },
  ],
  faq: [
    { q: 'How fast is all this?', a: ['Nick replies within one business day. Once you approve your free preview and pay, your finished site is ready for your review within 5 business days for a one-pager or 10 for a website, counted from when we have your details.'] },
    OWN, CANCEL,
  ],
});

export const management = () => landing({
  path: '/website-management-tampa/', crumb: 'Website management in Tampa', serviceType: 'Website management',
  areas: ['Tampa', 'St. Petersburg', 'Clearwater', 'Brandon', 'Riverview'],
  title: 'Website Management in Tampa, Handled | Sunstead Studio',
  description: `Website management for Tampa Bay small businesses: a daily site check, quote requests forwarded to your email and hosting, from ${P.core} a month.`,
  h1: 'Website management for Tampa small businesses',
  intro: [
    'A website keeps changing after it goes live. Security certificates expire, booking links move, a phone number changes. Every Sunstead plan checks your site every day, so changes like these get caught and fixed, and your updates are made from one dashboard.',
    'Already have a site? Start with a free site check: Nick looks at what’s broken, what’s stale and what it would take to hand the whole thing over.',
  ],
  form: { source: 'website-management-tampa', nameLabel: 'Business name', button: 'Get my free site check', website: true },
  photo: 'tampa-skyline-small-business-websites', photoAlt: 'Downtown Tampa towers above palm trees and a park',
  listTitle: 'What every plan looks after', listIntro: `Core is ${P.core} a month. Autopilot and Front Desk add lead replies, follow-ups and phone answering on top.`,
  list: [
    ['A daily automatic check', 'that your site is up and its forms work'],
    ['Search basics built in', 'titles and descriptions for each service and town, LocalBusiness schema, and your sitemap submitted to Google'],
    ['Your Google Business Profile', 'set up correctly, matching the site'],
    ['Quote requests forwarded to your email', 'as they come in, plus your lead count every month'],
    ['Up to 2 small updates a month', 'hours, prices, a new service, a seasonal special'],
    ['Hosting', 'included while your plan is active'],
  ],
  costIntro: 'Plans come with a Sunstead build. If your current site can be moved and kept up as it is, we’ll tell you; if it needs a rebuild, you see a free preview first.',
  sections: [
    { title: 'Taking over a site somebody else built', paras: [
      'Most takeovers start with the same two things: your domain registrar login and your current hosting login. If a relative, a freelancer or another web company built the site, those logins are the keys. We’ll tell you where to find them, and if they’re lost, how to get them back.',
      'With access, we check the site first: what’s broken, what’s out of date, what’s worth keeping. If it can be moved and maintained as it is, that’s what happens. If it’s built on something that can’t be moved or safely kept up, you see a free preview of a rebuilt version first, and you only pay the build fee if you approve it. Either way, your domain stays registered in your name.',
    ] },
    { title: 'Local, and on your clock', paras: [
      'Sunstead is in Tampa Bay and works Eastern hours. When you email, you get Nick, not a ticket queue in another time zone. Summer hours, holiday closures, a storm closure, a new phone number: send it over from your dashboard and it’s handled.',
    ] },
  ],
  faq: [
    OWN, CANCEL,
    { q: 'Can you manage my Wix or Squarespace site?', a: [`Not inside their builders: those platforms don’t let an outside person maintain the site properly. The way over is a rebuild. You see a free preview of your site as a Sunstead site, and if you approve it, the build fee (${P.onePager} or ${P.website} one-time) moves you over and your plan starts from there. Your domain comes with you.`] },
  ],
});

// ---------------------------------------------------------------- /ig/
export function ig() {
  const faq = [
    { q: 'What do you need from me for the preview?', a: ['Your Instagram handle or business name, your city, and a phone number or email to send the preview to. We build it from the photos and details you’ve already posted.'] },
    OWN, CANCEL,
  ];
  const body = html`
<section class="page-hero" aria-labelledby="h1">
  <div class="wrap page-hero__grid page-hero__grid--media" style="align-items:start">
    <div class="page-hero__text stack-5">
      <h1 id="h1">Your shop’s website, built from your Instagram</h1>
      <div class="prose lead"><p>We’ll build you a free preview first, from the photos and details you’ve already posted. Like it? ${PRICE_LINE} Don’t like it? No charge.</p></div>
      ${compactForm({ source: 'ig', nameLabel: 'Instagram handle or business name', button: 'Get my free preview' })}
    </div>
    <div class="photo photo--tall">${img('tampa-bay-sunset-illustration', 'The Sunstead sunset over striped hills', { eager: true, sizes: '(min-width: 960px) 45vw, 100vw' })}</div>
  </div>
</section>

<section class="section section--alt" aria-labelledby="real-h">
  <div class="wrap">
    <div class="head"><h2 id="real-h">A client site, live now</h2></div>
    <div class="work-item">
      <div class="stack-4">
        <h3>Carone Care Maintenance</h3>
        <p>Pressure washing and home services in Fort Myers, Florida. Live and looked after by Sunstead.</p>
        <p><a class="text-link" href="https://caronecarellc.com" target="_blank" rel="noopener">See the Carone Care site<span class="visually-hidden"> (opens in a new tab)</span></a></p>
      </div>
      <a class="shot" href="https://caronecarellc.com" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true">${img('carone-care-maintenance-website', 'The Carone Care Maintenance website home page', { sizes: '(min-width: 960px) 55vw, 100vw' })}</a>
    </div>
  </div>
</section>

<section class="section" aria-labelledby="how-h">
  <div class="wrap">
    <div class="head"><h2 id="how-h">Three steps, no sales call</h2></div>
    <ol class="steps steps--row steps--row3">
      <li><div><h3>You send the form</h3><p>We look at your Instagram and your Google profile and build a preview of your site. It costs you nothing.</p></div></li>
      <li><div><h3>You see your site</h3><p>Yours, with your photos, services and prices. Tell us what to change and we’ll revise it. Two rounds are included.</p></div></li>
      <li><div><h3>You decide</h3><p>Want it live? Pay the build fee and choose your plan. Don’t want it? The preview goes away.</p></div></li>
    </ol>
  </div>
</section>

<section class="section section--alt" aria-labelledby="plans-h">
  <div class="wrap">
    <div class="head"><h2 id="plans-h">Three plans. Each one includes everything in the plan before it.</h2><p>Core and Autopilot start with a free month.</p></div>
    ${planCards()}
  </div>
</section>

<section class="section" aria-labelledby="faq-h">
  <div class="wrap faq-layout">
    <h2 id="faq-h">Questions before you start</h2>
    ${faqList(faq)}
  </div>
</section>`;
  return page({
    path: '/ig/', current: '',
    title: 'Your Shop, With a Real Website | Sunstead Studio',
    description: `See a free preview of your website, built from your Instagram. ${P.onePager} one-time for a one-pager, then your plan. Sunstead Studio, Tampa Bay.`,
    body,
    schema: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Free website preview', path: '/ig/' }]), faqSchema(faq)],
  });
}

export function igThanks() {
  const body = html`
<section class="page-hero page-hero--text page-hero--next" aria-labelledby="h1">
  <div class="wrap">
    <div class="page-hero__text">
      <h1 id="h1">Got it, your request is in</h1>
      <p class="lead">Thanks for sending that over. Nick replies within one business day: by email, or with a call if a phone number is all you left.</p>
    </div>
    <h2 class="visually-hidden">What happens next</h2>
    <ol class="steps steps--next">
      <li><div><h3>Nick looks at what you sent</h3><p>Your Instagram, your Google profile or your current site.</p></div></li>
      <li><div><h3>You get your preview or your findings</h3><p>A link to see your site on your phone, or what’s working and what needs fixing on the one you have.</p></div></li>
      <li><div><h3>You decide</h3><p>${PRICE_LINE} If it’s not for you, there’s no charge and no <span class="nowrap">follow-up</span> pitch.</p></div></li>
    </ol>
    <div class="btn-row">${btn('/plans/', 'See the plans', 'secondary')}<a class="btn btn--secondary" href="${INSTAGRAM}" rel="noopener">Follow on Instagram</a></div>
  </div>
</section>`;
  return page({ path: '/ig/thanks/', current: '', title: 'Request received | Sunstead Studio', description: 'Your request is in. Nick from Sunstead Studio replies within one business day.', body, noindex: true });
}
