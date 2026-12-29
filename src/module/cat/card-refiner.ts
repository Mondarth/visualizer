import type { CardRefiner } from '@module/dnd5e/card-reading';

/** CAT makes Cleave's extra attack itself, and leaves a mark on the card that says so. Read from its 1.0 source. */
export const catCardRefiner: CardRefiner = {
  id: 'cat',
  refine: (reading, message) => {
    const { midi } = message.system as {
      midi?: { state?: { workflowOptions?: { cat?: { masteryCleave?: boolean } } } };
    };
    if (!reading.attack || midi?.state?.workflowOptions?.cat?.masteryCleave !== true) return reading;
    return { ...reading, attack: { ...reading.attack, recorded: 'cleave' } };
  },
};
