import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['src/db/database.types.ts'] },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    rules: {
      // Core must stay platform-free so it runs in React Native, Deno (edge functions) and Node (tests).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-native', 'expo*', '@supabase/*'],
              message: 'core is platform-free; put this in the app or a function.',
            },
          ],
        },
      ],
    },
  },
  {
    // Tests assert right after lookups; `!` there is noise under noUncheckedIndexedAccess.
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
);
