# Proposal: four building blocks

:::{note}
A design proposal. Of its order of work, all but the last step, the editor, are built. It extends [](event-driven-design.md), whose decisions stand, and comes before any work on the
editor. What it says about the turn was tried: see [](#bb-trial).
:::

## Summary

There are two goals:

1. **A GM can see and change everything that decides how play goes**, not only single activities: the action economy too, for homebrew.
2. **Another game system can be described with the same blocks**, by its own vocabulary, charts, rules and formulas, without changing the engine, the
   display or the editor.

Not everything fits a state machine, but everything should look and work the same way. So there are four building blocks:

| Block | Answers | Edited as | Example |
| --- | --- | --- | --- |
| **State machine** | What happens next? | A chart | A turn, Hold Person, Concentration |
| **Rule** | What applies here? | A form: *when … then …* | Nick makes Light's extra attack free |
| **Formula** | How much? | An expression, with where each value comes from | The DC to keep Concentration |
| **Vocabulary** | What is there? | A table | Budgets, conditions, damage types |

A **chart** is a state machine as somebody edits it, and a **state diagram** is the picture of one on screen.

**Rule** always means this block: one statement of the form *when … then …*. What the published game says as a whole is *the game system*, and a
named collection of changes to any of the four blocks is a *change set*. In the code, a change set is a `RuleSet`, and the setting and some files are called `house-rules`.

A change set is of one of two kinds:

- **Homebrew**: the table plays differently from the game system. The comparison keeps to the game system, and homebrew can explain a difference.
- **Correction**: the module did not read the game system correctly, as with a Multiattack whose description it misread. What is *expected* was wrong, so
  the comparison has to go by the correction.

All sets so far are homebrew. Sets do not store their kind yet: that comes with the first correction.

They share one way of being stored, changed, approved, traced to their source, and explained in play.

The **turn comes first**. It is the hardest test, and it has a fault that must go before anything can be edited: it is drawn from a chart, but
worked out by separate code.

## What was decided twice

Changing a chart only means something if play goes by it. That always held for activities, which the engine runs. For the turn it did not,
until the engine came to run that too ([](#bb-turn-changed)). Before, these things were decided in two places:

| What | In the chart | And again in code |
| --- | --- | --- |
| One Action, two with Action Surge | `turn.actions` in `turn-2024.ts` | `total` in `turn-state.ts`. **The one Action is now in the vocabulary alone** |
| What an activation costs | Guards on `activation` | `COSTS` in `turn-state.ts`, and once more in `casting.ts`. **Now in the vocabulary alone** |
| Somebody Incapacitated cannot act | `canAct` | `budgetNodes` in `turn-state.ts` |
| One spell with a slot in a turn | The *slot* region | `slot` in `turn-state.ts` |
| An extra attack needs the Bonus Action that it costs | **Missing** | `affordable` in `turn-state.ts` |

If a GM changed the first of these in an editor, the diagram would change and nothing else would. The last one shows the other danger: the chart looks
complete, but is not.

**So the first principle is: everything is decided in one place, and play goes by what is drawn.** Code may work out *what was seen*, but not *what is allowed*.

## The blocks

### State machine

As now: `MachineDefinition`, with states, events, guards and operations. Two things change.

**Budgets are counted in one way.** Now the Action is a number that the chart keeps, the Reaction is a state, and movement is neither. Each becomes a
budget with an amount, listed in the vocabulary. *Available* and *spent* follow from what is left.

**A chart asks instead of deciding.** Where something depends on features, equipment or a change set, the guard asks a named question, such as
*what does this cost?* Rules answer it. The chart then stays readable, and a new feat adds a rule instead of another transition.

### Rule

A rule answers questions. It never says when they are asked. Its answers come together: with Nick, the extra attack is free *and* part of the
Attack action, and nobody can have one without the other.

```ts
interface Rule {
  id: string; // 'nick'
  label: string;
  /** What it is about, such as one way to attack. */
  about: string[]; // ['light']
  /** Who has it: by a feature, or by what they are able to do. Everybody, if left out. */
  scope?: { feature?: string; needs?: string };
  when?: Expression;
  /** Whether whoever has it chooses each time to use it. */
  optional?: { limit?: 'turn' };
  /** Its answers, by the ID of the question. */
  gives: Record<QuestionId, Operand>; // { 'attack.cost': 'none', 'attack.inAttackAction': true }
  provenance: Provenance;
}
```

In the editor this is a form, built from the question: *When* ▸ the weapon has Nick, *the extra attack of Light costs* ▸ nothing.

Several rules can answer the same question. Each question says in the vocabulary how they combine:

| Combine | For | Example |
| --- | --- | --- |
| **Most specific** | One answer | What drinking a potion costs |
| **Highest**, **lowest** | Numbers that do not add up | Extra Attack: 2 or 3 attacks, never 5 |
| **Sum** | Numbers that do | Bonuses to a roll |
| **Any forbids** | Permission | Whether somebody can act |
| **All, to choose from** | Options | The ways to make an extra attack |

This part exists for the turn. `model/rules.ts` has the form and answers questions, the vocabulary's `questions` say how answers combine, and
`definitions/rules-2024.ts` holds the rules: the ways to attack, what alters them, and the parts of the turn that not everybody can use. Rules that
refer to something unknown, or that contradict each other, are refused as they are registered.

- **An answer says where it comes from**: `ask` returns the rules that gave it. Nothing shows that yet.
- **Unknown stays unknown**, as for formulas: if it is not known whether a rule applies, neither is the answer.
- **Not yet**: *lowest* and *any forbids*, which nothing needs so far, and the GM's exceptions for outside combat. Whether somebody can act, the second Action
  of Action Surge and the one spell with a slot in a turn are in the chart. They are still to become rules.

### Formula

A formula is written as text, such as `min(30, max(10, floor(@damage / 2)))`, and always shows its sources:

> **DC 12** = half of 24 (the damage taken), rounded down, at least 10, at most 30

- **Each value is named in the vocabulary**, so `@damage` can be picked from a list and explained in words.
- **Unknown stays unknown.** If a value is missing, the result is *not known*, never 0.
- **Dice are allowed**, and rolled by Foundry. Everything else is calculated without it, so it can be tested alone.

This part exists. `model/formula.ts` reads and calculates a formula, `diagram/describe-formula.ts` puts it into words, and the vocabulary's
`values` say what `@damage` is and where it is found. The game system's own formulas have an ID and are registered for each ruleset
(`definitions/formulas-5e.ts`), so the DC to keep Concentration is written down once: the chart and the comparison both refer to it as
`{ calculated: 'concentration.dc' }`. D&D 2014 has a formula of its own, without the limit of 30.

- **Known**: numbers, values, dice, `+ - * /`, brackets, `min`, `max`, `floor` and `ceil`. Anything else, such as dnd5e's `1d8[fire]`, is shown
  as the text it is.
- **Not yet**: naming what the damage came from, rolling the dice, and other numbers that are still worked out in code, such as the turns of a long
  casting.

### Vocabulary

Tables of what the other three can name:

| Table | Holds |
| --- | --- |
| **Budgets** | What there is a limited amount of, how much, and when it comes back |
| **Questions** | What rules can answer, and how several answers combine |
| **Values** | What formulas and guards can read, where it is found, and its name in words |
| **Events** | The event catalogue. **Synthetic events**, which only machines send each other, are marked as such |
| **Conditions**, **damage types**, **activations** | What the game system defines |

**What dnd5e defines is read from dnd5e**, not copied. Our tables add to it: that the activation `bonus` spends the budget *Bonus Action*, for example.
We never write to dnd5e's own configuration, as every sheet and module relies on it.

This is also what keeps 5e out of the general model: "Bonus Action" becomes a row in a table instead of a word in the engine. See [](#bb-systems).

## What they share

**A change is a refinement**, as already decided for charts: only the difference is stored, on top of what is built in. *Detach* and the list of
changes that no longer fit work for all four.

**Layers.** The most specific wins, and *any forbids* looks at all of them:

```{mermaid}
flowchart LR
  B[The game system] --> P[Charts that came with imported content] --> W[Sets that are on, in order] --> S[Scene or region] --> A[Actor] --> I[Item] --> C[Activity]
```

**Imported content ranks low.** The chart of an item is made from its own data, wherever the item comes from. An item can also bring a chart along, from a
compendium for example. That ranks just above the game system and below the sets that are on, so that it cannot override a change set. Only what was changed in the
world itself counts as specific to an actor or item.

**Changes come in sets.** A GM can name one, turn it on and off, share it, and see all it changes in one list. It is stored on the
journal page type planned for shared charts, which then holds any of the four blocks. One set often needs several of them, so they are kept, approved
and switched together.

**Approval and suspending** work as already decided. A set changes the game for everybody, so only a GM can turn one on. One that is off, or not approved,
can still be tried out.

**Importing a set** makes a copy in the world, which is off. It is never used straight from a compendium, so that an update of a module cannot change a game
unnoticed. If the original is newer, the update is offered, and needs approval again. Each set names its game system, and cannot be turned on in another.

**Explaining.** Every answer keeps how it was reached. Pointing at *Reaction: 1 of 2 left* says: *2: change set "Quick reflexes" · 1 used: Shield,
round 3*. This is the same record that finding faults needs, so it is built once.

**Checking.** Problems are listed as somebody edits: a question that nobody answers, two rules equally specific, a formula that reads an unknown value,
a chart that cannot leave a state.

### Expected beside actual

The [comparison](finding-faults.md) must not simply follow edited blocks, or a mistake in one would look right. Nor can it ignore them, or every use of a
change set would be marked. So it keeps comparing with the built-in blocks. If homebrew that is on accounts for the whole difference, the result
is *explained*, and names the set. A correction is different: it changes what is expected.

(bb-systems)=

## Any game system

A **game system** is a package of the four blocks, and an adapter where Foundry already has a system for it:

| Part | For 5e | For another system |
| --- | --- | --- |
| **Blocks** | D&D 2024, as data | Its own, as data |
| **Adapter** | `src/module/dnd5e`: turns dnd5e's documents, rolls and hooks into named values and events | One for that system's package. The only part that needs code |
| **Engine, display, editor, comparison** | Shared | The same, unchanged |

D&D 2014 is the mildest case: a second package of blocks with the same adapter.

**Where 5e is still built in.** `Ruleset`, the budgets, the events, the kinds of roll and what a state depends on are rows of
`definitions/vocabulary-5e.ts` since step 1. These words remain in the code:

| In the code | Now |
| --- | --- |
| `AttackGrant` | Weapon Mastery, the Attack action, ability modifiers. It is now made from the rules, for the chart of the turn |
| `turn-state.ts`, `follow-turn.ts` | Read their budgets from the vocabulary, but only from that of 5e |
| `watcher.ts` | Which events belong to which step of an activity |
| `compare.ts` | The order of resistance, vulnerability and saves |
| `src/index.ts` | Does nothing unless the system is dnd5e |

General events stay in the engine: turns, movement, effects, time, and one machine telling another. Everything else belongs to a system.

**How we know that it works.** A goal that nothing checks is soon lost. So a second, deliberately different system is part of the tests from the
start: a small made-up one with three equal actions in a turn, a growing penalty for each further attack, and no Bonus Action, saves or Concentration. It is
plain data, without an adapter or Foundry. Each step below has to work for both. If it needs a change to the engine, the design was
wrong, and it is cheap to find out then.

**How a system gets in.** Later, through an API for other modules, which is on the list of things to build. A module could register blocks or an adapter
with it, listen to named events, and ask where a turn stands. Two things hold from the start: what a module registers needs a GM's approval before it acts, and
nobody learns more through the API than they may see. It comes once the blocks have settled, as other modules will rely on it staying the same.
Until then, 5e's own package is registered in the same way inside this module, which tries out the API before anybody depends on it.

**What it does not include yet.** A system that Foundry does not have also needs its own actors, items and sheets. A module cannot supply those by itself: Foundry
wants a system package for that. The blocks would describe the game in it. That is a project of its own, and comes after this one.

## Three change sets as a test

They are examples, chosen so that together they need all four blocks:

| Change set | The game system | What changes |
| --- | --- | --- |
| **A healing potion drunk as an Action heals the maximum** | It takes a Bonus Action, and is rolled | A *rule* adds a way to pay. A *formula* gives the most that the dice can |
| **Two Reactions each round** | One | One number in the *vocabulary*: the budget's amount |
| **Disengage ends after the first move away** | It lasts for the rest of the turn | The *chart* gets one more transition |

```{mermaid}
stateDiagram-v2
  [*] --> Provoking
  Provoking --> Disengaged: Disengage used
  Disengaged --> Provoking: turn ends
  Disengaged --> Provoking: leaves an enemy's reach (homebrew)
```

What they show:

- **The second Reaction** is the simplest: the engine counts Reactions, so only the chart had to learn to become available again while one is left. **Built.**
- **Disengage** needed a new event, `reach.left`, which Opportunity Attacks need too. The set itself is only that one transition, as data, and any other
  set can add one to the chart of the turn in the same way. **Built.** It shows whether Disengage still protects, but nobody is offered an Opportunity Attack yet.
- **The potion** can be described, but not carried out while the module only watches: dnd5e gives an activity one activation. Until the module acts,
  the player needs a second activity on the potion, and the higher healing then counts as *explained*. Healing is compared since then. Once the module acts, which of
  the two to take can be an option state. **Built.**

(bb-trial)=

## The turn, first

**Can the chart alone say where a turn stands?** The difficulty is that nobody records which feature an attack came from. The code at the time, `computeTurnState`, tried every
explanation for all attacks of a turn together. A chart that is run would have to do the same step by step.

This was tried on 2026-12-31 with a throwaway script. The engine followed random turns of one to four attacks and actions on the turn's chart as it was, and the
result was compared with `computeTurnState`. Of 6000 turns, 2667 were possible under the game system. The engine took each attack to come from every grant in turn, and
dropped what did not fit.

| The chart and engine | Turns with the same result |
| --- | --- |
| As they are, with that added | 2166 (81%) |
| An extra attack also looks back at the attack that allows it, and pays its Bonus Action | 2364 (89%) |
| It is also gone once that Bonus Action is spent | 2533 (95%) |
| Not counting where the present code shows only *spent* for something that is merely possible | 2617 (98%) |

The first two gaps are things that only the code knows. Of the 50 turns left, about half follow Action Surge: the code allows for a second Action
already begun, and the engine does not. Those need a decision for each case, not another approach.

- **It is fast enough.** At most 7 possibilities had to be kept, where the engine's limit is 64, and no turn took longer than 30 ms.
- **Not tried**: Multiattack, Reactions, other combatants' turns, being Incapacitated, spells with a slot, and what midi-qol records as spent. The additions
  were made around the engine, not in it.

So it can be done, and needs three things from the engine: **trying each possible cause** of an event, **remembering an earlier event** that a later one
refers to, and **paying a budget** from any region.

It was replaced without breaking the live view. First both ran side by side in the unit tests, over many random turns, until every difference was either
fixed or written down as intended. Then the live view changed over, and `computeTurnState` went, and with it the second copy of everything in it.

A turn that the game system does not allow still shows. An attack that nothing explains is kept as such.

(bb-turn-changed)=

### What changed

The engine has all three, for any chart (see [](schemas.md)), and `followTurn` (`src/module/live/follow-turn.ts`) works out a turn with them. It comes to the same
as the code before it, but for these, which are intended:

| Where | The code before | The engine |
| --- | --- | --- |
| An extra attack that may be allowed | Shows only *available*, as possible | Shows *unavailable* as possible too |
| Two attacks and Action Surge, with Extra Attack | The second attack may have begun another Attack action | The first Attack action is finished before a second is begun, so an Action is left for sure |
| A second Attack action, with Action Surge | *Light* and *Dual Wielder* stay spent | They can be used once more, as the game system has it |
| Somebody Incapacitated who may have spent a Bonus Action | Shows only *unavailable* | Shows *spent* as possible too |
| What another module counted | Raises the count alone | Also rules out explanations that would have cost less |
| Attacks of which one must have been an extra one | *Possible*, as each may have been | *Certain*, if all of them together leave no other way |
| A turn that the game system does not allow | May leave every attack unexplained | Explains what it can, in order, and leaves the later ones |
| A single attack of a monster that did not declare its Multiattack | Part of the Multiattack | That, or an ordinary attack, until another one settles it |
| An attack of a Multiattack that hits with Cleave | Allows nothing | Allows an attack with Cleave |

How it is done:

- The parts of a Multiattack are drawn side by side, but an attack that fits two of them counts for one only. So following it, every way to use up a part is a
  transition of its own, and the states that are drawn are read from what is counted.
- To find what an attack was made with, each thing it can have been is tried by itself, going on from where the charts stood before it. What leaves nothing more
  unexplained stays possible.
- Cleave after an attack in somebody else's turn is followed on the chart of the Reaction, as that of the turn only waits then.
- What is only needed to follow a turn, such as looking back at an earlier attack, is left out of the chart that is drawn (`TurnOptions.followed`).

**A known gap:** an attack that costs a monster a Bonus Action, and comes from none of the rules for extra attacks, shows as unexplained and its Bonus Action as
not spent. That was so before as well.

## What stays outside

- **Code.** What only a macro can do stays a snippet, on the terms already decided for those.
- **Reading other modules.** How a midi-qol card is read is a matter for programmers.
- **Positions and distances.** Reach, cover and areas are worked out by Foundry. The blocks only see the result, as a value or an event.
- **Sheets and character building**, which a system from scratch needs as well. See [](#bb-systems).
- **Adapters for real systems other than dnd5e.** The blocks are made for them, but none is planned until somebody wants to play one.

**The main risk** is building a general game engine that is never finished, and serving any system is what invites it. Two limits guard against that: each step
below replaces something that exists and is worth it without the next, and nothing is made general unless 5e or the small test system needs it.

## Order of work

Each is a pull request of its own, and only watches:

1. **Vocabulary**: tables for budgets, activations, values and events, replacing the copies in code and the built-in words of 5e. The small test system
   begins here. Nothing looks different. **Built**: `src/module/model/vocabulary.ts` has the tables' form, and `definitions/vocabulary-5e.ts` the rows for
   5e. Questions follow with the rules in step 3.
2. **Formulas** that are calculated and explain themselves. The DC for Concentration is the first.
3. **Rules**: the attack grants, their modifiers and the conditional regions of the turn in the new form.
4. **The engine runs the turn**, beside the code before it at first, and then instead of it. **Built**, but for the test system's turn in the live view. The test system's turn runs on the same engine.
5. **Layers and sets**, with the three change sets written as plain data. There is no editor yet, but play goes by them. One pull request each: the
   sets with the second Reaction (**built**), the healing potion (**built**), and Disengage (**built**). Importing sets, and putting them in order, comes with the editor.
6. **The editor**, starting with the forms and tables, as they are simpler than charts. See [](editor.md).

## Decisions

Decided on 2026-12-31:

1. **Describing other game systems is a goal**, and not only a side effect. See [](#bb-systems).
2. **Everything is decided in one place**, and the turn moves onto its chart before any editing.
3. **A chart asks questions that rules answer**, instead of holding every feature's guard itself.
4. **dnd5e's configuration is read, never changed.**
5. **Changes come in sets** that a GM turns on and off as a whole.
6. **The comparison keeps to the built-in blocks**, and homebrew can explain a difference. Corrections change what is expected.
7. **Forms and tables get their editor before charts.**
8. **A small made-up system is part of the tests** from the first step, to hold the design to its second goal.

Decided on 2027-01-01:

9. **The three change sets above are the test.** The healing potion and Disengage are really played, and the second Reaction completes the test.
10. **A set comes switched off, and is on for the whole world or not at all.** Choices for a scene or an actor can follow.
11. **Sets that are on beat charts that came with imported content.**
12. **No special cases in the interface.** What a change set needs is built from the standard parts that everybody can use and edit, such as a state that offers a choice,
    and not from a button or window made for that set. Until such a part exists, the documentation says what to do by hand.
