// https://docs.expo.dev/guides/using-eslint/
const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  globalIgnores(['dist/*', '.expo/*']),
  expoConfig,
  {
    rules: {
      // Screens talk to Supabase only through src/lib; never import service SDKs for AI directly (PRD: server holds credentials).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['openai', '@google-cloud/*'],
              message: 'AI calls go through edge functions, never the app.',
            },
          ],
        },
      ],
    },
  },
]);
