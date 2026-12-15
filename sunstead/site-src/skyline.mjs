// The hero's horizon (owner, Dec 15, 2026): a low, flat ink silhouette of a small-town main street along the
// chrome line, and one early-80s regular-cab pickup parked at the end of it, facing the sunrise. Generic shapes only:
// no badge, no grille emblem, no maker's or model's name, nothing traced from a real truck or a real town.
//
// Units match the logo's own (the sun is 586 wide and stands 241 above the line), so the street keeps its
// size against the sun at every width. Ground is the bottom edge (y = 300), which sits on the chrome line.
// The street is two pieces that never touch the sun: the left one ends just short of the sun's left edge,
// the right one starts just past its right edge. Each runs far enough to reach the edge of a 3440px screen.
// Decorative: aria-hidden, no text, no links.

const INK = '#292420';

// one pole: a pole, a crossarm and three insulators, centred on x
const pole = (x, top = 112) =>
  `M${x - 3.5} 300V${top}h7V300Z` +
  `M${x - 25} ${top + 6}h50v6h-50Z` +
  `M${x - 21} ${top - 2}h4v8h-4Z M${x + 17} ${top - 2}h4v8h-4Z M${x - 2} ${top - 8}h4v6h-4Z`;
// a sagging wire between two points
const wire = (x1, x2, y = 112, sag = 30) => `<path d="M${x1} ${y}Q${(x1 + x2) / 2} ${y + sag * 2} ${x2} ${y}" fill="none" stroke="${INK}" stroke-width="2.2"/>`;
// a tree: a trunk and three round lobes
const tree = (x, r = 26) =>
  `M${x - 3} 300V${300 - r * 1.3}h6V300Z` +
  `M${x} ${300 - r * 2.4}a${r} ${r} 0 1 1 0 ${r * 2}a${r} ${r} 0 1 1 0 -${r * 2}Z` +
  `M${x - r * .55} ${300 - r * 1.85}a${r * .7} ${r * .7} 0 1 1 0 ${r * 1.4}a${r * .7} ${r * .7} 0 1 1 0 -${r * 1.4}Z` +
  `M${x + r * .55} ${300 - r * 1.85}a${r * .7} ${r * .7} 0 1 1 0 ${r * 1.4}a${r * .7} ${r * .7} 0 1 1 0 -${r * 1.4}Z`;
// a gable house: walls, roof and a chimney
const house = (x, w, eave, peak, chimney = true) =>
  `M${x} 300V${eave}h${w}V300Z M${x - 8} ${eave + 2}L${x + w / 2} ${peak}L${x + w + 8} ${eave + 2}Z` +
  (chimney ? `M${x + w * .72} ${peak + 2}h8v${(eave - peak) * .7}h-8Z` : '');

// The pickup: an early-80s regular-cab, short-bed work truck, kept up like a restored one: a boxy cab with a vent
// window and a tall side mirror, a flat hood, a square headlight, a chrome line on each bumper, a slight lift on
// chunky tires with bright rims. An original drawing: no badge, no grille emblem, no maker's or model's name, no
// lettering. Faces right, toward the sun. The windows are cut out (even-odd), so the sky shows through them.
const CHROME = '#b7aea2';
const PICKUP =
  `<g transform="translate(6 0)">` +
  // the bed, then the cab and front end; the wheel openings sit high over the tires (the lift)
  `<path fill-rule="evenodd" d="M2140 271V236H2237V271H2213.7A25 25 0 0 0 2166.3 271Z` +
  ` M2240 271V211Q2240 206 2245 206H2286L2304 237L2363 238.5Q2367 238.5 2367 242V262H2359V271H2356.7A25 25 0 0 0 2309.3 271Z` +
  ` M2247 211H2274V230H2247Z M2277 211H2283L2294 230H2277Z"/>` +
  // the frame rail between the wheels, the front and rear bumpers, the mirror on its arm
  `<path d="M2213 270h97v5h-97Z M2354 263h25v9h-25Z M2132 265h11v7h-11Z M2303 213h5v15h-5Z"/>` +
  `<path d="M2299 232L2304 226" fill="none" stroke="${INK}" stroke-width="2"/>` +
  // chunky tires
  `<circle cx="2190" cy="281" r="19"/><circle cx="2333" cy="281" r="19"/>` +
  // the bright work: bumper lines, the square headlight, the rims (hub caps in ink on top)
  `<g fill="${CHROME}"><path d="M2354 265.2h25v1.8h-25Z M2132 266.6h11v1.6h-11Z M2364.5 243h4.5v9h-4.5Z"/>` +
  `<circle cx="2190" cy="281" r="8.5"/><circle cx="2333" cy="281" r="8.5"/></g>` +
  `<circle cx="2190" cy="281" r="3"/><circle cx="2333" cy="281" r="3"/>` +
  `</g>`;

