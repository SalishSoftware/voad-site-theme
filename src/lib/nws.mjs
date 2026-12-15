// National Weather Service alerts (ROADMAP 1.11b; PLAN-integrations.md §9): which state's alerts a site shows.
// The alerts themselves are fetched live in the visitor's browser by public/js/nws-alerts.js from
// https://api.weather.gov/alerts/active?area=XX (no key; open CORS). Every code below is an NWS "area".

export const STATES = {
  AL: 'Alabama', AK: 'Alaska', AS: 'American Samoa', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'the District of Columbia', FL: 'Florida', GA: 'Georgia', GU: 'Guam', HI: 'Hawaii',
  ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine',
  MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', MP: 'the Northern Mariana Islands', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', PR: 'Puerto Rico', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
  TX: 'Texas', UT: 'Utah', VT: 'Vermont', VI: 'the U.S. Virgin Islands', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

/**
 * The site's state code: voad({ state }) if given, else the <st> of an <st>.voad.net or <st>-old.voad.net address.
 * Null for National and regional sites without one, which then show no alerts.
 */
export function stateCode(option, site) {
  const code = (option || (site && /^([a-z]{2})(?:-old)?\.voad\.net$/i.exec(new URL(site).hostname)?.[1]) || '').toUpperCase();
  if (option && !STATES[code]) throw new Error(`voad(): state "${option}" is not a state or territory code (e.g. 'WA')`);
  return STATES[code] ? code : null;
}
