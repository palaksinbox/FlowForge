import { evalCondition, render, type Handler } from '@flowforge/engine';

const trigger: Handler = async ({ ctx }) => ({ output: ctx.trigger ?? {} });

const transform: Handler = async ({ config, ctx }) => {
  const text = render(config.template, ctx);
  if (/^\s*[{[]/.test(text)) {
    try {
      return { output: { text, json: JSON.parse(text) } };
    } catch {
      /* not JSON: text only */
    }
  }
  return { output: { text } };
};

const condition: Handler = async ({ config, ctx }) => ({ output: { result: evalCondition(config, ctx) } });

/** Pauses the run. The API resumes it when the owner decides. */
const approval: Handler = async ({ config, ctx }) => ({ wait: { output: { message: render(config.message ?? '', ctx) } } });

export const basicHandlers = { manual: trigger, webhook: trigger, transform, condition, approval };
