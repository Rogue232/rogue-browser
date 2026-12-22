// The six views. All words come from content.json.
import { esc, img, cap, heroPicture, isTodo, ownerNote, time12, longDate, addressLines } from './layout.mjs';
import { brickPatch, plant, archWindow, lamp, crossRow, bow, ladder, fireplace, cornerScene, muralScene, logoMark } from './art.mjs';

/* ---------- small shared pieces ---------- */

const honeypot = `<div class="hp" aria-hidden="true"><label>Leave this field empty <input type="text" name="company" tabindex="-1" autocomplete="off"></label></div>`;

function field({ id, name, label, type = 'text', autocomplete, required = true, textarea = false, inputmode }) {
  const common = `id="${id}" name="${name}"${required ? ' required' : ''}${autocomplete ? ` autocomplete="${autocomplete}"` : ''} aria-describedby="${id}-error"`;
  const control = textarea
    ? `<textarea ${common} rows="4" autocomplete="off"></textarea>`
    : `<input ${common} type="${type}"${inputmode ? ` inputmode="${inputmode}"` : ''}${type === 'email' ? ' spellcheck="false" autocapitalize="off"' : ''}>`;
  return `<div class="field">
    <label for="${id}">${esc(label)}</label>
    ${control}
    <p class="field__error" id="${id}-error" hidden></p>
  </div>`;
}

function formShell(c, { type, id, inner, button, success, cls = '' }) {
  return `<form class="form ${cls}" id="${id}" action="${c.forms.endpoint}" method="post" data-lead data-success="${esc(success)}">
    <input type="hidden" name="type" value="${type}">
    ${honeypot}
    ${inner}
    <button class="btn" type="submit">${esc(button)}</button>
    <p class="form__status" role="status" aria-live="polite"></p>
  </form>`;
}

function newsletterForm(c, id = 'newsletter') {
  const f = c.forms.newsletter;
  return formShell(c, {
    type: 'newsletter',
    id,
    cls: 'form--line',
    inner: field({ id: `${id}-email`, name: 'email', label: f.emailLabel, type: 'email', autocomplete: 'email', inputmode: 'email' }),
    button: f.button,
    success: f.success,
  });
}

function eventForm(c) {
  const f = c.forms.event;
  const boxes = c.events.kinds
    .map(
      (k) => `<label class="check"><input type="checkbox" name="interests" value="${esc(k.name)}"> <span>${esc(k.name)}</span></label>`
    )
    .join('');
  return formShell(c, {
    type: 'event',
    id: 'event-interest',
    inner: `${field({ id: 'event-name', name: 'name', label: f.nameLabel, autocomplete: 'name' })}
    ${field({ id: 'event-email', name: 'email', label: f.emailLabel, type: 'email', autocomplete: 'email', inputmode: 'email' })}
    <fieldset class="checks"><legend>${esc(f.interestsLegend)}</legend>${boxes}</fieldset>
    ${field({ id: 'event-note', name: 'message', label: f.noteLabel, textarea: true, required: false })}`,
    button: f.button,
    success: f.success,
  });
}

function contactForm(c) {
  const f = c.forms.contact;
  return formShell(c, {
    type: 'contact',
    id: 'contact',
    inner: `${field({ id: 'contact-name', name: 'name', label: f.nameLabel, autocomplete: 'name' })}
    ${field({ id: 'contact-email', name: 'email', label: f.emailLabel, type: 'email', autocomplete: 'email', inputmode: 'email' })}
    ${field({ id: 'contact-message', name: 'message', label: f.messageLabel, textarea: true })}`,
    button: f.button,
    success: f.success,
  });
}

function hoursNow(c, { big = false } = {}) {
  return `<div class="now${big ? ' now--big' : ''}">
    ${archWindow({ cls: 'now__window' })}
    <p class="now__text"><span data-open-status>${esc(c.business.hours.summary)}</span></p>
  </div>`;
}

