/** Writes to the console for one module. */
export interface Logger {
  /** Writes a debug message, if `CONFIG.debug.hooks` is enabled. */
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

/**
 * Create a module's logger. Every message begins with the module's ID, so that it can be filtered in the console. Debug messages are
 * only written while Foundry's hook debugging (`CONFIG.debug.hooks`) is switched on.
 * @param id - The ID of the module
 * @returns The logger
 */
export function createLogger(id: string): Logger {
  const prefix = `${id} |`;
  return {
    debug: (...args) => {
      if (CONFIG.debug.hooks) console.debug(prefix, ...args);
    },
    info: (...args) => {
      console.info(prefix, ...args);
    },
    warn: (...args) => {
      console.warn(prefix, ...args);
    },
    error: (...args) => {
      console.error(prefix, ...args);
    },
  };
}
