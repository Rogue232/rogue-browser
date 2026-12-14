# Google review replies: the three drafts

Status: **waiting for the owner's approval.** A reply is posted on Google in the client's name, where
anyone can read it, so these texts need a sign-off before the Google reviews check is connected for a
real client. Nothing is ever posted by a machine: each draft waits in Owner view → Fleet → Google
reviews until the owner presses Approve, reads back exactly what will be posted, and confirms.

The code (`TEXTS` in `netlify/lib/gbp-replies.js`) must match this file word for word:
`tests/fleet-pods.test.js` fails when they differ. To change a text, change it here and in the code in
the same commit.

## How a draft is built

- **Which text:** 4 or 5 stars gets "Thanks". 3 stars gets "Middle". 1 or 2 stars gets "Low", and that
  review is also emailed to the studio inbox at once.
- **`{greeting}`** is the reviewer's first name and a comma ("Dana, "), when Google gives a plain first
  name. With no usable name the reply starts at the next word, with a capital letter.
- **`{sign}`** is the owner's first name and the business ("Carlo, Carone Care Maintenance"), or the
  business alone when no first name is on file.
- **Never in a draft:** anything about the job, a price, an offer, a discount, a promise, or a reason
  for what went wrong. A reply never asks for a review to be changed or removed.
- **The owner can edit the text** before approving. The confirmation shows the edited text, and that
  is what is posted. A reply is cut at 1,500 characters.
- **Only on a first look at a profile:** reviews older than 30 days get no draft. They are noted and
  left alone.
- A review that already has a reply on Google never gets a draft.

## 1. Thanks (4 or 5 stars)

Text: `{greeting}thank you for the review. We appreciate you taking the time. {sign}`

Example: "Dana, thank you for the review. We appreciate you taking the time. Carlo, Carone Care Maintenance"

## 2. Middle (3 stars)

Text: `{greeting}thank you for the feedback. If there is anything we could have done better, please get in touch with us directly so we can look at it. {sign}`

Example: "Thank you for the feedback. If there is anything we could have done better, please get in
touch with us directly so we can look at it. Lincoln Welding & Fabrication"

## 3. Low (1 or 2 stars)

Text: `{greeting}we are sorry to read this. Please get in touch with us directly so we can look into what happened. {sign}`

Example: "Dana, we are sorry to read this. Please get in touch with us directly so we can look into
what happened. Carlo, Carone Care Maintenance"

## Still to decide (owner)

- Whether Sunstead replies publicly in a client's name at all, or only drafts for the client to post.
  The client's say-so is needed either way before the first reply is posted for them.
- Whether a low review should get a reply from Sunstead, or always go to the client first.
