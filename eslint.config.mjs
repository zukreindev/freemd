import withNuxt from './.nuxt/eslint.config.mjs';

export default withNuxt({
    files: ['**/*.vue'],
    rules: {
        // prettier always self-closes void elements
        'vue/html-self-closing': ['warn', { html: { void: 'any' } }],
    },
});
