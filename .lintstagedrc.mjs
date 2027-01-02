/**
 * Run the unit tests related to staged files in their package, with its configuration.
 * @param name - The package's name
 * @returns The command for the staged files, which are given as absolute paths
 */
const related = name => files => `pnpm --filter ${name} exec vitest related --run --passWithNoTests ${files.join(' ')}`;

export default {
  // ESLint also applies Prettier (eslint-plugin-prettier), so these files need no separate format step.
  '*.{ts,mts,js,mjs,svelte}': 'eslint --fix',
  'packages/visualizer/**/*.{ts,mts,js,mjs,svelte}': related('@mondarth/visualizer'),
  // Visualizer's tests play dnd5e, as its module describes it. Its sets are JSON.
  'packages/dnd5e/{**/*.{ts,mts,js,mjs},src/sets/*.json}': files => [
    related('@mondarth/visualizer-dnd5e')(files),
    related('@mondarth/visualizer')(files),
  ],
  'packages/release/**/*.{ts,mts,js,mjs}': related('@mondarth/visualizer-release'),
  // tsc cannot check single files against the project config, so check every package whenever TypeScript is staged.
  '*.{ts,mts,svelte}': () => 'pnpm typecheck',
  '*.{json,css,scss,md,yml,yaml}': 'prettier --write',
};
