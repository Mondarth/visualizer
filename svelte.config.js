import { sveltePreprocess } from 'svelte-preprocess';

// Shared by the Vite plugin and svelte-check. Compiler options stay in vite.config.ts, where they depend on the build
// mode.
export default {
  preprocess: sveltePreprocess(),
};
