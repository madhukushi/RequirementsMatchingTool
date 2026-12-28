import type { NeedResult } from './matchRules';
import type { PropertySource } from './properties';
import type { Party } from './types';

/** What the Matches screen and the strip on the forms receive from the main process (docs/05 section 5). */

/** One line of "What they need" (or "What it offers"). The screen supplies the label for each key. */
export interface NeedLine {
  key:
    | 'property'
    | 'budget'
    | 'askingPrice'
    | 'priceRange'
    | 'area'
    | 'builtUp'
    | 'mustHave'
    | 'prefers'
    | 'moveIn';
  value: string;
}

/** One match. For a buyer it is a property from a file. For a seller or builder it is a buyer requirement. */
export interface MatchCard {
  /** The property id, or the buyer requirement id. */
  targetId: string;
  kind: 'property' | 'requirement';
  title: string;
  /** For example "₹1.05 crore, 1,420 sq ft, Velachery". */
  line: string;
  needs: NeedResult[];
  met: number;
  total: number;
  /** Where the property was found. Only for property matches. */
  source?: PropertySource;
  /** The party of the matched requirement. Only for requirement matches. */
  party?: Party;
}

export interface MatchesView {
  requirementId: string;
  party: Party;
  name: string;
  needLines: NeedLine[];
  cards: MatchCard[];
  /** When the rules last ran for this record, as an ISO time. */
  checkedAt: string;
  /** How many properties (or open buyer requirements) were checked. 0 means there is nothing to check against. */
  checked: number;
  /** Matches the person marked as wrong. They are left out of the cards. */
  hidden: number;
}

export interface MatchSummary {
  count: number;
  checked: number;
}
