# Using Mondarth Visualizer

## Requirements

- Foundry VTT version 14 or later.
- A module that describes your game system to this one. There is one for the system `dnd5e` so far, [Mondarth Visualizer (D&D 5e)](https://docs.mondarth.com/visualizer/dnd5e/latest/).

## Installation

In Foundry's **Add-on Modules** tab choose **Install Module** and paste the manifest URL of each module, this one first. For `dnd5e`, these are:

```
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/visualizer/module.json
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/dnd5e/module.json
```

Then enable both in your world under **Manage Modules**. If nothing describes the game system of your world, there is nothing to show, and a GM is told so.

This guide is about what is the same for every game system, with examples from D&D 5e. What is particular to that has [a guide of its own](https://docs.mondarth.com/visualizer/dnd5e/latest/).

## Words used here

The game system
: What Foundry runs for your game, such as `dnd5e`, with the game as it is published.

Chart
: What can happen next, and when: the states that something goes through, and the transitions between them. It is the part that a GM will
  be able to edit.

State diagram
: The picture of a chart on screen, with the current states coloured while it is followed in play.

Rule
: One statement of the form *when … then …*, such as *when the weapon has Nick, then the extra attack of Light costs nothing*.
  Nothing else is called a rule here. In particular, what a published game says as a whole is *the game system*.

Change set
: Changes that belong together, under one name, and that a GM turns on and off as a whole. They can be to charts, rules, formulas and
  vocabulary, so a set need not contain a rule. See [](#change-sets). There are two kinds:

  - **Homebrew**: your table plays differently from the game system. Many call these house rules.
  - **Correction**: this module did not read the game system correctly, and the change puts that right. There are none yet.

Charts, rules, formulas and vocabulary are the four parts that describe a game here: what can happen next, what applies, how much
it is, and what there is. They cannot be edited yet.

## State diagrams

Right-click an item that can be used, such as a spell, weapon or feature, on a character's sheet, and choose **Show State
Diagram**. It is also in the menu in the header of the item's own sheet. The window shows, as UML state diagrams:

- **Source**: what using the item costs, and what it starts.
- **Each target**: attack rolls, saving throws, damage and effects, for each target separately.
- **Effect**: what each effect changes while it lasts, and what ends it.
- **Concentration**, for spells that need it.

Click the name of a diagram to hide or show it. A diagram larger than the window scrolls within its own panel.

Point at a transition, its line or its text, to highlight both, where it is hard to see which belong together. Point at a
state to highlight it with its transitions: those that lead out of it are orange, and those that lead into it blue and
dashed. One that leads back to the same state is orange and dashed.

A state outlined in colour, with an hourglass, waits for a person. If the item has several activities, choose between them
at the top. The diagrams show how the item is set up, and cannot be edited.

The chat card of a used item has **Show State Diagram** in its menu too.

## Following turns

During a combat, open the **Combat Encounters** tab and click the hourglass at the top (**Show Turns**). The window follows
the combat as people play. For each combatant it shows:

- Whether the **Action**, **Bonus Action** and **Reaction** are available or spent. A dashed outline means *maybe spent*: what
  was seen can be explained in more than one way.
- The **attacks left** in an Attack action that has begun, and the **extra attacks** that can be made, or were, such as
  those of Cleave or Polearm Master.
- What was used since the combatant's turn began, what each attack can have been made with, and who a use is waiting for.
- For casting that takes a minute or longer, and other actions like it, which turn of how many it is. It takes the Action of
  every turn, and goes on by itself until the combatant uses its Action for something else or loses Concentration. A
  spell with the Ritual tag that is cast without spending a slot counts as a ritual, which takes 10 minutes longer. dnd5e does
  not wait: it spends the spell slot and applies the effects at the start, unless the GM
  [makes it wait](https://docs.mondarth.com/visualizer/dnd5e/latest/usage/#long-casting-times).
- The state diagrams of the turn and of the Reaction, with the current states coloured.

### What is being used

When a combatant begins to use something, such as an attack with a weapon or a spell, its state diagrams appear inside the
state of the turn in which it is carried out. An attack with a Javelin, for example, appears in *Attack action open*. They
show how far it has got: waiting for the attack roll, then for the damage, and so on. Once it is over they stay for three
seconds, unless you choose another time, while the turn around them already shows its current states.

The diagram keeps the most recent state in view. Options at the top of the window change what is shown,
for you alone:

Scope
: - **Whole chart**: all of each state diagram, with what is being used drawn inside it.
  - **Only current sub-chart**: only the part in which something is being used, such as the Action with the attack in it, and nothing in
    between. Whoever uses something has their turn opened for that time, also if it is somebody else's turn.

Sections
: Which state diagrams are shown, for every combatant: the turn, the Reaction and [lasting effects](#track-activity). What is used outside
  combat belongs to the turn. To leave out a diagram of one combatant only, [hide it](#hide-chart).

Do not scroll automatically
: The diagrams stay where you scrolled them.

Hide inaccessible activities
: On at first. Parts of the turn that a combatant cannot use are left out, such as Cleave for one that has not mastered a
  weapon with it, or the spell slot for one without any. **Hidden states**, below the combatant's Action, Bonus Action and
  Reaction, lists what was left out, and what the combatant would need for it. Switched off, those parts are shown as
  *Unavailable*. Whatever a combatant is seen to use is shown in any case.

Keep finished diagrams for (seconds)
: How long the diagrams of what was used stay once it is over, up to a minute. They go earlier if the turn ends or something
  else is used. At 0 they stay until you dismiss them with the **X** at their top right, or something else is used.

Mark unexpected results
: For GMs only: see [](#unexpected-results).

(track-activity)=

### Lasting effects

**Lasting effects**, below the turns, lists what still lasts of what was used, such as a spell that somebody concentrates on.
Click one to open its diagram. It opens by itself when something happens to it, such as a save to keep Concentration, and closes
again after a while. Casting that takes several turns is listed for as long as it goes on. What has ended is shown for as long, and then leaves the list. Effects are listed only if a GM was connected
when they began.

(unexpected-results)=

### Unexpected results

For a GM, the module compares what becomes of each attack, save, damage roll, effect and Concentration with what the game system leads one to expect. That helps to
find out why midi-qol, or another module that automates play, did something odd.

A state where the two differ gets a red outline and a mark, with a number if more than one result differs. Point at it to see both sides for each
target, such as *expected 14 = 28 fire × ½ · applied 28 · no reason known*. Where nothing differs, pointing at the state shows the same, without a mark.

A mark is a question, not a verdict: a feature that the module does not know of can be the reason. If something is missing to be certain, such as
a condition that only somebody at the table can judge, it says *cannot be told for certain* and marks nothing.

It covers attacks and saves, damage, healing and effects applied from a chat card, and Concentration. Temporary Hit Points are not compared. It does not cover damage that should have been
rolled but was not. An effect that somebody should not have is marked at once. A missing one is marked only if midi-qol is set to apply effects, once it
is done, as otherwise somebody can still apply it.

For Concentration, it checks after damage whether a save was asked for, and against the right DC, whether a failed save or 0 Hit Points ended it,
and whether its effects ended with it. It allows five seconds for what should happen by itself. If Concentration goes on when it should have ended,
that is marked only if midi-qol is set to end it, as with dnd5e alone the player does that.

It compares with the game system, also if change sets are on. If a [change set](#change-sets) with homebrew accounts for the whole difference, it names that set and
marks nothing.

Nothing is corrected, and players do not see any of it.

The marks go together with the diagram. **Differences**, above the turns, lists each one until you dismiss it, or reload the page:

- **Keep** saves it in this browser, with all that the module saw of it. It moves to *Kept*, which holds the latest 50. No other browser has them,
  not even your own on another computer.
- **Copy report** copies it as text for a bug report, with the versions of Foundry, dnd5e, midi-qol, CAT, CPR and DAE. The names of players and
  characters are left out, but the names of what was used and of its effects are not.
- **Export kept** saves all that you kept as a file. That does include the names of characters.

### Outside combat

The window works without a combat too. Open it in the same way, and the diagrams of whatever is used outside combat appear in it,
under the name of whoever used it. Only the latest of each actor is shown. It goes some time after it is over, or when you dismiss
it with the **X**, for you alone. During a combat, whatever is used by those who take no part in it is shown above the turns.

As in combat, players see this only for characters and items that they may observe, or that the GM lets them see. A GM has to be
connected for it to be recorded.

#### What may be used outside combat

Everything is, until a GM decides otherwise at the top of the window:

Everything
: There are no limits.

No attacks or spells
: Everything else is allowed, such as drinking a potion.

As switched for attacks and spells
: Attacks and spells are each switched on or off, at any time.

A number of Actions
: Each character has that many Actions, until the GM resets them, for one character or for all. An Extra Attack belongs to the
  same Action. Bonus Actions and Reactions do not count. Deleting the chat card does not give an Action back.

A GM can make exceptions, which go before that choice and do not count towards a number of Actions. Open the state diagram of
an item, and **Use outside combat** in it. *This item* is about that one item of that actor. *Every item of this kind* is about
all of them, whoever has them: Mage Armor can be allowed for everybody although spells are not. The Turns window
lists the latter, and can remove them.

For now the module prevents nothing. **What is not allowed is not shown**, for anybody. The choice and its exceptions apply to every actor that takes
no part in a started combat, also if a GM uses it. A change applies to what is used from then on.

(hide-chart)=

### Hiding a state diagram

Right-click a part of the turn, such as the Bonus Action or Movement, or the diagram of the Reaction, and choose **Hide this
state diagram**. It moves to **Hidden states** as *Hidden by player*, where **Show** brings it back. Only you stop seeing it. It
stays hidden in later combats, and for every token of the same actor. Action, Bonus Action and Reaction still show at the
top whether they are available.

### Why a state is as it is

Point at a coloured state to see what decides how it goes on from there. For the Action, that is how many actions are left
and whether the combatant is incapacitated; for Cleave, the weapons it can be used with. A GM also sees what matters about the
targets, such as their Armor Class. Players do not.

The module only watches. It never prevents anything, so more can be spent than there is: that shows as, for example,
*2 of 1 spent*.

Good to know:

- A GM has to be connected, as the GM's Foundry keeps the record. What happens without one is not recorded.
- What was used in a private roll is not shown, so its diagrams are not either.

## Who sees what

A GM sees everything. Players see the diagrams and turns only of actors and items that they are an Observer or Owner of, so
in general nothing of their enemies.

A GM can make exceptions: open **Players who can see this** in an item's diagram window, or below a combatant in the turns
window, and tick the players. For an actor that covers its turns and all its items; for an item, that item only. Whoever is
an observer or owner is ticked already, and can only be changed through Foundry's ownership settings. Items in a compendium
go by the ownership of the compendium.

:::{note}
This decides what the module shows. Foundry itself sends actors and chat cards to every player's browser, so it does not
keep them from somebody who goes looking there.
:::

## Settings

The options of the **Turns** window are also in Foundry's **Configure Settings**, under Mondarth Visualizer. Each user has
their own.

(change-sets)=

## Change sets

A change set holds changes that belong together: homebrew, or corrections of what this module did not read correctly. A GM can turn sets on and off in the **Visualizer Editor**: open **Configure Settings**, choose Mondarth Visualizer, and then **Open Editor**. All are off at first. Turning one on or off applies to everybody in the world at once, also to the turn being taken.

Some sets come with the module for your game system: see [those for D&D 5e](https://docs.mondarth.com/visualizer/dnd5e/latest/usage/#change-sets). Others are on pages of the world's journals, such as a copy from a compendium. Each says which it is.

**Play goes by a set as it was when you turned it on.** If its page is changed afterwards, the set says so, and **Apply changes** puts the new version in force. If its page is deleted, the set stays on until you turn it off. A set that comes with a
module always has the version in the module, also after an update.

**In the editor**, the left side lists all sets: your own, then those that come with a module, then the game system itself, which is locked. Choose one to see what is in it. The search finds sets by their name, their description and what they change.

**If two sets change the same thing, the one further up decides.** Your own always decide before those of a module. Within each list, those that are on come first, and can be moved up and down.

The editor can be detached from Foundry's window, for another monitor. Its left side can be made wider or narrower, or folded away with **Change sets**.

The **Turns** window names the sets that are on, and has the same button for a GM. In a diagram, pointing at a state that a set has a part in names the set.

Change sets change what this module shows. They do not change the game system, or what other modules do: midi-qol, for example, may still warn
about a second Reaction.

## For developers

A module can describe another game system, but how it does is going to change, so none should be built yet. See the
[developer guide](https://mondarth.github.io/visualizer/).
