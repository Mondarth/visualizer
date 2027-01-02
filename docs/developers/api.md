# The API

How a module describes a game system to Visualizer. Visualizer itself is to know no particular game: see [](#ed-modules).

:::{warning}
The API is not stable yet, and its `version` is 0. Visualizer is not released before the editor is done and a game system's turns can be
followed from its charts and rules alone, which will change much of this. **Do not build a module on it yet.**
:::

D&D 5e is described by a module of its own, *Mondarth Visualizer (D&D 5e)* (`mondarth-visualizer-dnd5e`), in `packages/dnd5e`. It registers like any other module
(`register.ts`), and lint rules keep the two apart: neither imports anything from the other's folder. Only their tests do, to play dnd5e with both.

## What is shared

A module gets what it needs of Visualizer in two ways:

- **The package `@mondarth/visualizer-api`** (`packages/api`) has the types, and helpers that depend on nothing but what they are given, such as `calculate` and
  `withTransitions`. Each module bundles the ones that it uses.
- **The API object**, which comes with the hook `mondarth-visualizer.ready`, has the functions that go by what is loaded, such as `evaluate`, `combine` and `startRun`
  (`Shared` in `api.ts`). A module that bundled its own copy of these would find no vocabulary, formulas or rules in it.

These functions cannot be used before the hook, so a module must not call them while its code loads. For 5e, `packages/dnd5e/src/module/visualizer.ts` passes them on under their own
names, and throws an error if it is too early.

## Registering

```js
Hooks.once("mondarth-visualizer.ready", (api) => {
  api.registerSystem("my-module", description);
  Hooks.callAll("mondarth-visualizer.moduleReady", "my-module");
});
```

1. **Visualizer sends `mondarth-visualizer.ready`**, with the API, during Foundry's `setup`. So listen for it as your code loads, or during `init`. Later, the API is at
   `game.modules.get('mondarth-visualizer').api`.
2. **`registerSystem`** takes in the description. Nothing of it is used yet, so there is time to prepare more.
3. **Send `mondarth-visualizer.moduleReady`**, with the ID of your module. Visualizer then checks and loads the description as a whole.

To change something while the game runs, register the new description, and send `moduleReady` again. What was registered before is replaced as a whole, its listeners are removed, and open windows are
rendered again. Turns in progress are worked out anew from what was recorded, and the charts of what is being used are made anew, and go on where they stood.

- **All or nothing.** If something is wrong with the vocabulary, formulas or rules, what was loaded before stays. The GM is told, and the console says what is wrong.
- **One module for each game system.** A second one that describes the same game system is refused.
- **Another game system than the world's** is passed over.
- **If no active module describes the world's game system**, Visualizer has nothing to show, and tells the GM so.

## What a description holds

|              |                                                                                                                                    |                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `system`     | The ID of Foundry's package for the game system                                                                                    | `dnd5e`                                                |
| `editions` | The vocabulary, formulas and rules, as a set for each edition of the game. See [](#schema-editions) | 2024 and 2014 |
| `needs?` | What the code of the module relies on in every edition, by table. No change set can take it away | The three budgets, what can happen, the questions |
| `sets`       | The change sets that come with it, all off at first                                                                                | Three homebrew sets                                    |
| `events`     | Sources that name what happens in play, for charts to follow. See [](#bm-following-play)                                           | dnd5e's messages and hooks, and midi-qol's             |
| `sources`    | Sources that report what is used and spent                                                                                         | dnd5e's chat cards, and midi-qol's count               |
| `documents`  | Reads items: what has charts, and the charts of an item or an activity                                                             | dnd5e's items                                          |
| `turns`      | Follows the turns of a combat. See [](#api-turns)                                                                                  | The turn and the Reaction                              |
| `uses`       | Knows the charts of what is used, where that takes more than they say. See [](#api-uses)                                           | Concentration, long castings                           |
| `comparison`? | Compares what comes of play with what was expected. See [](#api-comparison) | Hits, saves, damage, healing, effects and Concentration, with midi-qol |
| `castings`?  | Acts on what is made to wait for its last turn                                                                                     | Long castings                                          |
| `start`?     | Starts whatever else the module does                                                                                               | Long castings, and the entry in dnd5e's own item menus |

The types are in `packages/api/src/game-system.ts`.

**Listen through `listen`.** Each `start` is given a function `listen`, which takes what `Hooks.on` takes. Use it instead of `Hooks.on`. Visualizer then removes the listeners when the module is loaded again;
any others would still be there, and count everything twice.

**Leave out what is not there.** A module that reads midi-qol, for example, adds its source only if midi-qol is active.

Only the description knows how the game system arranges its data. Visualizer passes Foundry's documents on to `documents`, and
gets back what it can show.

(api-turns)=

## Following a turn

Visualizer keeps the record of what was used, and shows the result. What a turn consists of is the game system's business: `turns.read` is given what was recorded of a combatant since its latest turn began,
and returns how that turn stands.

|                          |                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `charts`                 | Any number of them, each with its machine and active nodes. If a chart has regions, a user can hide each of them, or else the chart as a whole |
| `budgets`                | What there is to spend, with the least and most that was spent                                                                                 |
| `missing`                | Parts of the charts that the combatant cannot use, and why                                                                                     |
| `notes`, `lists`, `ways` | Whatever else there is to say: in lines, in lists, and about single uses                                                                       |
| `latest`                 | The chart and state that the latest use is carried out in, for its own charts to be shown there                                                |
| `inform`                 | Says how something that matters to a state stands now                                                                                          |

All text in it is in the user's language already. Return the same machine as before if nothing about it changed, as its diagram is laid out again otherwise.

`turns.sections` names the charts that a reading has, by the same IDs. A user can leave out each of them for every combatant. The first is that of the turn itself, and what is used outside combat goes by it.

`turns.events` names what is to be recorded of a turn besides what is used in it, such as `disengage`. Mark what comes of a move with `ofMove`, and it is taken back if the move is undone.

For 5e, `packages/dnd5e/src/module/turns.ts` does this. It lets the engine follow the chart of the turn (`follow-turn.ts`). A made-up game in the tests (`tests/unit/mocks/three-actions.ts`) has a turn with
one chart and one budget. Nothing in the window is written for either.

This is code for now. Once charts can have conditional and repeated parts, the turn becomes a chart that a GM can edit, and this part of the API goes away.

(api-uses)=

## Following what is used

Visualizer runs the charts of what is used by itself, with the engine. `uses` answers what the charts do not say:

- `concerns`: whether an event is about a chart. An actor can be under several effects, so that the end of one says nothing of the others.
- `progressOf`: how many turns an action has taken, and how many it takes, if it takes several.
- `isReady`: whether what was made to wait for its last turn is only waiting to be used now.
- `standingOf`: where the charts stand if nobody runs them, as without a GM.

It expects two things of the charts that `machinesOf` makes. The first is the source's own, and the one for each target has the same ID with `.target` after it. And a chart that an actor is only ever in one of, such as
Concentration, is marked as `single`.

(api-comparison)=

## Comparing with what was expected

Visualizer marks [unexpected results](finding-faults.md) in the charts, lists them, and keeps and reports them. What was expected, and what came of it, is the game system's business, and `comparison` says so:

- `hear`: is told everything that happens, under the names that `events` give it.
- `of`: what was found about a use, by its chat card.
- `differing`: the cases in which something differs, the most recent first.
- `watch`: calls a function when either can have changed.
- `describe`: puts a finding into words. Names come from the function that it is given, as a report names nobody.
- `actorsIn`: whom a finding names, for a report to number them.
- `modules`: the modules that have a part in it, whose versions go into a report.

A finding says whom it is about, which states of the chart it belongs to, and whether it was `expected`, is `explained`, `differs` or is `unknown`. Whatever else it holds is the game system's own, and comes back in `describe`.
Findings and cases are plain data, as a GM can keep them. Kept cases can be older than the module, so `describe` has to cope with what it made before.

It is only asked on a GM's client. Without a `comparison`, *Mark unexpected results* is not offered.

For 5e, `packages/dnd5e/src/module/compare/` does this. The types are in `packages/api/src/comparison.ts`.

## Names

Budgets, events and the rest have the names that the [vocabulary](schemas.md) gives them. Visualizer knows only the [general events](schemas.md), such as `turn.start`.

- A source can only announce events that the vocabulary has. Others are not passed on, and the console says which.
- A status can have an event of its own, as `concentrating` has in 5e. Visualizer then announces that when an effect brings the status.
- The vocabulary says what a GM can limit outside combat: the budget that is `limitedOutside`, and the kinds of use in `categories`. The sources then note for each use whether it counts.

## Opening the diagrams of an item

Visualizer adds _Show State Diagram_ to the header of item sheets and to chat cards. For any other menu, `api.itemMenuEntry(item)` makes the entry, with an `icon`, a `label` and an
`onClick`. It is `undefined` if there are no charts of the item, or the user may not see them.

## What is still missing

Charts are made by code, until they can be edited. Only game systems can register, and no extensions of them yet.
