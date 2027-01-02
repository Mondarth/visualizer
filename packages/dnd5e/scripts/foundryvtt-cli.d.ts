/** What is used here of Foundry's command line tool, which comes without types. */
declare module '@foundryvtt/foundryvtt-cli' {
  /**
   * Build a compendium from files with one document each.
   * @param source - The folder with the files
   * @param target - The folder of the compendium. What it has that is not in the files is removed
   */
  export function compilePack(source: string, target: string): Promise<void>;
}
