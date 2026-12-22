/**
 * Blast-radius check: decides whether an address may enter a freeze proposal.
 * Freezing a key that is shared infrastructure would lock other people's money,
 * which is the operational risk SLP-0006 names ("freezing an account entry that is not in scope").
 */
import type { AccountFacts } from "./ledger.ts";
import type { ScopeVerdict } from "./types.ts";

/** An account older than this before the theft is not assumed to belong to the attacker. */
export const PREEXISTING_DAYS = 30;
const DAY_MS = 86_400_000;
const INFRASTRUCTURE_TAGS = ["exchange", "anchor", "custodian", "wallet", "issuer", "dex", "payment-processor"];

export function classify(address: string, facts: AccountFacts, incidentStart: string, isBusy: boolean): ScopeVerdict {
  if (address.startsWith("C")) {
    return { class: "infrastructure", reason: "contract: its balance belongs to many users", label: facts.directory?.name };
  }
  if (facts.directory && facts.directory.tags.some((tag) => INFRASTRUCTURE_TAGS.includes(tag))) {
    return { class: "infrastructure", reason: `listed as ${facts.directory.tags.join(", ")} in the stellar.expert directory`, label: facts.directory.name };
  }
  if (isBusy) {
    return { class: "infrastructure", reason: "over 2,000 payments in the trace window: not one actor's wallet", label: facts.directory?.name };
  }
  if (facts.firstActivity) {
    const ageDays = (Date.parse(incidentStart) - Date.parse(facts.firstActivity)) / DAY_MS;
    if (ageDays > PREEXISTING_DAYS) {
      return { class: "review", reason: `active more than ${PREEXISTING_DAYS} days before the theft`, label: facts.directory?.name };
    }
  }
  if (!facts.creationSeen) {
    // The oldest operation this Horizon still serves is not the account's creation: it is older than that, by an unknown amount.
    return { class: "review", reason: "its creation is outside the history this Horizon serves: age unknown", label: facts.directory?.name };
  }
  return { class: "candidate", reason: "new account funded with traced value", label: facts.directory?.name };
}
