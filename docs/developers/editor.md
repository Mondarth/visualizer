# Proposal: the editor, forms and tables

:::{note}
A design proposal, of which nothing is built. It is step 6 of [](building-blocks.md), and covers vocabulary, formulas and rules. Editing charts gets a proposal of its own.
:::

## Summary

A GM can make change sets, and not only turn on those that come with the module.

- **The game system is a set like any other.** Its blocks move out of the code into a journal page, which has a version and is locked. See [](#ed-system).
- **Start from what is there.** The editor shows the game system's own tables, formulas and rules, each with *Change*. Nobody starts with an empty form.
- **A set is a journal page.** It can be edited at any time, and play goes by a copy that is only replaced when a GM applies the changes.
- **Plain data, without code of its own.** What the editor offers comes from the vocabulary, so it knows nothing about 5e.

Two things in the present code have to change first: see [](#ed-first).

(ed-system)=

## The game system as a set

A change set says how it differs from what is below it. The game system is the set at the bottom, with nothing below it, so **all its changes are additions**. It needs no
format, window or storage of its own:

```{mermaid}
flowchart LR
  G["D&D 2024, version 3<br>(locked)"] --> C[Corrections] --> H[Homebrew]
```

| | The game system | A change set |
| --- | --- | --- |
| **Page** | In the module's compendium | In the world's journal |
| **Edited** | No. Changes go into a change set, or a copy | Yes |
| **How many are on** | Exactly one | Any number, in order |
| **Updated by** | The module | The GM, or its original if it was imported |

It is locked because an update would otherwise overwrite what a GM changed. The comparison also needs to know what the game system itself says.

This is also how another game system gets in. It is a page that starts empty, or as a copy, such as *D&D 2014* from *D&D 2024*. Foundry's data for it still needs an
adapter, which is code.

### What moves out of the code

| | Now | Becomes data |
| --- | --- | --- |
| **Vocabulary, formulas, rules** and the three **homebrew** sets | Plain data in code files | At once |
| **Concentration**, the **Reaction** | Charts that are almost plain data | At once, but for the number of Reactions |
| **The turn**, a **long action** | Put together by code, depending on who acts | Once charts can have *conditional parts*, *repeated parts* and *parameters* |
| **The charts of activities**, a **Multiattack** | Made by code from an item | The pattern can be data: a template with places to fill in. Reading the item stays code |
| **The adapter**: dnd5e's documents, hooks and chat cards | Code | Never. It turns what Foundry does into named events and values |
| **Engine, display, comparison** | Code, for any system | Never |

The third row is the hard one. The turn has a part for each rule that brings a way to attack, leaves out what the actor does not have, and looks different when it is followed than when it is drawn.
A chart that is data needs a way to say *this part only if …* and *this part once for each …*. The editor for charts needs the same, so it is not extra work.

Each chart is moved as the turn was moved to the engine: both versions run side by side in the tests until they give the same result, and then the code goes.

**What is lost:** TypeScript now checks that the code only uses budgets and events that exist. Instead, the adapter lists the IDs that it needs, and that is checked as the blocks are
loaded. A change set that takes one of them away cannot be turned on.

### Versions

Three things can change, and each needs something else:

| What changed | What happens |
| --- | --- |
| **The module brings a newer version of the blocks** | It replaces the old one. The GM is told what is different, and which of their sets touch the same entries |
| **dnd5e was updated** | The module checks that it still finds what it reads. The GM is told if the blocks have not been tested with that version |
| **The form in which pages are stored** | Pages are converted |

**A new version of dnd5e cannot regenerate the blocks by itself.** dnd5e has no data for what a Reaction is, or what Light allows: somebody has to describe that, and it comes with an update of
this module. What dnd5e does define, such as conditions, damage types and masteries, is read from it as it runs, so it is always current.

**A GM's sets are never changed by an update.** Where one changes an entry that is different now, it stays in force as it was, and is marked for review with all three versions: the old, the new, and the GM's.

The data lives in this repository as files, so that changes are reviewed like code, and the build makes the compendium from them. The module also has them at hand, for a world that
no GM has opened yet.

## What a GM could change

An editor can only change what the blocks describe, and much of the game system is not in them yet. This is all there is for D&D 2024:

| Block | There now | Examples of changes |
| --- | --- | --- |
| **Vocabulary** | 3 budgets and 6 activations | Two Bonus Actions in a turn. A Reaction that is not limited to one |
| **Formulas** | 1, the DC to keep Concentration | A DC of half the damage, without the minimum of 10 |
| **Rules** | 15, nearly all about attacks | Light's extra attack is free for everybody. Great Weapon Master needs no critical hit |

So the first version is mainly useful for the action economy. It grows as more of the game system is described, without changes to the editor.

It changes what this module shows and explains. What dnd5e and midi-qol do stays the same until the module acts itself.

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

`was` lets the editor say that the game system's own entry has changed since, for example after an update of this module.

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

The sets that come with the module are pages in its compendium, and locked as well. **Make a copy** makes one in the world that can be edited.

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
│ Game system: D&D 2024, version 3          [View] [Copy]   │
└───────────────────────────────────────────────────────────┘
```

- **The order is shown where it matters**: only sets that are on have one. They can be dragged, or moved with the buttons.
- **The game system stands at the bottom.** *View* opens it in the same editor, without the buttons to change it.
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

If a set in force no longer fits after an update of this module, what does not fit is left out, and the GM is told. The rest stays on.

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
4. **Build a compendium of our pages** from files in the repository, and open it in Foundry.
5. **What a player's client receives** of a page that the player may not see. The editor should not promise a secrecy that Foundry does not give.

## Order of work

Each is a pull request of its own:

1. **The experiments.**
2. **One form for changes, and blocks in force.** The three homebrew sets are converted. Nothing looks different.
3. **The game system's vocabulary, formulas and rules** become such a set, with a version and the check of what the adapter needs. Nothing looks different.
4. **Sets as journal pages**: the module's in its compendium, and a GM's own to make, copy, rename, describe, order, apply and delete. The first useful step, as the sets that come with the module can be
   combined into one's own.
5. **Vocabulary** in the editor. The chart of the turn learns to count more than one Action and Bonus Action, as it did for the Reaction.
6. **Formulas**, with *Try it*.
7. **Rules**, the largest of the three.
8. **Charts that are almost data**: Concentration and the Reaction. They can be looked at in the editor.
9. **Updates**: a new version of the game system, and of imported sets.

Then come charts with conditional and repeated parts, the turn, long actions and the templates for activities, along with the editor for charts.

That gets its own proposal. Correcting a misread Multiattack is a good first case there, as it also needs the first *correction*.

The small made-up game system is part of the tests here too: its tables and rules have to appear in the same editor, without a line about it in the components.

## Decisions

Decided on 2027-01-01:

1. **Changes to a set that is on wait for *Apply changes***, so that nothing changes halfway through an edit.
2. **Play goes by a copy** in the world's settings, and not by the page itself.
3. **The game system and the sets that come with the module are locked**, and only copied. Updates can then improve them without overwriting anybody's work.
4. **Sets store their kind from the start**, but only *Homebrew* is offered until there is a correction to make. The first is a misread Multiattack, which needs charts.
5. **The two kinds of change made for the potion become ordinary rules** before GMs can save sets.
6. **A newer version of the game system's blocks is put in place by itself**, with a notice of what changed, as the module's code and the blocks are tested together.
