/** The parts of a Foundry VTT manifest that a release changes, and the repository's address. */
export interface Manifest {
  url: string;
  version: string;
  manifest: string;
  download: string;
  [key: string]: unknown;
}

/** A release of one of the repository's modules. */
export interface ModuleRelease {
  /** Without a leading `v`. */
  version: string;
  /** The name of the archive that Foundry VTT installs. */
  archive: string;
}

/**
 * Work out a module's release from its tag.
 * @param tag - The tag: `v<version>`, or `<name>-v<version>` for any module but Visualizer
 * @returns The release
 */
export function releaseOf(tag: string): ModuleRelease {
  const version = /^(?:[a-z0-9-]+-)?v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(tag)?.[1];
  if (version === undefined) throw new Error(`${tag} is not a release's tag, such as v1.2.3 or dnd5e-v1.2.3`);
  return { version, archive: `module-${tag}.zip` };
}

/**
 * Write a release into a module's manifest: its version and the link to its archive. Installed copies find updates from the
 * manifest committed to `main`, which the release commit updates, as GitHub's latest release may be another module's.
 * @param manifest - The manifest
 * @param folder - The module's folder, from the repository's root
 * @param tag - The release's tag
 * @returns The manifest of that release
 */
export function stampManifest(manifest: Manifest, folder: string, tag: string): Manifest {
  const { version, archive } = releaseOf(tag);
  const { pathname } = new URL(manifest.url);
  return {
    ...manifest,
    version,
    manifest: `https://raw.githubusercontent.com${pathname}/main/${folder}/module.json`,
    download: `${manifest.url}/releases/download/${tag}/${archive}`,
  };
}
