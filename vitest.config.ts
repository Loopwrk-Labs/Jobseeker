import { defineConfig } from 'vitest/config';
// Wrangler imports .md files as text; do the same in tests.
export default defineConfig({
  plugins: [{ name: 'md-text', transform(code, id) { return id.endsWith('.md') ? { code: `export default ${JSON.stringify(code)};`, map: null } : null; } }],
});
