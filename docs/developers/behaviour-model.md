# The behaviour model

How the module describes what an activity does, and how it follows one in play. Its types are in `packages/api`, and what works with them in `packages/visualizer/src/module/model`.
**Show State Diagram**, in the menus of a dnd5e item, draws the item's activities from it. Following play is
designed, but not built yet.

## Goals

- Show an activity or effect in full: its states, the events that move it between them, the conditions that guard them,
  and the changes it makes to rolls and data.
- Follow both sides: the source, and each target separately.
- Map what other modules do into the same terms, without depending on any of them.
- Use one representation for looking, editing and, eventually, running, so that none of them needs a second model.

## Definitions

A `MachineDefinition` is a chart, in UML a state machine, written as plain JSON values. Every field of it, and of the other data that this page mentions, is
listed in [](schemas.md).

| UML                   | In the model                                        | Example                                     |
| --------------------- | --------------------------------------------------- | ------------------------------------------- |
| Trigger               | `Trigger`: a game event, and who it happens to      | The target's turn ends                      |
| Guard                 | `Expression`: a tree that can be shown and edited   | The save failed                             |
| Transition effect     | `Operation` list on the transition                  | Spend 5 feet of movement                    |
| Entry, exit           | `Operation` lists on the state                      | Roll a Wisdom save                          |
| (stereotype)          | `while`: in force as long as the state is active    | Attacks against the target have advantage   |
| Parallel regions      | `parallel` and `region` nodes                       | Action, Bonus Action and movement in a turn |

`while` is what an active effect's changes are, which is why ongoing effects fit the same model as everything else.

Events are named for the game (`damage.taken`), not for hooks (`dnd5e.applyDamage`). Each adapter supplies the
translation, so a definition does not change with the modules installed.

### The vocabulary

A definition refers to budgets, resources, events, their properties and rolls by ID. What those mean is in a `Vocabulary`
(`packages/api/src/vocabulary.ts`), which the definition names as its `ruleset`. The one for 5e is part of the set for D&D 2024
(`packages/dnd5e/src/sets/dnd5e-2024.json`), and D&D 2014 has it as well. It gives each ID its label, and says for example that the activation `bonus` takes one of the budget `bonusAction`. The diagram's words,
`factsAt` and the turn all read it, so such a thing is written down once.

- `validateDefinitions` reports whatever a definition names that its vocabulary does not have.
- `registerVocabulary` adds one for another game. The tests do so with a made-up game (`packages/visualizer/tests/unit/mocks/three-actions.ts`), to make sure
  that the model, the engine and the diagrams know no particular one. A change that only works for 5e belongs in its vocabulary, or in `packages/dnd5e/src/module`.
- What dnd5e defines itself, such as conditions and damage types, is not repeated.

### What cannot be translated

Behaviour that exists only as code, such as a macro, becomes an `opaque` guard or operation with a summary and a
reference to where it came from. It is drawn, and what happens around it is followed, but it cannot be edited or run by
this module until somebody describes it properly.

## Source and targets

An activity's machine belongs to its source. What it does to each target is a separate machine, one per target, and
what it leaves behind on anybody is a machine too. They affect each other only through events. For Hold Person:

```{mermaid}
stateDiagram-v2
  state "Source: Concentration" as C {
    [*] --> Concentrating
    Concentrating --> Tested: damage taken / roll Con save
    Tested --> Concentrating: save [success]
    Tested --> [*]: save [failure]
    Concentrating --> [*]: incapacitated, replaced or expired
  }
  state "Each target: Hold Person" as T {
    [*] --> Resisting: / roll Wis save
    Resisting --> [*]: save [success]
    Resisting --> Held: save [failure]
    state Held {
      [*] --> Paralyzed
      Paralyzed --> Struggling: turn ends / roll Wis save
      Struggling --> Paralyzed: save [failure]
    }
    Struggling --> [*]: save [success]
    Held --> [*]: source's Concentration ended
  }
```

While *Held*, attacks against the target have advantage, hits from within 5 feet are critical, its Strength and
Dexterity saves fail, and its speed is 0. The full definition is in `definitions/hold-person-2024.ts`.

