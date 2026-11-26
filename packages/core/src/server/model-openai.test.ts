import { describe, expect, it, vi } from 'vitest';
import { fixtureCategories } from '../testing/catalog.ts';
import {
  createChatCategoryModel,
  MODEL_ANSWER_TOKENS,
  MODEL_REASONING_TOKENS,
  type FetchLike,
} from './model-openai.ts';

const reply = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body });

describe('createChatCategoryModel', () => {
  it('posts the category prompt and returns the text answer', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      reply({ choices: [{ message: { content: 'spices' } }] }),
    );
    const ask = createChatCategoryModel({
      apiKey: 'k',
      model: 'm',
      baseUrl: 'https://llm.test/v1/',
      fetch,
    });
    expect(await ask('za’atar', fixtureCategories)).toBe('spices');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://llm.test/v1/chat/completions');
    expect(init.headers.authorization).toBe('Bearer k');
    const sent = JSON.parse(init.body);
    expect(sent).toMatchObject({ model: 'm', max_completion_tokens: MODEL_ANSWER_TOKENS });
    expect(sent.messages[0].content).toContain('- spices: Spices and seasonings');
  });

  it('sends only parameters current models accept (no temperature, no max_tokens)', async () => {
    const fetch = vi.fn<FetchLike>(async () => reply({ choices: [{ message: { content: 'x' } }] }));
    await createChatCategoryModel({ apiKey: 'k', model: 'gpt-5.4-mini', fetch })('x', []);
    const sent = JSON.parse(fetch.mock.calls[0]![1].body);
    expect(sent).not.toHaveProperty('temperature');
    expect(sent).not.toHaveProperty('max_tokens');
    expect(sent).not.toHaveProperty('reasoning_effort');
  });

  it('passes reasoning_effort when configured', async () => {
    const fetch = vi.fn<FetchLike>(async () => reply({ choices: [{ message: { content: 'x' } }] }));
    await createChatCategoryModel({ apiKey: 'k', model: 'm', fetch, reasoningEffort: 'none' })(
      'x',
      [],
    );
    const sent = JSON.parse(fetch.mock.calls[0]![1].body);
    expect(sent).toMatchObject({
      reasoning_effort: 'none',
      max_completion_tokens: MODEL_ANSWER_TOKENS,
    });
  });

  it('leaves room for reasoning tokens when reasoning is on, so the answer is not cut off', async () => {
    const fetch = vi.fn<FetchLike>(async () => reply({ choices: [{ message: { content: 'x' } }] }));
    await createChatCategoryModel({ apiKey: 'k', model: 'm', fetch, reasoningEffort: 'low' })(
      'x',
      [],
    );
    const sent = JSON.parse(fetch.mock.calls[0]![1].body);
    expect(sent).toMatchObject({
      reasoning_effort: 'low',
      max_completion_tokens: MODEL_REASONING_TOKENS,
    });
  });

  it('treats an empty answer (budget used up) as an error, so the item shows unknown', async () => {
    const ask = createChatCategoryModel({
      apiKey: 'k',
      model: 'm',
      fetch: async () => reply({ choices: [{ message: { content: '' } }] }),
    });
    await expect(ask('x', fixtureCategories)).rejects.toThrow();
  });

  it('passes a timeout signal when given one', async () => {
    const fetch = vi.fn<FetchLike>(async () =>
      reply({ choices: [{ message: { content: 'none' } }] }),
    );
    const timeoutSignal = vi.fn((ms: number) => ({ ms }));
    await createChatCategoryModel({
      apiKey: 'k',
      model: 'm',
      fetch,
      timeoutSignal,
      timeoutMs: 1234,
    })('x', []);
    expect(fetch.mock.calls[0]![1].signal).toEqual({ ms: 1234 });
  });

  it.each([
    ['HTTP error', reply({}, false, 429)],
    ['no choices', reply({})],
    ['non-text content', reply({ choices: [{ message: { content: 42 } }] })],
  ])('throws on %s, so the pipeline reports model_unavailable', async (_, r) => {
    const ask = createChatCategoryModel({ apiKey: 'k', model: 'm', fetch: async () => r });
    await expect(ask('x', fixtureCategories)).rejects.toThrow();
  });
});
