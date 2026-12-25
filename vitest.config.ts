import { defineVitestProject } from '@nuxt/test-utils/config';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: { tsconfigPaths: true },
    test: {
        projects: [
            { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
            await defineVitestProject({
                test: {
                    name: 'browser',
                    include: ['tests/browser/**/*.test.ts'],
                    browser: {
                        enabled: true,
                        headless: true,
                        screenshotFailures: false,
                        provider: playwright({
                            launchOptions: {
                                channel: 'msedge',
                                ignoreDefaultArgs: ['--hide-scrollbars'],
                            },
                        }),
                        instances: [{ browser: 'chromium' }],
                        viewport: { width: 1200, height: 820 },
                    },
                },
            }),
        ],
    },
});
