# Setup

Once the [](prerequisites.md) are installed, setup is simple enough.

```sh
git clone https://github.com/Mondarth/visualizer.git
cd visualizer
git switch dev
pnpm install
```

`pnpm install` also installs the git hooks. Work happens on branches from `dev`; [](workflow.md) describes how changes
reach a release, and `CONTRIBUTING.md` the checks and commit message rules.

The repository is a workspace of packages:

| Folder | Holds |
| --- | --- |
| `packages/visualizer` | The module: its manifest, source, tests, user guide, and the scripts that package it |
| `packages/dnd5e` | The module that describes dnd5e to Visualizer: its manifest, source and tests |
| `packages/api` | What the two agree on |
| `packages/release` | What lets semantic-release release each package by itself |
| `docs` | This guide for developers |
| The root | Tools and settings that all packages share |

Run the commands in the root. `pnpm build`, `pnpm test` and the like then run in each package that has them. To run one in a single package, name it, such as `pnpm --filter @mondarth/visualizer test`.

## Running a development Foundry VTT

The compose file in `.foundryvtt/` runs the pinned Foundry VTT release (`VERSION` in `.foundryvtt/.env`) with
`module.json` and `dist` of `packages/visualizer` and `packages/dnd5e` mounted, read-only, as the modules `mondarth-visualizer` and `mondarth-visualizer-dnd5e`: only what Foundry VTT loads, as the release
package lays it out. Enable both in your world. The compendiums of the module for dnd5e (`packages/dnd5e/packs`) are mounted too, and not read-only, as Foundry VTT keeps a lock beside them.
If a module gains other folders that Foundry VTT loads, mount them there as well.

1. Copy `.foundryvtt/secrets.example.json` to `.foundryvtt/secrets.json` and fill in your foundryvtt.com credentials,
   your licence key and an admin password for the server. The file is ignored by {program}`git`.
2. Build the modules once, so that Foundry finds the bundles named in each `module.json`:

   ```sh
   pnpm build
   ```

3. Start Foundry VTT, on <http://localhost:30000>:

   ```sh
   pnpm serve:vtt
   ```

   To use another host name or port on your machine, create `.foundryvtt/.env.local`, which is ignored by
   {program}`git`, before you start it. Either line can be left out:

   ```sh
   FOUNDRY_HOSTNAME=my-dev-box
   FOUNDRY_PORT=30001
   ```

   Do not put these two in `.foundryvtt/.env`: that file is committed, and is for what every developer shares. Foundry VTT
   ties its signed licence to the host name, so changing it means accepting the licence again.

   The server keeps its data in `.foundryvtt/data`, which is ignored by {program}`git`. The script creates the
   directory if it is missing, down to the places this project is mounted inside it, so that they belong to you: left
   to Docker, they would be created as root. It then runs Foundry VTT as you rather than as the image's own user (uid
   1000), so that Foundry VTT can write there; otherwise it hangs. For the same reason, do not start the server with
   `docker compose up` directly.

   The `dist` folder must exist when the server starts, so build first. `pnpm build` writes into it without removing it,
   so the server sees each build. Anything that removes `dist` and makes it again, such as packaging a release, leaves
   the server with the old, removed folder: restart it with `docker compose restart` in `.foundryvtt/`.

   Foundry VTT keeps compendiums open while a world runs, so `pnpm build` cannot change them then. It says so, and leaves those of the last build. Only the sets in
   `packages/dnd5e/src/sets` go into them, and the module itself has the new ones in any case. To see the new compendiums, return to Foundry VTT's setup screen, build, and launch the world again.

   If this is the first time the VTT server has been run then it will take a few seconds to become available (the Foundry VTT xip is downloaded and installed). You will also need to complete the initial setup of Foundry (accepting the license etc.).

4. Start the {{HMR}} development server:

   ```sh
   pnpm dev
   ```

   Open <http://localhost:31002> rather than Foundry VTT's own port. The development server serves the module straight from `packages/visualizer/src/`
   and passes everything else on to Foundry VTT. That includes the D&D 5e module, so run `pnpm --filter @mondarth/visualizer-dnd5e build` after a change to it, and
   reload the page.

   The host name the development server answers to (besides `localhost`) and the two ports default to the values in
   `DEFAULTS` at the top of `packages/visualizer/vite.config.ts`. To change them on one machine without editing that file, create
   `.pdt/mount.json` in the root, which is ignored by {program}`git`. Every key is optional:

   ```json
   { "hostname": "my-dev-box", "ports": { "base": 30001, "dev": 31002 } }
   ```

   `ports.base` must be the port Foundry VTT is published on (`FOUNDRY_PORT`), or the development server passes requests on
   to the wrong server.

   Set the `PDT_MOUNT_CONFIG` environment variable to read the settings from a different file; a relative path is
   resolved from the root of the repository.

## The module manifest

`packages/visualizer/module.json` was filled in when the project was generated. Review:

`title` and `description`
: These appear on Foundry's Add-on Modules page. Keep the description short.

`authors`
: Provide at least one author entry.

`compatibility`
: Which versions of Foundry this module is compatible with.

`relationships`
: Any game systems and modules this module requires.

You may also need to set various other values in `module.json` (e.g. `socket` if your module uses sockets), but
these will vary widely according to what your module does.

If you use {program}`github` for your versioning and distribution then you can leave the following entries alone and
the release workflow will maintain them for you. (Otherwise, see [](#replacing-github).)

- `version`
- `manifest`
- `download`

## Repository settings

The workflows in `.github/workflows` need a release GitHub App, a few secrets, GitHub Pages, and rulesets protecting
`dev` and `main`. [](github-setup.md) walks through setting them up.
