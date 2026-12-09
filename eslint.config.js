import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/node_modules/', '**/dist/', '**/.tsbuild/', '**/.wrangler/', 'coverage/']),
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Acesso a Drizzle e ao schema tenant só via repositório escopado (MULTITENANCY, F1_PLAN A6).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'drizzle-orm',
                'drizzle-orm/*',
                '@orbia/db/schema/tenant',
                '@orbia/db/schema/tenant/*',
              ],
              message:
                'Use o repositório escopado (repo.ts); acesso direto ao Drizzle é proibido aqui.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/repo.ts', 'packages/db/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    extends: [js.configs.recommended],
  },
);
