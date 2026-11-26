import { describe, expect, it, vi } from 'vitest';
import { fixtureCategories } from '../testing/catalog.ts';
import { createChatCategoryModel, type FetchLike } from './model-openai.ts';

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
    expect(sent).toMatchObject({ model: 'm', temperature: 0 });
    expect(sent.messages[0].content).toContain('- spices: Spices and seasonings');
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
