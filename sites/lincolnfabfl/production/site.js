// Lincoln Welding & Fabrication — menu + legacy hash links. No tracking, no form tricks.
(() => {
  const root = document.documentElement;
  const btn = document.querySelector('.menu-btn');
  const sheet = document.getElementById('menu');
  const label = btn && btn.querySelector('.menu-label');

  // Old single-file site used #/services, #/quote … — send those to the real pages.
  const legacy = { '#/': '/', '#/services': '/services/', '#/work': '/work/', '#/about': '/about/',
    '#/quote': '/contact/', '#/contact': '/contact/', '#/crew': '/contact/crew/', '#/subcontractors': '/contact/subcontractors/' };
  const h = location.hash.replace(/\/$/, '') || '';
  if (h.startsWith('#/') && legacy[h] && legacy[h] !== location.pathname) location.replace(legacy[h]);

  // Forms: warn before leaving a half-filled form; lock the button once a valid form is sent
  // (native validation runs first, so this only fires on a real submit). Re-enable on back/forward.
  let dirty = false, sending = false;
  document.querySelectorAll('form[data-netlify], form[name^="lincoln-"]').forEach((f) => {
    f.addEventListener('input', () => { dirty = true; });
    f.addEventListener('submit', () => { sending = true; const b = f.querySelector('[type=submit]'); if (b) { b.disabled = true; b.setAttribute('aria-busy', 'true'); } });
  });
  addEventListener('beforeunload', (e) => { if (dirty && !sending) { e.preventDefault(); e.returnValue = ''; } });
  addEventListener('pageshow', () => { sending = false; document.querySelectorAll('form [type=submit][disabled]').forEach((b) => { b.disabled = false; b.removeAttribute('aria-busy'); }); });


  // Header "Work With Us" menu: click to open, Escape / outside click / focus leaving closes it.
  document.querySelectorAll('.nav-more').forEach((wrap) => {
    const b = wrap.querySelector('.nav-more-btn');
    const set = (open) => b.setAttribute('aria-expanded', String(open));
    b.addEventListener('click', () => set(b.getAttribute('aria-expanded') !== 'true'));
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape' && b.getAttribute('aria-expanded') === 'true') { set(false); b.focus(); } });
    wrap.addEventListener('focusout', (e) => { if (!wrap.contains(e.relatedTarget)) set(false); });
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) set(false); });
  });

  if (!btn || !sheet) return;
  const focusables = () => [btn, ...sheet.querySelectorAll('a[href]')];

  function setOpen(open, returnFocus) {
    root.classList.toggle('menu-open', open);
    btn.setAttribute('aria-expanded', String(open));
    if (label) label.textContent = open ? 'Close' : 'Menu';
    sheet.toggleAttribute('inert', !open);
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) { const first = sheet.querySelector('a[href]'); first && first.focus({ preventScroll: true }); }
    else if (returnFocus) btn.focus({ preventScroll: true });
  }
  sheet.setAttribute('inert', '');
  btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true', true));
  sheet.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false, false); });
  document.addEventListener('keydown', (e) => {
    if (btn.getAttribute('aria-expanded') !== 'true') return;
    if (e.key === 'Escape') { setOpen(false, true); return; }
    if (e.key === 'Tab') {
      const f = focusables(); const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  matchMedia('(min-width: 60.01rem)').addEventListener('change', (m) => { if (m.matches) setOpen(false, false); });
})();
