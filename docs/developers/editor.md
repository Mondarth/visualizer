# Proposal: the editor, forms and tables

:::{note}
A design proposal, of which nothing is built. It is step 6 of [](building-blocks.md), and covers vocabulary, formulas and rules. Editing charts gets a proposal of its own.
:::

## Summary

A GM can make change sets, and not only turn on those that somebody else made.

- **Visualizer describes no game.** Each game system comes in a module of its own, and so do extensions of it. See [](#ed-modules).
- **The game system is a set like any other.** Its blocks move out of the code into a journal page, which has a version and is locked. See [](#ed-system).
- **Start from what is there.** The editor shows the game system's own tables, formulas and rules, each with *Change*. Nobody starts with an empty form.
- **A set is a journal page.** It can be edited at any time, and play goes by a copy that is only replaced when a GM applies the changes.
- **Plain data, without code of its own.** What the editor offers comes from the vocabulary, so it knows nothing about 5e.

Two things in the present code have to change first: see [](#ed-first).

(ed-modules)=

## One module for each game system

Game systems change independently of Visualizer, and new ones may be made with it. The package of a game system, such as dnd5e, belongs to somebody else. So neither can hold our description of
it, and it gets a module of its own:

```{mermaid}
flowchart TD
  E["Extension modules<br>more mechanics, from other books for example"] --> S
  S["Game system module<br>blocks, adapter"] --> V["Visualizer<br>engine, display, editor, comparison, API"]
  S --> D["dnd5e<br>not ours"]
```

| Module | Holds | Knows about |
| --- | --- | --- |
| **Visualizer** | The engine, display, editor and comparison, general events such as turns and movement, and the API | Foundry only |
| **Game system module**, such as one for dnd5e | A compendium with the game system's sets and examples of homebrew. The adapter, and how midi-qol, CAT and CPR are read, as all three are made for dnd5e | Visualizer and its game system |
| **Extension module** | A compendium with more mechanics, and code if they need any | Visualizer, and the game system module that it extends |

- **The boundary is clear**: whatever names something of a particular game does not belong in Visualizer.
- **Code is possible without snippets.** What cannot be data or a snippet is part of the module, and gets in through the API.
- **Foundry looks after the versions.** A module's manifest names the versions of Visualizer and of the game system that it works with.
- **Without a game system module**, Visualizer says which one is missing, and shows nothing else.

### Names and requirements

| | Title | ID | Requires |
| --- | --- | --- | --- |
| **Visualizer** | Mondarth Visualizer | `mondarth-visualizer` | Nothing |
| **Game system** | Mondarth Visualizer (D&D 5e) | `mondarth-visualizer-dnd5e` | Visualizer, and the system dnd5e |
| **Extension** | Mondarth Visualizer (More Masteries) | `mondarth-visualizer-more-masteries` | The game system module that it extends |

- **The title is the base name, with the game system or extension in parentheses.** So they stand together in Foundry's lists. Visualizer's own windows use only what is in the parentheses.
- **A GM installs the module for the game**, and Visualizer comes with it as a requirement. An extension brings both. Each requirement gives the address of the manifest, so that Foundry can find it.
- **Visualizer requires none of them**, and no longer names dnd5e in its manifest.

**Extensions are not homebrew.** They add to the game system, and change what is *expected*, so the comparison goes by them. They rank just above the game system, and are locked like it. So there
is a third kind of set, *Extension*.

### How it is separated

About a third of the code is about 5e or modules for it (5,300 of 16,400 lines), and 28 files of the rest refer to it directly. It is separated in three steps:

1. **The repository becomes a workspace of packages**, as [EMMA](https://github.com/Mondarth/EMMA) is. At first everything moves into one package unchanged. See [](#ed-repository).
2. **The 5e code moves to a package of its own**, a part at a time, and reaches the rest only by registering itself. It is a second module from then on.
3. **A repository of its own** for the game system module, once the API has settled. Until then, most changes to the API need both sides changed together.

**The API comes earlier than planned.** It starts with what the game system module needs: to register its sets, its adapter and its readers of other modules. It has a version, and is marked as *not yet stable* until an
extension and the small test system use it too.

(ed-repository)=

### The repository

It follows EMMA, which already releases two products from one repository, each with its own versions and documentation:

| Folder | Holds | In EMMA |
| --- | --- | --- |
| `packages/visualizer` | The Visualizer module, with its manifest, tests and user guide | `packages/module` |
| `packages/dnd5e` | The module for dnd5e, likewise, with its compendium as files | `packages/extension` |
| `packages/api` | What the two agree on: the types of the blocks and of the API, and little else | `packages/core` |
| `packages/release` | What lets semantic-release release each package by itself | `packages/release` |
| `docs` | The developer guide | `docs` |
| The root | Tools and settings that all packages share, and the workflows | The same |

- **A package can only import what it names as a dependency.** `dnd5e` names `api`, but not `visualizer`, and the other way round. A lint rule also refuses paths that lead out of a package. So the boundary
  is part of the layout.
- **Each module has its own releases**, from the commits that change it or `api`: `v<version>` for Visualizer and `dnd5e-v<version>` for the other, each with its changelog. A change to `api` releases both.
- **The manifest's address changes.** It now points to the newest release on GitHub, which could be that of the other module. As in EMMA, it will point to the manifest on `main`. This has
  to come before the first release.
- **Three sets of documentation**: a user guide for each module, published at its release, and the developer guide, which now shares a set with the user guide.
- **Foundry's package listing** needs an entry for the second module, with a release token of its own.
- **Development servers** have to be made again once, as the folders that they show to Foundry move.

### How modules are loaded

Nothing depends on the order in which modules start. Visualizer says when it is ready, a module then registers, and says when it is ready itself:

```{mermaid}
sequenceDiagram
  participant V as Visualizer
  participant M as Game system or extension module
  M->>M: as its code loads: listens for Visualizer's hook
  V->>M: hook mondarth-visualizer.ready, with the API
  M->>V: registers its sets, adapter and readers
  Note over M: prepares whatever else it needs
  M->>V: hook mondarth-visualizer.moduleReady, with its ID
  V->>V: checks and loads it as a whole, then works everything out again
```

- **Visualizer signals during Foundry's `setup`.** By then the code of every module has loaded and `init` is over for all of them, so each has had the chance to listen. Without Visualizer, the signal never
  comes, and the module does nothing.
- **Whoever comes too late can ask.** The API is also on Visualizer's own module entry from then on, for a module or macro that only starts to listen afterwards.
- **Nothing registered is used before the module's own hook.** A module can take its time, to read a compendium for example.
- **The module's hook also loads it again.** What the module registered before is replaced as a whole, so nothing of it stays behind, and its old listeners are removed.
- **All or nothing.** If a module's registration has errors, what was loaded before stays, and the GM is told what is wrong.
- **An extension waits for what it extends.** Until then, and if that never comes, the Change Sets window says what it is waiting for.
- **Turns in progress are worked out again** from the chat cards and what was recorded, as after a change to the sets that are on.

(ed-system)=

## The game system as a set

A change set says how it differs from what is below it. The game system is the set at the bottom, with nothing below it, so **all its changes are additions**. It needs no
format, window or storage of its own:

```{mermaid}
flowchart LR
  G["D&D 2024, version 3<br>(locked)"] --> E["Extensions<br>(locked)"] --> C[Corrections] --> H[Homebrew]
```

| | The game system | An extension | Homebrew or a correction |
| --- | --- | --- | --- |
| **Page** | In the compendium of its module | In the compendium of its module | In the world's journal |
| **Edited** | No. Changes go into a set of one's own, or a copy | No, likewise | Yes |
| **How many are on** | Exactly one | Any number | Any number, in order |
| **Updated by** | Its module | Its module | The GM, or its original if it was imported |

The first two are locked because an update would otherwise overwrite what a GM changed. The comparison also needs to know what the game system itself says.

This is also how another game system gets in. It is a page that starts empty, or as a copy, such as *D&D 2014* from *D&D 2024*. Foundry's data for it still needs an
adapter, which is code. A system made with Visualizer is shared as a module in the same way.

### What moves out of the code

| | Now | Becomes data |
| --- | --- | --- |
| **Vocabulary, formulas, rules** and the three **homebrew** sets | Plain data in code files | At once |
| **Concentration**, the **Reaction** | Charts that are almost plain data | At once, but for the number of Reactions |
| **The turn**, a **long action** | Put together by code, depending on who acts | Once charts can have *conditional parts*, *repeated parts* and *parameters* |
| **The charts of activities**, a **Multiattack** | Made by code from an item | The pattern can be data: a template with places to fill in. Reading the item stays code |
| **The adapter**: dnd5e's documents, hooks and chat cards | Code | Never. It turns what Foundry does into named events and values. It moves to the game system module |
| **Engine, display, comparison** | Code, for any system | Never. It is all that stays in Visualizer |

The third row is the hard one. The turn has a part for each rule that brings a way to attack, leaves out what the actor does not have, and looks different when it is followed than when it is drawn.
A chart that is data needs a way to say *this part only if …* and *this part once for each …*. The editor for charts needs the same, so it is not extra work.

Each chart is moved as the turn was moved to the engine: both versions run side by side in the tests until they give the same result, and then the code goes.

**What is lost:** TypeScript now checks that the code only uses budgets and events that exist. Instead, the adapter lists the IDs that it needs, and that is checked as the blocks are
loaded. A change set that takes one of them away cannot be turned on.

### Items

Game systems and extensions hold *mechanics*. An item is *content* that uses them, and its chart is **derived**: the game system's template, filled in with the item's data. It is never stored, and needs no
set, version or approval. Where the item came from makes no difference, whether from dnd5e, another compendium or the world itself. Only what its data cannot say has to be kept somewhere:

| The item | Where that belongs |
| --- | --- |
| Uses only known mechanics | Nowhere |
| Comes from a module with new mechanics | The extension in that module has the rule, and the item's identifier says who has it |
| Was made in the world, with a new mechanic | A rule in a homebrew set, for its identifier |
| Brings a chart of its own | With the item. It ranks just above extensions, and below the GM's sets |
| Was given a changed chart in the world | With the item, above the GM's sets |

- **What an item's data says is what is expected of it.** A homemade sword that deals 3d12 is not a difference.
- **Identifiers are not unique.** A homemade item with the identifier of another gets the same rules.
- **What is only in an item's description is missed**, except for Multiattack. A chart should say that there is text it does not cover, but how to notice that reliably is open.

### Versions

Three things can change, and each needs something else:

| What changed | What happens |
| --- | --- |
| **The game system module brings a newer version of the blocks** | It replaces the old one. The GM is told what is different, and which of their sets touch the same entries |
| **The new version is too different for that** | It comes as a set with another ID, beside the old one, as D&D 2014 and 2024 are two sets. The GM changes over when ready |
| **dnd5e was updated** | The game system module checks that it still finds what it reads. The GM is told if the blocks have not been tested with that version |
| **The form in which pages are stored** | Pages are converted |

**A new version of dnd5e cannot regenerate the blocks by itself.** dnd5e has no data for what a Reaction is, or what Light allows: somebody has to describe that, and it comes with an update of
the game system module. What dnd5e does define, such as conditions, damage types and masteries, is read from it as it runs, so it is always current.

**A GM's sets are never changed by an update.** Where one changes an entry that is different now, it stays in force as it was, and is marked for review with all three versions: the old, the new, and the GM's.

The data lives in files of the game system module, so that changes are reviewed like code, and the build makes the compendium from them. The module also has them at hand, for a world that
no GM has opened yet.

## What a GM could change

An editor can only change what the blocks describe, and much of the game system is not in them yet. This is all there is for D&D 2024:

| Block | There now | Examples of changes |
| --- | --- | --- |
| **Vocabulary** | 3 budgets and 6 activations | Two Bonus Actions in a turn. A Reaction that is not limited to one |
| **Formulas** | 1, the DC to keep Concentration | A DC of half the damage, without the minimum of 10 |
| **Rules** | 15, nearly all about attacks | Light's extra attack is free for everybody. Great Weapon Master needs no critical hit |

So the first version is mainly useful for the action economy. It grows as more of the game system is described, without changes to the editor.

It changes what Visualizer shows and explains. What dnd5e and midi-qol do stays the same until Visualizer acts itself.

(ed-first)=

## What has to change first

**Change sets do not reach the rules.** The turn reads its rules once, as the module loads, so a set could change one and nothing would happen. Formulas
and most of the vocabulary are read without regard to sets as well. Instead, everything should read the **blocks in force**: the game system's, with the sets that are on applied. There are two
versions of them:

```{mermaid}
flowchart LR
  B[The game system] --> C[with corrections] --> H[with homebrew]
  C --> X[The comparison: what is expected]
  H --> P[The live view: how this table plays]
```

**Two of the four kinds of change fit nothing but healing items.** `UseChange` and `HealingChange` were made for the potion. An editor would need a form for each, and
another for every later idea. Both can be ordinary rules instead, answering two new questions: *what can using this cost?* and *how much does each
part of the healing give?*

| | When | Then |
| --- | --- | --- |
| 1 | the item is one of the healing potions | using it can also cost an Action |
| 2 | the item is one of the healing potions, and it cost an Action | each part of the healing is `@healing.most` |

That leaves one general form, for any block:

```ts
interface Change {
  block: 'vocabulary' | 'rules' | 'formulas' | 'charts';
  /** Such as `budgets`, `rules` or `transitions`. */
  table: string;
  /** The chart, for a part of one. */
  chart?: string;
  /** The ID of the entry. */
  id: string;
  /** Add an entry, change some fields of one, or take one away. */
  do: 'add' | 'change' | 'remove';
  /** The entry, or the fields that change. */
  value?: object;
  /** What those fields were when the change was made. */
  was?: object;
}
```

`was` lets the editor say that the game system's own entry has changed since, for example after an update of the game system module.

This has to come before GMs save sets. Afterwards, every saved set would have to be converted.

## Where sets are kept

| | Where | Who can change it |
| --- | --- | --- |
| **The set as it is edited** | A journal page of a type of our own | Whoever owns the page |
| **The sets in force**, complete and in order | A world setting, as the list of sets that are on is now | GMs |

Turning a set on copies it into the setting. That one step settles several things decided earlier:

- **Editing does not disturb a game.** A set that is on and was edited since shows *Changed since it was applied*, with **Apply changes**.
- **A GM approves exactly what is used.** Changing the page by other means, such as a macro, changes nothing in play.
- **An imported set is off**, as it is only a page until a GM turns it on.
- **Deleting the page does not change the game.** The set stays in force, marked as having no page. It can be turned off, or its page made again.

By default, Foundry lets assistant GMs change world settings, so they could turn sets on too, as now.

Sets of homebrew that come with a module are pages in its compendium, and locked as well. **Make a copy** makes one in the world that can be edited.

Journal pages also bring folders, compendiums, and export and import of whole journals, all of which GMs know already.

## The windows

### Change Sets

The present window, with more in it:

```text
┌ Change Sets ──────────────────────────────────────────────┐
│ [ + New set ]   Search [            ]   ☐ Only those on   │
│                                                           │
│ On: the first that changes something decides it           │
│  ▲▼ ☑ Quick reflexes                      [Edit] [⋮]      │
│       • Reactions: 2, usually 1                           │
│  ▲▼ ☑ House combat    Changed since applied  [Apply]      │
│       • Reactions: 3    Decided by "Quick reflexes"       │
│                                                           │
│ Off                                                       │
│     ☐ Disengage ends after the first move…  [Copy]        │
│     ☐ Gritty casting         2 problems   [Edit] [⋮]      │
│                                                           │
│ Extensions, from active modules                           │
│     ☑ More Masteries, version 2           [View] [Copy]   │
│       • 4 rules, 1 budget                                 │
│     ☐ Sea Travel, version 1               [View] [Copy]   │
│                                                           │
│ Game system                                               │
│       D&D 2024, version 3                 [View] [Copy]   │
└───────────────────────────────────────────────────────────┘
```

- **The order is shown where it matters**: only sets that are on have one. They can be dragged, or moved with the buttons.
- **The list reads from the top**: a GM's own sets decide first, then extensions, then the game system. Sets that are off stand between them, out of the way.
- **Extensions** can be turned off, but not edited. They are on from the start, and their order only matters if two change the same thing. Then they can be moved as well.
- **The game system stands at the bottom**, without a box to tick, as there is always one. *View* opens it or an extension in the same editor, without the buttons to change it.
- **A change that has no effect says so**, and names the set that decided instead.

### Editing a set

This is the sheet of the journal page, so it opens from the journal as well.

```text
┌ House combat ─────────────────────────────────────────────┐
│ Name [House combat]     Kind (•) Homebrew ( ) Correction  │
│ Description [                                          ]  │
│                                                           │
│ [Changes 2] [Vocabulary] [Formulas] [Rules]   Search [ ]  │
│                                                           │
│ Rules                                                     │
│  Light        costs nothing ← changed    [Edit] [Undo]    │
│  Dual Wielder costs a Bonus Action              [Change]  │
│  Cleave       once each turn                    [Change]  │
│  [ + Add a rule ]                                         │
│                                                           │
│ Problems: none                                            │
└───────────────────────────────────────────────────────────┘
```

*Changes* lists only what the set changes, in the words that the Change Sets window uses. The other tabs show everything there is in that block, with the set's changes
marked.

| Block | How it is edited |
| --- | --- |
| **Vocabulary** | A table. Amounts are numbers, and what an activation takes is picked from the budgets |
| **Formula** | A text field, and a list of values to insert. Below it stands the formula in words, and **Try it**: type *Damage: 24*, see *DC 12* |
| **Rule** | A form: **who has it**, **when** it applies, and **what follows** |

### The form of a rule

```text
 Name         [Great Weapon Master             ]
 Who has it   [Feature: great-weapon-master    ]  ← drop a feature here
 After        an attack where  ALL of
                 [Melee       ] [is] [yes]
                 ANY of
                    [Critical hit] [is] [yes]
                    [Killed      ] [is] [yes]
 When         [Weapon ] [is the same as before]
 Then         [The attack costs     ] [Bonus Action]
```

- **Only what fits is offered.** The questions, their possible answers and the properties come from the vocabulary.
- **The vocabulary has to say more about its properties for that**: whether one is yes or no, a number, text, or one of a list, such as the masteries that dnd5e defines. It only has
  their names now.
- **Dropping an item** fills in its identifier, which nobody should have to look up.
- **The whole rule stands above the form as a sentence**, in the same words that the diagrams use.

## Problems

The checks that now run as rules and formulas are registered move to the editor, and describe each problem in words beside the entry.

| | Examples | Then |
| --- | --- | --- |
| **Error** | A formula that cannot be read. Two equally specific rules with different answers | The set can be saved, but not turned on |
| **Warning** | The game system's entry has changed since. Another set decides this already | It can be turned on |

A set can also be fine by itself, but contradict another one that is on. So turning one on checks all of them together, and names the other set.

If a set in force no longer fits after an update of a module, what does not fit is left out, and the GM is told. The rest stays on.

## Import and updates

Importing is Foundry's own: a journal from a compendium, or from a file. Foundry notes which compendium a page came from. If that original has changed since, the window offers the
update and shows both side by side. Taking it changes the page only, so it still has to be applied.

## Not in this part

- **Editing charts.** *Disengage ends after the first move away* can be copied and turned on, but its transition only removed, not edited. Charts are shown in the editor as soon as they are data.
- **New budgets, events and questions.** A new budget needs a place in a chart before it means anything, so they come with charts.
- **Changes for one scene, actor or item**, and players who may edit. Both belong to charts of items first.
- **Snippets.**
- **Tags for sets.** Folders, searching and *Only those on* come first. If that is not enough, tags can follow.

## To try first

In a separate test world, as each of these could change the design:

1. **Turn the module off and on again.** In its source, Foundry keeps documents that it cannot read and sets them aside. Do our pages come back unharmed, along with the rest of their journal?
2. **A journal page whose sheet is a Svelte component**, both by itself and inside the journal's window.
3. **Import a page from a compendium**, and find its original again.
4. **A second module** whose compendium holds pages of Visualizer's type, built from files. What becomes of them without Visualizer?
5. **Loading as described above**, with the two modules starting in either order, one that says late that it is ready, and one that is loaded again in the middle of a turn.
6. **What a player's client receives** of a page that the player may not see. The editor should not promise a secrecy that Foundry does not give.

## Order of work

Each is a pull request of its own:

1. **The experiments.**
2. **The workspace**, laid out as in EMMA, with releases, documentation and workflows for each package. Only files move.
3. **The module for dnd5e**, as a package that registers through the API. Nothing looks different, but a GM then installs *Mondarth Visualizer (D&D 5e)*, which brings Visualizer. This needs several pull requests, as 28 files refer to 5e
   directly. It is not shipped as a module of its own until the last of them.
4. **One form for changes, and blocks in force.** The three homebrew sets are converted. Nothing looks different.
5. **The game system's vocabulary, formulas and rules** become such a set in the compendium of its module, with a version and the check of what the adapter needs. Nothing looks different.
6. **Sets as journal pages**: a GM's own to make, copy, rename, describe, order, apply and delete. The first useful step, as the sets in the compendium can be
   combined into one's own.
7. **Vocabulary** in the editor. The chart of the turn learns to count more than one Action and Bonus Action, as it did for the Reaction.
8. **Formulas**, with *Try it*.
9. **Rules**, the largest of the three.
10. **Charts that are almost data**: Concentration and the Reaction. They can be looked at in the editor.
11. **Updates**: a new version of the game system, of an extension, and of imported sets.

Then come charts with conditional and repeated parts, the turn, long actions and the templates for activities, along with the editor for charts.

That gets its own proposal. Correcting a misread Multiattack is a good first case there, as it also needs the first *correction*.

The small made-up game system is part of the tests here too, as a game system module of its own: its tables and rules have to appear in the same editor, without a line about it in the components.

## Decisions

Decided on 2027-01-01:

1. **Changes to a set that is on wait for *Apply changes***, so that nothing changes halfway through an edit.
2. **Play goes by a copy** in the world's settings, and not by the page itself.
3. **The game system and all sets that come with a module are locked**, and only copied. Updates can then improve them without overwriting anybody's work.
4. **Sets store their kind from the start**, but only *Homebrew* is offered until there is a correction to make. The first is a misread Multiattack, which needs charts.
5. **The two kinds of change made for the potion become ordinary rules** before GMs can save sets.
6. **A newer version of the game system's blocks is put in place by itself**, with a notice of what changed, as the adapter and the blocks are in the same module, and tested together.
7. **Game systems do not belong in Visualizer.** Each has a module of its own with its compendium and its code, and so have extensions with more mechanics. They use Visualizer's API.
8. **The module for dnd5e stays in this repository** until the API has settled, as both sides will often change together at first.
9. **An extension is on as soon as its module is active** in the world, with a notice. Activating the module is already the GM's choice, and the set can be turned off like any other.
10. **The repository is modelled on EMMA's**: a workspace of packages, with releases and documentation for each.
11. **Modules for game systems and extensions are called *Mondarth Visualizer (…)***, with the game system or extension in parentheses, and require Visualizer.
