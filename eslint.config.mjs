import js from '@eslint/js';
import globals from 'globals';
import prettierConfig from 'eslint-config-prettier';
import noUnsanitized from 'eslint-plugin-no-unsanitized';

export default [
    {
        ignores: ['dist/**', 'node_modules/**', '.vite/**', 'public/**', 'coverage/**', 'scratch/**', '*.min.js'],
    },
    js.configs.recommended,
    {
        files: ['**/*.js', '**/*.mjs'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...globals.es2021,
                // App & Vendor Globals
                DOMPurify: 'readonly',
                i18next: 'readonly',
                PhotoSwipe: 'readonly',
                PhotoSwipeLightbox: 'readonly',
                driver: 'readonly',
                IMask: 'readonly',
                JsBarcode: 'readonly',
                autoAnimate: 'readonly',
                VanillaTilt: 'readonly',
                Lenis: 'readonly',
                Fuse: 'readonly',
                Sentry: 'readonly',
                ttq: 'readonly',
                clarity: 'readonly',
                Telegram: 'readonly',
                _supabase: 'readonly',
                createClient: 'readonly',
                __BUILD_ID__: 'readonly',
                __SENTRY_RELEASE__: 'readonly',
            },
        },
        rules: {
            // Unused variables & parameters tuning
            'no-unused-vars': [
                'warn',
                {
                    vars: 'all',
                    args: 'none',
                    caughtErrors: 'none',
                    ignoreRestSiblings: true,
                    varsIgnorePattern: '^_',
                },
            ],
            'no-useless-assignment': 'off',
            'no-empty': ['warn', { allowEmptyCatch: true }],
            'no-console': 'off',
            'no-debugger': 'warn',
            'no-prototype-builtins': 'off',
            'no-useless-escape': 'off',
        },
    },
    {
        // XSS guard: innerHTML / outerHTML / insertAdjacentHTML / document.write etc. must receive
        // sanitized values. Violations that existed when the rule was added are frozen in
        // eslint-suppressions.json (ESLint bulk suppressions), so only NEW ones fail the lint.
        files: ['js/**/*.js', 'src/**/*.js', 'api/**/*.js'],
        plugins: { 'no-unsanitized': noUnsanitized },
        rules: {
            'no-unsanitized/method': 'error',
            'no-unsanitized/property': 'error',
        },
    },
    {
        files: ['tests/**/*.js'],
        languageOptions: {
            globals: {
                ...globals.node,
                ...globals.browser,
                describe: 'readonly',
                it: 'readonly',
                test: 'readonly',
                expect: 'readonly',
                vi: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                beforeAll: 'readonly',
                afterAll: 'readonly',
            },
        },
        rules: {
            'no-unused-vars': 'off',
        },
    },
    {
        files: ['js/**/*.js', 'src/**/*.js'],
        rules: {
            'no-console': ['error', { allow: ['warn', 'error', 'info', 'debug'] }],
        },
    },
    {
        files: ['.github/scripts/**/*.js', 'api/**/*.js'],
        languageOptions: {
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
            },
        },
    },
    {
        files: ['vite.config.mjs', 'eslint.config.mjs', 'playwright.config.mjs', 'scripts/**/*.mjs', 'e2e/**/*.js'],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },
    prettierConfig,
];
