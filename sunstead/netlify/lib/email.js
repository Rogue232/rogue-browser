// Sends transactional email through Resend. Default sender is Sunstead's
// hello@ address; form-lead alerts send from notifications@ instead (Nick,
// Dec 2, 2026) so automated alert volume never touches the human inbox's
// reputation. Reply-to on owner alerts is the customer, so the From change
// does not affect the owner's reply path.
const FROM = 'Sunstead Studio <hello@sunsteadstudio.com>';
const ALERT_FROM = 'Sunstead Studio <notifications@sunsteadstudio.com>';
const OWNER = 'hello@sunsteadstudio.com';

// Fleet Pause (Dec 6, 2026): while the owner has paused the fleet, outbound emails are held in the
// outbox and sent in order on resume. Alerts to the owner and form-lead alerts (sent from the
// alerts address) are never held. If the pause state can't be read, the email sends as before.
async function sendEmail(msg) {
  const fleet = require('./fleet');
  if (!fleet.isExempt(msg, { owner: OWNER, alertFrom: ALERT_FROM })) {
    let state = null;
    try { state = await fleet.pauseState(); } catch (e) { state = null; }
    if (state && state.paused) {
      const row = await fleet.hold(msg);
      return { held: true, id: row && row.id };
    }
  }
  return deliver(msg);
}

async function deliver({ to, subject, text, replyTo, from }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: from || FROM, to: Array.isArray(to) ? to : [to], subject, text, reply_to: replyTo || OWNER }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Email send failed (${res.status}): ${detail.slice(0, 200)}`);
  }
  return res.json();
}

// Quotes a client's or Sunstead's message inside a plain-text email (capped so emails stay short).
function quote(body) {
  const t = String(body || '').trim();
  const cut = t.length > 1500 ? `${t.slice(0, 1500)}…` : t;
  return cut.split('\n').map((l) => `> ${l}`).join('\n');
}

const siteUrl = () => (process.env.SITE_URL || 'https://sunsteadstudio.com').replace(/\/$/, '');

const templates = {
  welcomeFree(first, business) {
    return {
      subject: 'Welcome to Sunstead — you can look around',
      text: `Hi ${first},

Thanks for signing up${business ? ` for ${business}` : ''}. Your account is ready.

Right now you're in preview mode. You can look around your dashboard, edit your business details, and see exactly what each plan includes. Sending change requests unlocks once you pick a plan.

Open your dashboard: ${siteUrl()}/portal/dashboard.html

Plans are month-to-month and you can cancel anytime. Your domain and your content always stay yours.

Questions? Reply to this email or write to ${OWNER}.

