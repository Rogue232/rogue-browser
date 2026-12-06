// Portal configuration. Loaded before every other portal script.
//
// PUBLIC VALUES ONLY. The Supabase URL and anon key are designed for browsers (Row Level
// Security controls access). NEVER put the service role key, a Stripe secret key, or any
// other secret in this file — it is downloaded by every visitor.
//
// Schema (everything except the two Supabase keys is optional; invalid values fall back to
// the defaults shown, so a typo can never take the portal down — see portal/lib/config-core.js):
//
//   SUPABASE_URL        string  Supabase → Project Settings → API → Project URL
//   SUPABASE_ANON_KEY   string  Supabase → Project Settings → API → anon public key
//   mode                'sunstead' | 'whitelabel'   Sunstead's own clients, or a business's own portal
//   brand.name          string  Full business name (page titles)               default 'Sunstead Studio'
//   brand.shortName     string  Short name (sidebar, breadcrumbs)              default 'Sunstead'
//   brand.logoUrl       string  https:// or /path image; empty = built-in mark default ''
//   brand.colors        { primary, accent, ink, surface, teal } as #RRGGBB    defaults: Sunstead palette
//   supportEmail        string  Where Help links go                           default 'hello@sunsteadstudio.com'
//   industry            'general' | 'detailing' | 'barbers' | 'med_spa' | 'food_drink' | 'home_services'
//                       | 'fitness' | 'retail' | 'bloggers' | 'professional'
//   terms.customer      string  What this portal calls its users, singular    default 'client'
//   terms.customers     string  …and plural                                   default 'clients'
//   modules             { overview, analytics, requests, billing, settings } true/false
//                       (overview is always on; billing exists only in 'sunstead' mode)
//   poweredBy           boolean Show "Powered by Sunstead Studio" (white-label mode only) default true
window.SUNSTEAD_CONFIG = {
  SUPABASE_URL: 'https://rfflmxrkkmbzueohdnja.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJmZmxteHJra21ienVlb2hkbmphIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ3NjAwMjMsImV4cCI6MjExMDMzNjAyM30.CJpAkAGre3AwEKWHXvIolEpIZTbG2BkkkG0tORICr3U',
  mode: 'sunstead',
  brand: {
    name: 'Sunstead Studio',
    shortName: 'Sunstead',
    logoUrl: '',
    colors: { primary: '#E86A2C', accent: '#F2C230', ink: '#292420', surface: '#FAF3E3', teal: '#2FB3A1' }
  },
  supportEmail: 'hello@sunsteadstudio.com',
  industry: 'general',
  terms: { customer: 'client', customers: 'clients' },
  modules: { overview: true, analytics: true, requests: true, billing: true, settings: true },
  poweredBy: true
};
