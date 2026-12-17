import { defineConfig } from 'vitest/config';

// .tsx tests use the automatic JSX runtime, like the app build.
export default defineConfig({ esbuild: { jsx: 'automatic' } });
