import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { readFileSync } from 'node:fs';

// Pyodide liegt versioniert unter pyodide/<version>/, damit es dauerhaft gecacht werden darf
const PYODIDE_VERSION = JSON.parse(readFileSync('node_modules/pyodide/package.json', 'utf8')).version;

// Nur die Dateien, die Pyodide zur Laufzeit wirklich braucht (keine Zusatzpakete)
const PYODIDE_DATEIEN = [
  'pyodide.mjs',
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
];

// Nötig für SharedArrayBuffer (Abbrechen per Interrupt-Puffer)
const ISOLATION = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

const PHP_SERVER = 'http://localhost:8080';

export default defineConfig({
  base: './',
  // public/ (PHP, .htaccess) wird unverändert nach dist/ kopiert
  publicDir: 'public',
  optimizeDeps: { exclude: ['pyodide'] },
  define: { __PYODIDE_VERSION__: JSON.stringify(PYODIDE_VERSION) },
  worker: { format: 'es' },
  plugins: [
    viteStaticCopy({
      targets: PYODIDE_DATEIEN.map((datei) => ({
        src: `node_modules/pyodide/${datei}`,
        dest: `pyodide/${PYODIDE_VERSION}`,
        rename: { stripBase: true },
      })),
    }),
  ],
  server: {
    headers: ISOLATION,
    proxy: {
      '/api': PHP_SERVER,
      '/lehrer': PHP_SERVER,
    },
  },
  preview: { headers: ISOLATION },
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        // Lehrkraft-Bereich (PHP-Seiten binden assets/lehrer.js mit festem Namen ein)
        lehrer: 'src/lehrer.js',
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'lehrer' ? 'assets/lehrer.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});
