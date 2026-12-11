# VOAD network feed, version 1

Every state site on this theme publishes `/voad-feed/v1.json`: public data that National VOAD's network view and
other state VOADs read. It is rebuilt at every publish and open to any site (CORS `*`). Only public data is in it;
members-only entries (`visibility: network`) stay out until member sign-in exists (ADR-0020).

| Field | What |
|---|---|
| `format`, `version` | `"voad-feed"`, `1`. A change that breaks readers gets a new path (`v2.json`) |
| `generated` | When the site was built (ISO time) |
| `name`, `state`, `state_name`, `site` | The VOAD's name, two-letter code, state name and web address |
| `links.activation` | Live activation status, `{ level: none / monitoring / activated, message, link }`; changes without a publish |
| `links.events` | The site's events as JSON, when it has a calendar |
| `links.capabilities`, `links.incidents`, `links.members` | The site's pages for each list (empty when it has none) |
| `national_pages` | Whether the site shows National VOAD's shared pages |
| `categories` | The shared capability categories: `{ id, label }`. Ids are stable; the same in every state |
| `members` | `{ name, link, group }` from the member list |
| `capabilities` | `{ org, categories[], reach, area, note, contact, confirmed }`. `reach`: `local`, `state`, `region` (neighboring states), `national` |
| `incidents` | Newest first, up to 25: `{ id, name, type, status, exercise, started, ended, area, summary, link, needs[], needs_note, updated }`. `status`: `active`, `recovery`, `closed`; `needs` uses the category ids |

The categories and choices live in `src/lib/network.mjs`. Later versions add the standard feeds ADR-0020 names
(schema.org Organization, iCalendar, CAP, Open Referral HSDS) beside this index.
