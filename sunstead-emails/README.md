# Sunstead client emails

| File | When it goes out | Approval |
| --- | --- | --- |
| `welcome-email.md` | Signup, client has no Google profile | Automatic |
| `welcome-email-has-gbp.md` | Signup, client already has a Google profile: we verify it and link the site | Automatic |
| `day-25.md` | Day 25 of service (leads / zero leads variants) | Automatic |
| `monthly-report.md` | First business day of the month (leads / zero leads variants) | Automatic |
| `upgrade-core-to-autopilot.md` | Only after a month with real leads, built on that client's number | Class 2: Nick approves each send |

Each file has front matter (job, when to send, approval, the one call to action, every variable) and then, per variant, a
subject, a preview and the body in a `text` block. Fill the `{placeholders}` from the client's record.

## Craft rules

- Every email has a subject line (40 to 60 characters, clear not clever, no dashes) and preview text (about 90 to 140
  characters) that doesn't repeat the subject.
- One job and ONE call to action per email. The welcome email's only action is "Start your Google profile (about 10
  minutes)", linking to the kit. Don't paste the kit into the email.
- 50 to 125 words. The monthly report may run longer, but its first line is the lead number. Short paragraphs, written
  for a phone.
- Zero leads shape: the number, then the one specific change we're making, then the date we'll check again. No apology
  paragraph, no "these things take time."
- Banned: "I hope this email finds you well," "Just checking in," "Great news!", "Feel free to reach out," "It's not X,
  it's Y," questions we answer ourselves, and dashes in subjects and previews.
- Every plan price comes from `{monthly_rate}`, the client's locked rate. Never type a price. Clients quoted $130 keep
  $130.

## Checking

`node check.mjs` checks every template here and exits 1 on any failure. It fills the placeholders with sample values to
measure lengths, then checks subject and preview length, dashes, the preview repeating the subject (3 words in a row),
banned phrases, apologies, question marks, typed prices, exactly one link, body word count, paragraphs over 45 words, and
that the monthly report opens with the lead number. Run it after any edit.
