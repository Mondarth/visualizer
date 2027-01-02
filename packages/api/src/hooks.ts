import type { VisualizerApi } from './api';

/** The hooks that Visualizer and other modules find each other by. */
declare module 'fvtt-types/configuration' {
  /** Everything that the modules run is started from the `init` hook, so the parts of `game` set up by then can be assumed. */
  interface AssumeHookRan {
    init: never;
  }

  // eslint-disable-next-line @typescript-eslint/no-namespace -- It is how hooks are declared.
  namespace Hooks {
    interface HookConfig {
      /** Sent by Visualizer during `setup`, for others to register what they bring. */
      'mondarth-visualizer.ready': (api: VisualizerApi) => void;
      /** Sent by a module, with its ID, once it has registered all that it brings. Sent again, it is loaded again. */
      'mondarth-visualizer.moduleReady': (module: string) => void;
    }
  }

  interface ModuleConfig {
    'mondarth-visualizer': { api?: VisualizerApi };
  }
}
