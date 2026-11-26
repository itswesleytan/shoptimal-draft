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
  /**
   * `reasoning_effort` for reasoning models (e.g. "none", "low"). Omitted when unset, so the
   * model's default applies (GPT-5.4 mini defaults to "none", which suits a one-word answer).
   */
  reasoningEffort?: string;
}

export const DEFAULT_MODEL_TIMEOUT_MS = 4_000;
/** The answer is one category id or "none": a few tokens. */
export const MODEL_ANSWER_TOKENS = 50;
/**
 * With reasoning on, its hidden tokens count against the same cap; too small a cap returns
 * an empty answer (which safely becomes "unknown", but silently disables the model).
 */
export const MODEL_REASONING_TOKENS = 1_000;

export function createChatCategoryModel(cfg: ChatModelConfig) {
  const url = `${(cfg.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
  const reasoning = !!cfg.reasoningEffort && cfg.reasoningEffort !== 'none';
  return async (itemText: string, categories: readonly StoreCategory[]): Promise<string> => {
    const res = await cfg.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
      // Only parameters current chat models accept: newer (reasoning) models reject
      // `temperature` and `max_tokens`. Answers are validated and cached, so sampling
      // variation can't place an item in a category the store doesn't have.
      body: JSON.stringify({
        model: cfg.model,
        max_completion_tokens: reasoning ? MODEL_REASONING_TOKENS : MODEL_ANSWER_TOKENS,
        ...(cfg.reasoningEffort ? { reasoning_effort: cfg.reasoningEffort } : {}),
        messages: [{ role: 'user', content: buildCategoryPrompt(itemText, categories) }],
      }),
      signal: cfg.timeoutSignal?.(cfg.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`model request failed: ${res.status}`);
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim() === '')
      throw new Error('model returned no text');
    return content;
  };
}
