// The header's and footer's icons. Outline icons are drawn with the text color; social marks are filled.
const line = (d: string, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
const solid = (d: string) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;

export const icon = {
  menu: (s?: number) => line('<path d="M4 6h16M4 12h16M4 18h16"/>', s),
  close: (s?: number) => line('<path d="m6 6 12 12M18 6 6 18"/>', s),
  search: (s?: number) => line('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', s),
  globe: (s?: number) => line('<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20"/>', s),
  moon: (s?: number) => line('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>', s),
  user: (s?: number) => line('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', s),
};

// Social accounts a site can name in Site Settings, in the order they show. The key is the field in site.json.
export const SOCIAL = [
  { key: 'facebook', name: 'Facebook', svg: solid('M24 12a12 12 0 1 0-13.9 11.9v-8.4H7.1V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z') },
  { key: 'x', name: 'X (Twitter)', svg: solid('M18.2 2.25h3.3l-7.2 8.26 8.5 11.24h-6.65l-5.2-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23ZM17.04 19.77h1.83L7.08 4.13H5.12Z') },
  { key: 'instagram', name: 'Instagram', svg: line('<rect x="2.5" y="2.5" width="19" height="19" rx="5.5"/><circle cx="12" cy="12" r="4.3"/><path d="M17.4 6.6h.01"/>') },
  { key: 'linkedin', name: 'LinkedIn', svg: solid('M20.45 2H3.55C2.69 2 2 2.68 2 3.51v16.98C2 21.32 2.69 22 3.55 22h16.9c.86 0 1.55-.68 1.55-1.51V3.51C22 2.68 21.31 2 20.45 2ZM8 18.95H5V9.6h3ZM6.5 8.3a1.74 1.74 0 1 1 0-3.48 1.74 1.74 0 0 1 0 3.48ZM19 18.95h-3V14.4c0-1.08-.02-2.48-1.51-2.48-1.51 0-1.75 1.18-1.75 2.4v4.63h-3V9.6h2.88v1.28h.04c.4-.76 1.38-1.56 2.84-1.56 3.04 0 3.5 2 3.5 4.6Z') },
  { key: 'youtube', name: 'YouTube', svg: solid('M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.2 3.6Z') },
  { key: 'bluesky', name: 'Bluesky', svg: solid('M5.2 3.8C7.9 5.8 10.8 9.9 12 12.2c1.2-2.3 4.1-6.4 6.8-8.4 2-1.5 5.2-2.6 5.2 1 0 .7-.4 6-.7 6.9-.8 2.9-3.7 3.6-6.3 3.2 4.500.8 5.700 3.300 3.200 5.900-4.700 4.900-6.800-1.200-7.300-2.700-.1-.3-.1-.4-.9-.4s-.8.1-.9.4c-.5 1.5-2.6 7.6-7.3 2.700-2.500-2.600-1.300-5.100 3.200-5.900-2.600.4-5.500-.3-6.300-3.200C.4 10.800 0 5.500 0 4.800c0-3.600 3.200-2.500 5.2-1Z') },
];
