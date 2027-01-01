# The API

How a module describes a game system to Visualizer. Visualizer itself is to know no particular game: see [](#ed-modules).

:::{warning}
The API is not stable yet, and its `version` is 0. Anything can change until an extension and the small game of the tests use it too.
:::

What is described for 5e is still part of Visualizer, in `packages/visualizer/src/module/dnd5e`, but it is registered through the API like that of any
other module (`register.ts`). It moves to a package of its own once nothing else in Visualizer refers to it.

## Registering

```js
Hooks.once('mondarth-visualizer.ready', api => {
  api.registerSystem('my-module', description);
  Hooks.callAll('mondarth-visualizer.moduleReady', 'my-module');
});
```

1. **Visualizer sends `mondarth-visualizer.ready`**, with the API, during Foundry's `setup`. So listen for it as your code loads, or during `init`. Later, the API is at
   `game.modules.get('mondarth-visualizer').api`.
2. **`registerSystem`** takes in the description. Nothing of it is used yet, so there is time to prepare more.
3. **Send `mondarth-visualizer.moduleReady`**, with the ID of your module. Visualizer then checks and loads the description as a whole.

To change something while the game runs, register the new description, and send `moduleReady` again. What was registered before is replaced as a whole, its listeners are removed, and open windows are
rendered again. Turns in progress are worked out anew from what was recorded.

- **All or nothing.** If something is wrong with the vocabulary, formulas or rules, what was loaded before stays. The GM is told, and the console says what is wrong.
- **One module for each game system.** A second one that describes the same game system is refused.
- **Another game system than the world's** is passed over.

## What a description holds

| | | |
| --- | --- | --- |
| `system` | The ID of Foundry's package for the game system | `dnd5e` |
| `blocks` | For each edition: its `vocabulary`, and perhaps `formulas` and `rules`. See [](schemas.md) | 2024 and 2014 |
| `sets` | The change sets that come with it, all off at first | Three homebrew sets |
| `events` | Sources that name what happens in play, for charts to follow. See [](#bm-following-play) | dnd5e's messages and hooks, and midi-qol's |
| `sources` | Sources that report what is used and spent | dnd5e's chat cards, and midi-qol's count |
| `comparison` | Reads what the comparison of results needs: defences, what an activity does, what sees to Concentration | dnd5e, with midi-qol |
| `castings`? | Acts on what is made to wait for its last turn | Long castings |
| `start`? | Starts whatever else the module does | Long castings |

The types are in `packages/visualizer/src/module/api/game-system.ts`.

**Listen through `listen`.** Each `start` is given a function `listen`, which takes what `Hooks.on` takes. Use it instead of `Hooks.on`. Visualizer then removes the listeners when the module is loaded again;
any others would still be there, and count everything twice.

**Leave out what is not there.** A module that reads midi-qol, for example, adds its source only if midi-qol is active.

## What is still missing

Visualizer still refers to 5e directly for the charts of the turn, for reading actors and items, and for the words that the comparison uses. These follow, one part at a time.