function marquee(c) {
  const row = (hidden) =>
    `<ul class="marquee__row"${hidden ? ' aria-hidden="true"' : ''}>${c.marquee
      .map((w, i) => `<li>${esc(w)}${crossMark(i)}</li>`)
      .join('')}</ul>`;
  return `<section class="marquee" aria-label="${esc(c.labels.marqueeLabel)}">
    <div class="marquee__track">${row(false)}${row(true)}</div>
    <button class="marquee__toggle" type="button" aria-pressed="false" data-pause="${esc(c.labels.marqueePause)}" data-play="${esc(c.labels.marqueePlay)}">${esc(c.labels.marqueePause)}</button>
  </section>`;
}

// the little cross painted along the top of the storefront, used as a separator
function crossMark(i = 0) {
  const flip = i % 2 ? -1 : 1;
  return `<svg class="cross-mark" viewBox="0 0 24 40" aria-hidden="true" focusable="false"><path d="M12 5V28q0 7 ${-6 * flip} 6M3 15h18" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function banner(c) {
  return `<aside class="banner" data-banner aria-label="${esc(c.labels.giftBanner)}">
    ${bow({ cls: 'banner__bow' })}
    <p>${esc(c.banner.text)} <a href="${c.banner.href}">${esc(c.banner.linkLabel)}</a></p>
  </aside>`;
}

function holidayTable(c) {
  const rows = c.business.holidayHours
    .map(
      (h) =>
        `<tr><th scope="row">${esc(h.name)}<span class="hol__date">${esc(longDate(h.date))}</span></th><td>${
           h.closed ? esc(c.labels.closed) : `${time12(h.open)} to ${time12(h.close)}`
        }</td></tr>`
    )
    .join('');
  return `<table class="hol"><caption class="visually-hidden">${esc(c.visit.holidayHeading)}</caption><tbody>${rows}</tbody></table>`;
}

/* ---------- home ---------- */

export function home(c) {
  const h = c.home;
  const b = c.business;
  const figures = {
    shelves: `<figure class="room__fig room__fig--wide"${cap('display-table')}>${img('display-table', c.photos.displayTable.alt, { sizes: '(min-width: 900px) 52vw, 100vw' })}</figure>`,
    counter: `<div class="room__counter">
        <figure class="room__fig room__fig--wide"${cap('pastries')}>${img('pastries', c.photos.pastries.alt, { sizes: '(min-width: 900px) 40vw, 100vw' })}</figure>
        <figure class="room__fig print print--drop"${cap('latte-shelves')}>${img('latte-shelves', c.photos.latteShelves.alt, { sizes: '335px' })}</figure>
      </div>`,
    fireplace: `<div class="room__fig room__fig--art">${fireplace({ label: esc(c.labels.fireplaceDrawing) })}</div>`,
    kids: `<figure class="room__fig room__fig--tall"${cap('kids-shelves')}>${img('kids-shelves', c.photos.kidsShelves.alt, { sizes: '(min-width: 900px) 540px, 80vw' })}</figure>`,
  };
  const rooms = h.inside
    .map(
      (r) => `<article class="room room--${r.key}">
      ${figures[r.key]}
      <div class="room__text reveal">
        <h3>${esc(r.heading)}</h3>
        <p>${esc(r.text)}</p>
        <a class="link" href="${r.href}">${esc(r.linkLabel)}</a>
      </div>
    </article>`
    )
    .join('');

  return `<section class="hero">
  <div class="hero__top">
    <div class="hero__copy">
      <h1 class="display">${esc(h.headline)}</h1>
      <p class="lede">${esc(h.lede)}</p>
    </div>
    <div class="hero__facts">
      ${hoursNow(c)}
      <p class="fact"><span class="fact__label">${esc(c.labels.hours)}</span>${esc(c.labels.everyDay)}, ${time12(b.hours.open)} to ${time12(b.hours.close)}</p>
      <p class="fact"><span class="fact__label">${esc(c.labels.findUs)}</span>${esc(b.street)}, <span class="nw">${esc(b.suite)}</span><br>${esc(b.neighborhood)}, ${esc(b.city)}</p>
      <a class="btn" href="${esc(b.mapsUrl)}" rel="noopener">${esc(c.labels.directions)}</a>
    </div>
  </div>
  <div class="hero__wall">
    <figure class="hero__photo">
      ${heroPicture(c.photos.hero.alt)}
    </figure>
    <figure class="hero__door"${cap('doors')}>${img('doors', c.photos.doors.alt, { sizes: '(min-width: 1500px) 21vw, 1px' })}</figure>
    <figure class="hero__corner"${cap('mural-corner')}>${img('mural-corner', c.photos.muralCorner.alt, { sizes: '(min-width: 2700px) 23vw, 1px' })}</figure>
    <div class="hero__ink" aria-hidden="true">
      ${lamp({ seed: 5 })}
      ${plant('aloe', { pedestal: true, seed: 17 })}
      ${brickPatch({ w: 300, h: 150, shape: 'cornerBL', seed: 44 })}
      ${plant('shrub', { pedestal: true, seed: 29 })}
      ${brickPatch({ w: 360, h: 120, shape: 'scatter', seed: 52 })}
      ${plant('cactus', { pedestal: true, seed: 14 })}
    </div>
  </div>
</section>

${banner(c)}

<section class="inside wrap" aria-labelledby="inside-h">
  <div class="inside__head">
    <h2 class="display-2" id="inside-h">${esc(h.insideHeading)}</h2>
    <div class="inside__art" aria-hidden="true">${cornerScene({ kind: 'shrub', seed: 41, side: 'right' })}</div>
  </div>
  <div class="rooms">${rooms}</div>
</section>

${marquee(c)}

<section class="night" aria-labelledby="night-h">
  <div class="night__lamp" aria-hidden="true">${lamp()}</div>
  <div class="night__text">
    <h2 class="display-2" id="night-h">${esc(h.eventsHeading)}</h2>
    <p class="lede">${esc(h.eventsText)}</p>
    <a class="btn btn--light" href="/events/">${esc(h.eventsLinkLabel)}</a>
  </div>
  <div class="night__bricks" aria-hidden="true">${brickPatch({ w: 620, h: 164, shape: 'cornerBR', seed: 63 })}</div>
</section>

<section class="letter wrap" aria-labelledby="letter-h">
  <div class="letter__text">
    <h2 class="display-2" id="letter-h">${esc(h.newsletterHeading)}</h2>
    <p class="lede">${esc(h.newsletterText)}</p>
  </div>
  ${newsletterForm(c)}
</section>

<section class="find wrap" aria-labelledby="find-h">
  <figure class="find__photo"${cap('storefront')}>${img('storefront', c.photos.storefront.alt, { sizes: '(min-width: 900px) 40vw, 100vw' })}</figure>
  <div class="find__text">
    <h2 class="display-2" id="find-h">${esc(h.visitHeading)}</h2>
    <address class="big-address">${addressLines(c)}</address>
    <p>${esc(b.hours.summary)}. <a class="link" href="/visit/#holiday-hours">${esc(c.labels.holidayHours)}</a></p>
    <p class="find__actions"><a class="btn" href="${esc(b.mapsUrl)}" rel="noopener">${esc(c.labels.directions)}</a> <a class="link" href="/visit/">${esc(c.labels.planVisit)}</a></p>
  </div>
  <div class="find__art" aria-hidden="true">${plant('aloe', { pedestal: true, seed: 17 })}</div>
</section>`;
}

/* ---------- books ---------- */

export function books(c) {
  const k = c.books;
  const picks = k.picks
    .map((p, i) => {
      const empty = isTodo(p.title);
      return `<li class="pick${empty ? ' pick--empty' : ''}">
        ${
          empty
            ? `<p class="pick__title">${esc(k.pickPlaceholderTitle.replace('{n}', i + 1))}</p><p class="pick__by">${esc(k.pickPlaceholderText)}</p>`
            : `<p class="pick__title">${esc(p.title)}</p><p class="pick__author">${esc(p.author)}</p>${isTodo(p.note) ? '' : `<p class="pick__note">${esc(p.note)}</p>`}${
                isTodo(p.pickedBy) ? '' : `<p class="pick__by">${esc(k.pickedBy.replace('{name}', p.pickedBy))}</p>`
              }`
        }
      </li>`;
    })
    .join('');
  return `<section class="page-hero wrap">
  <div class="page-hero__copy">
    <h1 class="display">${esc(k.headline)}</h1>
    <p class="lede">${esc(k.intro)}</p>
  </div>
  <figure class="page-hero__photo"${cap('display-table')}>${img('display-table', c.photos.displayTable.alt, { sizes: '(min-width: 900px) 48vw, 100vw', eager: true })}</figure>
</section>

<section class="genres wrap" aria-labelledby="genres-h">
  <div class="genres__ladder" aria-hidden="true">${ladder()}</div>
  <div class="genres__list">
    <h2 class="label-h" id="genres-h">${esc(k.genresHeading)}</h2>
    <ul class="spines">${k.genres.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>
    <p class="lede">${esc(k.genresNote)}</p>
  </div>
  <div class="genres__art" aria-hidden="true">${plant('shrub', { pedestal: true, seed: 33 })}</div>
</section>

<section class="picks wrap" aria-labelledby="picks-h">
  <div class="picks__head">
    <h2 class="display-2" id="picks-h">${esc(k.picksHeading)}</h2>
    <p class="lede">${esc(k.picksIntro)}</p>
  </div>
  <ol class="pick-list">${picks}</ol>
  ${k.picks.some((p) => isTodo(p.title)) ? ownerNote(c, c.ownerNotes.picks) : ''}
</section>

<section class="nook wrap" id="childrens-nook" aria-labelledby="nook-h">
  <figure class="nook__photo"${cap('kids-shelves')}>${img('kids-shelves', c.photos.kidsShelves.alt, { sizes: '(min-width: 900px) 30vw, 100vw' })}</figure>
  <div class="nook__text">
    <h2 class="display-2" id="nook-h">${esc(k.kidsHeading)}</h2>
    <p class="lede">${esc(k.kidsText)}</p>
    <a class="link" href="/events/">${esc(k.kidsLinkLabel)}</a>
  </div>
  <div class="nook__art" aria-hidden="true">${plant('sprout', { pedestal: true, seed: 23 })}</div>
</section>

<section class="gift" id="gift-wrapping" aria-labelledby="gift-h">
  ${bow({ cls: 'gift__bow' })}
  <div>
    <h2 class="display-2" id="gift-h">${esc(k.giftHeading)}</h2>
    <p class="lede">${esc(k.giftText)}</p>
  </div>
</section>`;
}

/* ---------- cafe ---------- */

export function cafe(c) {
  const k = c.cafe;
  const priced = k.menu.some((m) => !isTodo(m.price));
  const items = k.menu
    .map((m) => `<li><span class="menu__name">${esc(m.name)}</span>${isTodo(m.price) ? '' : `<span class="menu__dots" aria-hidden="true"></span><span class="menu__price">${esc(m.price)}</span>`}</li>`)
    .join('');
  return `<section class="page-hero page-hero--cafe">
  <div class="page-hero__copy">
    <h1 class="display">${esc(k.headline)}</h1>
    <p class="lede">${esc(k.intro)}</p>
  </div>
  <div class="cafe-prints">
    <figure class="print print--arch"${cap('latte-mural')}>${img('latte-mural', c.photos.latteMural.alt, { sizes: '(min-width: 900px) 335px, 44vw', eager: true })}</figure>
    <figure class="print print--drop"${cap('latte-shelves')}>${img('latte-shelves', c.photos.latteShelves.alt, { sizes: '(min-width: 900px) 335px, 40vw', eager: true })}</figure>
  </div>
</section>

<section class="menu wrap" aria-labelledby="menu-h">
  <div class="menu__list">
    <h2 class="label-h" id="menu-h">${esc(k.menuHeading)}</h2>
    <ul class="spines spines--menu${priced ? ' spines--priced' : ''}">${items}</ul>
    <p class="lede">${esc(k.menuNote)}</p>
    ${priced ? '' : ownerNote(c, c.ownerNotes.menu)}
  </div>
  <div class="menu__art" aria-hidden="true">${cornerScene({ kind: 'aloe', seed: 72, side: 'right' })}</div>
</section>

<section class="pastry wrap" aria-labelledby="pastry-h">
  <figure class="pastry__photo"${cap('pastries')}>${img('pastries', c.photos.pastries.alt, { sizes: '(min-width: 900px) 60vw, 100vw' })}</figure>
  <div class="pastry__text">
    <h2 class="display-2" id="pastry-h">${esc(k.pastryHeading)}</h2>
    <p class="lede">${esc(k.pastryText)}</p>
    <a class="link" href="/visit/">${esc(k.pastryLinkLabel)}</a>
  </div>
</section>`;
}

/* ---------- events ---------- */

export function events(c) {
  const k = c.events;
  const kinds = k.kinds
    .map(
      (e) => `<li class="kind">
      <h3>${esc(e.name)}</h3>
      <p>${esc(e.text)}</p>
      <p class="kind__when">${isTodo(e.when) ? esc(k.whenPlaceholder) : esc(e.when)}</p>
    </li>`
    )
    .join('');
  return `<section class="page-hero page-hero--events wrap">
  <div class="page-hero__copy">
    <h1 class="display">${esc(k.headline)}</h1>
    <p class="lede">${esc(k.intro)}</p>
  </div>
  <div class="page-hero__art" aria-hidden="true">${lamp()}${plant('shrub', { pedestal: true, seed: 29 })}</div>
</section>

<section class="plan wrap" aria-labelledby="plan-h">
  <div class="plan__kinds">
    <h2 class="label-h" id="plan-h">${esc(k.kindsHeading)}</h2>
    <ul class="kinds">${kinds}</ul>
    ${k.kinds.some((e) => isTodo(e.when)) ? ownerNote(c, c.ownerNotes.eventDates) : ''}
  </div>
  <div class="plan__form panel" id="rsvp">
    <h2 class="display-3">${esc(k.formHeading)}</h2>
    <p>${esc(k.formText)}</p>
    ${eventForm(c)}
  </div>
</section>

<section class="events-strip wrap" aria-label="${esc(c.labels.shopPhotos)}">
  <figure${cap('display-table')}>${img('display-table', c.photos.displayTable.alt, { sizes: '(min-width: 900px) 50vw, 100vw' })}</figure>
  <div class="events-strip__bricks" aria-hidden="true">${brickPatch({ w: 520, h: 132, shape: 'fromLeft', seed: 35 })}</div>
</section>`;
}

/* ---------- visit ---------- */

export function visit(c) {
  const k = c.visit;
  const b = c.business;
  return `<section class="page-hero page-hero--visit wrap">
  <div class="page-hero__copy">
    <h1 class="display">${esc(k.headline)}</h1>
    <p class="lede">${esc(k.intro)}</p>
  </div>
  <figure class="page-hero__photo"${cap('mural-street')}>${img('mural-street', c.photos.muralStreet.alt, { sizes: '(min-width: 1800px) 1024px, (min-width: 900px) 56vw, 100vw', eager: true })}</figure>
</section>

<section class="details wrap" aria-label="${esc(c.labels.addressAndHours)}">
  <div class="detail">
    <h2 class="label-h">${esc(k.addressHeading)}</h2>
    <address class="big-address">${addressLines(c)}</address>
    <p><a class="btn" href="${esc(b.mapsUrl)}" rel="noopener">${esc(c.labels.directions)}</a></p>
  </div>
  <div class="detail">
    <h2 class="label-h">${esc(k.hoursHeading)}</h2>
    <p class="big-address">${esc(c.labels.everyDay)}<br>${time12(b.hours.open)} to ${time12(b.hours.close)}</p>
    ${hoursNow(c)}
  </div>
  <div class="detail" id="holiday-hours">
    <h2 class="label-h">${esc(k.holidayHeading)}</h2>
    ${holidayTable(c)}
  </div>
  <div class="detail">
    <h2 class="label-h">${esc(k.parkingHeading)}</h2>
    ${isTodo(b.parking) ? `<p>${esc(k.parkingPending)}</p>${ownerNote(c, c.ownerNotes.parking)}` : `<p>${esc(b.parking)}</p>`}
  </div>
  <div class="detail">
    <h2 class="label-h">${esc(k.instagramHeading)}</h2>
    <p>${esc(k.instagramText)}</p>
    <p><a class="link" href="${esc(c.site.instagramUrl)}" rel="noopener">${esc(c.site.instagramHandle)}</a></p>
  </div>
</section>

<section class="contact wrap" aria-labelledby="contact-h">
  <div class="contact__photos">
    <figure${cap('storefront')}>${img('storefront', c.photos.storefront.alt, { sizes: '(min-width: 900px) 40vw, 100vw' })}</figure>
    <div class="contact__art" aria-hidden="true">${lamp({ seed: 8 })}</div>
  </div>
  <div class="contact__form panel">
    <h2 class="display-3" id="contact-h">${esc(k.formHeading)}</h2>
    <p>${esc(k.formText)}</p>
    ${contactForm(c)}
  </div>
</section>`;
}

/* ---------- our story ---------- */

export function story(c) {
  const k = c.story;
  return `<section class="page-hero page-hero--story wrap">
  <div class="page-hero__copy">
    <h1 class="display">${esc(k.headline)}</h1>
    <p class="lede">${esc(k.intro)}</p>
  </div>
  <div class="page-hero__logo">${logoMark({ label: esc(c.photos.logo.alt) })}</div>
</section>

<div class="mural-band" aria-hidden="true">${muralScene()}</div>

<section class="wall wrap" aria-labelledby="wall-h">
  <div class="wall__text">
    <h2 class="display-2" id="wall-h">${esc(k.muralHeading)}</h2>
    <p class="lede">${esc(k.muralText)}</p>
    ${ownerNote(c, k.muralTodo)}
  </div>
  <figure class="wall__photo"${cap('mural-corner')}>${img('mural-corner', c.photos.muralCorner.alt, { sizes: '(min-width: 900px) 52vw, 100vw' })}<figcaption>${esc(c.photos.muralCorner.caption)}</figcaption></figure>
  <figure class="wall__detail"${cap('doors')}>${img('doors', c.photos.doors.alt, { sizes: '(min-width: 900px) 640px, 100vw' })}</figure>
</section>

<section class="owner wrap" aria-labelledby="owner-h">
  <h2 class="display-2" id="owner-h">${esc(k.ownerHeading)}</h2>
  ${isTodo(k.ownerText) ? `<p class="lede">${esc(k.ownerPending)}</p>${ownerNote(c, k.ownerText)}` : `<p class="lede">${esc(k.ownerText)}</p>`}
</section>

<section class="closing" aria-labelledby="closing-h">
  <div class="closing__crosses" aria-hidden="true">${crossRow({ count: 30 })}</div>
  <h2 class="display" id="closing-h">${esc(k.closingHeading)}</h2>
  <p class="lede">${esc(k.closingText)}</p>
  <p><a class="btn" href="/visit/">${esc(c.labels.hoursAndDirections)}</a></p>
</section>`;
}

/* ---------- utility views ---------- */

export function thanks(c) {
  const t = c.system.thanks;
  return `<section class="page-hero page-hero--plain wrap">
  <div class="page-hero__copy">
    <h1 class="display">${esc(t.headline)}</h1>
    <p class="lede">${esc(t.text)}</p>
    <p><a class="btn" href="/">${esc(t.button)}</a></p>
  </div>
  <div class="page-hero__art" aria-hidden="true">${plant('shrub', { pedestal: true, seed: 12 })}</div>
</section>`;
}

export function notFound(c) {
  const t = c.system.notFound;
  return `<section class="page-hero page-hero--plain wrap">
  <div class="page-hero__copy">
    <h1 class="display">${esc(t.headline)}</h1>
    <p class="lede">${esc(t.text)}</p>
    <p><a class="btn" href="/">${esc(t.button)}</a></p>
  </div>
  <div class="page-hero__art" aria-hidden="true">${plant('cactus', { pedestal: true, seed: 14 })}</div>
</section>`;
}
