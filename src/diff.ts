/** What changed between two traces of the same incident, for re-running while funds still move. */
import type { Proposal } from "./types.ts";

export interface ProposalDiff {
  /** Keys to freeze that the earlier proposal did not list. */
  added: string[];
  /** Keys the earlier proposal listed and the later one drops (the value moved on). */
  dropped: string[];
  kept: string[];
  notifyAdded: string[];
  reviewAdded: string[];
}

export function diffProposals(earlier: Proposal, later: Proposal): ProposalDiff {
  const newIn = (before: string[], after: string[]) => after.filter((address) => !before.includes(address));
  return {
    added: newIn(earlier.freeze, later.freeze),
    dropped: newIn(later.freeze, earlier.freeze),
    kept: later.freeze.filter((address) => earlier.freeze.includes(address)),
    notifyAdded: newIn(earlier.notify, later.notify),
    reviewAdded: newIn(earlier.review, later.review),
  };
}
