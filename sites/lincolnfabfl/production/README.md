# lincolnfabfl.com — production files

The live site (from deploy 6b19b7cc, Dec 9) was built outside this repo. These are its served files with the
Dec 12 inner-page cleanup applied, as deployed in 6b1cabee6741b44c6ef9dd95, then the wide-screen layout fix in 6b1cae297b9bffef622e0165, then revised in 6b1cb0b0cbfc849975339b57 to one centered 1800px container (header, hero and sections share its edges).

- `_redirects` and `_headers` are not here: Netlify doesn't serve them, so the deploy reused the stored copies by hash.
- The contact forms carry `data-netlify="true"` (Netlify strips it from the HTML it serves).
