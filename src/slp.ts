/** Renders a proposal as an SLP draft, following the layout of limits/slp-0006.md and slp-0008.md. */
import { formatWhole, toStroops } from "./amount.ts";
import type { Proposal, ReceiptLink, TracedAccount } from "./types.ts";

const EXPLORER = "https://stellar.expert/explorer/public";
/** Largest receipt links shown per key; the full list stays in the proposal file. */
const LINKS_SHOWN = 3;

function assetLabel(asset: string): string {
  return asset === "native" ? "XLM" : asset.split(":")[0]!;
}

function amounts(record: Record<string, string>): string {
  const parts = Object.entries(record).map(([asset, value]) => `${formatWhole(value)} ${assetLabel(asset)}`);
  return parts.length ? parts.join(", ") : "nothing";
}

function linkLine(link: ReceiptLink): string {
  const traced = `${formatWhole(link.traced)} ${assetLabel(link.asset)}`;
  const origin = link.kind === "seed" ? "taken in the theft" : `traced from \`${link.from.slice(0, 4)}\` (${link.kind.replace("_", " ")})`;
  return `- ${traced} ${origin}, ${link.time} [${link.tx}](${EXPLORER}/tx/${link.tx})`;
}

function largestLinks(account: TracedAccount): ReceiptLink[] {
  return [...account.receipt].sort((a, b) => (toStroops(b.traced) > toStroops(a.traced) ? 1 : toStroops(b.traced) < toStroops(a.traced) ? -1 : 0)).slice(0, LINKS_SHOWN);
}

function keySection(account: TracedAccount): string {
  const more = account.receipt.length - LINKS_SHOWN;
  return [
    `### Freeze ${account.address}`,
    "",
    `Hop ${account.depth} from the theft. Holds ${amounts(account.held)} of traced value at the end of the window (${account.scope.reason}).`,
    "",
    "Transactions:",
    "",
    ...largestLinks(account).map(linkLine),
    ...(more > 0 ? [`- and ${more} more receipt link(s) in the proposal file`] : []),
  ].join("\n");
}

function outOfScopeLine(account: TracedAccount): string {
  const label = account.scope.label ? `${account.scope.label}, ` : "";
  return `- \`${account.address}\` (${label}${account.scope.reason}): ${amounts(account.held)} traced.`;
}

export function renderSlpDraft(proposal: Proposal, title: string): string {
  const byAddress = new Map(proposal.accounts.map((account) => [account.address, account]));
  const pick = (addresses: string[]) => addresses.map((address) => byAddress.get(address)!);
  const labels = [...new Set(proposal.accounts.map((account) => account.scope.label).filter((label): label is string => Boolean(label)))];
  const notify = pick(proposal.notify);
  const review = pick(proposal.review);
  return [
    "## Preamble",
    "",
    "```",
    "SLP: TBD",
    `Title: ${title}`,
    "Authors: TBD",
    "Status: Draft",
    "```",
    "",
    "## Summary",
    "",
    `This proposal freezes ${proposal.freeze.length} account entr${proposal.freeze.length === 1 ? "y" : "ies"} using the frozen ledger key mechanism defined in CAP-0077. Value taken: ${amounts(proposal.stolen)}, starting ${proposal.incidentStart}.`,
    "",
    "## Proposed Settings",
    "",
    "This proposal applies a `CONFIG_SETTING_FROZEN_LEDGER_KEYS_DELTA` configuration upgrade as defined by CAP-0077.",
    "",
    "```",
    ...proposal.freeze.map((address) => `LedgerKey ACCOUNT ${address}`),
    "```",
    "",
    "The full base64 XDR encoded `ConfigSettingEntry` value is listed below.",
    "",
    "```",
    proposal.upgrade.configSettingEntryBase64,
    "```",
    "",
    "The `keysToUnfreeze` value is empty.",
    "",
    "## Settings Change Rationale",
    "",
    ...pick(proposal.freeze).map(keySection).flatMap((section) => [section, ""]),
    "## Out of Scope",
    "",
    "Traced value reached the addresses below. They are not proposed for freezing.",
    "",
    ...(notify.length ? ["Shared infrastructure, notify the operator:", "", ...notify.map(outOfScopeLine), ""] : []),
    ...(review.length ? ["Accounts that predate the theft, for human review:", "", ...review.map(outOfScopeLine), ""] : []),
    "## Reviewer inputs",
    "",
    "The key list follows from these choices. Change any of them and trace again to see what moves:",
    "",
    `- Theft transactions: ${proposal.params.seedTxs.join(", ")}`,
    `- Trace end: ${proposal.params.until}`,
    `- Followed: ${proposal.params.minNative} XLM or more (${proposal.params.minOther} units of another asset), up to ${proposal.params.maxDepth} hops`,
    `- Directory labels relied on (stellar.expert, off chain): ${labels.length ? labels.join(", ") : "none"}`,
    "",
    "## Verification",
    "",
    "Every key above carries a trace receipt. Reviewers can re-derive all of them from public ledger data before voting:",
    "",
    "```",
    "icewrit verify proposal.json --snapshot <dir> --online",
    "```",
    "",
    "## Sign-off",
    "",
    "Icewrit prepares this draft; it does not attribute accounts to a person. Confirmed in scope by: (name and organisation of the reviewer)",
    "",
  ].join("\n");
}
