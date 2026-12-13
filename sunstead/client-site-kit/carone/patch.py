#!/usr/bin/env python3
"""Patch Carone Care's live page (one self-contained index.html) so the quote form really sends.

  python3 -I patch.py <live index.html> <output dir>

Every replacement must match exactly once, or the script stops and writes nothing. The design, the
photos and the copy stay as they are; this changes only:
  1. the quote form posts to Netlify Forms as `carone-quote` (the name form-forward routes on)
  2. the wording that said nothing is sent
  3. the contact consent line above the button, linking /privacy/
  4. the Google tag for the client's own GA4 property, plus a page_view per menu page (hash routes)
  5. the footer's privacy link and "Site by Sunstead Studio" credit
"""
import os, sys

GA_ID = "G-FG87ZVBRTR"
FORM = "carone-quote"
src, out = sys.argv[1], sys.argv[2]
html = open(src, encoding="utf-8").read()

def swap(old, new, count=1):
    global html
    found = html.count(old)
    if found != count:
        sys.exit(f"STOP: expected {count} match(es), found {found}: {old[:70]!r}")
    html = html.replace(old, new)

# 4. Google tag (first thing after the description, before the big style block)
swap('<link rel="preconnect" href="https://fonts.googleapis.com" />',
     '<!-- Google tag (gtag.js) -->\n'
     f'<script async src="https://www.googletagmanager.com/gtag/js?id={GA_ID}"></script>\n'
     '<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}'
     f'gtag("js",new Date());gtag("config","{GA_ID}");</script>\n'
     '<link rel="preconnect" href="https://fonts.googleapis.com" />')

# small additions to the site's own stylesheet
swap('.form-note{color:var(--muted);font-size:.88rem;margin:14px 0 0;text-align:center}',
     '.form-note{color:var(--muted);font-size:.88rem;margin:14px 0 0;text-align:center}\n'
     '.form-consent{color:var(--muted);font-size:.9rem;line-height:1.5;margin:4px 0 18px}\n'
     '.form-consent+.btn{margin-top:0}\n'
     '.form-consent a,.f-small a{color:inherit;text-decoration:underline;text-underline-offset:3px}\n'
     '.f-small a{display:inline-flex;align-items:center;min-height:44px}\n'
     '.f-small a:hover{color:#fff}\n'
     '.f-small .sep{margin-inline:10px;opacity:.5}\n'
     '.ok-banner.bad{background:#fdecec}\n'
     '.ok-banner.bad svg{display:none}\n'
     '.btn[disabled]{opacity:.65;cursor:progress}\n'
     '.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}')

# 1. the form posts for real
swap('<form class="quote rv" id="quoteForm" novalidate style="--d:.12s">',
     f'<form class="quote rv" id="quoteForm" name="{FORM}" method="POST" data-netlify="true" '
     'netlify-honeypot="bot-field" novalidate style="--d:.12s">\n'
     '        <p class="hp" aria-hidden="true"><label>Leave this empty <input name="bot-field" tabindex="-1" autocomplete="off" /></label></p>')

# 2. truthful wording
swap('Your request is ready — copy it below and send it over.</div>',
     '<span id="okText">Your request was sent. We&#39;ll be in touch about your quote.</span></div>')
swap('<button class="btn" type="submit">Prepare My Quote Request <svg',
     # 3. consent line, directly above the button
     '<p class="form-consent">By submitting, you agree Carone Care Maintenance may contact you about your request. '
     '<a href="/privacy/">Privacy policy</a></p>\n'
     '        <button class="btn" type="submit" id="sendBtn"><span id="sendText">Send My Quote Request</span> <svg')
swap('\n        <p class="form-note">This builds a ready-to-send summary of your request on this page — nothing is sent automatically.</p>', '')
swap('<p class="lbl">Your request</p>', '<p class="lbl">What you sent</p>')
swap('Your request is prepared right here — copy it and send it to Carone Care Maintenance however you normally reach us.',
     'Your request goes straight to Carone Care Maintenance.')
swap('note.textContent="Copied — paste it into a text or email to Carone Care Maintenance and hit send."',
     'note.textContent="Copied. Keep it for your records."')

# 1. the submit handler: validate, send, then confirm (or say plainly that it didn't send)
swap('''    document.getElementById("requestText").textContent=lines.join("\\n");
    document.getElementById("requestOut").classList.add("show");
    document.getElementById("okBanner").classList.add("show");
    document.getElementById("copyNote").textContent="";
    document.getElementById("requestOut").scrollIntoView({behavior:reduce?"auto":"smooth",block:"nearest"});
  });''',
     '''    if(form.getAttribute("data-busy"))return;
    var out=document.getElementById("requestOut"),banner=document.getElementById("okBanner"),okText=document.getElementById("okText"),btn=document.getElementById("sendBtn"),btnText=document.getElementById("sendText");
    document.getElementById("requestText").textContent=lines.join("\\n");
    document.getElementById("copyNote").textContent="";
    out.classList.remove("show");banner.classList.remove("show");banner.classList.remove("bad");
    form.setAttribute("data-busy","1");btn.disabled=true;btnText.textContent="Sending…";
    var data=new URLSearchParams(new FormData(form));
    data.set("form-name","''' + FORM + '''");
    function finish(ok){
      form.removeAttribute("data-busy");btn.disabled=false;btnText.textContent="Send My Quote Request";
      okText.textContent=ok?"Your request was sent. We'll be in touch about your quote.":"That didn't send. Check your connection and try again.";
      banner.classList.toggle("bad",!ok);banner.classList.add("show");
      if(ok){out.classList.add("show");form.reset()}
      banner.scrollIntoView({behavior:reduce?"auto":"smooth",block:"center"});
    }
    fetch("/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:data.toString()}).then(function(r){finish(r.ok)},function(){finish(false)});
  });
  /* ---------- Visit counts: one page view per menu page ---------- */
  window.addEventListener("hashchange",function(){
    if(typeof gtag==="function")gtag("event","page_view",{page_location:location.href,page_title:document.title});
  });''')

# 5. footer: privacy link and the studio credit
swap('<p class="f-small">Before &amp; after photos on this site are illustrative examples.</p>',
     '<p class="f-small">Before &amp; after photos on this site are illustrative examples.</p>\n'
     '        <p class="f-small"><a href="/privacy/">Privacy policy</a><span class="sep" aria-hidden="true">·</span>'
     '<a href="https://sunsteadstudio.com">Site by Sunstead Studio</a></p>')

os.makedirs(os.path.join(out, "privacy"), exist_ok=True)
open(os.path.join(out, "index.html"), "w", encoding="utf-8").write(html)
here = os.path.dirname(os.path.abspath(__file__))
priv = open(os.path.join(here, "privacy.html"), encoding="utf-8").read()
open(os.path.join(out, "privacy", "index.html"), "w", encoding="utf-8").write(priv)
print("patched:", os.path.join(out, "index.html"), len(html), "chars; privacy page written")
