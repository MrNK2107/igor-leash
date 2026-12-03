import js from '@eslint/js';
import tseslint from 'typescript-eslint';

// Import restrictions mirror DESIGN.md section 2 and .kiro/steering/tech.md.
const NOT_ALLOWED = (allowedRegexBody, message) => ({
  patterns: [{ regex: `^(?!${allowedRegexBody})`, message }],
});

const PURITY_PROPERTIES = [
  { object: 'Date', property: 'now', message: 'Pure code: use the injected clock/tick.' },
  { object: 'Math', property: 'random', message: 'Pure code: use the seeded Rng.' },
  { object: 'crypto', property: 'randomUUID', message: 'Pure code: use the seeded Rng.' },
  { object: 'performance', property: 'now', message: 'Pure code: use the injected clock/tick.' },
];
const PURITY_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'process',
  'Buffer',
  'require',
  '__dirname',
  '__filename',
  'fetch',
  'setTimeout',
  'setInterval',
  'performance',
  'crypto',
].map((name) => ({ name, message: 'Pure code: no DOM, Node or I/O APIs.' }));
const PURITY_SYNTAX = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: 'Pure code: new Date() reads the clock; use the injected clock/tick.',
  },
];

const pureRules = {
  'no-restricted-properties': ['error', ...PURITY_PROPERTIES],
  'no-restricted-globals': ['error', ...PURITY_GLOBALS],
  'no-restricted-syntax': ['error', ...PURITY_SYNTAX],
};

const TESTS = ['**/*.test.ts', '**/*.test.tsx', '**/test/**/*.ts'];

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/.wrangler/**', '.kiro/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': 'allow-with-description' },
      ],
    },
  },

  // leash/core: imports only zod (plus its own relative files); pure.
  {
    files: ['packages/leash/src/core/**/*.ts'],
    rules: {
      ...pureRules,
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED('zod$|\\./|\\.\\./(?!llm|pbt|mcp)', 'leash/core may import only zod.'),
      ],
    },
  },
  // leash/llm: core only (+ zod for boundary parsing); no Node-only APIs.
  {
    files: ['packages/leash/src/llm/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED('zod$|\\./|\\.\\./core(/|$)', 'leash/llm may import only core (and zod).'),
      ],
      'no-restricted-globals': [
        'error',
        ...[
          'process',
          'Buffer',
          'require',
          '__dirname',
          '__filename',
          'fetch',
          'setTimeout',
          'setInterval',
          'clearTimeout',
          'performance',
          'crypto',
        ].map((name) => ({
          name,
          message: 'leash/llm: no Node APIs, and fetch/timers/clock must be injected.',
        })),
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'leash/llm: use the injected Clock.' },
        { object: 'Math', property: 'random', message: 'leash/llm: no randomness.' },
      ],
      'no-restricted-syntax': ['error', ...PURITY_SYNTAX],
    },
  },
  // leash/pbt: core + fast-check, tests only.
  {
    files: ['packages/leash/src/pbt/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED(
          'zod$|fast-check$|\\./|\\.\\./core(/|$)',
          'leash/pbt may import only core and fast-check.',
        ),
      ],
    },
  },
  // leash/mcp: core + MCP SDK (Node only).
  {
    files: ['packages/leash/src/mcp/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED(
          'zod$|@modelcontextprotocol/sdk(/|$)|node:|\\./|\\.\\./core(/|$)',
          'leash/mcp may import only core and the MCP SDK.',
        ),
      ],
    },
  },

  // apps/*/src/domain: leash (core) + zod only; pure; never web, never the other app.
  {
    files: ['apps/*/src/domain/**/*.ts'],
    rules: {
      ...pureRules,
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!leash$|zod$|\\./|\\.\\./)',
              message: 'domain may import only leash (core), zod and its own files.',
            },
            { regex: '(^|/)web(/|$)', message: 'domain never imports web.' },
            {
              regex: '(^|/)test(/|$)',
              message: 'src never imports test code (fixtures live in test/).',
            },
            { regex: '(^|/)igor(/|$)', message: 'Apps never import each other.' },
          ],
        },
      ],
    },
  },
  // apps/igor/src/world: pure data, imports only its own files (no packages, not even zod).
  {
    files: ['apps/igor/src/world/*.ts'],
    rules: {
      ...pureRules,
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED('\\./', 'src/world imports only its own files.'),
      ],
    },
  },
  {
    files: ['apps/igor/src/world/*/**/*.ts'],
    rules: {
      ...pureRules,
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED('\\./|\\.\\./(?!\\.\\.)', 'src/world imports only its own files.'),
      ],
    },
  },
  // apps/*/src/web: own domain, leash/llm; never leash/mcp or leash/pbt; never the other app.
  {
    files: ['apps/*/src/web/**/*.ts', 'apps/*/src/web/**/*.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^leash/(mcp|pbt)(/|$)',
              message: 'web must not import leash/mcp or leash/pbt.',
            },
            { regex: '^fast-check$', message: 'fast-check is for test files only.' },
            { regex: '^node:', message: 'web must not use Node APIs.' },
            {
              regex: '(^|/)test(/|$)',
              message: 'src never imports test code (fixtures live in test/).',
            },
            { regex: '(^|/)igor(/|$)', message: 'Apps never import each other.' },
          ],
        },
      ],
    },
  },
  // deploy/proxy: leash/llm only from the skeleton.
  {
    files: ['deploy/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^leash($|/(?!llm(/provider)?$))',
              message: 'deploy/proxy imports leash/llm (and leash/llm/provider) only.',
            },
            { regex: '(^|/)(apps|igor)(/|$)', message: 'deploy never imports apps.' },
            { regex: '^fast-check$', message: 'fast-check is for test files only.' },
          ],
        },
      ],
    },
  },
  // deploy/leash-bridge: leash (core), the IGOR world, domain and scripted phrases, roslib and
  // Node built-ins (igor-ros2 requirement 3.7). Never leash/llm, leash/mcp, web code or the proxy.
  {
    files: ['deploy/leash-bridge/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        NOT_ALLOWED(
          'leash$|zod$|roslib$|node:(crypto|http|net)$|\\./|\\.\\./\\.\\./\\.\\./apps/igor/src/(world|domain)$|\\.\\./\\.\\./\\.\\./apps/igor/src/scripted/scripts$',
          'leash-bridge imports only leash (core), zod, roslib, node:crypto/http/net, the IGOR world, domain and scripted phrases, and its own files.',
        ),
      ],
    },
  },
  // Other app runtime files (scripted demos, MCP server entry): no pbt, no fast-check.
  {
    files: ['apps/*/src/*.ts', 'apps/*/src/scripted/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(leash/pbt(/|$)|fast-check$)',
              message: 'leash/pbt and fast-check are for test files only.',
            },
            {
              regex: '(^|/)test(/|$)',
              message: 'src never imports test code (fixtures live in test/).',
            },
            { regex: '(^|/)igor(/|$)', message: 'Apps never import each other.' },
          ],
        },
      ],
    },
  },

  // Tests may use vitest, fast-check and Node.
  {
    files: TESTS,
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
      'no-restricted-syntax': 'off',
    },
  },
  // Scripts and configs are plain Node.
  {
    files: ['scripts/**', '*.config.*'],
    languageOptions: {
      globals: { process: 'readonly', URL: 'readonly' },
    },
  },
);