## Waiting for a person

Play often stops until somebody does something, and nothing else shows who. A state with `waitsFor` names whoever has to
act, and for what: a `roll`, the `placement` of an area, a `choice`, or the `application` of results from a chat card.
Waiting for an event that comes by itself, such as the end of a turn, is an ordinary trigger.

Another module can also stop an activity to ask something its definition knows nothing of, such as whether to use Savage
Attacker. A running `MachineInstance` therefore lists everybody it is `waiting` for apart from its active states.

## Actions of several turns

Casting for a minute takes the Magic action on each of the caster's turns, and Concentration throughout. The machine `long-action`
(`definitions/long-action.ts`) stands for that and for anything else whose activation has `paysEachTurn` in the vocabulary. The activity's
own machine starts it.

- **Length**: the activation's time divided by the game's round, both read from the configuration of dnd5e and Foundry. With a round of
  6 seconds a minute is 10 turns.
- **Rituals**: 10 minutes longer, and no spell slot. A spell with the Ritual tag that would take a slot begins in the state *Offer ritual
  casting*, which waits for the caster's choice, and has a chart for each way. While the module only watches, what the caster did answers it:
  dnd5e does not ask, so a use that cost nothing was a ritual (`packages/dnd5e/src/module/ritual.ts`). Once the module acts, it can put the question itself.
- **Turns**: each `turn.start` of the actor counts as going on with it, as nobody has to say so. It is complete as the Action of the last
  turn is taken. Anything else that takes the Action in one of those turns ends it.
- **Concentration**: a spell that needs none by itself still does while it is cast. It gets a Concentration that ends with the casting.
  Losing it ends the casting.

By itself dnd5e spends the spell slot and applies everything at the first use, and does not begin Concentration for the casting itself, so
it asks for no saves to keep it. The charts then only show what the game system says.

### Waiting for the last turn

With the world setting `holdCasting` of the D&D 5e module, off by default, the module makes the use wait (`packages/dnd5e/src/module/hold-casting.ts`):

1. dnd5e's hook `dnd5e.preActivityConsumption` runs after the user has chosen how to use the activity and before anything is spent. The
   module cancels the use there and creates an effect, *Casting: …*, that keeps what was chosen in a flag. For a spell the effect has the
   condition `concentrating`, so dnd5e asks for the saves.
2. The new effect is announced as `action.begun`, which starts the charts. In this form (`held` in `translateActivity`) the activity's chart
   has the order of the game system: *Casting, turn by turn*, then *Ready to take effect*, and only then the slot and the effects. It tells by the
   `outcome` of `machine.ended` whether the casting was completed.
3. The active GM's client runs the charts, and so decides. Once the casting is complete it marks the effect as such; if it failed, it deletes
   the effect. Nothing was spent.
4. The client of the user who began it sees the mark and really uses the activity, with what was chosen. If that user has left, the active GM's
   client does. The charts go on with that use, and the effect is deleted.

Nothing waits outside combat, in somebody else's turn, without a GM connected, or if another activity brought the use about. A spell that an
item or feature casts does wait, and that item or feature pays for it in the end. If the combat
ends during the casting, it takes effect at once.

Not covered:

- With Action Surge, another action in the same turn is taken for giving up the casting.
- Going back to an earlier turn does not undo a turn that was counted.
- Outside combat there are no turns to count, so nothing is counted there. Casting that is under way as a combat ends is left behind, unless it
  was made to wait.

## Attacks

Taking the Attack action and making an attack are different things: with a weapon in each hand, or with one two-handed
weapon, a level 5 character can make four attacks in a turn. An `AttackGrant` is permission to make attacks, and the Attack
action is one among others. Each has:

- what it costs: the Action, the Bonus Action, the Reaction or nothing
- how many attacks it allows, and how often it can be used
- the earlier attack that unlocks it, such as one that hit with a Cleave weapon
- which attacks it allows, such as one with a different Light weapon
- whether the damage includes the ability modifier

