# Documentation

There are three guides:

| Guide | Pages | Published |
| --- | --- | --- |
| For those who use the module | `packages/visualizer/docs` | On [docs.mondarth.com](https://docs.mondarth.com/visualizer/module/latest/), for each version, at its release |
| For those who use the module for dnd5e | `packages/dnd5e/docs` | [Likewise](https://docs.mondarth.com/visualizer/dnd5e/latest/) |
| For developers, this one | `docs` | On the repository's GitHub Pages, when `main` changes it |

All are set up by
[`@mondarth/create-docs`](https://mondarth.github.io/docs/developer/create-docs/), written in
[MyST Markdown](https://mystmd.org) and built with mystmd in a toolchain image, `ghcr.io/mondarth/myst`. Nothing but
Docker is needed on the host: neither mystmd nor its dependencies are installed in the project.

## Building and previewing

```sh
pnpm docs:module:build      # the user guide, into packages/visualizer/docs/_build/html
pnpm docs:module:dev        # its live preview on http://localhost:8000
pnpm docs:dnd5e:build       # that of the module for dnd5e, and docs:dnd5e:dev its preview
pnpm docs:developer:build   # this guide, into docs/_build/html
pnpm docs:developer:dev     # its live preview on http://localhost:8000
```

A warning from mystmd, or anything the renderer cannot render, fails the build.

## Writing pages

Each page is a Markdown file listed in the contents, `project.toc` in the guide's `myst.yml`, the first of them the home page.
A page left out is not built; one listed with `hidden: true` is built, but kept out of the contents shown.

Abbreviations used on several pages, such as {{HMR}}, are `substitutions` in the set's manifest,
`mondarth-docs.json`, which also holds the documentation's title, its author and where its version comes from
(the module's `module.json`).

## Publishing

Each guide has a workflow of its own, which builds it on each pull request that changes it.

- **The user guides**, `.github/workflows/docs-visualizer-module.yml` and `docs-visualizer-dnd5e.yml`: the *Release* workflow calls it at each release. It can also be run by hand, to correct the guide of a version already
  released. Each needs its upload key from docs.mondarth.com, as the secret `MONDARTH_DOCS_KEY_VISUALIZER_MODULE` or `MONDARTH_DOCS_KEY_VISUALIZER_DND5E` ([](github-setup.md)).
- **This guide**, `.github/workflows/docs-visualizer-developer.yml`: when a push to `main` changes it, or by hand.

`pnpm docs:module:check`, `pnpm docs:dnd5e:check` and `pnpm docs:developer:check` check that the repository is set up for each, with the GitHub CLI.

## Updating the tooling

The toolchain image is used at its major version. Fetch its newest release with:

```sh
docker compose -f docs/compose.yaml pull
```

Each guide's `compose.yaml`, `.gitignore`, workflow and `docs:*` scripts are generated. Do not edit them;
once Dependabot has updated `@mondarth/create-docs`, bring them up to date with:

```sh
pnpm exec create-docs --dir docs --name developer
pnpm exec create-docs --dir packages/visualizer/docs
pnpm exec create-docs --dir packages/dnd5e/docs --name dnd5e
```

It keeps a generated file that was changed by hand, and shows the difference; `--force` replaces it.
