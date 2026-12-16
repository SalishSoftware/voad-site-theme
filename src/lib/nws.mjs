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

/** The other live lists on the incidents page (read by public/js/live-feeds.js), in page order. `title` is followed by the state's name. */
export const LIVE_FEEDS = [
  { feed: 'shelters', title: 'Open shelters in', by: 'the FEMA National Shelter System', href: 'https://gis.fema.gov/arcgis/rest/services/NSS/OpenShelters/MapServer/0',
    note: 'Check with the shelter or local emergency managers before you travel. You can also call 211 or use the', also: ['Red Cross shelter finder', 'https://www.redcross.org/get-help/disaster-relief-and-recovery-services/find-an-open-shelter.html'] },
  { feed: 'wildfires', title: 'Wildfires in', by: 'the National Interagency Fire Center', href: 'https://data-nifc.opendata.arcgis.com/',
    note: 'Reported fires only; prescribed burns are left out. For evacuation orders, follow local emergency managers.' },
  { feed: 'declarations', title: 'Federal disaster declarations for', by: 'OpenFEMA', href: 'https://www.fema.gov/disaster/declarations',
    note: 'This product uses the FEMA OpenFEMA API, but is not endorsed by FEMA. People affected can apply at', also: ['DisasterAssistance.gov', 'https://www.disasterassistance.gov/'] },
];
