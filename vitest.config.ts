import { defineConfig } from 'vitest/config';
// Wrangler imports .md and .sql files as text; do the same in tests.
export default defineConfig({
  plugins: [{ name: 'md-text', transform(code, id) { return id.endsWith('.md') || id.endsWith('.sql') ? { code: `export default ${JSON.stringify(code)};`, map: null } : null; } }],
});
