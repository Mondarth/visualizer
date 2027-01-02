# Schemas

What each kind of data looks like: the tables of a vocabulary, formulas, rules and charts, and what is stored as they are followed in play. For why
they are made this way, see [](building-blocks.md) and [](behaviour-model.md).

All of it is plain JSON, so it can be stored, sent and edited. The types are in `packages/api/src`, and files in `definitions` in `packages/dnd5e/src/module`, unless a section says otherwise. A name ending
in `?` can be left out.

:::{note}
These are not a public interface yet, and still change from version to version. An API for other modules comes once they have settled.
:::

## How they belong together

| Block | Type | Registered with | Names the others by |
| --- | --- | --- | --- |
| [Vocabulary](#schema-vocabulary) | `Vocabulary` | `registerVocabulary` | Nothing. It comes first |
| [Formulas](#schema-formulas) | `FormulaEntry` | `registerFormulas` | `@` and the ID of a value |
| [Rules](#schema-rules) | `Rule` | `registerRules` | The IDs of questions, capabilities and properties |
| [Charts](#schema-charts) | `MachineDefinition` | Nothing yet: they are made by code, and checked by `validateDefinitions` | The IDs of events, budgets, resources, properties, rolls and formulas |

The ID of the vocabulary, such as `2024`, is called the `ruleset` in the code. Formulas and rules are registered for one, and each chart names its own. Registering
something that refers to what the vocabulary does not have is refused, with a list of the problems.

A `label` is a localization key. Text that is no key is shown as it is.

## A small game

Two players take turns, with two coins each to spend on strikes. It uses all four blocks. The unit tests load these examples and play them.

The vocabulary:

```json
{
  "id": "coin-duel",
  "budgets": [{ "id": "coin", "label": "coin", "plural": "Coins", "amount": 2, "counter": "turn.coins", "ownTurnOnly": true }],
  "activations": [{ "id": "strike", "pays": "coin" }],
  "resources": [],
  "events": [
    { "id": "turn.start", "label": "{role} begins a turn" },
    { "id": "turn.end", "label": "{role} ends a turn" },
    { "id": "strike", "label": "{role} strikes" }
  ],
  "properties": [{ "id": "force", "label": "force" }],
  "rolls": [],
  "values": [{ "id": "force", "label": "the force", "from": { "event": "force" } }],
  "questions": [{ "id": "strike.cost", "combine": "mostSpecific", "otherwise": 1 }],
  "capabilities": [{ "id": "two-hands" }]
}
```

A formula, for how much a strike hurts:

```json
[
  {
    "id": "wound",
    "formula": "max(1, floor(@force / 2))",
    "provenance": { "origin": "rules", "ref": "Coin Duel, Strikes" }
  }
]
```

A rule: with the feature *Heavy Blow*, and both hands, a strike of force 10 or more costs two coins.

```json
[
  {
    "id": "heavy-blow",
    "label": "Heavy Blow",
    "about": ["strike"],
    "scope": { "feature": "heavy-blow", "needs": "two-hands" },
    "when": { "op": "compare", "left": { "event": "force" }, "is": ">=", "right": { "value": 10 } },
    "gives": { "strike.cost": { "value": 2 } },
    "provenance": { "origin": "rules", "ref": "Coin Duel, Heavy Blow" }
  }
]
```

And the chart of a turn. Charts cannot ask rules yet, so every strike in it costs one coin:

```json
{
  "id": "coin-duel-turn",
  "label": "Turn",
  "kind": "lifecycle",
  "ruleset": "coin-duel",
  "roles": ["self", "target"],
  "provenance": { "origin": "rules", "ref": "Coin Duel, Turns" },
  "nodes": [
    { "id": "initial", "type": "initial", "label": "" },
    { "id": "waiting", "type": "state", "label": "Waiting" },
    { "id": "acting", "type": "state", "label": "Acting" },
    { "id": "done", "type": "state", "label": "Out of coins" }
  ],
  "transitions": [
    { "id": "begin", "from": "initial", "to": "waiting" },
    {
      "id": "start",
      "from": "waiting",
      "to": "acting",
      "trigger": { "event": "turn.start", "role": "self" },
      "operations": [{ "do": "change", "role": "self", "path": "turn.coins", "mode": "override", "value": { "value": 2 } }]
    },
    {
      "id": "strike",
      "from": "acting",
      "to": "acting",
      "trigger": { "event": "strike", "role": "self" },
      "operations": [
        { "do": "spend", "role": "self", "resource": "turn.coins", "amount": { "value": 1 } },
        { "do": "damage", "role": "target", "amount": { "calculated": "wound" }, "type": "" }
      ]
    },
    {
      "id": "broke",
      "from": "acting",
      "to": "done",
      "guard": { "op": "compare", "left": { "role": "self", "path": "turn.coins" }, "is": "=", "right": { "value": 0 } }
    },
    { "id": "end", "from": "acting", "to": "waiting", "trigger": { "event": "turn.end", "role": "self" } },
    { "id": "rest", "from": "done", "to": "waiting", "trigger": { "event": "turn.end", "role": "self" } }
  ]
}
```

(schema-vocabulary)=

## Vocabulary

What a game system has names for. The types are in `vocabulary.ts`, and the rows for 5e in [the sets](#schema-editions) of its module. What dnd5e defines itself, such as
conditions and damage types, is read from dnd5e and not listed.

### `Vocabulary`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `2024`. Charts name it as their `ruleset` |
| `budgets` | list of `BudgetEntry` | What there is a limited amount of, that comes back by itself |
| `activations` | list of `ActivationEntry` | What using something takes |
| `resources` | list of `ResourceEntry` | What is spent, but is not a budget |
| `events` | list of `EventEntry` | What can happen |
| `properties` | list of `PropertyEntry` | What an event tells |
| `rolls` | list of `RollEntry` | The kinds of roll |
| `values?` | list of `ValueEntry` | What formulas can read |
| `paths?` | list of `PathEntry` | What diagrams call a path. One without an entry is shown as it is |
| `questions?` | list of `QuestionEntry` | What rules can answer |
| `capabilities?` | list of `CapabilityEntry` | What an actor can have that rules need, where that is not a feature |
| `categories?` | list of `CategoryEntry` | The kinds of use that a GM can allow or forbid outside combat |

IDs must be unique within each table. Budgets and resources share one.

### `BudgetEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `bonusAction` |
| `label` | text | What one of them is called |
| `plural` | text | What several are called |
| `amount` | number | How many there are, unless something says otherwise |
| `counter` | text | The path where a chart counts what is left, such as `turn.bonusActions` |
| `ownTurnOnly?` | `true` | It can only be spent in one's own turn |
| `limitedOutside?` | `true` | A GM can limit how many there are for each actor outside combat. Of one budget at most. For 5e, `action` |

### `ActivationEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | For 5e that of dnd5e, such as `bonus` |
| `pays?` | budget ID | What it takes one of |
| `paysElsewhere?` | budget ID | What it takes one of in somebody else's turn, if that differs |
| `paysEachTurn?` | budget ID | What it takes one of on every turn that it lasts, such as casting for a minute |

### `ResourceEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `spellSlots` |
| `label` | text | Its name |

### `EventEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Named for the game and not for a hook, such as `damage.taken` |
| `label` | text | Can contain `{role}`, whom it happens to, and `{machine}` |
| `synthetic?` | `true` | Only machines send it, to each other |
| `changes?` | text | The path of what it changes about whoever it happens to |
| `status?` | text | The ID of a status. An effect that brings it tells of this, in place of `status.gained`. For 5e, `concentrating` is `concentration.start` |

`general-events.ts` has the events of any game, such as turns and movement. What a source announces under another name than those of the vocabulary is not
passed on, and the console says so.

### `PropertyEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | The key in the event's data, such as `hit` |
| `label` | text | Its name |
| `dependsOn?` | `{ role?, path }` | What about a participant decides it. Without a role, of whoever the event happens to |
| `ofWeapon?` | `mastery` or `property` | It says which of these a weapon has |

### `RollEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `save` |
| `label` | text | Its name |
| `bonus?` | text | The path of what is added. `{ability}` stands for the ability used |

### `ValueEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | What follows `@` in a formula |
| `label` | text | What a formula in words calls it, such as *the damage taken* |
| `from` | `{ event }` or `{ role, path }` | Where it is found. See [operands](#schema-operand) |

### `PathEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | The path, such as `system.bonuses.abilities.save` |
| `label?` | text | What a diagram calls it, such as *Saving throws*. Without it, the path is shown as it is |
| `health?` | `true` | Damage is taken from it. Of one path at most |

### `QuestionEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `attack.cost` |
| `combine` | see below | What several answers come to |
| `among?` | list of values | The answers there can be. Any, if left out |
| `otherwise?` | value | The answer if no rule gives one |

`combine` is one of:

- `mostSpecific`: one answer. A rule used by choice comes first, then one that alters what another rule brings, then the one with more conditions
  (`feature`, `needs`, `when`). Rules that are equally specific and disagree are refused.
- `highest`: the highest number, for what does not add up.
- `sum`: all numbers together.
- `all`: every answer, to choose from.

The questions of 5e:

| Question | Combine | Answers |
| --- | --- | --- |
| `attack.way` | `all` | The ways to make an attack. The other questions are asked about one of them |
| `attack.cost` | `mostSpecific` | `action`, `bonusAction`, `reaction` or `none` |
| `attack.count` | `highest` | How many attacks each payment allows |
| `attack.inAttackAction` | `mostSpecific` | Whether it counts as made with the Attack action |
| `attack.limit` | `mostSpecific` | `turn` or `attackAction`: once in each. `none`: only its cost limits it |
| `attack.abilityModifier` | `mostSpecific` | `normal`, or `onlyIfNegative` |
| `turn.part` | `all` | The parts of a turn that not everybody can use, by the ID of their region |
| `use.cost` | `all` | What using an item can cost besides what its activities say, by the ID of the budget |
| `healing.part` | `mostSpecific` | How much each part of an item's healing gives, if that is not what is rolled. It can read `@healing.most`, the most that its dice can give |

(schema-formulas)=

### `CapabilityEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `light-weapons`. Rules name it in `needs` |

### `CategoryEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | For 5e, `attack` or `spell` |
| `label` | text | What several of them are called, by itself |
| `inline` | text | The same within a sentence |

## Formulas

The type is in `formulas.ts`, and the formulas of 5e in [the sets](#schema-editions) of its module. `formula.ts` reads and calculates them.

### `FormulaEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | How charts refer to it, such as `concentration.dc` |
| `formula` | text | Such as `min(30, max(10, floor(@damage / 2)))` |
| `provenance` | `Provenance` | Where the game system has it |

A formula can contain:

- numbers, such as `10` or `2.5`
- `@` and the ID of a value
- `+`, `-`, `*`, `/` and brackets
- `min` and `max` of any number of parts, `floor` and `ceil` of one
- dice, such as `2d6` or `2d6kh1`, which are only shown

The result is not known if a value is missing, if there are dice, or if something is divided by 0.

(schema-rules)=

## Rules

The types are in `rules.ts`, and those for D&D 2024 in [the set](#schema-editions) for it.

### `Rule`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `nick` |
| `label` | text | Its name |
| `about` | list of text | What it is about, such as the ways to attack `light` and `dual-wielder` |
| `scope?` | `Scope` | Who has it. Everybody, if left out |
| `when?` | `Expression` | What it applies to. For a rule that brings a way to attack: which attacks can be made with it |
| `unlockedBy?` | `{ when, answering? }` | An earlier event that it depends on. `when` reads that event. `answering` gives question IDs with the answers that must have applied to it |
| `optional?` | `{ limit? }` | Whoever has it chooses each time whether to use it. With `limit: "turn"`, once in a turn |
| `gives` | operands, by question ID | Its answers. They come together |
| `provenance` | `Provenance` | Where the game system has it |

`ask` answers a question, and tells which rules the answer comes from. If it is not known whether a rule applies, neither is the answer.

### `Scope`

| Name | Type | Meaning |
| --- | --- | --- |
| `feature?` | text | The identifier of the feature that brings it. For 5e that of dnd5e, such as `two-weapon-fighting` |
| `needs?` | capability | What it is of no use without |

(schema-charts)=

## Charts

The types are in `definition.ts`. `validateDefinitions` checks a set of charts that belong together. `translateActivity` makes those of a dnd5e activity, and
`definitions` has those that are written by hand, such as `turn-2024.ts`.

### `MachineDefinition`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Such as `concentration-2024` |
| `label` | text | Its name |
| `kind` | `activity`, `effect` or `lifecycle` | It runs to completion, lasts on a participant, or belongs to a combatant or turn |
| `single?` | `true` | A participant is only ever in one of it, so that beginning another ends it, as with Concentration |
| `ruleset` | vocabulary ID | What its terms mean |
| `roles` | list of text | Its participants, such as `source` and `target`. Each is bound to actors as it runs |
| `nodes` | list of `MachineNode` | |
| `transitions` | list of `Transition` | |
| `provenance` | `Provenance` | |

### `MachineNode`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Unique among the nodes and transitions of the chart |
| `type` | see below | |
| `label` | text | What is written in it |
| `parent?` | node ID | The `state`, `parallel` or `region` that encloses it |
| `waitsFor?` | `Wait` | On a `state`: who has to do what before it goes on. An event has to lead out of it |
| `entry?` | list of `Operation` | What happens as it is entered |
| `while?` | list of `Operation` | What is in force as long as it is active, like the changes of an active effect |
| `exit?` | list of `Operation` | What happens as it is left |
| `provenance?` | `Provenance` | |

| `type` | Meaning |
| --- | --- |
| `initial` | Where the chart, or the node that encloses it, begins. Exactly one in each |
| `final` | Where it ends. The machine ends with one that nothing encloses |
| `state` | Lasts until a transition leads out of it |
| `action` | Does what is in `entry`, and goes on at once |
| `decision` | Goes on at once, by the guards of its transitions |
| `parallel` | Contains only regions, which are all active side by side |
| `region` | One of those, with nodes of its own |

### `Transition`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | |
| `from` | node ID | |
| `to` | node ID | |
| `trigger?` | `Trigger` | The event it waits for. Without one, it is taken as soon as `from` is done |
| `guard?` | `Expression` | The condition for taking it |
| `operations?` | list of `Operation` | What happens as it is taken |
| `explains?` | `true` | Taking it accounts for the event. Ways for the machine to stand in which nothing does are given up, if there are others in which something does |
| `provenance?` | `Provenance` | |

Inner states come before those that enclose them. If it is not known whether a guard holds, both ways are followed.

A transition cannot be taken if it spends more than the machine has counted. A budget is counted under its `counter`, by a chart that sets that
first. In a chart that does not, spending is only shown.

### `Trigger`

| Name | Type | Meaning |
| --- | --- | --- |
| `event` | event ID | |
| `role?` | role | Whom it must happen to. Anybody, if left out |
| `machine?` | chart ID | For `machine.ended`: which chart must have ended. A guard can then read the ID of its final node as `{ "event": "outcome" }` |

### `Wait`

| Name | Type | Meaning |
| --- | --- | --- |
| `role` | role | Whoever controls this participant has to act |
| `for` | `roll`, `damage`, `placement`, `targets`, `choice` or `application` | A roll to attack or save, a roll of damage, placing an area, choosing targets, answering a question, or applying results from a chat card |

(schema-operand)=

### `Operand`

A value. It has exactly one of these forms:

| Form | With | Meaning |
| --- | --- | --- |
| `value` | | A fixed text, number, `true` or `false` |
| `role` | `path` | Something about a participant. A path that begins with `turn.` is counted by the chart itself, any other is read from the actor's data |
| `event` | | A property of the event |
| `unlock` | | A property of the earlier event that unlocked this one. Only in rules |
| `formula` | | A formula, written out |
| `calculated` | | The ID of a [formula](#schema-formulas) registered for the same vocabulary |

### `Expression`

A condition. `op` says which. It holds, does not hold, or is not known.

| `op` | With | Meaning |
| --- | --- | --- |
| `all` | `of` | All conditions in the list hold |
| `any` | `of` | One of them holds |
| `not` | `of` | The one condition does not hold |
| `compare` | `left`, `is`, `right` | Compares two operands. `is` is `=`, `!=`, `<`, `<=`, `>` or `>=`. The last four are for numbers only |
| `includes` | `list`, `value` | A list contains a value |
| `hasStatus` | `role`, `status` | A participant has a condition, such as `incapacitated` |
| `recalled` | `role`, `path`, `where`, `later?` | One of the events remembered under a path meets a condition, which reads that event as `unlock`. With `later`, it is about an event still to come, of which nothing is known |
| `opaque` | `summary`, `provenance` | Only code decides it. Never known |

### `Operation`

Something that happens. `do` says what. For now the engine carries out only `start`, `remember`, `forget`, and those that change a
path beginning with `turn.`. All others are
shown.

| `do` | With | Meaning |
| --- | --- | --- |
| `spend` | `role`, `resource`, `amount` | Uses up a budget, a resource, or a value by its path |
| `roll` | `role`, `roll`, `ability?`, `dc?` | Asks a participant for a roll. The result comes as an event |
| `modifyRoll` | `role`, `as`, `roll`, `when?`, `modifier` | Alters rolls made by a participant (`as` is `roller`) or against it (`target`) |
| `change` | `role`, `path`, `mode`, `value` | Changes a value. `mode` is `add`, `multiply`, `override`, `upgrade` (at least) or `downgrade` (at most). The path `statuses` gives a condition |
| `remember` | `role`, `path`, `properties` | Notes these properties of the event, for a guard to look back at |
| `forget` | `role`, `path` | Forgets what was noted there |
| `damage` | `role`, `amount`, `type` | Deals damage |
| `start` | `machine`, `bind`, `forEach?` | Starts another chart. `bind` gives each of its roles one of this chart. With `forEach`, one is started for each participant in that role |
| `opaque` | `summary`, `provenance` | Something that only code does |

### `RollModifier`

| `kind` | With | Meaning |
| --- | --- | --- |
| `advantage` | | |
| `disadvantage` | | |
| `critical` | | A hit is a critical one |
| `autoFail` | | It fails without a roll |
| `autoSucceed` | | It succeeds without a roll |
| `bonus` | `formula` | Something is added, such as `1d4` |

### `Provenance`

| Name | Type | Meaning |
| --- | --- | --- |
| `origin` | `rules`, `user`, `set`, or the ID of a package | Where it comes from. `rules` is the game system as published, `set` a change set, and a package is for example `foundry`, `dnd5e` or `midi-qol` |
| `ref` | text | A page, UUID, flag or macro there |

## Multiattack

What a monster's Multiattack allows, as read from its description. It is a plan, from which the chart of the Attack action is made. The types are in
`packages/dnd5e/src/module/multiattack.ts`.

### `MultiattackPlan`

| Name | Type | Meaning |
| --- | --- | --- |
| `routines` | list of `Routine` | One of them is carried out |

### `Routine`

| Name | Type | Meaning |
| --- | --- | --- |
| `pools` | list of `Pool` | All of them are to be made |
| `replacements` | list of `Replacement` | |

### `Pool`

| Name | Type | Meaning |
| --- | --- | --- |
| `count?` | number | How many attacks or uses. Not known, if left out |
| `items?` | list of `MultiattackItem` | What with. Any attack, if left out |
| `optional?` | `true` or `false` | It can be left unused |

### `Replacement`

| Name | Type | Meaning |
| --- | --- | --- |
| `items` | list of `MultiattackItem` | What can be used instead |
| `cost` | number | How many attacks it takes the place of |
| `times` | number | How often |
| `pools?` | list of numbers | The positions of the pools it takes attacks from. Any, if left out |

### `MultiattackItem`

| Name | Type | Meaning |
| --- | --- | --- |
| `name` | text | |
| `ids` | list of text | The items that stand for it |

(schema-change-sets)=

## Change sets

A change set holds only what differs from the game system. A GM turns it on and off as a whole. The types are in `rule-sets.ts`, and the sets that
come with the module for dnd5e, as examples, in `packages/dnd5e/src/sets`.

### `ChangeSet`

What all kinds of sets have:

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | Unique. For an edition, what charts name as their `ruleset`, such as `2024` |
| `label` | text or key | What it is called |
| `hint` | text or key | What it does, for a person |
| `system` | text | The ID of Foundry's package for the game system that it is for, such as `dnd5e`. It cannot be used with another |
| `source` | text | What it came with, such as the ID of a module |
| `changes` | list of `Change` | What it changes |

### `RuleSet`

A set that changes the game system has this as well:

| Name | Type | Meaning |
| --- | --- | --- |
| `kind` | `homebrew` or `correction` | Whether it changes how the game is played, or corrects how the game system is described |

If several sets that are on change the same field of an entry, the first decides. Homebrew decides before corrections, whatever the order.

### `Change`

One entry that is added, changed or taken away. There is one form for all building blocks.

| Name | Type | Meaning |
| --- | --- | --- |
| `block` | `vocabulary`, `formulas`, `rules` or `charts` | The building block that it changes |
| `table` | text | The table in it: one of a vocabulary with IDs, such as `budgets`, or `formulas`, `rules` or `transitions` |
| `chart?` | text | The ID of the chart, for a transition. Only that of the turn, `turn-2024`, can be changed so far |
| `id` | text | The ID of the entry |
| `do` | `add`, `change` or `remove` | |
| `value?` | an entry, or part of one | The entry without its `id`, or the fields that change. A field is replaced as a whole. Where it has a `provenance`, that is filled in with the set |
| `note?` | text | Why it is so, for whoever reads or edits it. Nothing shows it yet |
| `was?` | part of an entry | What those fields were when the change was made, to tell whether the game system has changed since. Nothing reads it yet |

For example, two Reactions each round:

```js
{ block: 'vocabulary', table: 'budgets', id: 'reaction', do: 'change', value: { amount: 2 }, was: { amount: 1 } }
```

- **All editions are changed.** What a set adds is added to each edition of the game, and what it changes is changed in those that have it.
- **A set that does not fit is left out as a whole**, and a GM is told. That is the case if it changes an entry that no edition has, or if the blocks with it have an error, such as a rule that reads an unknown property.
- **A transition is left out** where the chart does not have one of its states.

(schema-editions)=

### `EditionSet`

The game system itself is described by sets too, one for each edition. Nothing is below them, so all their changes are `add`. They are a `ChangeSet` with these as well:

| Name | Type | Meaning |
| --- | --- | --- |
| `kind` | `system` | |
| `version` | number | Counts up with each release that changes something in it, from 1 |
| `vocabularyOf?` | edition ID | The edition whose vocabulary it has as well. That has to come before it |

- **They are JSON files**: for dnd5e, `dnd5e-2024.json` and `dnd5e-2014.json` in `packages/dnd5e/src/sets`. `blocksOf` makes the blocks from them.
- **What can happen in any game is not repeated in them**, such as the start of a turn. All have the events of `general-events.ts`.
- **Nobody can change them.** They are part of the module's code, so they always fit its adapter.

### `Needs`

What a game system's module relies on in its code: lists of IDs by table, such as `{ budgets: ['action'] }`. Those for dnd5e are in `definitions/needs-5e.ts`, and the types of its code are made from them.

- **An edition that lacks any of it is refused** as the module is loaded, and a GM is told.
- **A change set that takes any of it away does not fit**, and is left out as a whole. It can still change all of it.

### On a journal page

A set can be kept on a journal page of the type `mondarth-visualizer.set`. The page's `system` has all fields of the set but its `label`, as the page's name is what it is called. `set-page/data.ts` has Foundry's
fields for it, and `set-page/sheet.ts` shows it. Turning it on puts a copy in force, as the setting `houseRules` keeps it, so that play does not change while the page is edited (`house-rules/`).

The compendiums of a game system's module hold such pages. Those of dnd5e are built from `packages/dnd5e/src/sets` by `packages/dnd5e/scripts/build-packs.ts`, as part of `pnpm build`: each set gets a journal of its own, whose ID stays
the same in every build.

### Blocks in force

The engine, the display and the turn read the blocks **in force**: those of the game system, with every set that is on. `vocabularyOf`, `formulaOf` and `rulesOf` give these.
With `expected` as their last argument, they give the blocks with corrections only. The comparison goes by those, as homebrew differs from the game system on purpose.

Both are made again whenever a set is turned on or off, or the game system's module is loaded (`model/blocks.ts`). Whatever keeps something that it worked out from them has to notice that: the blocks are other objects then.

## What happens, and how far a chart has got

The types are in `runtime.ts`. An adapter turns what happens in Foundry into observations, and the engine follows them.

### `Observation`

| Name | Type | Meaning |
| --- | --- | --- |
| `event` | event ID | |
| `subject` | actor UUID | Who did it, or whom it happened to |
| `targets` | list of actor UUIDs | Whom it was aimed at |
| `card?` | text | The ID of the chat card it is part of |
| `hidden?` | `true` | Not everybody may see it |
| `certainty` | `recorded` or `inferred` | It was read, or deduced from something else |
| `provenance` | `Provenance` | |
| `moment?` | `CombatMoment` | The turn it happened in |
| `data` | values, by property ID | What the event tells. What is not known is left out |
| `alternatives?` | list of values, by property ID | What may be the case besides, such as each feature that an attack can have come from. All are tried, and `data` alone counts if none explains what happened |

### `CombatMoment`

| Name | Type | Meaning |
| --- | --- | --- |
| `combat` | text | The ID of the combat |
| `round` | number | |
| `combatant` | text | The ID of the combatant whose turn it was |

### `Run`

| Name | Type | Meaning |
| --- | --- | --- |
| `instances` | list of `MachineInstance` | The chart that was begun, and all that it started |

### `MachineInstance`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | |
| `definition` | chart ID | |
| `participants` | lists of actor UUIDs, by role | |
| `certain` | `true` or `false` | Whether it was surely started |
| `possible` | list of `Configuration` | Every way in which it can stand. Several, while something that decides is not known |
| `incomplete?` | `true` | There were too many ways to keep them all |
| `startedBy?` | text | The ID of the instance that started it |
| `trace` | list of `TraceEntry` | The transitions it took |

### `Configuration`

| Name | Type | Meaning |
| --- | --- | --- |
| `active` | list of node IDs | With all that enclose them |
| `values` | values, by key | What the chart counts itself, such as `self/turn/coins`. The dots of the path become slashes, as Foundry splits keys at dots. `null`, if not known |

### `TraceEntry`

| Name | Type | Meaning |
| --- | --- | --- |
| `transition` | transition ID | |
| `certain` | `true` or `false` | Whether it was surely taken |
| `event?` | event ID | What triggered it |
| `ref?` | text | Where that was read, such as the UUID of a chat message |

## What is stored in Foundry

All under `mondarth-visualizer`, apart from `casting`, `areaSkipped` and `holdCasting`, which are the D&D 5e module's and under `mondarth-visualizer-dnd5e`. Flags and world settings can be read by every client.

| Flag | On | Content |
| --- | --- | --- |
| `record` | Combat | `CombatRecord` |
| `casting` | Active effect | `Casting`: what somebody takes several turns for |
| `viewers` | Actor, item | The IDs of the players who may see its charts, besides its owners and observers |
| `outsideCombat` | Item | `allowed` or `forbidden`: the GM's ruling on it outside combat |
| `areaSkipped` | Chat message | `true`, if its area is not going to be placed |

| Setting | Content |
| --- | --- |
| `outsideCombat` | `{ record? }`: the `CombatRecord` of what is done outside combat |
| `outsideRules` | `OutsideRules`: what the GM allows there |
| `houseRules` | The change sets that are on, the one that decides first. Those on pages always decide before those that come with a module. A set that comes with a module is there as its ID, and one on a page as a copy of the whole `RuleSet`, with the page's UUID as its ID |
| `holdCasting` | Whether long casting times wait for their last turn |
| `keptCases` | The unexpected results that a GM kept, in their browser. See [](finding-faults.md) |
| `scope`, `hiddenSections`, `show` (former), `doNotFollow`, `holdTime`, `hideInaccessible`, `markDifferences`, `hiddenCharts` | What a user chose for the window. See the [user guide](https://docs.mondarth.com/visualizer/module/latest/usage.html) |

### `CombatRecord`

In `packages/visualizer/src/module/live/record.ts`, and the next five in `packages/api/src/record.ts`. Only the active GM's client writes it.

| Name | Type | Meaning |
| --- | --- | --- |
| `version` | `2` | Raised when its form changes |
| `complete` | `true` or `false` | Whether it goes back to the start of the combat, or as far as records are kept |
| `turns` | list of `Turn` | |
| `uses` | list of `RecordedUse` | |
| `events?` | list of `RecordedEvent` | What happened in a turn besides. Left out if nothing did |
| `spending` | list of `RecordedSpending` | |
| `runs` | list of `RecordedRun` | Of each actor the latest, and earlier ones that something still lasts of |
| `spent?` | list of `OutsideSpending` | Only outside combat |

### `Turn`

| Name | Type | Meaning |
| --- | --- | --- |
| `round` | number | 0 outside combat |
| `combatant` | text | The combatant's ID. Empty outside combat |

### `RecordedUse`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | A later report with the same ID replaces it |
| `card` | text | The ID of its chat card, which several attacks can share |
| `source` | text | What reported it |
| `combatant` | text | The combatant's ID, or the actor's UUID outside combat |
| `turn` | `Turn` | When it was done |
| `name?` | text | What was used. Left out if not everybody may know |
| `activity?` | `{ item, id }` | The item's UUID and the activity's ID. Left out like the name |
| `targets` | list of token UUIDs | |
| `kind` | `attack`, `use` or `begun` | An attack with a weapon, anything else, or an attack that nothing was rolled for yet |
| `activation` | activation ID, or `null` | |
| `identifier` | text | Of the feature or item used |
| `spellSlot` | `true` or `false` | Whether it took a spell slot |
| `attack?` | `{ data, recorded? }` | What rules can read of an attack, and the way it was made, if another module noted that |
| `waitsFor?` | `Wait` | What has to happen for it to go on. Left out once it is over |
| `outside?` | `OutsideTraits` | Only outside combat |
| `refused?` | `true` | What the GM set for outside combat did not allow it |

### `RecordedEvent`

| Name | Type | Meaning |
| --- | --- | --- |
| `id` | text | The ID of the chat card, the effect or the move that it came of |
| `event` | text | One of the events that the game system has recorded for its turns. For 5e, `disengage` or `reach.left` |
| `combatant` | text | Whose turn it was |
| `turn` | `Turn` | |

### `RecordedSpending`

| Name | Type | Meaning |
| --- | --- | --- |
| `source` | text | The module that noted it, such as midi-qol |
| `combatant` | text | |
| `budgets` | numbers, by budget ID | How much was spent |

### `RecordedRun`

| Name | Type | Meaning |
| --- | --- | --- |
| `actor` | actor UUID | |
| `card` | text | The ID of the chat card |
| `round` | number | The round it was used in. 0 outside combat |
| `activity` | `{ item, id }` | What was used. The charts are made from it again, and are not stored |
| `run` | `Run` | |
| `casting?` | text | The ID of the effect that made it wait for the last of its turns |
| `lasting?` | `ongoing` or `over` | Whether something that came of it still lasts |

### `Casting`

In `packages/dnd5e/src/module/hold-casting.ts`.

| Name | Type | Meaning |
| --- | --- | --- |
| `item` | item UUID | |
| `activity` | activity ID | |
| `ritual` | `true` or `false` | |
| `cost` | budget ID | What it takes one of on each turn |
| `user` | user ID | Who began it, and uses it in the end |
| `usage` | `{ consume?, spell? }` | What that user chose in dnd5e's dialog |
| `complete` | `true` or `false` | Whether all turns are taken |

### `OutsideRules`

In `packages/visualizer/src/module/outside/rules.ts`, as are the next two.

| Name | Type | Meaning |
| --- | --- | --- |
| `basis` | `everything`, `nothing`, `switches` or `limit` | What is allowed, apart from the exceptions |
| `categories` | list of category IDs | With `switches`: what is |
| `amount` | number | With `limit`: how many of the budget each actor has |
| `grant` | number | Goes up as the GM gives everybody all of the limit back |
| `grants` | list of `{ actor, grant }` | The same for single actors |
| `exceptions` | list of `GeneralException` | |

### `GeneralException`

| Name | Type | Meaning |
| --- | --- | --- |
| `type` | text | The type of the item |
| `identifier` | text | The identifier of the item |
| `name` | text | For the GM to recognize it by |
| `ruling` | `allowed` or `forbidden` | |

### `OutsideSpending`

| Name | Type | Meaning |
| --- | --- | --- |
| `actor` | actor UUID | |
| `grant` | text | It no longer counts once the GM gives the limit back |
| `perOne?` | number | How many attacks the actor can make for one of the budget. 1, if left out |
| `attacks` | list of text | The IDs of the attacks made |
| `others` | list of text | The IDs of whatever else cost one |

### `OutsideTraits`

In `packages/api/src/outside.ts`.

| Name | Type | Meaning |
| --- | --- | --- |
| `type` | text | The type of the item |
| `category?` | category ID | Left out, if it has none, and so is never forbidden as a whole |
| `limited?` | `true` | It takes one of the budget that the GM can limit |
| `ruling?` | `allowed` or `forbidden` | What the GM decided for this very item |
| `attacks` | number | How many attacks the actor can make for one of the budget |

## Changing a schema

`packages/visualizer/tests/unit/docs/schemas.test.ts` compares the tables on this page with the types, and fails if a name is missing, left over, or wrongly marked with `?`. It also
loads the small game above and plays it. So a change to a type goes with a change to this page.
