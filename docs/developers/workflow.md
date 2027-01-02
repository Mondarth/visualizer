# Workflow

How changes travel from a branch to a release, and what each GitHub Actions workflow does on the way. To set the
repository up for it, see [](github-setup.md).

## Branches

`dev`
: The default branch, where work is integrated. Every change reaches it through a pull request.

`main`
: The released code. It only receives merges from `dev`, and every push to it may produce a release.

Short-lived branches
: One per change, created from `dev` and named for the change: `feat/…`, `fix/…`, `docs/…`.

Both `dev` and `main` are protected by rulesets: no direct pushes, force pushes or deletions, and a pull request whose
required checks have passed. Only the release App may bypass them, to push the release commit.

## Making a change

1. Create a branch from `dev`:

   ```sh
   git switch dev && git pull
   git switch -c feat/my-change
   ```

2. Write a failing test first, then the change. A bug fix starts with a test that reproduces the bug.
3. Commit with Conventional Commits; the commit hooks check each commit as you make it (see `CONTRIBUTING.md`).
4. Push and open a pull request against **`dev`**.
5. Merge once **CI passed** is green. Any merge method is allowed on `dev`.

## Releasing

1. Open a pull request from `dev` to `main`. Besides Dev CI, it runs the end-to-end tests, which must pass
   (**E2E passed**).
2. Merge it with a **merge commit**, the only method `main` allows, so that semantic-release sees every commit.
3. The *Release* workflow takes over: nothing in a release is done by hand.

The commits since the last release decide the version:

| Commit                                                              | Release |
| ------------------------------------------------------------------- | ------- |
| `fix`                                                               | patch   |
| `feat`                                                              | minor   |
| `!` after the scope, or a `BREAKING CHANGE:` footer                 | major   |
| `build(deps)`: an update of a runtime dependency (`dependencies`)    | patch   |
| `docs`, `test`, `refactor`, `style`, `perf`, `ci`, `chore`, any other `build` | none |

A merge with none of those releases nothing; the commits are released with the next one that
does.

## Workflows

| Workflow                                 | Runs on                                                    | Purpose                                                       |
| ---------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------- |
| Dev CI (`dev.yml`)                       | pushes to `dev`, pull requests, the release workflow       | The quality gate                                              |
| E2E (`e2e.yml`)                          | pull requests to `main`, by hand                           | Playwright against a real Foundry VTT server                  |
| Release (`release.yml`)                  | pushes to `main`, by hand                                  | Dev CI, then semantic-release, the docs and the `dev` update  |
| User guides (`docs-visualizer-module.yml`, `docs-visualizer-dnd5e.yml`) | pull requests that change `packages/visualizer/docs` or `packages/dnd5e/docs`, the release workflow, by hand | Build the user guide of each module, and publish it on docs.mondarth.com ([](documentation.md)) |
| Developer guide (`docs-visualizer-developer.yml`) | pull requests and pushes to `main` that change `docs/`, by hand | Builds this guide, and publishes it to GitHub Pages ([](documentation.md)) |
| Publish to Foundry VTT (`publish-to-foundry.yml`) | the release workflow, by hand                     | Publishes a release to Foundry VTT's package listing          |
| CodeQL (`codeql.yml`)                    | pushes and pull requests to `dev` and `main`, weekly       | Code scanning of the TypeScript and of the workflows|
| Dependency review                        | pull requests                                              | Fails pull requests that add vulnerable dependencies          |

### Dev CI

The full quality gate, run on every push to `dev`, on every pull request to `dev` or `main`, and as the first stage of
every release. Its jobs run in parallel:

| Job             | Checks                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------- |
| Commit messages | commitlint over the pull request's commits (pull requests only)                             |
| Typecheck       | `pnpm typecheck`: the module, the tooling scripts and the unit tests                        |
| Lint            | ESLint with no warnings allowed, and Prettier for the remaining file types                  |
| Svelte check    | `svelte-check`, once the project has a component                                            |
| Unit tests      | the tests with the coverage thresholds; uploads the coverage to Codecov                     |
| Build           | builds the bundle and keeps it, with `module.json`, as an artifact                          |
| CI passed       | succeeds only if every job above passed or was skipped: the rulesets' required check        |

A newer push to a pull request cancels the run in progress. Artifacts are kept for seven days.