export const STREET_LEFT = `<svg class="dawn__skyline" viewBox="0 0 2400 300" preserveAspectRatio="xMaxYMax meet" aria-hidden="true" focusable="false"><g fill="${INK}">` +
  // the far edge of town: houses, a barn, trees, the last poles
  `<path d="${house(70, 96, 262, 232)} ${tree(214, 28)} ${pole(300)} ${'M338 300V254L350 234L398 218L446 234L458 254V300Z'} ${house(500, 100, 258, 226)} ${tree(640, 24)} ${house(682, 108, 264, 230, false)} ${house(830, 100, 256, 222)} ${pole(960)}"/>` +
  wire(-40, 281, 112, 26) + wire(-20, 319, 112, 30) + wire(281, 941, 112, 30) + wire(319, 979, 112, 34) +
  // main street: a workshop with a sawtooth roof, trees, a row of storefronts, the sign on the diner
  `<path d="${tree(1036, 30)} M1080 300V222L1130 244V222L1180 244V222L1230 244V222L1280 244V300Z ${tree(1303, 26)}` +
  ` M1330 300V234h90V300Z M1420 300V214h120V300Z M1436 214V198h10v16Z` +
  ` M1540 300V200h120V300Z M1580 200L1600 186L1620 200Z` +
  ` M1660 300V232h110V300Z M1686 232V212h4v20Z M1740 232V212h4v20Z M1672 182h86v30h-86Z` +
  ` ${pole(1520)}"/>` +
  wire(941, 1501, 112, 30) + wire(979, 1539, 112, 34) +
  // the water tower over the middle of the street: tank, roof, catwalk, legs and braces
  `<path d="M1844 98h72v44h-72Z M1840 98L1880 78L1920 98Z M1878 70h4v8h-4Z M1836 142h88v4h-88Z"/>` +
  `<path d="M1850 146L1832 300M1868 146L1862 300M1892 146L1898 300M1910 146L1928 300M1849 152L1868 190M1868 152L1847 190M1892 152L1911 190M1911 152L1892 190" fill="none" stroke="${INK}" stroke-width="3.5"/>` +
  `<path d="M1766 300V222h18Q1825 200 1866 222h14V300Z M1880 300V176h110V300Z M1876 170h118v6H1876Z` +
  ` M1990 300V208h110V300Z M2020 208V196h50v12Z M2078 208V198h16v10Z ${pole(2122)} M2125 150h14v26h-14Z"/>` +
  wire(1501, 2103, 112, 30) + wire(1539, 2141, 112, 34) +
  // a service drop from the last pole to the end storefront
  `<path d="M2134 160Q2114 196 2096 212" fill="none" stroke="${INK}" stroke-width="1.6"/>` +
  PICKUP +
  `</g></svg>`;

export const STREET_RIGHT = `<svg class="dawn__skyline" viewBox="0 0 800 300" preserveAspectRatio="xMinYMax meet" aria-hidden="true" focusable="false"><g fill="${INK}">` +
  `<path d="M30 300V228L110 248V228L190 248V300Z ${pole(240)} M290 300V216h110V300Z M320 216V206h50v10Z M400 300V236h80V300Z ${tree(530, 28)} ${house(590, 96, 258, 228)} ${pole(740)}"/>` +
  wire(221, 721, 112, 30) + wire(259, 759, 112, 34) +
  `</g></svg>`;
