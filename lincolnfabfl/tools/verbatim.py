# python3 -I tools/verbatim.py dist — every spec string must appear in its page's visible text
import re, html, sys
D = sys.argv[1]
def text(f):
    s = open(f'{D}/{f}', encoding='utf-8').read()
    m = re.search(r'<main.*?</main>', s, re.S).group(0)
    m = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', m, flags=re.S)
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', m)).split())
SPEC = {
'index.html': ["We build it, roof it, and trim it out.", "Commercial metal roofing and fabrication across five Gulf Coast counties.", "Request a quote",
 "Metal roofs & reroofs", "The main job. Tear-offs, new metal roofs, and leak repair, built for Florida sun, rain, and storms.",
 "New metal buildings", "What we do most: warehouse-type commercial buildings and shops, all sizes.",
 "Re-skins & wall panels", "New panels on an existing building, or wall panels hung to close in a new one.",
 "Insulation", "Installed with the building or roof job, by the same crew.",
 "Gutters & trim", "Gutters, trim, and flashing that keep water out and make the building look done.",
 "Welding, when a job needs it", "On-site welding for connections and repairs. Part of the work, not the whole job.",
 "From drawings to done", "Talk & Measure", "We review your plans or walk the site, talk through scope, and give you a straight, honest quote.",
 "Order the Metal", "The building package and metal come from our supplier company, ordered to your plans.",
 "Build & Install", "When the metal lands on site, our crew puts it up — frame, roof, panels, insulation, gutters, and trim.",
 "Finish & Stand Behind It", "We finish it out and stand behind the work — our name is on every building.",
 "Five counties, one crew", "Hillsborough · Pasco · Pinellas · Hernando · Manatee.", "Two ways in — pick your path",
 "Subcontractor Network", "Companies & independent crews — partner with us on projects in your county.",
 "Join the Crew", "Employment (W-2) — payroll positions on the main crew in Hillsborough County.",
 "Tell us what you're building", "Call (813) 927-1210"],
'services/index.html': ["Metal roofing, buildings & trim", "New metal buildings, re-skins, reroofs and metal roofs, insulation, gutters and trim.",
 "Full reroofs & tear-offs · New metal roof installation · Standing seam & panel systems · Leak & storm-damage repair",
 "Frame, eave struts & purlins · Warehouses & commercial buildings · Shops, barns & work buildings · Small to large structures",
 "Re-skins of existing buildings · Wall panel installation · Building close-in · Panel replacement",
 "Gutter installation · Trim & flashing work · Clean, tight finish details",
 "On-site welding as needed · Connections & repairs · Support for building & install work",
 "The metal comes from our supplier. The install is ours.", "Tell us what you're building", "Request a quote", "Call (813) 927-1210"],
'work/index.html': ["Our jobs, shot on site", "Every photo here is a Lincoln job: our buildings, our roofs, our crew.",
 "Finished Warehouse", "A charcoal metal warehouse, sheeted, trimmed out, and ready for work.",
 "Metal Building Under Construction", "Wall sheets going on over the red-iron frame of a large building.",
 "Interior Framing & Insulation", "Inside a nearly finished building — framing and insulated roof panels overhead.",
 "Steel Frame Going Up", "Red-iron frame and purlins going up beside an existing building.",
 "Metal Roof Work", "A finished white metal roof, seen from up top.",
 "Finished Shop Building", "A dark green metal building with two open bays, done and in use.", "Have a project like these?", "Call (813) 927-1210"],
'about/index.html': ["Family-owned. Florida-built.", "Putting up metal buildings on Florida's Gulf Coast since 1994. 100+ projects, 20 on the crew.",
 "Quality first", "Done right, or we make it right.", "Safety first", "Every crew, every site, every day.", "One crew, start to finish", "The crew that starts your job finishes it.",
 "Where the metal comes from", "The building package, panels, and metal come from an outside supplier company, ordered to your plans.",
 "Who puts it up", "Our crew physically builds the building, puts the roof on, and does the insulation, gutter, and trim work on site.",
 "Where we work", "Hillsborough", "Home base. Main crew — metal buildings, reroofs, and commercial work across Tampa and the county.",
 "Pasco", "Taking on new projects — metal buildings, roofing, wall panels, and trim installation.",
 "Pinellas", "Growing fast — commercial metal buildings, reroofs, and metal roofing.",
 "Hernando", "Expanding north — commercial roofing, reroofs, wall panels, and trim projects.",
 "Manatee", "Expanding south — building partnerships and taking on metal building and roofing work.",
 "Let's talk about your project", "Request a quote", "Call (813) 927-1210"],
'contact/index.html': ["Request a quote", "Contractors & owners welcome · Plans or no plans · Five-county coverage.", "(813) 927-1210", "Subcontractor Network →", "Join the Crew →", "Quick answers",
 "What's the difference between the Subcontractor Network and Join the Crew?", "The Subcontractor Network is for independent companies and crews who keep their own business and partner with us on projects in their county. Join the Crew is employment — W-2 payroll on Lincoln's main crew, based in Hillsborough County.",
 "Which areas do you serve?", "Hillsborough (home base), Pasco, Pinellas, Hernando, and Manatee counties — metal buildings, reroofs, metal roofing, wall panels, and gutter and trim work across Florida's Gulf Coast.",
 "Do you make the metal panels yourselves?", "No. The metal and building materials come from an outside supplier company. Lincoln's job is the install — our crew builds the building, puts the roof on, and does the gutter and trim work on site.",
 "Do you work with general contractors or directly with owners?", "Both. Contractors bring us in to build buildings and put on roofs, and business and property owners hire us directly for new metal buildings, reroofs, and metal roofs.",
 "How long has Lincoln been in business?", "Since 1994 — family-owned for more than 30 years, with a dedicated crew of 20 and 100+ completed projects."],
'contact/crew/index.html': ["Join the main crew", "W-2 payroll jobs on our main crew in Hillsborough County. Steady work, fair pay, team-first crew, room to grow.", "(813) 927-1210", "Own a company or crew? Partner as a subcontractor →", "Submit application"],
'contact/subcontractors/index.html': ["Partner as a subcontractor", "For licensed, insured crews who want metal building, roofing, and wall panel projects in our five counties.",
 "This path is for independent companies and crews — not individual job seekers.", "Your company", "(813) 927-1210", "Looking for a job instead? Join the Crew →", "Where crews are needed",
 "Hillsborough & Pasco — active demand for qualified crews on new projects now.", "Pinellas — growing fast; commercial metal buildings, reroofs, and roofing work.",
 "Hernando — expanding north; commercial roofing, reroofs, wall panels, and trim.", "Manatee — expanding south; partnerships with experienced crews ready for work.", "Send company profile"],
}
bad = 0
for f, strings in SPEC.items():
    t = text(f); miss = [x for x in strings if x not in t]
    print(f, 'OK' if not miss else 'MISSING', len(strings) - len(miss), '/', len(strings))
    for m in miss: print('   ✗', m); bad += 1
# order checks
t = text('contact/subcontractors/index.html'); print('subs note directly before "Your company":', t.find('This path is for independent') < t.find('Your company') < t.find('Company'))
t = text('services/index.html'); rows = re.findall(r'0[1-6] ', t); print('services numbered rows:', rows)
s = open(f'{D}/services/index.html').read(); blocks = re.findall(r'<li><div class="row"[^>]*>(.*?)</div></div></li>', s, re.S)
print('services detail line per row:', ['detail' in b for b in blocks])
sys.exit(1 if bad else 0)
