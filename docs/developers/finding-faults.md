# Proposal: expected beside actual

:::{note}
A design proposal for the first part of stage 3 of [](event-driven-design.md). Of its order of work, all five steps are built. It was checked against dnd5e 6.1.2,
midi-qol 14.7.5 and CPR 2.2.1 on a test server: see [What was tried](#what-was-tried).
:::

## Summary

While dnd5e or midi-qol carries out an activity, the module works out what should have come of it, and compares. The first step where
the two differ is marked in the chart, with the values on both sides and the cause, if it is known. It only watches: nothing is corrected.

Three choices shape the rest:

1. **A difference is a question, not a verdict.** A feature that the chart does not know of can be the reason, so the
   module says *differs*, never *wrong*.
2. **It works out the numbers by itself**, instead of asking dnd5e to. Otherwise midi-qol would take part in the answer.
3. **It is for the GM alone**, since it shows Armor Class, resistances and hidden rolls.

## An example

A Fireball rolls 28 fire damage against DC 15. midi-qol applies everything. The bear has no resistance, and the devil is immune to fire:

| Target | Save | Expected | Actual | Result |
| --- | --- | --- | --- | --- |
| Goblin | 9 | 28 | 28 | As expected |
| Bear | 17 | 14 | 28 | **Differs**: the save halved nothing |
| Rogue | 18 | 14 | 0 | Explained: midi-qol noted a feature that spares whoever saves |
| Devil | 6 | 0 | 0 | As expected: immune to fire |

The chart of the bear is marked at *Apply the results*. Pointing at the mark shows:

> **Damage** · expected 14 = 28 fire × ½ (saved: 17 against DC 15) · applied 28 · no reason known

## What is compared

| Step | Expected from | Actual from | Differs if |
| --- | --- | --- | --- |
| Attack hits | Total, critical or fumble, and Armor Class | midi-qol's result for each target | Hit and miss disagree |
| Save | Total and the activity's DC | The save's message, and midi-qol's result | The outcome, the DC or the ability disagrees |
| Damage | The rolled damage by type, the share after a miss or save, and the target's immunity, resistance, vulnerability and modifiers | The damage applied | The amounts disagree |
| Healing | The healing rolled, and what the target has for healing | The Hit Points given back | The amounts disagree, unless less was missing |
| Effects | Which targets the chart gives them to | Active Effects on the targets | One is missing, or is on somebody it should not be on |
| Concentration | What the game system says of it | Its effect, and the saves asked for | No save was asked for, its DC is not right, it goes on after a failed save or at 0 Hit Points, or effects outlast it |
| Cost | The activity's consumption | Changes to spell slots and uses | Nothing was spent, or something else |

The first version covered **attacks, saves and damage**. They have the clearest numbers, and are where a mistake costs most. Effects
and Concentration followed. Then came healing, without temporary Hit Points. Costs are not covered.

## What can be said about a step

| Result | Meaning |
| --- | --- |
| **As expected** | Both agree. Shown quietly |
| **Explained** | They disagree, the reason is on record, such as Uncanny Dodge, and it accounts for the whole difference |
| **Differs** | They disagree, and no reason is known. Marked |
| **Not known** | Something needed is missing, such as a target's Armor Class |
| **Waiting** | It has not happened yet, and still can |

False alarms would be worse than missing something, as nobody looks at marks that are usually mistaken. So:

- *Differs* needs certain values on both sides. If either is guessed, the result is *not known*.
- A missing step counts only once midi-qol says that the activity is finished. dnd5e alone never says so, and there it stays *waiting*.
- An activity with an *opaque* part, which only code describes, is compared up to that part.
- Rounding follows dnd5e's order: resistance is rounded down for each type, and the total once at the end.

## Where the values come from

**The actual damage** comes from the change of Hit Points itself, which reaches every client.

| Source | What it tells | When it is there |
| --- | --- | --- |
| A note on the change (`damage.applied`) | The card it came from, and the amount, also what the target had not left to lose | Whenever dnd5e or midi-qol applies damage from a message |
| midi-qol's results on its card | Whether each target was hit or saved, Evasion and Uncanny Dodge | With midi-qol |
| midi-qol's damage card | The damage by type, and what was applied to each, such as resistance | Depends on the GM's setting for applying damage |
| `dnd5e.damageActor` | The change of Hit Points alone | Always. Linked to an attack only if one alone was waiting for it |

They are used in that order. The last one is a guess about the cause, so by itself it never leads to *differs*. The note is our own: dnd5e
tells the client that applies damage which message it comes from, and that client passes it on. midi-qol has a similar one, but it is not a
documented interface, and not there without midi-qol.

Damage is compared **card by card**, never by the Hit Points lost in total. CPR's Magic Missile uses a separate activity for each dart.
A damage card alone does not prove that the damage was applied: with some settings the GM still has to press a button.

**The expected damage** starts from the damage roll (`roll.damage`). The target's Armor Class and resistances
are noted when the attack or save is rolled, as they can change through the very damage they reduce.

dnd5e's own `calculateDamage` is not used for it. It calls hooks that midi-qol listens to, so it could repeat the mistake that is being looked
for. A test compares our numbers with dnd5e's where no other module is active.

**The reasons** come from what midi-qol keeps for each target: features that change what a save does, Uncanny Dodge, cover, and why
a save had advantage. CPR's features are added later, by name and by the point at which they act.

## What the GM sees

- **In the chart**, a step that differs gets a mark and its own outline. Pointing at it shows both sides, as in the example.
- **For several targets**, which share one chart, the mark says how many differ, and pointing at it lists them.
- **Differences**, a list above the turns in every view, keeps each one until the GM dismisses it. The diagram itself goes after a
  few seconds, which would be too soon to read it.
- **Keep** on a difference saves the case: the events, the values on both sides, and the versions of dnd5e, midi-qol, CAT and CPR.
  *Replay* will use it, and **Copy report** turns it into text for a bug report, without the names of players and characters.

A player sees none of this at first. Sharing with chosen players comes later.

## Where it is kept

Everything in a combat's flags or a world setting can be read by every client. The comparison therefore stays on the GM's client:

- It is worked out where it is shown, and is not part of the shared record.
- A kept case is saved in that browser alone, as a client setting. The latest 50 are kept.
- After a reload, only kept cases are left.

## How it fits in

```{mermaid}
flowchart LR
  C[Event catalogue] --> W[Watcher]
  W -->|run| X[Expectation]
  V[Values noted at the roll] --> X
  C -->|damage, saves, effects| A[Actual]
  M[midi-qol's cards] --> A
  X --> K[Comparison]
  A --> K
  K --> D[Marks and list, for the GM]
```

Expectation and comparison are pure functions of plain data, without Foundry, dnd5e or midi-qol. Reading midi-qol's cards stays in
`packages/visualizer/src/module/dnd5e/midi-qol`. Without midi-qol, everything works with what dnd5e tells.

*Run* will later carry out what is only expected here. This comparison is then the evidence that it can be trusted with a kind of roll.

(what-was-tried)=

## What was tried

On 2026-12-30, on a separate test server, with a player attacking and the GM's client comparing:

1. **The values are dependable.** midi-qol's note was on every change of Hit Points, on both clients, with and without a damage card.
2. **Deliberate faults show.** Both were noticed: a save that was ignored, and 14 damage added by another macro.
3. **There were no unexplained false alarms.** Eleven spells and weapons gave 32 results with damage to compare. 30 agreed, and the
   other two were Evasion, which midi-qol names. The area spells were used without placing their area.

What it changed in this design, or showed as a limit:

- **A reason has to add up.** While saves were ignored, a target with Evasion took half damage instead of none, and a simple comparison
  called that right. Evasion is therefore part of what is expected.
- **Reasons given by macros are lost.** midi-qol lets a macro say why it changes damage, but does not keep it on the card. Such damage shows as
  an extra amount without a reason.
- **Damage that was never rolled is not noticed.** Hunter's Mark added nothing to three hits on a marked target, for a cause not yet known.
  The comparison starts from what was rolled, so it saw nothing odd. Finding this needs the features that should add damage, which come with CPR's.

### With the comparison built

On 2026-12-31, on the same test server, looking at the marks themselves:

- **Deliberate faults are marked**, and only they: the ignored saves, 14 damage added, and, without midi-qol, the damage applied twice over.
- **As expected**: critical hits, a natural 1, Magic Missile, damage applied by a player, and midi-qol's extra damage with a condition, whether it was
  met or not. Uncanny Dodge shows as explained.
- **Not known**: extra damage with a save of its own. The module does not see how that save changes it.

Later the same day, with effects:

- **As expected**: effects after a failed and a successful save, on a hit and a miss, of something that always works, and on the user alone.
- **Marked**: an effect that somebody was given in spite of a successful save, and one that was not made.
- **Not known**: an effect with a condition that was not met.
- **No false alarms** in eleven spells of CPR and dnd5e that gave effects, such as Bless, Bane, Guiding Bolt and Hex.

And with Concentration, once with midi-qol and once with dnd5e alone, using one made-up spell:

- **Marked**: a save that was not asked for, one with another DC, effects that outlast Concentration, and, with midi-qol, Concentration that goes on
  after a failed save.
- **As expected**: a save that succeeds, one that fails, dropping to 0 Hit Points, and ending it by hand.
- **No false alarms** with midi-qol's other ways to ask: by an item, through dnd5e, or not at all.

Choices made while building it:

- dnd5e rounds resistance down for each type, while midi-qol has settings for the order. Either result counts as expected.
- Each step is held against what was decided in the one before, right or wrong, so a mistake shows once, where it was made.
- Without midi-qol, whether an attack hit is known only if it had one target.
- Written-out traits, attackers who ignore resistance, Graze and Legendary Resistance make a difference *not known*.
- An effect counts as given from the moment that it is, also if it is removed later.
- A missing effect counts only once midi-qol is done, and only if it is set to apply effects. dnd5e alone never says that it is.
- An effect is told by the message it was applied from, or else by the effect it is a copy of. One that a macro makes by itself is neither, so
  it is not compared.
- Left out are effects on whoever used the activity, those that depend on a level, and those that an activity takes from a compendium.

For Concentration:

- **Each damage is a case of its own**, and so is the end of Concentration. One spell can last for many turns, and dismissing one difference must not
  hide the next.
- **What needs nobody gets five seconds.** After that it counts as missing, and is taken back if it comes later. What waits for a player is never
  called missing.
- dnd5e notes on the change of Hit Points if no save is to be asked for, also when midi-qol decides so. That shows as explained.
- With midi-qol's way of rolling by an item, no request can be seen. Only the DC of the save is compared then.
- Concentration that ends in spite of a successful save is not marked, as whoever concentrates can stop at any time.
- Effects left behind are looked for on the actors of the world, and on tokens of the scene in view and of the combat.

Not tried: cover, Legendary Resistance, and Concentration at 0 Hit Points that midi-qol fails to end.

## Order of work

Each is a pull request of its own:

1. *Damage rolled*, the noted values, and reading the actual damage. **Built**: `packages/visualizer/src/module/dnd5e/compare/evidence.ts` gathers them by card.
2. The comparison for attacks, saves and damage, with marks in the chart. **Built**: `packages/visualizer/src/module/dnd5e/compare/compare.ts` compares, and
   `describe.ts` puts the result into words. `packages/visualizer/src/module/compare/marks.ts` places it at the states it belongs to, for any game system.
3. The list of differences, with *Keep* and *Copy report*. **Built**: `packages/visualizer/src/module/compare/differences.ts`. A kept case holds the findings, the
   evidence, what midi-qol decided, and the events, for *Replay*.
4. Effects. **Built**, in the same files.
5. Concentration. **Built**: `packages/visualizer/src/module/dnd5e/compare/concentration.ts` gathers and compares, and `concentrations.ts` allows for time. It belongs to
   whoever concentrates and not to a target, so it has evidence of its own.

*Try it out* and *Replay* follow, using the kept cases.

## Decisions

Decided on 2026-12-30:

1. **Attacks, saves and damage come first**, then effects and Concentration.
2. **Only GMs see differences at first.** Later a GM can share them with chosen players while they look for a fault together.
3. **It always compares** while a GM has the module active. An option hides the marks.
4. **Kept cases stay in the GM's browser**, and can be exported.

Still open: which faults of midi-qol or CPR it should find first, as its first tests.
