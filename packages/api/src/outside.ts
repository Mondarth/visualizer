/** Whether something is always allowed or never, whatever the rules start from. */
export type Ruling = 'allowed' | 'forbidden';

/** What the rules need to know about a use. */
export interface OutsideTraits {
  /** The type of the item. */
  type: string;
  /** The ID of its category. Left out, if it has none, and so is never forbidden as a whole. */
  category?: string;
  /** Whether it takes one of the budget that the GM can limit. */
  limited?: true;
  /** What the GM decided for this very item. */
  ruling?: Ruling;
  /** How many attacks the actor can make for one of the budget. */
  attacks: number;
}
