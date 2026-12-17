// A made-up VOAD that uses the parts most sites use. tools/test-builds.mjs builds it in every skin and level; it is never published.
import { defineConfig } from 'astro/config';
import voad from '@voad/site-theme';

export default defineConfig({
  site: 'https://wa.example',
  integrations: [
    voad({
      repo: 'example/sample-voad',
      worker: 'sample-voad',
      name: 'Sample VOAD',
      editor: 'demo',
      state: 'WA',
      national: false,
      redirects: [['/old-about/', '/about-us/', 301]],
    }),
  ],
});