Grants are made from rules (in `packages/dnd5e/src/sets/dnd5e-2024.json`), whose form is described in [](building-blocks.md). A rule either brings a way to attack, or
alters what others say about one. Extra Attack answers how many attacks the Attack action allows, and the highest number counts. Nick is a second way of using
Light's extra attack, which does not cost the Bonus Action. `turn2024` gives each extra attack a region of the turn, so a new feature adds a rule and leaves
the rest as it was.

Nothing records which feature an extra attack came from, apart from CAT's Cleave. `followTurn` finds every
explanation that fits with all else that was done in the turn, and leaves the choice open where there are several: "Nick or the
Bonus Action". An attack that nothing explains is reported as such. It does not check two things: that Cleave's second
target is within 5 feet of the first, and that Great Weapon Master's attack comes immediately after the critical hit or
kill.

## Naming what happens

The event catalogue (`packages/visualizer/src/module/events`) turns what Foundry, dnd5e and midi-qol signal into events in the game's terms, such as
`roll.attack`. It is the first part of [](./event-driven-design.md). Charts follow these events, which are also written to the
console while `CONFIG.debug.hooks` is on.

| Event                                                | Signal                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------- |
| `turn.start`, `turn.end`                             | `updateCombat`, compared with the last turn seen in that combat        |
| `movement`                                           | `moveToken`                                                            |
| `effect.applied`, `effect.removed`                   | An active effect on an actor is created, deleted, or turned on or off  |
| `status.gained`, `concentration.start`               | The statuses of an effect as it is applied                             |
| `concentration.damaged` | `updateActor`, with the Hit Points before, which dnd5e adds to the change |
| `save.requested` | dnd5e's and midi-qol's messages that ask for a save for Concentration |
| `duration.expired`                                   | An effect is marked as expired, or deleted with no time left           |
| `activity.use`, `roll.attack`, `roll.save`           | dnd5e's chat messages. With midi-qol, attacks are read from the card   |
| `damage.taken`, `healing.received`                   | `dnd5e.damageActor`, `dnd5e.healActor`                                 |
| `roll.damage` | dnd5e's chat messages. With midi-qol, the damage rolls on the card, each time they change |
| `damage.applied` | `updateActor`, with a note from the client that applied it: see below |
| `area.placed`                                        | A region that dnd5e made for an activity                               |
| `area.skipped`                                       | A mark that the user's client puts on the card, as dnd5e does not tell |
| `targets.chosen`                                     | `targetToken`, for the user's latest card, once their targets stop changing |
| `disengage` | The chat card of an activity or item for it, or the effect *Disengaged* |
| `reach.left` | `moveToken`, in the combatant's own turn. Each step of the way is measured against the enemies on the scene |

**Only signals that reach every client are used.** So the GM's client learns the same whoever acts, and no event has to be put together
from several clients. A roll for which nothing is stored, such as one made by a macro without a chat message, is not seen.

**Damage that is applied names its card.** dnd5e tells only the client that applies damage which message it comes from
(`dnd5e.preApplyDamage`). That client adds a note to the options of the update (`preUpdateActor`), which reaches every client with the new Hit
Points. midi-qol calls the same hooks. `damage.taken` still tells of every loss of Hit Points, whatever caused it.

**What is not known is left out** of an event's `data`, so that a guard that reads it is answered with `unknown`. Examples are a save
without a DC, or an attack that hit only some of its targets.

`object.interact` has no signal, and `machine.ended` comes from the engine.

## Running a chart

