# Modules: what each plan adds to a client's site

One folder per plan. `client.json` says which plan a client is on (`tier`), and the build loads that
folder's `index.mjs`. A folder with no `index.mjs` is not built: a client set to that plan stops the
build with a plain message.

| Folder | Plan | State |
| --- | --- | --- |
| `lead_catch/` | Lead Catch | Built |
| `front_desk/` | Front Desk | Not built, see prompt 8 |
| `revenue_recovery/` | Revenue Recovery | Not built, see prompt 9 |

A higher plan includes everything in Lead Catch, so its `index.mjs` should start from
`export * from '../lead_catch/index.mjs'` and add its own parts. The templates only ever call the
functions a module exports; they never check the plan's name.
