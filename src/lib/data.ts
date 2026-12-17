// The state's own files, found in the site's repo (a path starting /src/ is the site's, not the theme's).
// Lists a state doesn't use can be left out; they read as empty.
import type { ImageMetadata } from 'astro';

const json = import.meta.glob<Record<string, any>>('/src/data/*.json', { eager: true, import: 'default' });

/** src/data/<name>.json from the site, or {} when the site has none. */
export const data = (name: string): Record<string, any> => json[`/src/data/${name}.json`] ?? {};

const logos = import.meta.glob<{ default: ImageMetadata }>('/src/assets/{logo,logo-dark,logo-footer}.{png,jpg,jpeg,webp,svg}', { eager: true });
const pick = (name: string) => Object.entries(logos).find(([p]) => p.split('/').pop()!.split('.')[0] === name)?.[1].default;

/** The header logo (src/assets/logo.*) and the footer logo (src/assets/logo-footer.*, else the header one). */
export const logo = pick('logo');
/** The logo for dark mode: src/assets/logo-dark.*, unless one is chosen in Site Settings (Base.astro). */
export const darkLogo = pick('logo-dark');
export const footerLogo = pick('logo-footer') ?? logo;

// The site's own styles (src/custom.css), loaded after the theme's so they win. Optional.
import.meta.glob('/src/custom.css', { eager: true });
