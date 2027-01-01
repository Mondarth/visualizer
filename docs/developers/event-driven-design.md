# Proposal: charts driven by Foundry's events

:::{note}
A design proposal. Nothing here is built, and the current code is not taken as a constraint. What it says about Foundry VTT
14.371, dnd5e 6.1.2 and midi-qol 14.7.5 was read in their source, and partly tried in play. The results, and what has to be tried
next, are under [](#edd-spikes).
:::

## Summary

Today the module reads chat cards and works out what must have happened. This proposal has it listen to Foundry's events
and data changes, name them in the game's terms, and run state machines on them. The same machine can then be watched,
stepped through, or left to carry out the activity itself.

It serves three goals, in this order:

1. **See** what happens in play, as now.
2. **Correct** what other modules do. midi-qol and CPR are very good, but where they fall short, finding out why and changing it is
   hard. A chart shows which step went wrong, and lets that step be changed.
3. **Replace** them where that turns out better, one kind of activity at a time.

Four choices shape the rest:

1. **Charts use named events, not hooks.** A catalogue defines each event, such as *attack rolled*, as a combination of
   hooks and data. The catalogue is data too, so the editor can show and extend it.
2. **To hold play, the machine makes the calls itself.** Hooks cannot wait, so an activity can only be paused reliably
   if the machine starts each of its steps.
3. **Derived charts are never stored.** Only what somebody changed is stored, as a refinement on top.
4. **Code lives in macros, not in the chart.** A chart is data that may call a macro. What acts on a game needs a GM's approval.

## What we have learned

| Lesson | Consequence here |
| --- | --- |
| Neither Foundry nor dnd5e records that an Action was spent | The turn stays a machine of our own |
| Cards say *what* was rolled, seldom *why*. Which feature allowed an attack had to be inferred, sometimes with two answers | A machine that starts the attack knows why. Inference remains for whatever it only watches |
| Hooks around rolls run only on the client that rolled | Hooks alone cannot feed every client's view |
| Data and statuses disagree: 0 Hit Points without a condition, dead but not Incapacitated | Events must come from data changes as well as hooks |
| Much is only in prose, such as Multiattack | Derivation has gaps that a person must be able to fill. That is the case for the editor |
| A spell costs a slot *and* an Action | One transition must be able to spend several things, and be refused if any is missing |
| midi-qol changes the order and the source of events | Other modules feed the same named events, through adapters |

## What the platform allows

### Who hears what

| Signal | Heard by | Can refuse |
| --- | --- | --- |
| `dnd5e.preUseActivity`, `dnd5e.preRoll…`, `dnd5e.preApplyDamage` | The acting client | Yes |
| `dnd5e.postUseActivity` | The acting client | Only what would follow |
| `dnd5e.rollAttackV2`, `dnd5e.rollDamageV2`, `dnd5e.applyDamage` | The acting client | No |
| `preCreate…`, `preUpdate…`, `preDelete…` | The client asking for the change | Yes |
| `create…`, `update…`, `delete…` | Every client | No |
| `dnd5e.damageActor`, `dnd5e.healActor` | Every client, as they follow from the update | No |
| `combatTurnChange` | Every client | No |
| Region events | Every client, with the user who caused them | No |

So cards do not disappear. A chat message is a document, and its creation is the one signal of a roll that reaches every
client and survives a reload. It becomes one signal among several, instead of the only source.

### Where play can be held

`Hooks.call` runs its listeners one after another and does not wait for promises. A listener can change the arguments or
return `false`, but never "wait". That leaves these places:

| Hold | How | Quality |
| --- | --- | --- |
| Between using an activity and its roll | Return `false` from `dnd5e.postUseActivity`, then call `rollAttack` or `rollDamage` when ready. Saves and checks wait anyway | Good |
| Before a roll | dnd5e awaits `dialog.applicationClass.configure(…)`, and `dnd5e.preRoll` can replace that class with one that waits | Good, tried |
| Before an activity is used, or damage applied | Refuse, then make the same call again later | Workable. Other modules' listeners run twice |
| During movement | `TokenDocument#pauseMovement` and `resumeMovement`, made for this. Only the user who is moving can pause | Good |
| Between a roll's result and its card | None, if dnd5e started the roll | Not available |
| During a midi-qol workflow | midi-qol awaits the listeners of its own hooks, so they may return a promise | Good, for midi-qol only |

This is why choice 2 matters. If the machine calls `use` with `subsequentActions: false`, and then makes each roll and
applies the damage itself, every gap between two calls is a place to stop. Refusing and repeating is needed only when somebody
starts from dnd5e's own buttons.

### Saves and ability checks

Attack and damage rolls are started by whoever uses the activity. Saves and checks differ: dnd5e never starts them by itself
after a use. Somebody clicks the card's button, usually the target's player. So:

- Using a save or check activity already leaves a gap. Nothing has to be refused to stop there.
- Each target rolls separately, on a client of its own. That is a fork with one branch per target, and a join for effects
  that need every result. The damage of a Fireball does not wait: it is rolled once, and applied per target as its save arrives.
- The machine has to *ask* for the roll. A user query reaches the client of whoever controls the target, which makes the call.
  dnd5e's own request cards, which party groups use, cover saves and skills. They are an alternative that stays in the chat until
  somebody answers.

| Roll | Call, on the actor | Announced on the rolling client by | Card on every client |
| --- | --- | --- | --- |
| Saving throw | `rollSavingThrow` | `dnd5e.rollSavingThrow` | `save` |
| Concentration | `rollConcentration` | the same, then `dnd5e.rollConcentrationV2` | `save`, of type `concentration` |
| Death save | `rollDeathSave` | the same, then `dnd5e.rollDeathSaveV2` | `save`, of type `death` |
| Ability check | `rollAbilityCheck` | `dnd5e.rollAbilityCheck` | `check` |
| Skill check | `rollSkill` | `dnd5e.rollSkillV2` | `check`, with the skill |
| Tool check | `rollToolCheck` | `dnd5e.rollToolCheckV2` | `check`, with the tool |

All of them go through the same roll dialog as attacks, so holding before the roll would work the same way. Four details
matter to the catalogue:

- **One roll, several hooks.** A Concentration save is announced twice. The card's ID makes it one event, of the most specific kind.
- **A result can change afterwards.** A save's card can be marked as *resisted*, as with Legendary Resistance. The outcome is
  therefore an event of its own, *save decided*, and can be revised.
- **dnd5e asks for Concentration saves itself**, on a card, when a concentrating actor takes damage. A machine that asks
  as well has to turn that off for the damage it applies, or there would be two.
- **Nobody may answer.** A save can wait forever, so the chart shows for whom it waits, and the GM can roll it instead.

One check can also set the DC of others. In D&D 2024, the total of a successful Hide is the DC for finding the hider with
Perception. So a result has to stay readable for as long as the state that it led to.

### Tying a change to its cause

Listeners of `preUpdate…` can change the operation's options, and Foundry sends those to every client along with the
change. A small tag there, with the run and step that caused it, lets every client connect a lost Hit Point to the attack
without guessing. The tag on a chat message can go in its flags.

The tag has to be tied to one exact change, not to "whatever this client changes during this step". When tried, a heal that
was applied meanwhile on the same client was tagged as part of the attack. dnd5e's `applyDamage` does not pass
our options on, so the listener has to recognize the change by its actor and values.

## Architecture

```{mermaid}
flowchart LR
  H[Hooks] --> S[Signals]
  D[Data changes] --> S
  R[Region events] --> S
  M[Other modules' hooks] --> S
  S --> C[Event catalogue]
  C -->|named events| E[Engine]
  L[Charts: derived + refined] --> E
  E -->|state| V[Views and editor]
  V -->|step, choose, edit| E
  E -->|operations| P[Performers]
  P -->|dnd5e and Foundry calls| H
```

Signals
: Thin listeners. They turn hook arguments into plain values and document UUIDs, and know nothing of the game system.

Event catalogue
: Combines signals into named events. This replaces reading cards.

Engine
: Runs machines. It is free of Foundry, so all of it can be tested without a server.

Performers
: Carry out operations through public dnd5e and Foundry calls, on the client that is allowed to.

(edd-performers)=

**One operation, several performers.** A chart says *what* happens, in the game's terms, and a performer knows *how*, for
whoever does the work:

| Operation in the chart | With midi-qol at work | With dnd5e alone, or in *Run* |
| --- | --- | --- |
| Halve the damage to this target | `modifyDamageBy`, as the damage is applied | Changed before dnd5e applies it |
| Replace the damage roll | Its workflow's damage rolls | The roll that the machine makes itself |
| Hold before damage | A hook that midi-qol awaits | The machine waits before it makes the call |

Events work the same way in the other direction, through the catalogue. So midi-qol is known only to its signals and its performer, and
a chart does not change when midi-qol is added or removed.

Not every operation can be done everywhere. Each performer states what it supports. The editor shows where an
operation would not work, and in play such a step falls back to a person.

The display stays as it is: the turn, nested activities, hover boxes, hidden diagrams, and who may see what.

### The event catalogue

Each entry says which signals make up an event, what counts as the same occurrence, and what the event carries.

```ts
interface EventDefinition {
  id: string; // 'attack.rolled'
  label: string;
  /** Any of these announces it. The best one that arrives supplies the details. */
  signals: Signal[];
  /** Signals with the same key are one occurrence. */
  sameAs: Path;
  roles: Record<Role, Path>;
  carries: Record<string, { path: Path; type: ValueType }>;
  /** The places where play can be held for it, if any. */
  hold?: HoldPoint;
}

type Signal =
  | { hook: string; when?: Expression }
  | { document: DocumentName; change: 'create' | 'update' | 'delete'; when?: Expression }
  /** Becomes true: checked when a document that it reads has changed. */
  | { becomes: Expression }
  | { region: RegionEventName };
```

| Event | Made from |
| --- | --- |
| *Attack rolled* | `dnd5e.rollAttackV2` on the acting client, or a new chat message of type `attack` on the others. The same message ID makes them one |
| *Attack hit* | *Attack rolled*, with its total compared to the target's Armor Class |
| *Save rolled* | `dnd5e.rollSavingThrow` on the rolling client, or a new chat message of type `save` on the others |
| *Save decided* | *Save rolled*, with its total compared to the DC. Again when its card becomes *resisted* |
| *Check rolled* | The hook of the ability, skill or tool check, or a new chat message of type `check` |
| *Damage taken* | `dnd5e.damageActor` |
| *Reduced to 0 Hit Points* | Hit Points *become* 0, whatever changed them |
| *Condition gained* | A status becomes present, whichever effect brought it |
| *Turn started*, *turn ended* | `combatTurnChange` |
| *Entered the area* | The region event `tokenEnter` |

**Why not put hooks in the charts directly?** One event often has several signals, depending on the client and on which modules
are active. dnd5e also renames hooks, as its `V2` names show. With names in between, such a change is fixed once instead of in every shared chart. The
editor still lets an advanced user define an event from any hook, and that definition travels with the chart.

`becomes` needs care: an update says what changed, but not what was there before. The engine therefore keeps the
last known value of everything that a running machine watches.

### The engine

The engine works as UML prescribes, which settles questions we have so far answered case by case:

- **One event at a time.** Each is processed completely before the next. Events that arrive meanwhile queue up.
- **Inner states first.** A nested activity may handle an event before the turn does.
- **Unknown is an answer.** A guard may be true, false or unknown, as now. Watching keeps every possibility.
  Acting on an unknown guard is not allowed: the machine stops and asks.

| UML 2 | Use in play |
| --- | --- |
| `entry`, `exit` | Apply and remove a condition. Ask for a save |
| `do` | An animation or sound that runs while the state lasts |
| `defer` | A Reaction trigger that arrives during another resolution is kept until that is over |
| Internal transition | Take damage while Concentrating without leaving the state |
| Choice, junction | Hit or miss. Save made or failed |
| Fork, join | One save per target, then continue when all are in |
| History | Return to where a turn was after an interruption |
| Time event | After one minute, or at the end of the target's next turn |
| Change event | When Hit Points become 0 |
| Submachine | Reuse *Concentration* or *Saving throw* in many charts |

The existing `while`, for changes that hold as long as a state does, stays as an extension. Foundry's Active Effects are
exactly that.

### Ways to run

| Mode | Who acts | If play differs from the chart |
| --- | --- | --- |
| **Watch** | dnd5e, or another module | Play is right. The machine moves to the state that fits, and marks the step as unexpected |
| **Correct** | Another module, with the machine changing chosen steps | Play is right, except at the corrected steps |
| **Step** | The machine, one step at a time, when told to | It stops and shows the difference |
| **Run** | The machine, stopping only for people's choices | It stops and asks the GM |

The mode belongs to a run and is fixed when it starts. A run cannot move from *Watch* to *Run* midway, because some of its
results may already have been applied. *Step* and *Run* can be switched at any time: stepping is running with a stop after
each step.

**The GM's choice of automation sets the default.** The aim is that this module eventually does what midi-qol, CAT and Cauldron
of Plentiful Resources (CPR) do now.

| Automation of this kind of activity or roll | Default mode |
| --- | --- |
| Off | *Watch* |
| By another module | *Watch*, or *Correct* where the chart has corrections for it |
| By this module | *Run* |

It is off when the module is installed, so that installing it never changes a game. With it on, a run still falls back:

- to *Step*, where the chart has an *opaque* part or an unknown guard: it runs up to there, and a person does that part
- to *Watch*, where the chart is [suspended](#edd-suspend) or not approved, another module already automates the activity, or no GM is connected

The chart always shows which mode it is in, and why, if that is not the default.

### Correcting another module

In *Correct*, midi-qol or CPR still does the work. The machine follows along, and acts only at steps that somebody changed.
Both modules leave room for that:

| Where | How | What it allows |
| --- | --- | --- |
| midi-qol, before and after each state of its workflow | Hooks that it awaits, also for a single item or activity. They receive the workflow | Hold it. Change its targets or rolls. Add a step. Stop it, at some of them |
| midi-qol, as damage is applied to one target | Its hook `preTargetDamageApplication`, and its function `modifyDamageBy` | Add to or subtract from the damage, with a reason |
| One CPR feature | CPR registers each feature with CAT, by source, identifier and rules. CAT accepts a replacement for one, as a macro in a compendium set up for that | Replace that feature, and leave all others |
| A roll, whoever starts it | dnd5e's own hooks before a roll | Change a bonus, or advantage |

A correction is a refinement like any other: "at *damage applied*, halve it if the target is Raging". It is
stored, shared and approved in the same way.

It is written in the game's terms and never mentions midi-qol, so that it means the same without it. There are two
kinds, and the editor asks which one is meant:

- **A change to the game**, such as homebrew, or a feature that nobody automates. It applies whoever does the work, also when midi-qol
  is absent.
- **A repair** of a fault in another module. It is bound to that module and to the versions that have the fault. Without the module,
  there is nothing to repair, and applying it would introduce a fault instead.

**Finding the fault** comes first, and needs no correction at all:

- The chart shows what the game system leads one to expect, beside what the other module did. The first step where they differ is
  marked, with the values on both sides.
- Each change is shown with its cause as far as that can be known: midi-qol's state, or the CPR feature that acts there. CPR's features
  state at which points they act, so these can be drawn, even though what they do there is code.
- A recorded run can be replayed against the changed chart, to see whether that would have solved it.
- The same record makes a good report for the module's authors. A shortfall fixed there helps everybody, and then the correction can go.

**Corrections age.** They depend on another module's inner workings more than anything else here. Each one therefore notes the version
it was made for. After an update it is marked for checking, and its recorded run is replayed to see whether the fault is still there.

(edd-suspend)=

### Suspending charts

A fault in a chart must never stop play. A GM can therefore switch this module's influence off at any moment, and sort out the problem
after the session:

| What | For whom |
| --- | --- |
| **Pause enforcement**: nothing is refused any more, such as a second Action. Charts still run | Everybody, or chosen users |
| **Suspend a chart**: it no longer acts | Everybody, or chosen users |
| **Suspend all charts** | Everybody, or chosen users |

For example, a player says that an item does not work as expected. The GM right-clicks its chart and chooses *Suspend for this
player*. The item works for that player as if this module were not there, and for everybody else as before. After the
session they correct the chart together, and the GM resumes it.

**A suspended chart still watches.** Its mode becomes *Watch*, marked as suspended. What happens goes on being recorded, and
the runs before it was suspended are kept, with a note of the complaint. That is what is needed to find the fault later.

- **It takes effect at once**, also for a run in progress. The run stops where it is, and anything it holds is released, so that
  midi-qol is not left waiting. The GM sees what was done, and may undo it or finish by hand.
- **The activity goes back to whoever would do it without us**: midi-qol, CPR, or the player with dnd5e's buttons.
- **"For a user"** means what that user does, whichever actor they do it with. A monster's attack on their character is the GM's.
- **It lasts until a GM resumes it**, also after a reload. A list shows all that is suspended, for whom, since when and why, and
  the GM is reminded of it when the world starts.
- **A corrected chart needs approval as usual.** Resuming it can be part of that.
- **The players concerned are told**, so that nobody relies on a chart that is not acting.

The switch must work when the rest does not. It is a world setting that every client checks first, before any of our listeners does
anything, and does not depend on the engine. A chart that fails with an error is suspended by itself for that run, and the GM is
offered to suspend it altogether.

One case needs care: a CPR feature replaced through CAT is replaced for everybody. Suspending it for everybody means turning the
replacement off. For a single user, the replacement checks the switch itself and calls CPR's original. That works, but the
original is only found in CAT's internals (`cat.lib`), not through its API. It belongs behind one adapter, and is worth asking CAT's
author for.

### Interactive charts

- Click a transition that is open to take it. Those that are not open say which guard fails.
- Set a breakpoint on a state or transition. Step, continue or stop.
- Answer choices in the chart: which target, which feature, whether to react.
- Force a guard or a roll's result, for GMs only. The run is marked as altered.
- Undo the last step, or go back to an earlier state, as far as [](#edd-undo) allows.
- **Try it out**: run a chart on made-up events, without touching any document. This should come first, as it needs no
  holding, and gives the editor its preview.
- **Replay**: every run keeps the events it received. Playing them back explains what happened, and doubles as a test.

(edd-undo)=

### Undo

Every step a machine takes says how it is undone, and the chart shows that before the step is taken:

| Undo | For | How |
| --- | --- | --- |
| **Automatic** | Built-in operations, and snippets that use the tools below | Recorded values are put back. What an activity consumed goes back through dnd5e's `refund` |
| **By its author** | Snippets and macros that declare an undo of their own | That undo is run, with what the first run left for it |
| **None** | Everything else | The step is marked, and undoing stops there unless a GM chooses to skip it |

A snippet declares its undo beside it, and gets tools that record what it changes:

```js
const snippets = {
  // Automatic: everything goes through `track`.
  'held.entry': async ({ roles, track }) => {
    await track.update(roles.target, { 'system.attributes.hp.temp': 0 });
    await track.create('ActiveEffect', effectData, { parent: roles.target });
  },
  // By its author: `keep` is saved, and handed to `undo`.
  'door.opened': {
    do: async ({ keep }) => { /* … */ keep.wasLocked = true; },
    undo: async ({ kept }) => { /* … */ },
  },
};
```

`track.update`
: Records the old and new values of what it changes, then changes them.

`track.create`, `track.delete`
: Undone by deleting what was created, or by creating it again with the same ID.

`track.snapshot(document, paths)`
: Records values that something else is about to change, such as another module's function.

An existing macro that a chart calls declares its undo in a flag, chosen in the editor: *automatic*, *none*, or the macro that
undoes it.

What makes it dependable:

- **Last step first.** A run is undone backwards, and the machine returns to the state it was in.
- **Later changes are respected.** If a value is no longer what the step left, somebody changed it since. Numbers such
  as Hit Points are then corrected by the difference. For anything else, the GM is asked.
- **Records are saved with the run**, so that undo still works after a reload. They go when the run does.
- **Undo needs the same rights** as the step, so it runs on the same kind of client. Approval covers the text of both.
- **Undoing is marked as such.** Giving back Hit Points is a change like any other, so the tag on it tells our machines not to
  take it for healing. Other modules may still react to it.
- **Half a step can be undone.** If a snippet fails midway, what it recorded so far is offered for undoing.

Two things stay out of reach. Changes that a macro makes without `track` or a declared undo are not noticed, so the author is
responsible for what is declared. And what players have seen, such as a roll, cannot be unseen: its card is marked as undone, not
deleted.

### Where a run lives

One client must decide, or two could apply the same damage. As now, that is the active GM's.

- The GM's client holds the state of each run and saves it. Every other client has a copy to draw from.
- Rolls and choices are requested from the client of whoever makes them, through Foundry's user queries.
- Refusing must happen at once, in the acting client's hook. It decides on its own copy, and the GM's client has the last word.
- Without a GM connected, machines only watch.
- **A reload must not lose a step.** The run says what was still to be done, so that it can be offered again. For midi-qol this
  depends on the place, see [](#edd-spikes): the last hold before damage is not safe there. The performer therefore holds earlier where
  it can, and otherwise applies the outstanding damage itself, once the GM agrees.

| Run | Saved in |
| --- | --- |
| A turn, and activities in combat | A flag of the combat, as now |
| Something that lasts, such as Hold Person | A flag of its Active Effect, and gone with it |
| Anything else outside combat | A world setting, as players can be on different scenes |

(edd-outside-combat)=

### Outside combat

Charts must run outside combat too: casting a spell, using an item, attacking a door. An activity's own machine does not need a
turn. It has the same steps, holds, corrections and undo everywhere. Only what the turn provides is missing:

| | In combat | Outside combat |
| --- | --- | --- |
| Whether something may be used | The turn's Action, Bonus Action and Reaction | What the GM allows, below |
| Lasting effects | End with turns and rounds | End with world time. Foundry treats passing time as reaching the end of a turn or round there |
| What is shown | The turn, with the activity inside it | The activity alone, beside what the GM allows |

**The GM decides what is allowed**, with one basic choice and exceptions to it:

1. **Nothing**: no attacks or spells.
2. **Switches**: attacks and spells are each turned on or off, at any moment.
3. **A limit**, such as one Action for each actor. Whoever has used it can do no more until the GM resets it.
4. **Exceptions**: certain items are allowed or not, in general or for one actor. Mage Armor may be cast although spells are off.

These are guards of a small machine that stands where the turn otherwise does, so they are drawn, explained and
corrected like any other. In *Watch*, a use that is not allowed is simply not shown. In *Step* and *Run* it is refused before
anything is spent, and the player is told why.

For now this is applied to what is recorded, and the window shows it in words. The machine comes with *Step*.

**When combat starts**, running activities continue where they are recorded, and the turn's budgets begin fresh. **When it ends**,
what lasts of them, such as Concentration, moves to the record outside combat. The rest ends with the combat's own record. An
effect that lasts keeps its machine, which counts in rounds from then on.

## Charts: derived, refined, shared

### Derivation

A default chart comes from three sources:

1. **The document's data**: activities, effects, durations and descriptions, as now.
2. **The catalogue**: dnd5e's steps for each kind of activity, as a template. An attack is always *used*, *rolled*, then
   *damage rolled* and *applied*. A save is *used*, then for each target *asked*, *rolled* and *decided*. This makes a chart match what is announced in play.
3. **Recorded play, as a suggestion only**: if a run shows steps the chart does not have, such as a second save made by
   another activity, the editor offers to add them.

What dnd5e's or another module's code does out of sight stays *opaque*: drawn, but not run. Somebody can replace it with
operations, or with a snippet.

(edd-snippets)=

### Code snippets

Some behavior needs code. In the editor, a transition's effect, a state's `entry`, `do` or `exit`, or a guard can be a
**snippet** of JavaScript. All snippets of a chart are kept in **one script macro**, which receives the name of the one to run:

```js
const snippets = {
  'held.entry': async ({ roles, event, run }) => { /* … */ },
  'save.failed': async ({ roles, event, run }) => { /* … */ },
};
return snippets[scope.snippet](scope);
```

- **The editor writes the macro.** It names it after the chart and keeps the separate snippets in the macro's flags. If somebody
  changed the macro by hand, the editor notices, and shows it without overwriting it.
- **Each snippet is checked for syntax errors by itself** before saving. Otherwise one mistake would stop them all.
- **A snippet may return values**, which later guards can read.
- **A snippet gets our own objects**, such as the roles, the event and the damage, and not midi-qol's workflow. It can ask for that
  workflow, but the chart is then marked as needing midi-qol, and is only watched without it.
- **A chart can also call an existing macro**, for code that several charts share.

One macro per snippet would work as well, but fills the macro list, and needs an approval for each. One per chart is approved
along with its chart.

Two limits follow from how Foundry runs macros:

- Script macros are asynchronous. A guard written as code therefore cannot refuse something inside a hook. It works
  wherever the machine makes the calls itself.
- A macro runs with the rights of the user whose client runs it. That is the acting user's. A snippet that needs a GM's rights
  says so in the chart, and runs on the GM's client only if a GM agreed to that when approving it. It is then invoked there through
  Foundry's user queries. The request names the chart and the snippet and never contains code, and the GM's client checks the approval
  again before running it. Without that agreement the step falls back to a person.

In *Watch*, snippets do not run, and a guard written as code is *unknown*. *Try it out* skips them, and lets the user fill in a result.

### Refinement

A refinement is a list of changes to the derived chart, such as "add this transition" or "replace that guard". When the
item changes, its chart is derived again and the refinement applied on top.

- Every derived element needs a stable ID, made from the IDs of the activity and effect and its place in the template.
- A change whose element is gone is not dropped silently. The editor lists it as no longer fitting.
- **Detach** turns a chart into a complete one that is no longer derived, for homebrew.

### Storage

| For | Stored as |
| --- | --- |
| Item, actor, Active Effect, scene | A flag on that document, so it is copied along with it |
| Region | A Region Behavior type of our own. It appears in the region's own settings and receives region events |
| Shared charts, templates and events | A journal page type of our own, `machine`. It has ownership and folders, and fits in compendiums |
| Snippets | One script macro for each chart that has any |

**Sharing charts with code.** An item does not take its macro along when it is copied, so there are two ways to share:

- An **Adventure** compendium holds items, actors, scenes, journals and macros together. Importing it keeps their IDs, so
  the links between them still work. Importing it again overwrites what was changed since.
- A **module's compendiums** of items and macros, where the chart links to the macro inside the compendium. This suits single
  items that are dragged onto a sheet.

The editor's **Export** gathers a chart, its documents and its macros into an Adventure, and lists links that would be broken.

An item may *link* to a shared chart. It also carries a copy, with the version it came from, so that it still works in a world
without that compendium. When the original is newer, the editor offers the update.

If several charts apply, the most specific wins: activity, item, actor, region, scene, world default, derived. A scene
or region normally *adds* a machine, such as "no Reactions in this fog", instead of replacing another.

(edd-editing)=

### Who may edit

Players cannot edit charts by default, not even those of their own characters. A GM can allow it for chosen players, just as
for seeing a chart: on one document, or on an actor with everything it has. Being allowed to edit includes being allowed to see.

Being allowed to edit is not being allowed to act: what a player changed is only watched until a GM approves it. So a player and GM
can work on a chart together, and the GM has the last word. This belongs in the same place that decides who may see a
chart, so that every view and the editor ask the same question.

### Safety

The editor can refuse, but Foundry lets players change the flags of items they own by other means, such as a macro. If the GM's client ran whatever it found there, any player could act with
the GM's rights. Therefore:

- Operations come from a fixed list, and code runs only as a macro, never from a flag. Foundry's permissions for macros then apply:
  who may write scripts, and which need a GM's approval.
- Foundry's approval is not enough by itself. A trusted player's macro counts as approved, and could then run on the GM's
  client. The same goes for most macros in an Adventure, as the GM who imports it becomes their author. So ours covers the chart *and* the exact text of its macro, and is asked for again when either changes.
- The approval shows every snippet, whose client it runs on, and whether it can be undone.
- A chart may be watched by anyone allowed to see it. To act, a GM must approve it, once for each version.
- Derived charts are the exception, or *Run* could not be a default. They contain only this module's own operations, so
  turning automation on approves them all. A refinement or snippet needs an approval of its own. Until then, the GM chooses
  whether the derived chart runs without it, or the activity is only watched.
- Approvals are kept in a world setting, which players cannot change. A changed or imported chart needs a new one.
- Runs have a limit on steps, so that two charts triggering each other come to a stop.

## The editor

It is the existing display with editing added, not a second drawing program. This is about charts. For vocabulary, formulas and rules, see [](editor.md).

- **Layout stays automatic.** Positions are not stored, so derived and refined charts look alike and refinements stay small.
- **A palette** of states and UML elements. Right-click offers what is valid at that point.
- **A panel** for the selected element: trigger from the catalogue, guard as a form built from what the event
  carries, operations from the list. Nobody has to know a hook's name.
- **Problems** are listed as you work: unreachable states, guards that read what the event does not carry, two
  transitions open at once.
- **Compare** shows the derived chart and the refinement together.
- **Record** shows live events by name beside the chart, to pick a trigger from what just happened.

## Trade-offs

| | Reading cards (now) | Driven by events (proposed) |
| --- | --- | --- |
| Why something happened | Inferred | Known when the machine starts it |
| Holding and stepping | No | Yes, where the machine makes the calls |
| Seen after a reload | Yes, the cards are still there | Yes, from the saved run and the cards |
| Changes in dnd5e | Break the reading of cards | Break catalogue entries, in one place |
| Risk to a game | None, it only looks | Real, once it acts |
| Size | Small | Much larger: engine, performers, editor |

**The main risk** is replacing dnd5e's or midi-qol's flow by degrees and having to keep up with both. *Watch* must therefore
stay complete by itself, and acting is added for one kind of activity at a time.

### Replacing other modules

That *Run* becomes the usual mode raises what it has to do:

- **Match before replacing.** For each kind of roll, a list of what midi-qol does for it, such as reactions, advantage from
  conditions, resistances and ongoing damage. This module offers to take over that kind only when its list is complete.
- **Compare in play first.** While midi-qol automates, our machine watches and works out what it *would* have done. Differences are
  listed. This tests *Run* on real games without any risk, and is the best evidence that it is ready.
- **Undo and holding must be solid**, as a wrong step now changes a game.
- **CPR's content does not come along.** Its macros are written for midi-qol's workflow object. Each feature needs a chart, with
  a snippet where the chart is not enough, and nobody should expect to convert them all.

So the modules will be in use side by side for a long time, and *Correct* makes that a good place to be rather than a stopgap: an
activity moves to *Run* only if that is better than correcting what is there.

(edd-spikes)=

## What to try first

### Tried so far

All of this was tried on a separate server with dnd5e 6.1.2. Where midi-qol took part, it was 14.7.5 with CAT 1.0.1 and CPR 2.2.1, and
rolled and applied everything itself.

**Correcting midi-qol works.** A sword's hit of 14 damage was corrected in different ways:

| Correction | Result |
| --- | --- |
| Replace the damage roll, for this activity only | 3 damage. Without the correction it was 14 again |
| `modifyDamageBy` with -7, as the damage is applied | 7 damage |
| Change only the total, as the damage is applied | Ignored. midi-qol reports the mismatch and goes by its own breakdown |
| Return `false` before the damage roll | No damage. The run ends as *completed*, not as *aborted* |
| Hold before the damage is applied | Held for a minute, then finished normally. A second attack meanwhile ran to its end |

So each change has to be made with the means that midi-qol provides for its step. That is the task of the
[performer for midi-qol](#edd-performers). The chart only says "halve the damage".

**Replacing one CPR feature works**, tried with Ray of Enfeeblement, where the target gains an effect if it saves:

- A macro in a compendium that CAT is told to use replaces the feature, and still does after a reload. Deleting the
  macro brings the original back at once.
- CAT's API replaces it too, but has no call to undo that. The replacement also disappears whenever CAT reads its custom macros
  again. The compendium is therefore the way to use.

**One attack driven with dnd5e alone works**, without midi-qol, for a GM with a player connected:

- Using the activity, rolling to attack, rolling damage and applying it are four separate calls. Nothing happens between them, for as
  long as wanted. The attack's hook already names its card.
- Damage can be halved by the machine as it applies it, or in dnd5e's `preApplyDamage` when somebody else applies it.
- A roll can be held before it is made, both with its dialog and with the dialog skipped.
- A tag on a change reaches the other client. Roll hooks do not, as expected.
- An attack was undone after the target had been healed: from 480 Hit Points, a hit for 10, healing of 5 and undoing the hit gave
  485. The result has to be limited to the maximum by us.

**Correcting a player's attack works**, with midi-qol on the player's client:

| Tried | Result |
| --- | --- |
| Correction of -7, for a player | 7 damage instead of 14. It acts on the player's client only |
| Suspended for that player | 14 for the player, while the GM's own attack was still corrected to 7 |
| Suspended during a hold | The run was released at once and ended without the correction, with 14 |
| A snippet on the GM's client, through a user query | Changed a target that the player may not change. Refused for another snippet, and once the macro's text was changed |
| A replaced CPR feature, suspended for that player | CPR's original ran |

**Reloading during a hold** depends on where the run was held. midi-qol restores a run from its card, and `resume` continues it:

| Held | After reloading and resuming |
| --- | --- |
| Before or just after the damage roll | The run finished normally, with its damage applied. It is rolled again |
| As the last thing before the damage is applied | midi-qol takes the run for completed. **The damage is never applied**, though the card shows it |

Not tried: reactions, several targets, and a run left on hold for longer. midi-qol's `completeActivityUse` stops waiting
for a result after 90 seconds, for whoever called it.

### Still to try

Small experiments, each of which could change the design:

1. **Ask another client for a save**, and get its result back into the run. Also with nobody answering.
2. **Turn midi-qol off** for a single activity, or find that it cannot be done. Only *Run* depends on this.
3. **Hold a roll with midi-qol active**, through the replaced dialog class.
4. **Disable the module** and see what becomes of its journal pages and Region Behaviors.
5. **Share a chart with a snippet** through an Adventure into an empty world, and see which approvals Foundry asks for there.

## Order of work

Each stage is useful by itself, and nothing acts on a game before stage 5.

1. The experiments above.
2. Signals, catalogue and engine, in *Watch*, including midi-qol's states and CPR's features. The present display runs on them,
   in combat and outside it.
3. Finding faults: [expected beside actual](finding-faults.md), *Try it out* and replay.
4. The editor, with refinements, storage and sharing.
5. *Correct*, with approval and suspending. Nothing that acts comes before the switch that stops it. Snippets come with it, as most corrections of CPR need one.
6. *Step* for attacks, then saves and checks, then lasting effects, with automatic and declared undo.
7. *Run*, for one kind of roll at a time, each compared with midi-qol in play before it is offered.
8. *Run* as the usual mode, with charts for the most used features that now need CPR.

Stage 2 also covers the "auto" view, now the choice *Only what is being used*, since the engine knows what is running. What the GM allows
[outside combat](#edd-outside-combat) starts there, deciding what is shown. From stage 6 it also decides what is allowed. Seeing what affects a roll needs
the catalogue's roll events, so it fits after stage 2.

## Decisions

Decided on 2026-12-29:

1. **Named events stand between hooks and charts**, with custom events for advanced users.
2. **The machine makes the calls itself when stepping**, instead of holding dnd5e's own flow.
3. **Only changes to a derived chart are stored**, as refinements, with *Detach* for homebrew.
4. **Players cannot edit charts, unless a GM allows it**, in the same way as a GM allows them to see charts that they otherwise
   could not. See [](#edd-editing).
5. **A snippet runs on the acting user's client**, unless a GM agreed that it runs on theirs. See [](#edd-snippets).
6. **Outside combat, everything is allowed at first**, as without this module.
7. **The present code is replaced from below.** The model, guards, layout and display fit this design and stay. The card readers and
   the recorder go.