### E2E

Builds the module, installs the pinned game system, starts the pinned Foundry VTT server in Docker and runs the
Playwright suite in Chromium, Firefox and WebKit, one browser at a time: one licence runs one server at a time. It
comments the result on the pull request and attaches the Playwright reports to the run. **E2E passed** is the check
for the `main` ruleset to require.

Because it needs the Foundry VTT licence and takes a while, it runs on pull requests to `main` rather than on every
pull request. Start it by hand (*Actions → E2E → Run workflow*) to test a branch sooner. Pull requests from forks
cannot read the licence secrets, so it is skipped for them.

### Release

Runs on every push to `main`:

1. **CI**: the whole of Dev CI. Nothing is released unless it passes.
2. **Semantic release**, with a token from the release App, for Visualizer and then for the module for dnd5e:
   1. if the module has no version tag yet, tags an early commit as version 0.0.0, so that versions start at `0.x` (see `CONTRIBUTING.md`);
   2. works out the next version from the commits since the module's last tag that change its folder or `packages/api`, and leaves the module out if none warrants a release;
   3. writes the release notes and the module's `CHANGELOG.md`;
   4. runs `packages/release/scripts/package-module.ts`, which stamps the version into `module.json`, builds the
      module and zips it into the `releases` folder of its package;
   5. commits `chore(release): … [skip ci]` to `main` and tags it;
   6. publishes the GitHub release with the zip and `module.json` attached.
3. For each module that was released, in parallel:
   - **Publish the user guide** builds it at the release's tag and publishes it on docs.mondarth.com, under that version.
   - **Publish to Foundry VTT** publishes the release to Foundry VTT's package listing, if the module is listed there and
     the repository has its token ([](github-setup.md), step 10).
4. **Bring dev up to date** fast-forwards `dev` to the release commits, so that `dev` carries the new versions and
   changelogs. If `dev` has moved on in the meantime, it opens a pull request from `main` to `dev` instead; merge it
   with a merge commit.

| Module | Folder | Tags | Archive |
| --- | --- | --- | --- |
| Mondarth Visualizer | `packages/visualizer` | `v<version>` | `module-v<version>.zip` |
| Mondarth Visualizer (D&D 5e) | `packages/dnd5e` | `dnd5e-v<version>` | `module-dnd5e-v<version>.zip` |

The releases of the second are GitHub pre-releases, so that GitHub's latest release is always Visualizer's. Foundry VTT does not go by either: it installs
and updates each module from its manifest on `main`, which each release updates:

```
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/visualizer/module.json
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/dnd5e/module.json
```

The workflow can also be started by hand on `main` (*Actions → Release → Run workflow*). It then releases only if
there are releasable commits.

### Adding a package to the releases

Each package that is released gets versions, a changelog and tags of its own:

1. Give it a `release.config.js`, modelled on the one in `packages/visualizer`. `packageFolders` adds the packages that it depends on, so that a change to one of those counts too.
2. Give its tags a prefix, such as `dnd5e-v${version}`, and add it to *Start versioning at 0.x* in `release.yml`. Visualizer's are plain `v<version>`. Publish it with `asPrerelease`.
3. Add a script `release:<name>` to the root's `package.json`, and a step that runs it to `release.yml`, after Visualizer's, with jobs that publish what was released.
4. Cover it in `packages/release/tests/configs.test.ts`.

## Dependency updates

Dependabot checks weekly for updates to the npm packages and the GitHub Actions, and
raises them as pull requests against `dev`. Related packages are grouped into one pull
request (Vite and its Svelte plugin, Vitest, the commit tooling, semantic-release). Review and merge them like any other pull request; they reach
users with the next release.

With Dependabot security updates on, Dependabot also opens pull requests for vulnerable dependencies as soon as an
advisory is published. A security update may bump one package of a group on its own; if it breaks the build (for
example `vitest` without `@vitest/coverage-v8`), close it and merge the grouped update instead.

## Coverage

The unit tests fail when coverage drops below the thresholds in each package's `vite.config.ts`. Set them just below the measured
level and raise them as tests are added; never lower them to get a change through. When a tool upgrade changes how
coverage is measured, re-measure and say so in the commit.

Coverage is also uploaded to Codecov, which comments the change on each pull request. Its checks are informational.