— Sunstead Studio`,
    };
  },
  welcomePaid(first, plan) {
    return {
      subject: `You're live — welcome to ${plan}`,
      text: `Hi ${first},

Your ${plan} plan is active. Thanks for trusting us with your website.

Your first request takes about a minute:
1. Sign in at ${siteUrl()}/portal/
2. Pick a request type (menu update, pricing change, product change, fix, or other)
3. Fill in the short form, attach a photo if it helps, and send it

You'll get an email when we start on it and again when it's done.

Questions? Reply to this email or write to ${OWNER}.

— Sunstead Studio`,
    };
  },
  requestConfirmation(first, title, id) {
    return {
      subject: `Got it: ${title}`,
      text: `Hi ${first},

We received your request and it's in your queue as Submitted.

Request: ${title}
Reference: ${id.slice(0, 8)}

You can follow it in your dashboard: ${siteUrl()}/portal/dashboard.html
We'll email you when it moves to In progress and when it's Done.

— Sunstead Studio`,
    };
  },
  statusChange(first, title, status, id) {
    const words = { in_progress: 'In progress', done: 'Done', submitted: 'Submitted', preview_ready: 'Preview ready', approved: 'Approved' };
    const lines = {
      done: 'It\'s done and live on your site.',
      in_progress: 'We\'ve started working on it.',
      preview_ready: 'Your preview is ready. Open your dashboard to look it over, then approve it or ask for tweaks.',
      approved: 'It\'s approved, and we\'re putting it live.',
      submitted: 'It\'s back in the queue.',
    };
    const line = lines[status] || lines.submitted;
    return {
      subject: `${words[status] || status}: ${title}`,
      text: `Hi ${first},

Your request "${title}" is now ${words[status] || status}.
${line}

${id ? `Open the request: ${siteUrl()}/portal/dashboard.html#/requests/${id}` : `See your dashboard: ${siteUrl()}/portal/dashboard.html`}

— Sunstead Studio`,
    };
  },
  ownerNewRequest(business, title, type, email, id) {
    return {
      subject: `New request from ${business}: ${title}`,
      text: `${business} (${email}) sent a new request.

Type: ${type}
Title: ${title}
Reference: ${id}

Open the admin view: ${siteUrl()}/portal/admin.html`,
    };
  },
  ownerNewSignup(r) {
    const business = r.business_name || '(no business name)';
    return {
      subject: `New signup: ${business}`,
      text: `A new account just signed up.\n\nBusiness: ${business}\nName: ${r.owner_first_name || ''}\nEmail: ${r.email}\nPhone: ${r.phone || ''}\nDomain: ${r.domain || ''}\nAccount type: ${r.account_type || ''}\n\nOpen the admin view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // ---- Phase 2: request threads, previews, messages, files, the Portal add-on ----
  ownerRequestComment(business, email, title, body, id) {
    return {
      subject: `${business} commented: ${title}`,
      text: `${business} (${email}) wrote on "${title}":

${quote(body)}

Reply in the admin view: ${siteUrl()}/portal/admin.html#r-${id}`,
      replyTo: email,
    };
  },
  clientRequestReply(first, title, body, id) {
    return {
      subject: `Sunstead replied: ${title}`,
      text: `Hi ${first},

We left a note on your request "${title}":

${quote(body)}

Reply from your dashboard: ${siteUrl()}/portal/dashboard.html#/requests${id ? `/${id}` : ''}

— Sunstead Studio`,
    };
  },
  ownerPreviewApproved(business, email, title, note, id) {
    return {
      subject: `Approved by ${business}: ${title}`,
      text: `${business} (${email}) approved the preview for "${title}".${note ? `\n\nTheir note:\n${quote(note)}` : ''}

Put it live, then mark it Done: ${siteUrl()}/portal/admin.html#r-${id}`,
      replyTo: email,
    };
  },
  ownerPreviewTweaks(business, email, title, note, id) {
    return {
      subject: `Tweaks requested by ${business}: ${title}`,
      text: `${business} (${email}) asked for tweaks to the preview for "${title}":

${quote(note)}

The request is back In progress: ${siteUrl()}/portal/admin.html#r-${id}`,
      replyTo: email,
    };
  },
  ownerNewMessage(business, email, body) {
    return {
      subject: `New message from ${business}`,
      text: `${business} (${email}) sent you a message:

${quote(body)}

Reply in the admin view: ${siteUrl()}/portal/admin.html`,
      replyTo: email,
    };
  },
  clientNewMessage(first, body) {
    return {
      subject: 'New message from Sunstead',
      text: `Hi ${first},

${quote(body)}

Reply from your dashboard: ${siteUrl()}/portal/dashboard.html#/messages

— Sunstead Studio`,
    };
  },
  clientNewFiles(first, names) {
    const list = names.slice(0, 10).map((n) => `- ${n}`).join('\n') + (names.length > 10 ? `\n- and ${names.length - 10} more` : '');
    return {
      subject: names.length === 1 ? `New file from Sunstead: ${names[0]}` : `${names.length} new files from Sunstead`,
      text: `Hi ${first},

We added ${names.length === 1 ? 'a file' : 'files'} to your Files:
${list}

Open them in your dashboard: ${siteUrl()}/portal/dashboard.html#/files

— Sunstead Studio`,
    };
  },
  addonActive(first) {
    return {
      subject: 'Portal Management is active',
      text: `Hi ${first},

Thanks — your Portal Management add-on is active. We'll be in touch to start building your client portal, and we'll host and run it for you from there.

You can see it on the Billing page of your dashboard: ${siteUrl()}/portal/dashboard.html#/billing

— Sunstead Studio`,
    };
  },
  // "Email me this snapshot" from the owner view. lines: key numbers; items: what needs attention.
  ownerSnapshot(lines, items) {
    const day = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const todo = items.length
      ? items.slice(0, 15).map((i) => `- ${i.title} (${i.detail})`).join('\n') + (items.length > 15 ? `\n- and ${items.length - 15} more` : '')
      : 'Nothing needs attention.';
    return {
      subject: `Sunstead snapshot — ${day}`,
      text: `${lines.join('\n')}

Needs attention:
${todo}

Open the owner view: ${siteUrl()}/portal/admin.html`,
    };
  },
  // ---- Form forwarding (client-site Netlify Forms -> owner inbox, instantly) ----
  // fieldLines is a pre-rendered "Label: value" block built by form-forward.js.
  // opts.links (Autopilot businesses only): signed WON / LOST / JOB DONE links, added below the reply
  // line. Without them the alert is exactly what it always was.
  formLeadOwner(submitterName, fieldLines, opts) {
    const links = opts && opts.links;
    const tapBlock = links ? `

When you know how this one went, tap one:
WON: ${links.won}
LOST: ${links.lost}
JOB DONE (sends the customer a review request): ${links.done}
Won, Lost or Job done stops the automatic follow-ups.` : '';
    return {
      from: ALERT_FROM,
      subject: `New quote request from your website${submitterName ? ` — ${submitterName}` : ''}`,
      text: `A new request just came in from the quote form on your website.

${fieldLines}

You can reply to this email to reach the customer directly.${tapBlock}

— Sunstead Studio (we keep your website working; this alert is part of it)`,
    };
  },
  formLeadCopy({ business, formName, fieldLines, test = false, known = true }) {
    if (test) {
      return {
        from: ALERT_FROM,
        subject: `[TEST-SWEEP] Form probe — ${business || formName || 'unknown form'}`,
        text: `Scheduled health probe (tagged TEST-SWEEP) for the "${formName}" form${business ? ` (${business})` : ''}. It was NOT forwarded to the owner.

${fieldLines}

If this email arrived, the form path works end to end. The Sweep verifies arrival within the hour; a missing probe is a Now-tier alert.`,
      };
    }
    return {
      from: ALERT_FROM,
      subject: `Form forward copy: ${business || 'Unknown form'} (${formName || 'no form name'})`,
      text: `Sunstead copy — a submission on the "${formName}" form${business ? ` for ${business}` : ''} was ${known ? 'forwarded to the owner' : 'NOT forwarded: no owner is configured for this form — add a row to netlify/lib/form-owners.js'}.

${fieldLines}`,
    };
  },
  // ---- Demo phone line (Retell): one summary per answered call, to hello@ ----
  demoCallSummary(c) {
    const mins = Math.floor((c.durationMs || 0) / 60000), secs = Math.round(((c.durationMs || 0) % 60000) / 1000);
    const pretty = (p) => { const d = String(p || '').replace(/\D/g, ''); const n = d.length === 11 && d[0] === '1' ? d.slice(1) : d; return n.length === 10 ? `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}` : (p || ''); };
    const line = (label, v) => (v ? `${label}: ${v}\n` : '');
    const transcript = String(c.transcript || '').trim();
    // A five-minute call runs about 5,000 characters; the cap only guards against a runaway payload.
    const cut = transcript.length > 20000 ? `${transcript.slice(0, 20000)}\n[…transcript continues in Retell]` : transcript;
    return {
      from: ALERT_FROM,
      subject: `${c.tag === 'Complaint' ? 'COMPLAINT: ' : ''}Demo line call: ${c.name || 'caller didn’t give a name'} (${c.tag})`,
      text: `A call to the Sunstead demo line just ended.

Caller: ${c.name || 'not given'}
Phone: ${c.phone ? pretty(c.phone) : 'not given'}${c.callerId ? ` (caller ID ${pretty(c.callerId)})` : ''}
Email: ${c.email ? `${c.email}${c.emailConfirmed ? ' (spelled back and confirmed)' : ' (not confirmed)'}` : 'not given'}
What they wanted: ${c.wanted || 'not recorded'}
Tag: ${c.tag}
Duration: ${mins}m ${secs}s${c.ended ? ` (ended: ${c.ended})` : ''}
Transcript: ${c.transcriptUrl || 'not available'}

${line('Interested in', c.interest)}${line('Trade', c.trade)}${line('Town', c.town)}${line('Has a website now', c.hasWebsite)}${line('Missed calls or quote requests a week', c.missedPerWeek)}${line('One job is worth', c.jobValue)}${line('Plan talked about', c.planDiscussed)}${c.summary ? `\nSummary: ${c.summary}\n` : ''}${cut ? `\nTranscript:\n${cut}\n` : ''}
Reply to the caller by email. The agent told them Nick follows up by email; it never promises a callback.`,
    };
  },
  ownerPaymentUnmatched(email, amount, mode) {
    return {
      subject: 'Payment needs matching to an account',
      text: `A Stripe payment (${mode}, $${(amount / 100).toFixed(2)}) came in from ${email || 'an unknown email'} and didn't match an account.

Link it in the admin view: ${siteUrl()}/portal/admin.html`,
    };
  },
};

module.exports = { sendEmail, deliver, templates, OWNER, ALERT_FROM, siteUrl };
