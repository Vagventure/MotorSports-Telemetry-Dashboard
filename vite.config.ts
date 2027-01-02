import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

// BASIC_SITE=true (set in vercel.json) builds only the home and login pages. The dashboards need the Express server
// and files that are not on GitHub yet, so a "Coming soon" page takes their place. Remove it once both are online.
const basicSite = process.env.BASIC_SITE === 'true';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: [
        { find: '@', replacement: path.resolve(__dirname, '.') },
        ...(basicSite
          ? [{ find: /^\.\/pages\/(F1|MotoGP|Series)Section$/, replacement: path.resolve(__dirname, 'src/pages/ComingSoon.tsx') }]
          : []),
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      // Forward any request that starts with /api to the Express server.
      // React calls "/api/..." on port 3000 and Vite passes it to port 5000.
      proxy: {
        '/api': {
          target: 'http://localhost:5000',
          changeOrigin: true,
        },
      },
    },
  };
});
