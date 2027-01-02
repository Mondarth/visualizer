# Using Mondarth Visualizer

## Requirements

- Foundry VTT version 14 or later.
- The `dnd5e` game system, and the module *Mondarth Visualizer (D&D 5e)*, which describes it to this one.

## Installation

In Foundry's **Add-on Modules** tab choose **Install Module** and paste the manifest URL of each module, this one first:

```
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/visualizer/module.json
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/dnd5e/module.json
```

Then enable **Mondarth Visualizer** and **Mondarth Visualizer (D&D 5e)** in your world under **Manage Modules**. Without the second, there is nothing to show.

## Words used here

The game system
: What Foundry runs for your game, here `dnd5e`, with the game as it is published.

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
  [makes it wait](#long-casting-times).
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

(long-casting-times)=

### Making long casting times wait

A GM can switch on **Make long casting times wait** in Foundry's **Configure Settings**, under Mondarth Visualizer (D&D 5e). It is off at first. In
combat, whatever takes a minute or longer then takes effect, and costs its spell slot, only as its last turn is taken:

- Use the spell as usual, on your own turn. Nothing is spent, and an effect such as *Casting: Identify* shows that you are casting.
- The casting goes on by itself on each of your turns. On the last one the spell is cast, with the slot you chose at the start and the
  targets you have by then.
- A spell that you cast through an item or feature, such as *Faithful Steed*, waits in the same way.
- It fails, and costs nothing, if you use your Action for something else or lose Concentration. To stop, use the
  spell again and choose **Yes**, or delete the effect.
- If the combat ends before that, the spell takes effect at once.

A GM has to be connected as you begin. Outside combat nothing waits.

(hide-chart)=

### Hiding a state diagram

Right-click a part of the turn, such as the Bonus Action or Movement, or the diagram of the Reaction, and choose **Hide this
state diagram**. It moves to **Hidden states** as *Hidden by player*, where **Show** brings it back. Only you stop seeing it. It
stays hidden in later combats, and for every token of the same actor. Action, Bonus Action and Reaction still show at the
top whether they are available.

### Leaving an enemy's reach

The turn shows whether moving away from enemies *provokes Opportunity Attacks*. After Disengage it shows *Disengaged*, for the rest of the turn.
The module takes note of Disengage if somebody uses an activity or item of that name, such as that of Cunning Action, or has the effect *Disengaged*.
dnd5e has no Disengage action that everybody has, so most characters need an item for it, or that effect.

With the [change set](#change-sets) *Disengage ends after the first move away*, it protects only the first move that leaves an enemy's reach:

- Dragging the token once is one move, however many enemies it leaves, and also if it is paused on the way.
- The whole way counts, not only its ends. Teleporting does not, and neither does being moved in somebody else's turn.
- Enemies are tokens of the opposite disposition, friendly and hostile, that are neither hidden nor unable to act. A hidden one is left out as
  its being there would show.
- An enemy reaches as far as the longest-reaching melee weapon that it has equipped, and at least 5 feet.
- Undoing the move gives the protection back.

Nobody is asked whether to make an Opportunity Attack, and walls and whether the enemy can see are not considered.

### Multiattack

A monster's Multiattack opens the Attack action, which stays open until the attacks it allows are made. Once it is
engaged, each kind of attack counts down inside it: *2 left*, *1 left*, *Spent*. Something that takes the place of two attacks counts for two. Where the
monster has a choice, the options are shown until its attacks tell which it took.

What a Multiattack allows is read from its description, which has to be worded as in D&D 2024. The number of attacks is
*not known* if it cannot be read. Multiattack itself need not be used: the attacks show it as well.

To see beforehand what a monster can do with its Multiattack, choose **Show State Diagram** from the menu of the item. This shows the same diagram by
itself, at any time and without a combat: the options there are, how many attacks each allows, and what can take their place. If the description could not
be read, the window says so.

### A combatant that cannot act

The Action, Bonus Action and Reaction show as *Unavailable* while a combatant is Incapacitated, by itself or through another
condition such as Unconscious, while it is dead, and while it is at 0 Hit Points, also if no condition was set for that.
What it already spent still shows as spent. Point at *Unavailable* to see the reason.

Casting a spell with a slot takes an Action, a Bonus Action or a Reaction too, whichever the spell says. So the spell slot is
*Unavailable* not only then, but also once the combatant has no slots left, or has spent everything that the spells it has
prepared can be cast with.

### Why a state is as it is

Point at a coloured state to see what decides how it goes on from there. For the Action, that is how many actions are left
and whether the combatant is incapacitated; for Cleave, the weapons it can be used with. A GM also sees what matters about the
targets, such as their Armor Class. Players do not.

The module only watches. It never prevents anything, so more can be spent than there is: that shows as, for example,
*2 of 1 spent*.

Good to know:

- A GM has to be connected, as the GM's Foundry keeps the record. What happens without one is not recorded.
- It follows D&D 2024. Object interactions are not followed, and neither is how far somebody can still move.
- Without midi-qol, an activity counts as over once its damage is rolled, as dnd5e does not record whether it was applied. A
  save counts as waiting until as many saves as there are targets were rolled from the card.
- What was used in a private roll is not shown, so its diagrams are not either.
- An action used in somebody else's turn counts as a Reaction.
- No other module is needed. Where midi-qol or Cauldron of Automation Tools is active, what they know is used as well.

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

A change set holds changes that belong together: homebrew, or corrections of what this module did not read correctly. A GM can turn sets on and off: open **Configure Settings**, choose Mondarth Visualizer, and then **Choose Change Sets**. Each set says what it
changes. All are off at first. Turning one on or off applies to everybody in the world at once, also to the turn being taken.

The sets that come with the module are all homebrew:

| Set | What it does |
| --- | --- |
| **Two Reactions each round** | Everybody has two Reactions, and regains both at the start of their turn |
| **Healing potions heal the most as an Action** | Whoever takes an Action to drink or give one regains the most that its dice can give. With a Bonus Action, it is rolled as usual |
| **Disengage ends after the first move away** | Disengage protects the first move that leaves an enemy's reach, and ends with it. In the game system it lasts for the rest of the turn |

The **Turns** window names the sets that are on, and has the same button for a GM. In a diagram, pointing at the state of a Reaction says which set its number comes from.

**Turning on the healing potion set does not make a potion ask how to use it.** This module only watches so far, so that question comes from dnd5e or midi-qol.
They ask only if the potion has more than one activity, and a standard potion has one, for a Bonus Action: it is rolled at once. To have the choice,
give the potion a second activity:

1. On the potion, duplicate its activity, and set the activation of the copy to *Action*.
2. Name both for what they take, such as *Drink (Bonus Action)* and *Drink (Action)*.
3. In the copy, replace the dice with the most that they can give, such as 10 for 2d4 + 2. Or leave them, and give the most by hand.

Every potion item needs this. A potion that is set up once can be copied to other characters.

Using the potion then asks which of the two to use. Shift-click skips the question and takes the first, and so do the keys that
midi-qol uses for a normal roll, Advantage and Disadvantage. The turn counts the Action or the Bonus Action by
that choice. The potion's diagram shows both ways as soon as the set is on, also before it has the second activity.

Change sets change what this module shows. They do not change the game system, or what other modules do: midi-qol, for example, may still warn
about a second Reaction.

## The API

The module has no public API yet.
