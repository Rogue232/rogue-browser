    { cat:'football', title:'Brock Purdy patch auto', tag:'RPA /99', from:'Football mixer', ph:'ph-pull-rpa' },
    { cat:'basketball', title:'Kyle Filipowski rookie auto', tag:'RC Auto', from:'NBA hobby box break', ph:'ph-pull-bkb-auto' },
    { cat:'football', title:'Dak Prescott Mosaic case hit', tag:'SSP', from:'NFL hobby box break', ph:'ph-pull-casehit', wide:true },
    { cat:'football', title:'Printing plate', tag:'1/1', from:'Sunday NFL break', ph:'ph-pull-plate' },
    { cat:'basketball', title:'Dual auto booklet', tag:'Booklet', from:'NBA mixer', ph:'ph-pull-booklet', wide:true },
  ];

  const STEPS = [
    { t:'Follow us on Whatnot', p:'Whatnot pings you the moment a stream starts.' },
    { t:'Claim a spot', p:'Pick a team or a pack spot and check out on Whatnot.' },
    { t:'Watch the rip', p:'The box is cut open on camera and every card is shown.' },
    { t:'Your cards ship', p:'Sleeved, top-loaded and mailed within 3 business days.' },
  ];

  const WHATNOT = 'https://www.whatnot.com/';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const pad = n => String(n).padStart(2, '0');

  // Eastern-time helpers: work in ET wall-clock via a shifted Date
  const etNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  function nextOccurrence(b, from) {
    const d = new Date(from);
    d.setHours(b.h, b.m, 0, 0);
    let add = (b.d - from.getDay() + 7) % 7;
    d.setDate(d.getDate() + add);
    if (d.getTime() + LIVE_MS <= from.getTime()) d.setDate(d.getDate() + 7);
    return d;
  }
  const fmtTime = (h, m) => `${((h + 11) % 12) + 1}${m ? ':' + pad(m) : ''}`;
  const ampm = h => (h >= 12 ? 'PM' : 'AM');
  function whenLabel(d, now) {
    const a = new Date(now); a.setHours(0,0,0,0);
    const b = new Date(d); b.setHours(0,0,0,0);
    const diff = Math.round((b - a) / 864e5);
    if (diff === 0) return 'Tonight';
    if (diff === 1) return 'Tomorrow';
    return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  }

  function slabBreak(b, now, main) {
    const when = nextOccurrence(b, now);
    const live = now >= when && now - when < LIVE_MS;
    const cat = b.cat.map(c => CATS[c]).join(' + ');
    return `<article class="slab${b.main || main ? ' is-main' : ''}">
      <div class="slab-label">
        <div class="sl-main"><span class="sl-cat">${cat}</span><h3 class="sl-title">${b.title}</h3><span class="sl-sub">${b.fmt}</span></div>
        <div class="sl-grade"><small>${live ? 'Live' : DAYS[b.d]}</small><b class="${live ? 'sm' : ''}">${live ? 'Now' : fmtTime(b.h, b.m) + ampm(b.h).slice(0,1)}</b></div>
      </div>
      <div class="slab-window">
        <div class="sw-row">
          <div><p class="sw-time">${fmtTime(b.h, b.m)}<span>${ampm(b.h)} ET</span></p><p class="sw-when">${live ? 'Live now on Whatnot' : whenLabel(when, now)}</p></div>
          <div class="break-photo ph-${b.photo}" role="img" aria-label="${b.photoAlt}"></div>
        </div>
        <p class="sw-detail">${b.detail}</p>
        <a class="btn btn-line" href="${WHATNOT}" target="_blank" rel="noopener">${live ? 'Join the stream' : 'Get notified'}</a>
      </div>
    </article>`;
  }

  function slabPull(p) {
    const pic = p.img
      ? `<img class="pull-img" src="${p.img}" alt="${p.title}" width="${p.w}" height="${p.h}" loading="lazy" style="height:auto">`
      : `<div class="pull-photo ${p.ph}${p.wide ? ' wide' : ''}" role="img" aria-label="${p.title}"></div>`;
    return `<article class="slab">
      <div class="slab-label">
        <div class="sl-main"><span class="sl-cat">${CATS[p.cat]}</span><h3 class="sl-title">${p.title}</h3><span class="sl-sub">${p.from}</span></div>
        <div class="sl-grade"><small>Hit</small><b class="sm">${p.tag}</b></div>
      </div>
      <div class="slab-window pull-window">${pic}<p class="pull-cap">Pulled live on stream</p></div>
    </article>`;
  }

  // ---------- render ----------
  function renderSchedule(filter) {
    const now = etNow();
    const list = BREAKS.filter(b => filter === 'all' || b.cat.includes(filter))
      .map(b => ({ b, t: nextOccurrence(b, now) })).sort((x, y) => x.t - y.t);
    $('#scheduleGrid').innerHTML = list.map(x => slabBreak(x.b, now)).join('');
    $('#breakCount').textContent = `${list.length} break${list.length === 1 ? '' : 's'} this week`;
    $$('[data-filter]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.filter === filter)));
  }
  function renderNext() {
    const now = etNow();
    $('#nextBreaks').innerHTML = Object.keys(CATS).map(c => {
      const b = BREAKS.filter(x => x.cat.length === 1 && x.cat[0] === c)
        .map(x => ({ x, t: nextOccurrence(x, now) })).sort((p, q) => p.t - q.t)[0].x;
      return slabBreak(b, now);
    }).join('');
  }
  function renderPulls(filter) {
    const list = PULLS.filter(p => filter === 'all' || p.cat === filter);
    $('#pullGrid').innerHTML = list.map(slabPull).join('');
    $$('[data-pfilter]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.pfilter === filter)));
  }
  $('#pullMarquee').innerHTML = PULLS.map(slabPull).join('') + PULLS.map(slabPull).join('').replace(/<article class="slab">/g, '<article class="slab" aria-hidden="true">');
  $$('[data-steps]').forEach(ol => {
    ol.innerHTML = STEPS.map((s, i) => `<li><span class="step-n">${i + 1}</span><h3>${s.t}</h3><p>${s.p}</p></li>`).join('');
  });
  $$('[data-whatnot]').forEach(a => { a.href = WHATNOT; a.target = '_blank'; a.rel = 'noopener'; });

  // ---------- countdown ----------
  const MAIN = BREAKS.find(b => b.main);
  function tick() {
    const now = etNow();
    const when = nextOccurrence(MAIN, now);
    const live = now >= when;
    let ms = Math.max(0, when - now);
    const d = Math.floor(ms / 864e5); ms -= d * 864e5;
    const h = Math.floor(ms / 36e5); ms -= h * 36e5;
    const m = Math.floor(ms / 6e4); ms -= m * 6e4;
    const s = Math.floor(ms / 1e3);
    const set = (u, v) => $$(`[data-u="${u}"]`).forEach(el => { if (el.textContent !== v) el.textContent = v; });
    set('d', String(d)); set('h', pad(h)); set('m', pad(m)); set('s', pad(s));
    $$('[data-live-wrap]').forEach(w => w.classList.toggle('is-live', live));
    $$('[data-live-label]').forEach(el => { el.textContent = live ? 'Live now' : 'Next break'; });
    const nd = $('[data-next-day]'); if (nd) nd.textContent = live ? 'Live' : (d === 0 ? 'Today' : DAYS[when.getDay()]);
    const dc = $('[data-dock-clock]'); if (dc) dc.textContent = live ? 'Friday Main Event' : `Main event · ${d}d ${pad(h)}:${pad(m)}:${pad(s)}`;
  }
  tick(); setInterval(tick, 1000);
  window.__slabTick = tick;

  // ---------- router ----------
  function route() {
    const id = (location.hash || '#home').slice(1);
    const views = $$('[data-view]');
    const target = views.find(v => v.dataset.view === id) || views[0];
    views.forEach(v => { v.hidden = v !== target; });
    $$('[data-route]').forEach(a => { if (a.dataset.route === target.dataset.view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => { route(); const m = $('#main'); if (m) m.focus({ preventScroll: true }); });
  $$('[data-set-filter]').forEach(a => a.addEventListener('click', () => renderSchedule(a.dataset.setFilter)));
  $$('[data-filter]').forEach(b => b.addEventListener('click', () => renderSchedule(b.dataset.filter)));
  $$('[data-pfilter]').forEach(b => b.addEventListener('click', () => renderPulls(b.dataset.pfilter)));
  renderNext(); renderSchedule('all'); renderPulls('all'); route();

  // ---------- hero glint follows pointer ----------
  const hc = $('#heroCard');
  if (hc && matchMedia('(hover:hover)').matches) hc.addEventListener('pointermove', e => {
    const r = hc.getBoundingClientRect(); hc.style.setProperty('--gx', `${((e.clientX - r.left) / r.width) * 100}%`);
  });

  // ---------- sell / trade form ----------
  const form = $('#reqForm');
  const fields = { name: ['#f-name', '#e-name', 'Enter your name.'], contact: ['#f-contact', '#e-contact', 'Enter an email or phone number so we can reply.'], cards: ['#f-cards', '#e-cards', 'Tell us which cards you have.'] };
  form.addEventListener('submit', e => {
    e.preventDefault();
    let first = null;
    for (const k in fields) {
      const [fi, ei, msg] = fields[k]; const el = $(fi); const ok = el.value.trim() !== '';
      el.setAttribute('aria-invalid', String(!ok)); $(ei).textContent = ok ? '' : msg; if (!ok && !first) first = el;
    }
    if (first) { first.focus(); return; }
    const deal = $$('input[name="deal"]:checked', form).map(i => i.value).join(', ') || 'Not sure yet';
    const body = `Name: ${$('#f-name').value}\nContact: ${$('#f-contact').value}\nLooking to: ${deal}\nAsking / trade: ${$('#f-price').value || '—'}\n\nCards:\n${$('#f-cards').value}`;
    $('#reqText').textContent = body;
    $('#reqResult').hidden = false;
    if (!window.__noMailto) location.href = `mailto:buys@slabseason.com?subject=${encodeURIComponent('Sell / trade offer request')}&body=${encodeURIComponent(body)}`;
  });
  $('#copyBtn').addEventListener('click', async () => {
    const btn = $('#copyBtn'), label = btn.textContent;
    try { await navigator.clipboard.writeText($('#reqText').textContent); btn.textContent = 'Copied'; }
    catch { btn.textContent = 'Select the text above to copy'; }
    setTimeout(() => { btn.textContent = label; }, 2000);
  });
})();
</script>
</body>
</html>
