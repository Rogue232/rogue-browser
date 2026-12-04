---
template: welcome-email-has-gbp
job: Get manager access to the client's existing Google profile so we can verify it and link the site.
send: The day the client signs up, when they ALREADY have a Google profile. Otherwise send welcome-email.md.
approval: Automatic
cta: Add us as a manager (about 2 minutes), linking to the access guide. Never paste the steps into the email.
variables:
  first_name: Client's first name
  business_name: Business name as it appears on their Google profile
  preview_date: Date the client will see the first version of their site
  gbp_access_url: Link to our "add us as a manager" guide
  manager_email: The address the client adds as a manager
  plan_name: The client's plan
  monthly_rate: The client's locked monthly rate, from their record. Never type a number here.
  sender_name: Who the email is from
---

# Welcome (already has a Google profile)

**Subject:** Welcome to Sunstead: we'll connect your Google profile

**Preview:** You already have a profile, so there's nothing new to build. Give us access and we'll verify it and link it to your site.

```text
Hi {first_name},

Welcome to Sunstead. We're building your site now, and you'll see a first version by {preview_date}.

You already have a Google profile for {business_name}, so we won't start a new one. We'll verify it and link it to your new site, and you keep every review and your spot on Maps.

For that, we need manager access.

[Add us as a manager (about 2 minutes)]({gbp_access_url})

When it asks for an email, use {manager_email}.

Your plan: {plan_name}, {monthly_rate} a month.

{sender_name}
```
