import { describe, expect, it } from 'vitest';
import { normalizeItemText } from './normalize.ts';

describe('normalizeItemText', () => {
  it.each([
    ['  Chickpeas ', 'chickpeas'],
    ['Garbanzo   Beans!', 'garbanzo beans'],
    ['2 lbs of bananas', 'bananas'],
    ['3x Greek yogurt', 'greek yogurt'],
    ['1 dozen eggs', 'eggs'],
    ['Jalapeño', 'jalapeno'],
    ["Ben & Jerry's", 'ben jerry s'],
  ])('%j -> %j', (input, expected) => {
    expect(normalizeItemText(input)).toBe(expected);
  });

  it('keeps a lone unit-like word rather than returning empty', () => {
    expect(normalizeItemText('can')).toBe('can');
  });

  it('returns empty for blank input', () => {
    expect(normalizeItemText('   ')).toBe('');
  });
});
