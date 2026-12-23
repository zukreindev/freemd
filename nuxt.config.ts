export default defineNuxtConfig({
    modules: ['@nuxt/eslint'],
    ssr: false,
    telemetry: false,
    compatibilityDate: '2026-12-23',
    ignore: ['**/src-tauri/**'],
    css: ['~/assets/css/tokens.css', '~/assets/css/editor.css'],
    devServer: { host: '127.0.0.1' },
    // older targets replace light-dark() with a polyfill that ignores nested color-scheme
    vite: { build: { cssTarget: 'chrome123' } },
    app: { head: { title: 'FreeMD', htmlAttrs: { lang: 'tr' } } },
    typescript: {
        tsConfig: { include: ['../tests/**/*'] },
        nodeTsConfig: { include: ['../vitest.config.ts'] },
    },
});
