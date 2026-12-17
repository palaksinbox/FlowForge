/**
 * Architecture rules. These make the vertical-slice structure a build error to break, not a convention.
 * See docs/architecture.md for the picture; tools/architecture tests prove each rule fires.
 */
import tseslint from 'typescript-eslint';

const RULE = '@typescript-eslint/no-restricted-imports';
const restrict = (patterns, paths = []) => ['error', { patterns, paths }];

const SLICES = ['auth', 'workflows', 'runs', 'webhooks'];

const otherSlices = {
  group: SLICES.map((s) => `@flowforge/${s}*`),
  message: 'Slices never import each other. Declare a port and let the app wire it (see apps/api/src/server.ts).',
};
const intoApps = { group: ['**/apps/**', '@flowforge/api', '@flowforge/worker', '@flowforge/web'], message: 'Packages never import apps.' };
const layer = (name, why) => ({ group: [`**/${name}/**`, `**/${name}`], message: why });

const featureAgnostic = { group: ['@flowforge/engine', '@flowforge/nodes'], message: 'platform/ and ui/ are feature-agnostic.' };
const mongoValue = { name: 'mongodb', allowTypeImports: true, message: 'Only data/ talks to MongoDB.' };
const fastify = { group: ['fastify', '@fastify/*'], message: 'HTTP belongs in api/.' };
const react = { group: ['react', 'react-dom', '@tanstack/*', '@xyflow/*'], message: 'UI belongs in web/.' };
const serverOnly = {
  group: ['node:*', 'mongodb', 'fastify', '@fastify/*', '@flowforge/platform/server', '@flowforge/nodes', '@flowforge/engine/server'],
  message: 'Browser code cannot use server modules.',
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'docs/**', 'tools/architecture/fixtures/**'] },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  },

  // ---------- slices: one folder per feature, four layers inside ----------
  {
    files: ['packages/slices/*/src/**/*.{ts,tsx}'],
    rules: { [RULE]: restrict([otherSlices, intoApps]) },
  },
  {
    files: ['packages/slices/*/src/domain/**'],
    rules: {
      [RULE]: restrict([
        otherSlices,
        layer('app', 'domain/ is pure: it cannot use use cases.'),
        layer('data', 'domain/ is pure: it cannot use data access.'),
        layer('api', 'domain/ is pure: it cannot use controllers.'),
        layer('web', 'domain/ is pure: it cannot use UI.'),
        { group: ['node:*', 'mongodb', '@flowforge/platform/*', '@flowforge/nodes'], message: 'domain/ is pure: no I/O.' },
        fastify,
        react,
      ]),
    },
  },
  {
    files: ['packages/slices/*/src/app/**'],
    rules: {
      [RULE]: restrict(
        [
          otherSlices,
          layer('data', 'Use cases depend on ports (app/ports.ts), never on data/ directly.'),
          layer('api', 'Use cases do not know about HTTP.'),
          layer('web', 'Use cases do not know about UI.'),
          { group: ['@flowforge/platform/web'], message: 'Use cases run on the server.' },
          fastify,
          react,
        ],
        [mongoValue],
      ),
    },
  },
  {
    files: ['packages/slices/*/src/data/**'],
    rules: {
      [RULE]: restrict([
        otherSlices,
        { group: ['**/app/*', '!**/app/ports'], message: 'data/ implements app/ports.ts; it never calls use cases.' },
        layer('api', 'data/ does not know about HTTP.'),
        layer('web', 'data/ does not know about UI.'),
        fastify,
        react,
      ]),
    },
  },
  {
    files: ['packages/slices/*/src/api/**'],
    rules: {
      [RULE]: restrict(
        [otherSlices, layer('data', 'Controllers call use cases, never data/.'), layer('web', 'Controllers do not use UI.'), react],
        [mongoValue],
      ),
    },
  },
  {
    files: ['packages/slices/*/src/web/**'],
    rules: {
      [RULE]: restrict([
        otherSlices,
        layer('app', 'web/ talks to the server through *.api.ts, not use cases.'),
        layer('data', 'web/ cannot touch the database.'),
        layer('api', 'web/ cannot import controllers; share shapes through contract.ts.'),
        serverOnly,
      ]),
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Call the server through @flowforge/platform/web (in a *.api.ts file).' }],
    },
  },
  {
    files: ['packages/slices/*/src/contract.ts'],
    rules: {
      [RULE]: restrict([otherSlices, layer('app', 'contract.ts holds shapes only.'), layer('data', 'contract.ts holds shapes only.'), serverOnly, react]),
    },
  },

  // ---------- shared packages ----------
  {
    files: ['packages/engine/src/**'],
    rules: { [RULE]: restrict([{ group: ['@flowforge/*', 'node:*', 'mongodb', 'fastify', 'react'], message: 'engine is pure: it imports only zod.' }]) },
  },
  {
    files: ['packages/nodes/src/**'],
    rules: { [RULE]: restrict([otherSlices, intoApps, { group: ['@flowforge/platform/*', 'mongodb', 'fastify', 'react'], message: 'nodes/ only executes node types.' }]) },
  },
  {
    files: ['packages/platform/src/server/**'],
    ignores: ['packages/platform/src/server/mongo.ts'],
    rules: { [RULE]: restrict([otherSlices, intoApps, featureAgnostic], [mongoValue]) },
  },
  {
    files: ['packages/platform/src/server/mongo.ts'],
    rules: { [RULE]: restrict([otherSlices, intoApps, featureAgnostic]) },
  },
  {
    files: ['packages/platform/src/web/**', 'packages/ui/src/**'],
    rules: { [RULE]: restrict([otherSlices, intoApps, featureAgnostic, serverOnly]) },
  },

  {
    files: ['packages/runtime/src/**'],
    rules: {
      [RULE]: restrict([
        intoApps,
        { group: SLICES.map((s) => `@flowforge/${s}/web`), message: 'runtime wires server processes only.' },
        { group: ['react', 'react-dom', '@tanstack/*', '@xyflow/*'], message: 'runtime wires server processes only.' },
      ]),
    },
  },

  // ---------- apps: composition only ----------
  {
    files: ['apps/api/src/**', 'apps/worker/src/**'],
    rules: {
      [RULE]: restrict([
        { group: ['**/packages/**'], message: 'Import packages by name (@flowforge/...), never by path.' },
        { group: SLICES.map((s) => `@flowforge/${s}/web`), message: 'Server apps use a slice through /server or /worker.' },
        { group: ['@flowforge/web', '@flowforge/api', '@flowforge/worker'], message: 'Apps never import each other.' },
      ]),
    },
  },
  {
    files: ['apps/web/src/**'],
    rules: {
      [RULE]: restrict([
        { group: ['**/packages/**'], message: 'Import packages by name (@flowforge/...), never by path.' },
        { group: SLICES.flatMap((s) => [`@flowforge/${s}/server`, `@flowforge/${s}/worker`]), message: 'The web app uses a slice through /web.' },
        serverOnly,
      ]),
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Call the server through a slice’s web API.' }],
    },
  },

  // Tests may reach into internals and use any test double.
  { files: ['**/tests/**'], rules: { [RULE]: 'off', 'no-restricted-globals': 'off' } },
);
