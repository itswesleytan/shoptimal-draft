import { buildCategoryPrompt } from '../matching/model.ts';
import type { StoreCategory } from '../matching/types.ts';

/**
 * Category model over any OpenAI-compatible chat completions endpoint. The model and
 * provider are a Phase 0 team decision; this adapter only needs a URL, key and model
 * name, and its answer is always validated against the store's list afterwards.
 */

/** Minimal fetch signature so core stays free of DOM / Deno types. */
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: unknown },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface ChatModelConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
  fetch: FetchLike;
  /** Abort after this long so a slow model degrades to "unknown" instead of stalling the plan. */
  timeoutMs?: number;
  /** Supplies an abort signal; pass `(ms) => AbortSignal.timeout(ms)` where available. */
  timeoutSignal?: (ms: number) => unknown;
}

export const DEFAULT_MODEL_TIMEOUT_MS = 4_000;

export function createChatCategoryModel(cfg: ChatModelConfig) {
  const url = `${(cfg.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
  return async (itemText: string, categories: readonly StoreCategory[]): Promise<string> => {
    const res = await cfg.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: 20,
        messages: [{ role: 'user', content: buildCategoryPrompt(itemText, categories) }],
      }),
      signal: cfg.timeoutSignal?.(cfg.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`model request failed: ${res.status}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('model returned no text');
    return content;
  };
}
