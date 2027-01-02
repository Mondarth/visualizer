/**
 * Count how often an effect reads something, as a component would.
 * @param read - Reads it
 * @returns How often it did so far, and what stops it
 */
export function countReads(read: () => unknown): { reads: () => number; stop: () => void } {
  let count = 0;
  const stop = $effect.root(() => {
    $effect(() => {
      read();
      count++;
    });
  });
  return { reads: () => count, stop };
}
