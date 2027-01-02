# Using Mondarth Visualizer (D&D 5e)

## Requirements

- Foundry VTT version 14 or later, with the game system `dnd5e` version 6 or later.
- The module [Mondarth Visualizer](https://docs.mondarth.com/visualizer/module/latest/), which shows what this one describes.

No other module is needed. Where midi-qol or Cauldron of Automation Tools is active, what they know is used as well.

## Installation

In Foundry's **Add-on Modules** tab choose **Install Module** and paste the manifest URL:

```
https://raw.githubusercontent.com/Mondarth/visualizer/main/packages/dnd5e/module.json
```

Foundry offers to install Mondarth Visualizer too, if you do not have it yet. Then enable both in your world under **Manage Modules**.

How to open the diagrams, follow turns and decide who sees what is in [the guide of Mondarth Visualizer](https://docs.mondarth.com/visualizer/module/latest/usage/). This one is about what is particular to
D&D 5e.

## What is followed

- It follows D&D 2024. Object interactions are not followed, and neither is how far somebody can still move.
- Without midi-qol, an activity counts as over once its damage is rolled, as dnd5e does not record whether it was applied. A
  save counts as waiting until as many saves as there are targets were rolled from the card.
- An action used in somebody else's turn counts as a Reaction.

(long-casting-times)=

## Making long casting times wait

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

## Leaving an enemy's reach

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

## Multiattack

A monster's Multiattack opens the Attack action, which stays open until the attacks it allows are made. Once it is
engaged, each kind of attack counts down inside it: *2 left*, *1 left*, *Spent*. Something that takes the place of two attacks counts for two. Where the
monster has a choice, the options are shown until its attacks tell which it took.

What a Multiattack allows is read from its description, which has to be worded as in D&D 2024. The number of attacks is
*not known* if it cannot be read. Multiattack itself need not be used: the attacks show it as well.

To see beforehand what a monster can do with its Multiattack, choose **Show State Diagram** from the menu of the item. This shows the same diagram by
itself, at any time and without a combat: the options there are, how many attacks each allows, and what can take their place. If the description could not
be read, the window says so.

## A combatant that cannot act

The Action, Bonus Action and Reaction show as *Unavailable* while a combatant is Incapacitated, by itself or through another
condition such as Unconscious, while it is dead, and while it is at 0 Hit Points, also if no condition was set for that.
What it already spent still shows as spent. Point at *Unavailable* to see the reason.

Casting a spell with a slot takes an Action, a Bonus Action or a Reaction too, whichever the spell says. So the spell slot is
*Unavailable* not only then, but also once the combatant has no slots left, or has spent everything that the spells it has
prepared can be cast with.

(change-sets)=

## Change sets

A GM turns [change sets](https://docs.mondarth.com/visualizer/module/latest/usage/#change-sets) on and off for everybody in the world. Those that come with this module are all homebrew:

| Set | What it does |
| --- | --- |
| **Two Reactions each round** | Everybody has two Reactions, and regains both at the start of their turn |
| **Healing potions heal the most as an Action** | Whoever takes an Action to drink or give one regains the most that its dice can give. With a Bonus Action, it is rolled as usual |
| **Disengage ends after the first move away** | Disengage protects the first move that leaves an enemy's reach, and ends with it. In the game system it lasts for the rest of the turn |

You can read them in the sidebar's **Compendium Packs** tab, in the folder *Mondarth Visualizer (D&D 5e)*:

Homebrew Examples
: The sets above, one journal each, with every change that they make. To get a copy, drag one into your world's journals. The copy can be turned on like the others, and it is best to give it a name of its own: open the journal, and click the pencil beside the page. The set is called what its page is called, whatever the name of the journal.

Game System
: What the module describes of D&D 2024 and 2014, such as its rules for attacks. What is changed in the compendium has no effect.

Only GMs and assistant GMs see them. While Mondarth Visualizer is switched off, Foundry says that it cannot read these pages. Nothing is lost: they are back as soon as it is on.

**Turning on the healing potion set does not make a potion ask how to use it.** Visualizer only watches so far, so that question comes from dnd5e or midi-qol.
They ask only if the potion has more than one activity, and a standard potion has one, for a Bonus Action: it is rolled at once. To have the choice,
give the potion a second activity:

1. On the potion, duplicate its activity, and set the activation of the copy to *Action*.
2. Name both for what they take, such as *Drink (Bonus Action)* and *Drink (Action)*.
3. In the copy, replace the dice with the most that they can give, such as 10 for 2d4 + 2. Or leave them, and give the most by hand.

Every potion item needs this. A potion that is set up once can be copied to other characters.

Using the potion then asks which of the two to use. Shift-click skips the question and takes the first, and so do the keys that
midi-qol uses for a normal roll, Advantage and Disadvantage. The turn counts the Action or the Bonus Action by
that choice. The potion's diagram shows both ways as soon as the set is on, also before it has the second activity.
