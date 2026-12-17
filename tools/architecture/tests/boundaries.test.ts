/**
 * Proves every architecture rule in eslint.config.js actually fires (and that allowed imports pass).
 * A rule that silently matches nothing is worse than no rule, so each one is exercised here.
 */
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

async function problems(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: `${root}${filePath}` });
  return result.messages.map((m) => m.message);
}

const blocked = (file: string, code: string, why: RegExp) =>
  it(`blocks ${code.trim()} in ${file}`, async () => {
    expect((await problems(file, code)).join('\n')).toMatch(why);
  });
const allowed = (file: string, code: string) =>
  it(`allows ${code.trim()} in ${file}`, async () => {
    expect(await problems(file, code)).toEqual([]);
  });

describe('slices never import each other', () => {
  blocked('packages/slices/runs/src/app/user/start-run.ts', "import { x } from '@flowforge/workflows/server';", /never import each other/);
  blocked('packages/slices/webhooks/src/web/Panel.tsx', "import { x } from '@flowforge/runs/web';", /never import each other/);
  blocked('packages/slices/auth/src/server.ts', "import { x } from '@flowforge/runs/server';", /never import each other/);
});

describe('layers inside a slice point one way', () => {
  const s = 'packages/slices/runs/src';
  blocked(`${s}/domain/run.ts`, "import { x } from '../app/ports';", /domain\/ is pure/);
  blocked(`${s}/domain/run.ts`, "import { x } from '../data/mongo-run-store';", /domain\/ is pure/);
  blocked(`${s}/domain/run.ts`, "import { x } from 'node:crypto';", /no I\/O/);
  allowed(`${s}/domain/run.ts`, "import type { Graph } from '@flowforge/engine';");

  blocked(`${s}/app/user/start-run.ts`, "import { x } from '../../data/mongo-run-store';", /never on data/);
  blocked(`${s}/app/user/start-run.ts`, "import Fastify from 'fastify';", /HTTP belongs in api/);
  blocked(`${s}/app/user/start-run.ts`, "import { ObjectId } from 'mongodb';", /Only data\/ talks to MongoDB/);
  allowed(`${s}/app/user/start-run.ts`, "import type { RunRepository } from '../ports';");

  blocked(`${s}/data/mongo-run-store.ts`, "import { makeStartRun } from '../app/user/start-run';", /never calls use cases/);
  allowed(`${s}/data/mongo-run-store.ts`, "import type { RunQueue } from '../app/ports';\nimport { ObjectId } from 'mongodb';");

  blocked(`${s}/api/runs.controller.ts`, "import { mongoRunStore } from '../data/mongo-run-store';", /never data/);
  blocked(`${s}/api/runs.controller.ts`, "import { ObjectId } from 'mongodb';", /Only data\/ talks to MongoDB/);
  allowed(`${s}/api/runs.controller.ts`, "import type { StartRun } from '../app/user';");

  blocked(`${s}/web/RunDrawer.tsx`, "import { makeDecide } from '../app/user/decide';", /not use cases/);
  blocked(`${s}/web/RunDrawer.tsx`, "import { runsController } from '../api/runs.controller';", /contract\.ts/);
  blocked(`${s}/web/RunDrawer.tsx`, "import { streamSnapshots } from '@flowforge/platform/server';", /server modules/);
  blocked(`${s}/web/runs.api.ts`, 'fetch("/api/runs");', /@flowforge\/platform\/web/);
  allowed(`${s}/web/runs.api.ts`, "import { http } from '@flowforge/platform/web';\nimport type { RunView } from '../contract';");
});

describe('shared packages stay generic', () => {
  blocked('packages/engine/src/engine.ts', "import { x } from '@flowforge/platform/server';", /engine is pure/);
  blocked('packages/platform/src/server/http.ts', "import { x } from '@flowforge/engine';", /feature-agnostic/);
  blocked('packages/platform/src/server/http.ts', "import { ObjectId } from 'mongodb';", /Only data\/ talks to MongoDB/);
  allowed('packages/platform/src/server/mongo.ts', "import { MongoClient } from 'mongodb';");
  blocked('packages/platform/src/web/http-client.ts', "import { x } from 'node:fs';", /server modules/);
  blocked('packages/ui/src/Button.tsx', "import { x } from '@flowforge/runs/web';", /never import each other/);
});

describe('apps only compose', () => {
  blocked('apps/api/src/server.ts', "import { x } from '../../../packages/slices/runs/src/server';", /by name/);
  blocked('apps/api/src/server.ts', "import { x } from '@flowforge/runs/web';", /through \/server or \/worker/);
  blocked('apps/web/src/main.tsx', "import { x } from '@flowforge/runs/server';", /through \/web/);
  blocked('apps/web/src/main.tsx', 'fetch("/api/x");', /slice’s web API/);
  allowed('apps/api/src/server.ts', "import { createRunsSlice } from '@flowforge/runs/server';");
});

it('the repository itself has no lint problems', async () => {
  const results = await eslint.lintFiles(['.']);
  const messages = results.flatMap((r) => r.messages.map((m) => `${r.filePath}:${m.line} ${m.message}`));
  expect(messages).toEqual([]);
}, 60_000);