The engine (`packages/visualizer/src/module/engine`) runs any `MachineDefinition` by following observed events. It never acts on the game, and knows
nothing of Foundry. The [live view](#bm-following-play) uses it for whatever is being used, and for the turn itself.

- `startRun` begins a machine for given actors, and `advance` lets it follow one event. Both are pure functions, and a `Run` is plain
  data that can be stored.
- A run holds the machine that was begun and all those it started, such as one for each target and one for Concentration. When one
  ends, the others hear of it as `machine.ended`.
- `activeNodes` and `waitsOf` say where a machine stands, and who has to act.

It works as UML prescribes: an event is handled completely before the next, inner states come before what encloses them, regions go on side
by side, and a transition without a trigger is taken as soon as its state is over.

**Where a guard is unknown, both ways are kept.** An instance therefore has a list of configurations. A state is `certain` if it is active
in all of them, and `possible` otherwise. Yes-or-no questions about an event are always answered one way or the other: an attack
that nobody judged has hit or missed, but is no longer waiting for its roll. At most 64 configurations are kept. Beyond that the
instance is `incomplete`, and nothing about it is called certain.

**A machine changes only its own values**, those whose path begins with `turn.`. Every other operation is carried out by whoever plays, so
the engine passes over it.

(bm-following-play)=

## Following play

The live view is made of parts that know nothing of each other's insides:

```
sources ──reports──▶ channel ──▶ recorder ──▶ store ──▶ every client's views
```

Source
: Observes play in one particular way and reports it in this module's own terms (`packages/api/src/record.ts`). Each client
  runs the sources, and reports only what its own user did.

Channel
: Carries reports to the one client that records them, the active GM's. It uses Foundry's user queries.

Recorder
: Applies the reports in order. `applyReport` is a pure function of a record and a report.

Store
: Holds the record where every client can read it: the flag `flags.mondarth-visualizer.record` of the combat. It covers the
  last two rounds, and is deleted with the combat.

Views read the record and nothing else. `followTurn` (`packages/dnd5e/src/module/follow-turn.ts`) works out the state of a turn from
it, by letting the engine follow what was done on the chart of the turn, with a least and most for whatever is uncertain. The interfaces are in `packages/visualizer/src/module/live/ports.ts` and `packages/api/src/sources.ts`, and `packages/visualizer/src/index.ts` puts the parts together.

**Other modules are optional.** `packages/dnd5e/src/module/register.ts` is the only place that knows of them all, and passes them on through [the API](api.md). dnd5e's chat cards
are read completely without them; an adapter in a folder of its own, such as `packages/dnd5e/src/module/midi-qol`, adds or corrects what a
module changes about them. When this module comes to do itself what another does now, it becomes one more source.

| What                              | dnd5e and core                               | Optional modules                                      |
| --------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| Turn changes                      | `combatTurnChange`                           |                                                       |
| Use of an activity                | Its `usage` chat card                        |                                                       |
| Attacks, and whether they hit     | `attack` messages, and the target's AC       | midi-qol: `system.midi` on the card                   |
| Action, Bonus Action and Reaction | Inferred from the activation and the attacks | midi-qol: `flags.midi-qol.actions`                    |
| Who a card is waiting for         | Rolls and effects still missing              | midi-qol: placement, and the choices before damage    |
| Cleave's extra attack             | Inferred from the attacks                    | CAT: `masteryCleave` on the card                      |

**What is being used is drawn inside the turn.** A recorded use names its activity, and `waitsFor` says what has to happen
for it to go on; without that, it is over. `followTurn` finds the state that the latest use is carried out in,
`translateActivity` makes the activity's machines, and `nestMachines` (`packages/visualizer/src/module/model/compose.ts`) puts them in that state.
`runStanding` finds their active nodes from a run of them, described next. Without one, as while no GM is connected,
`standingOf` infers them from `waitsFor`. All but the translation are pure functions, so another view, such
as one that switches to whatever is running, can use them as they are.

**What is being used is run as a chart.** On the active GM's client, `Watcher` (`packages/visualizer/src/module/live/watcher.ts`) begins the charts of each
activity as it is used, lets them follow the events of the catalogue, and records where they stand. The record keeps the latest run
of each actor, and with `keepRun` up to 20 before it that something still lasts of (`lastingOf`): an effect, or Concentration. A few things to know about it:

- An event names an actor, but that is not always enough. `concerns` decides whether an event is about a chart, by the chat card, the
  item, or the effect that it came from.
- Without targets, one machine stands for whoever may be affected, until the saves show who is.
- An area can be left out, or its placement cancelled. Both ways lead to choosing targets, as does placing it. midi-qol may target
  whoever is in the area. If there are targets by then, the chart goes on by itself. They can be changed until somebody rolls, and a roll
  settles whatever was still open.
- Targets are only known to a client that is looking at the same scene. If the GM is not, the rolls tell who they are.
- **Hidden rolls stay hidden.** Every client can read the record. So of a roll that not everybody may see, a chart learns only that it was
  made, and shows every outcome as possible.
- `waitsFor` still decides when a use is over. dnd5e does not tell whether damage was applied or ignored, so a chart alone could wait
  forever.
- What lasts beyond a combat moves to the record outside combat as that combat is deleted (`Watcher.leave`).
- **Scope and sections** decide what is drawn of it. With the scope `current`, `TurnChart` draws only the region around what is being used
  (`onlyRegion`), or nothing. The sections are those of the game system's `TurnReader.sections`, and `LiveView.lasting`. What ended stays in the
  record until its actor uses something else, so that it can still be shown.
- **Outside combat** it works the same. An actor that takes no part in a started combat has its uses and runs recorded in the setting
  `mondarth-visualizer.outsideCombat` of the world, in a record like that of a combat, with everything done in the one turn `NO_TURN`.
  Only the latest use of each of the last 20 actors is kept. The window draws the activity alone, with `standAlone`. What the GM allows
  (`packages/visualizer/src/module/outside/rules.ts`) is applied as the GM's client records a use. One that is not allowed is recorded with `refused`, as it is
  still the latest of its actor, and not shown. The basic choice and general exceptions are in the setting
  `mondarth-visualizer.outsideRules`, the exception for a single item in the flag `outsideCombat` of the item, and what was spent of a
  limit in the record. A reset starts another `grant`, so that a player's client never has to be trusted with one.

**What a combatant cannot use is left out.** `conditionalRegions2024` lists the regions of the turn that take a feature
(`feature`) or something else (`needs`, a `Capability`). `capabilitiesOf` finds the latter on the actor. They decide only what
is shown: what an attack was made with is found by the rules alone, and `TurnState.accessible` includes whatever was seen to be used.

**A Multiattack is a plan, not a number.** `readMultiattack` (`packages/dnd5e/src/module/read-multiattack.ts`) turns the description
into a `MultiattackPlan`: routines of pools of attacks, and replacements that cost one or more of them. `followedMultiattack`
(`definitions/followed-multiattack.ts`) makes the transitions that following it takes, one for each way to use up a part, and the engine keeps every
explanation that fits. The uses it explains are paid for by one Action. `multiattackMachine` draws it, inside the state of the Attack action, once
`TurnState.multiattackEngaged` says that it is being carried out. `multiattackChart` puts the same into a chart of its own, which the item's window
shows, as dnd5e's activity for it says no more than that it is used.

**What matters to a state is read from the machine.** `factsAt` (`packages/visualizer/src/module/model/facts.ts`) collects what a state's
transitions depend on and change, and `readFact` (`packages/dnd5e/src/module/read-fact.ts`) says how that stands. A new guard therefore
needs a case in `readFact` only if it reads something new.

Hooks around rolls and damage run only on the client that made them, so what is known only there must be reported to reach
the others. `Observation`s and `MachineInstance`s, for following a single activity step by step, are defined but not
used yet.

## Who may see it

`packages/visualizer/src/module/access/access.ts` alone decides who may see something: whoever is an Observer or Owner of the actor or item, or
is listed in its `flags.mondarth-visualizer.viewers`, or in that of the actor it belongs to. Every view must ask `canView`,
above all one that chooses by itself what to show. It is about what is shown, not a secret: the flags, like all of an
actor's data and chat, reach every client.

## Translating dnd5e

`packages/dnd5e/src/module` is the only place that reads dnd5e's documents. `translateActivity` returns the machines of one
activity: the source's, each target's, one for each effect, and concentration. It describes attack, damage, heal, save and
utility activities. What the others do, such as summoning, exists only as dnd5e's code, and is shown as opaque.

A link between two activities that only their descriptions mention is not found: the second save of a basilisk's Petrifying
Gaze is an activity of its own, and nothing in its data says that it follows the first.

## Editing and running

Later stages, which the model allows for but does not implement:

1. **Edit**: change a definition, checked by `validateDefinitions`, and write what dnd5e can express back to the activity
   and its effects. The rest is kept with the item in this module's own flags.
2. **Run**: an engine that performs the operations rather than watching them. It has to take over a whole activity, not
   part of one, so that another module does not also apply its results.
