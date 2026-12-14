# Google profile packs

One page per client that walks them through making (or claiming) their Google Business Profile on
**their own** Google account, verifying it with Google, and adding Sunstead as **Manager, never Owner**.
A client who signs in to the portal gets the same thing on their Home ("Google profile"); these pages
are for sending by email before, or instead of, the portal.

| File | Client | Still unanswered |
| --- | --- | --- |
| `lincoln-pack.html` | Lincoln Welding & Fabrication | the owning Google account, hours |
| `carone-pack.html` | Carone Care Maintenance | the owning Google account, phone, service areas, hours |

## Where the words come from

- The facts are in `netlify/lib/gbp-packs.js`, taken only from each client's live website on the date
  the pack says. Anything the site doesn't state is a question in "First, N answers we need from you",
  never a guess. Suggestions (the category, service-area instead of an address) say why they were
  suggested and that it is the client's call.
- The steps, Google's links and the fixed sentences (Manager not Owner, no fake reviews, the 30 to 60
  day expectation) are in `portal/lib/gbp-core.js`, the same file the portal uses.
- **Never edit the HTML here.** Change the facts or the wording in those two files, then run:

  ```
  node scripts/gbp-pack.cjs            # both
  node scripts/gbp-pack.cjs lincoln    # one
  ```

  `tests/gbp.test.js` fails if a committed page differs from what the generator writes.

## Sending one

1. Open the page in a browser and read it once. Attach the file to an email from the studio address
   (or print it to PDF). The page says "reply to the email this pack came with", so it has to travel
   with an email the client can reply to.
2. The client answers the questions at the top by reply. Put the answers in Owner view → the client →
   Google profile → **Start from the … pack**, then **Edit details**, tick "The client confirmed
   these exact details to me" only when they did, and save. Fix `netlify/lib/gbp-packs.js` too if the
   pack will be sent again.
3. The client does steps 1 to 5 on their own Google account. Google decides how they verify (video,
   phone, email or postcard) and only they can do it.
4. When the Manager invite reaches the studio's Google account, accept it there, then press **Confirm
   manager access** on the client's page and choose **Manager**. Choosing Owner is refused. Until that
   press, nothing says "managed".
5. Save the Place ID, the Maps link and the review link in the same panel. Add the review button, the
   map and `sameAs` to the client's site by hand, then mark "Website links to it now".

## Rules that hold on every pack

- A business that works at its customers' properties shows service areas and no street address.
- Real towns and counties only, no lists stuffed into the name or the description.
- No stock or illustrative photos on Google: the client's own jobs only. (Carone's website photos are
  illustrative, so that pack says so.)
- No review is ever written, bought or traded. The review link is for real customers.
- These pages carry no Google tag and are `noindex`. This folder is never in the deploy zip.
