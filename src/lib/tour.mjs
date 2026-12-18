// Guided tours (0.20.0 welcome tour, 0.39.0 named tours). The theme's public/admin/tour.json holds the welcome tour
// ("steps") and the named short tours ("tours": { name: { title, summary, page, needs, steps } }). A site's own
// src/data/tour.json adds to them. This is the build-time part: merging and checking. public/admin/tour.js shows them.

const NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Is this a usable list of steps (each with a title and text)? Throws a sentence naming the file when not. */
export function checkSteps(steps, where) {
  if (!Array.isArray(steps) || !steps.length || steps.some((s) => !s?.title || !s?.text)) throw new Error(`${where}: needs "steps", a list where each step has a title and text`);
  return steps;
}

/**
 * The tour file a site is served: the theme's tours plus the site's own (src/data/tour.json, may be undefined).
 * - { "steps": [...] } adds to the welcome tour, before its last step (as before 0.39.0).
 * - { "tours": { "editor": { "steps": [...] } } } adds steps to a named tour, before its last step;
 *   with "replace": true the steps are the whole tour. "title", "summary" and "page" override the theme's.
 * - A name the theme doesn't have makes a new tour (needs a title and steps).
 * - `has` says which features the site has ({ members, help_requests }); a tour whose "needs" isn't there is left out.
 */
export function withSiteTours(theme, own, has = {}) {
  const tour = structuredClone(theme);
  if (own) {
    if (own.steps !== undefined) tour.steps.splice(-1, 0, ...checkSteps(own.steps, 'src/data/tour.json'));
    for (const [name, add] of Object.entries(own.tours ?? {})) {
      if (!NAME.test(name)) throw new Error(`src/data/tour.json: tour name "${name}" can only use lower-case letters, digits and hyphens`);
      checkSteps(add?.steps, `src/data/tour.json, tour "${name}"`);
      const base = (tour.tours ??= {})[name];
      if (!base) {
        if (!add.title) throw new Error(`src/data/tour.json: new tour "${name}" needs a title`);
        tour.tours[name] = { ...add };
        continue;
      }
      for (const k of ['title', 'summary', 'page']) if (add[k]) base[k] = add[k];
      if (add.replace) base.steps = add.steps; else base.steps.splice(-1, 0, ...add.steps);
    }
  }
  for (const [name, t] of Object.entries(tour.tours ?? {})) if (t.needs && !has[t.needs]) delete tour.tours[name];
  return tour;
}
