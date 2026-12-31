# Proposal: expected beside actual

:::{note}
A design proposal for the first part of stage 3 of [](event-driven-design.md). Nothing here is built. What it says about dnd5e 6.1.2 and
midi-qol 14.7.5 was read in their source, and not yet tried in play.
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
| Effects | Which targets the chart gives them to | Active Effects on the targets | One is missing, or is on somebody it should not be on |
| Concentration | The rules for it | Its effect, and the saves asked for | No save was asked for, its DC is not right, or effects outlast it |
| Cost | The activity's consumption | Changes to spell slots and uses | Nothing was spent, or something else |

The first version covers **attacks, saves and damage**. They have the clearest numbers, and are where a mistake costs most. Effects and
Concentration come next, and costs last.

## What can be said about a step

| Result | Meaning |
| --- | --- |
| **As expected** | Both agree. Shown quietly |
| **Explained** | They disagree, and the reason is on record, such as Uncanny Dodge |
| **Differs** | They disagree, and no reason is known. Marked |
| **Not known** | Something needed is missing, such as a target's Armor Class |
| **Waiting** | It has not happened yet, and still can |

False alarms would be worse than missing something, as nobody looks at marks that are usually mistaken. So:

- *Differs* needs certain values on both sides. If either is guessed, the result is *not known*.
- A missing step counts only once midi-qol says that the activity is finished. dnd5e alone never says so, and there it stays *waiting*.
- An activity with an *opaque* part, which only code describes, is compared up to that part.
- Rounding follows dnd5e's order: resistance is rounded down for each type, and the total once at the end.

## Where the values come from

**The actual damage** is the difficult part. A change of Hit Points reaches every client, but does not say which attack caused it.

| Source | What it tells | When it is there |
| --- | --- | --- |
| midi-qol's damage card | For each target: Hit Points before and after, the damage by type, and what was applied to it, such as resistance. It names the card it came from | Depends on the GM's setting for applying damage: some choices create no card |
| `dnd5e.applyDamage` | The amount, and the message it came from | Only on the client that applied it, which can report it to the GM's |
| `dnd5e.damageActor` | The change of Hit Points | Always. Linked to an attack only if one alone was waiting for it |

They are used in that order. The last one is a guess about the cause, so by itself it never leads to *differs*.

**The expected damage** starts from the damage roll, which the event catalogue does not name yet. *Damage rolled* is added to it. The target's Armor Class and resistances
are noted when the attack or save is rolled, as they can change through the very damage they reduce.

dnd5e's own `calculateDamage` is not used for it. It calls hooks that midi-qol listens to, so it could repeat the mistake that is being looked
for. A test compares our numbers with dnd5e's where no other module is active.

**The reasons** come from what midi-qol keeps for each target: features that change what a save does, Uncanny Dodge, cover, and why
a save had advantage. CPR's features are added later, by name and by the point at which they act.

## What the GM sees

- **In the chart**, a step that differs gets a mark and its own outline. Pointing at it shows both sides, as in the example.
- **For several targets**, which share one chart, the mark says how many differ, and pointing at it lists them.
- **Differences**, a list at the top of *Track activity*, keeps each one until the GM dismisses it. The diagram itself goes after a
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
`src/module/midi-qol`. Without midi-qol, everything works with what dnd5e tells.

*Run* will later carry out what is only expected here. This comparison is then the evidence that it can be trusted with a kind of roll.

## What to try first

On the separate test server, before anything is built:

1. **Is midi-qol's damage card dependable?** Whether it is there for each setting, and matches the Hit Points. With several targets, and as a player attacks.
2. **Does a real fault show?** Make midi-qol apply the wrong damage on purpose, and see that the values are enough to notice.
3. **How often is it a false alarm?** Play ten common activities with midi-qol and CPR. None should differ without a cause.

If the third fails, *differs* has to be limited to fewer steps.

## Order of work

Each is a pull request of its own:

1. *Damage rolled*, the noted values, and reading the actual damage.
2. The comparison for attacks, saves and damage, with marks in the chart.
3. The list of differences, with *Keep* and *Copy report*.
4. Effects and Concentration.

*Try it out* and *Replay* follow, using the kept cases.

## Decisions

Decided on 2026-12-30:

1. **Attacks, saves and damage come first**, then effects and Concentration.
2. **Only GMs see differences at first.** Later a GM can share them with chosen players while they look for a fault together.
3. **It always compares** while a GM has the module active. An option hides the marks.
4. **Kept cases stay in the GM's browser**, and can be exported.

Still open: which faults of midi-qol or CPR it should find first, as its first tests.
