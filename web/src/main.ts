import "@fontsource-variable/commissioner";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";
import type { ReceiptLink } from "../../src/types.ts";
import { CASES, type IncidentCase } from "./cases.ts";
import { checkEntry, type EntryCheck } from "./check.ts";
import { escapeHtml, nodeAmounts, renderGraph, ROLE_WORD } from "./graph.ts";
import { icon, type IconName } from "./icons.ts";
import { Ledger } from "../../src/ledger.ts";
import { DEFAULT_WINDOW_HOURS, MemorySource, parseHashes, proposalFromTrace, resolveUntil, TraceInputError } from "./live.ts";
import { assetCode, buildDesk, formatHoldings, formatUnits, shortAddress, toStroops, type Desk, type DeskNode, type NodeRole } from "./model.ts";

const EXPLORER = "https://stellar.expert/explorer/public";
const TESTNET_EXPLORER = "https://stellar.expert/explorer/testnet";
const MUTE_KEY = "icewrit.muted";
const TOAST_MS = 4200;
const SOUND_VOLUME = 0.28;
const ADDRESS_CHUNK = 28;
const HEX_CHUNK = 20;
const NEW_TAB = '<span class="sr-only"> (opens in a new tab)</span>';
const ENCODE_HINT = "Upgrade JSON copied. Next: stellar xdr encode --type ConfigUpgradeSet";

const LIVE_INDEX = CASES.length;
const LIVE_PARAMS = { minNative: "50000", minOther: "5000", maxDepth: 3 };
const EXAMPLES = CASES.map((incident) => ({ name: incident.name, hashes: incident.proposal.params.seedTxs, until: incident.proposal.params.until }));

/** A packaged incident, or a live trace, which may have no published SLP to compare with. */
type Incident = IncidentCase & { isLive?: boolean };

interface State {
  caseIndex: number;
  selected: string;
  isMuted: boolean;
}

interface LiveState {
  status: "idle" | "running" | "done" | "error";
  hashes: string;
  until: string;
  requests: number;
  seconds: number;
  error: string;
  incident: Incident | null;
  desk: Desk | null;
  runId: number;
}

const root = document.querySelector<HTMLDivElement>("#app")!;
const toastBox = document.querySelector<HTMLDivElement>("#toast")!;
const announcer = document.querySelector<HTMLParagraphElement>("#announce")!;
const manualCopy = document.querySelector<HTMLDialogElement>("#manual-copy")!;
const desks = new Map<string, Desk>(CASES.map((incident) => [incident.id, buildDesk(incident.proposal)]));
const sounds = { select: new Audio("./sfx/select.ogg"), copy: new Audio("./sfx/copy.ogg") };
const state: State = { caseIndex: 0, selected: CASES[0]!.proposal.freeze[0]!, isMuted: readMuted() };
const live: LiveState = { status: "idle", hashes: "", until: "", requests: 0, seconds: 0, error: "", incident: null, desk: null, runId: 0 };
let toastTimer = 0;

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false; // storage can be blocked; sound then starts on
  }
}

function play(name: keyof typeof sounds): void {
  if (state.isMuted) return;
  const sound = sounds[name];
  sound.volume = SOUND_VOLUME;
  sound.currentTime = 0;
  void sound.play().catch(() => undefined); // blocked autoplay is not an error worth surfacing
}

function toast(message: string): void {
  toastBox.textContent = message;
  toastBox.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastBox.classList.remove("is-visible"), TOAST_MS);
}

function utcTime(iso: string): string {
  return `${iso.slice(11, 19)} UTC`;
}

function utcDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Long identifiers break only at fixed points, so no stray two-character line is left over. */
function chunked(text: string, size: number): string {
  return text.match(new RegExp(`.{1,${size}}`, "g"))!.join("<wbr>");
}

function upgradeJson(incident: Incident): string {
  const delta = { keys_to_freeze: incident.proposal.upgrade.keysToFreezeHex, keys_to_unfreeze: [] };
  return JSON.stringify({ updated_entry: [{ frozen_ledger_keys_delta: delta }] }, null, 2);
}

const ROLE_LABEL: Record<NodeRole, string> = { frozen: "To freeze", notify: "Notify operator", review: "Needs review", passed: "Forwarded, holds none" };
const ROLE_GLYPH: Record<NodeRole, IconName> = { frozen: "snowflake", notify: "buildings", review: "hourglass", passed: "path" };
const KIND_PHRASE: Record<ReceiptLink["kind"], string> = {
  seed: "stolen from",
  payment: "payment from",
  create_account: "account created by",
  account_merge: "merged from",
  path_payment: "path payment from",
  contract_transfer: "contract transfer from",
};

function isLiveTab(): boolean {
  return state.caseIndex === LIVE_INDEX;
}

function currentCase(): Incident {
  return isLiveTab() ? live.incident! : CASES[state.caseIndex]!;
}

function currentDesk(): Desk {
  return isLiveTab() ? live.desk! : desks.get(currentCase().id)!;
}

function currentCheck(): EntryCheck {
  const { proposal, slp } = currentCase();
  return checkEntry(proposal.freeze, proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, slp?.entryBase64 ?? null);
}

function firstSelection(desk: Desk): string {
  return desk.proposal.freeze[0] ?? desk.nodes[0]!.account.address;
}

function row(node: DeskNode, cells: string[], label: string): string {
  const isSelected = node.account.address === state.selected;
  return `<button class="row${isSelected ? " is-selected" : ""}" data-select="${node.account.address}"${isSelected ? ' aria-current="true"' : ""} aria-label="${escapeHtml(label)}" style="--i:${Math.min(node.slot, 7)}">${cells.join("")}</button>`;
}

/** One asset per line. */
function heldCell(node: DeskNode): string {
  const [first = "none", ...others] = formatHoldings(node.account.held);
  const rest = others.map((amount) => `<small>${escapeHtml(amount)}</small>`).join("");
  return `<span class="cell cell--num mono">${escapeHtml(first)}${rest}</span>`;
}

function freezeTable(desk: Desk, check: EntryCheck, incident: Incident): string {
  const frozen = desk.nodes.filter((node) => node.role === "frozen");
  if (frozen.length === 0) return `<p class="empty">No account qualifies. Every holder of traced value is shared infrastructure or needs review.</p>`;
  const { slp } = incident;
  const rows = frozen
    .map((node) => {
      const isRebuilt = check.keyMatches.get(node.account.address) === true;
      const isVoted = slp ? isRebuilt && check.inPublished.get(node.account.address) === true : isRebuilt;
      const vote = slp ? (isVoted ? `In ${slp.name}` : `Not in ${slp.name}`) : isRebuilt ? "Traced now" : "Bytes differ";
      const transfers = plural(node.account.receipt.length, "transfer");
      return row(
        node,
        [
          `<span class="cell mono">${escapeHtml(shortAddress(node.account.address))}</span>`,
          heldCell(node),
          `<span class="cell cell--num cell--trace mono">${transfers}</span>`,
          `<span class="cell"><span class="status status--${isVoted ? "ok" : "warn"}"><i class="dot"></i>${vote}</span></span>`,
        ],
        `${shortAddress(node.account.address)}, holds ${formatHoldings(node.account.held).join(", ")}, trace of ${transfers}, validator vote: ${vote}`,
      );
    })
    .join("");
  return `<div class="table table--freeze"><div class="table-head"><span>Account</span><span class="cell--num">Held</span><span class="cell--num cell--trace">Trace</span><span>${slp ? "Validator vote" : "Key"}</span></div>${rows}</div>`;
}

function sideList(nodes: DeskNode[], emptyText: string): string {
  if (nodes.length === 0) return `<p class="empty">${emptyText}</p>`;
  return `<div class="table table--side">${nodes
    .map((node) =>
      row(
        node,
        [
          `<span class="cell"><span${node.account.scope.label ? "" : ' class="mono"'}>${escapeHtml(node.name)}</span><small title="${escapeHtml(node.account.scope.reason)}">${escapeHtml(node.account.scope.reason)}</small></span>`,
          heldCell(node),
        ],
        `${node.name}, ${node.account.scope.reason}, holds ${formatHoldings(node.account.held).join(", ")}`,
      ),
    )
    .join("")}</div>`;
}

function receiptLink(link: ReceiptLink, incidentDay: string): string {
  const traced = `${formatUnits(toStroops(link.traced))} ${assetCode(link.asset)}`;
  const full = link.traced === link.amount ? "" : `<small>of ${formatUnits(toStroops(link.amount))} ${assetCode(link.asset)} sent</small>`;
  const day = link.time.slice(0, 10) === incidentDay ? "" : `<small>${utcDate(link.time)}</small>`;
  return `<li class="link"><span class="link-time mono">${link.time.slice(11, 19)}${day}</span><span class="link-body"><span class="mono">${traced}</span>${full}<small>${KIND_PHRASE[link.kind]} <span class="mono nowrap">${escapeHtml(shortAddress(link.from))}</span></small></span><a class="link-tx mono" href="${EXPLORER}/tx/${link.tx}" target="_blank" rel="noreferrer" aria-label="Transaction ${link.tx.slice(0, 8)} on Stellar Expert (opens in a new tab)">${link.tx.slice(0, 8)}${icon("arrowSquareOut")}</a></li>`;
}

function receiptPanel(desk: Desk, check: EntryCheck, node: DeskNode): string {
  const { account, role } = node;
  const received = formatHoldings(account.received).map(escapeHtml).join("<br>") || "none";
  const held = formatHoldings(account.held).map(escapeHtml).join("<br>") || "none";
  const keyIndex = desk.proposal.freeze.indexOf(account.address);
  const keyBlock =
    keyIndex < 0
      ? ""
      : `<div class="fact"><span class="fact-name">Ledger key to freeze, hex</span><span class="mono id">${chunked(desk.proposal.upgrade.keysToFreezeHex[keyIndex]!, HEX_CHUNK)}</span><small>${check.keyMatches.get(account.address) ? "Rebuilt from the account address in this browser: identical." : "Rebuilt in this browser: bytes differ."}</small></div>`;
  const count = plural(account.receipt.length, "transfer");
  const incidentDay = desk.proposal.incidentStart.slice(0, 10);
  return `<header class="panel-head"><h2>${icon("receipt")}Trace receipt</h2><span class="chip chip--${role}">${icon(ROLE_GLYPH[role])}${ROLE_LABEL[role]}</span></header>
    <div class="fact"><span class="fact-name">${account.scope.label ? escapeHtml(account.scope.label) : "Account"}</span><a class="mono id" href="${EXPLORER}/account/${account.address}" target="_blank" rel="noreferrer">${chunked(account.address, ADDRESS_CHUNK)}${icon("arrowSquareOut")}${NEW_TAB}</a><small>${escapeHtml(account.scope.reason)}</small></div>
    <div class="facts-2"><div class="fact"><span class="fact-name">Traced value received</span><span class="mono">${received}</span></div><div class="fact"><span class="fact-name">Still held at trace end</span><span class="mono">${held}</span></div></div>
    ${keyBlock}
    <h3>${count} linking this account to the theft<small>Times in UTC</small></h3>
    <ol class="links">${account.receipt.map((link) => receiptLink(link, incidentDay)).join("")}</ol>`;
}

function verdictText(incident: Incident, check: EntryCheck, isMatch: boolean): string {
  const { slp } = incident;
  if (!slp && incident.note && isMatch) {
    return `<span class="match-long">${escapeHtml(incident.note)}</span><span class="match-short">No freeze proposed</span>`;
  }
  if (!slp) {
    return isMatch
      ? `<span class="match-long">Traced from Horizon in this browser just now. No SLP is published for these transactions; the copied command repeats the trace with the CLI encoder</span><span class="match-short">Traced live, no SLP to compare</span>`
      : "<span>The freeze entry could not be rebuilt from the traced accounts</span>";
  }
  if (!isMatch) {
    return `<span>${check.matchesStored ? `Freeze entry rebuilt in this browser differs from ${slp.name}` : "Freeze entry rebuilt in this browser differs from the stored proposal"}</span>`;
  }
  const slpLink = `<a href="${slp.url}" target="_blank" rel="noreferrer">${slp.name}${icon("arrowSquareOut")}${NEW_TAB}</a>`;
  const how = incident.isLive ? "Traced from Horizon in this browser just now" : "Freeze entry rebuilt in this browser";
  return `<span class="match-long">${how}: identical, byte for byte, to ${slpLink}, the proposal validators voted on</span><span class="match-short">Identical to ${slp.name}</span>`;
}

function commandBar(incident: Incident, check: EntryCheck): string {
  const isMatch = check.matchesStored && (incident.slp ? check.matchesPublished : true);
  const canCopy = incident.proposal.freeze.length > 0;
  const verdict = verdictText(incident, check, isMatch);
  return `<button class="primary${isMatch ? "" : " primary--warn"}" data-action="copy"${canCopy ? "" : " disabled"}>${icon("copy")}${isMatch ? "Copy upgrade JSON" : "Copy anyway (unverified)"}<kbd>C</kbd></button>
    <button class="ghost" data-action="verify">${icon("terminal")}Copy ${incident.isLive ? "trace" : "verify"} command<kbd>V</kbd></button>
    <p class="match ${isMatch ? "match--ok" : "match--warn"}">${icon(isMatch ? "checkCircle" : "warning")}${verdict}</p>
    <p class="keys"><kbd>J</kbd><kbd>K</kbd>next, previous account</p>`;
}

function topbar(): string {
  const tabs = CASES.map(
    (item, index) =>
      `<button class="tab"${index === state.caseIndex ? ' aria-current="true"' : ""} data-case="${index}">${escapeHtml(item.name)}<span>${item.date}</span></button>`,
  ).join("");
  const liveTab = `<button class="tab tab--live"${isLiveTab() ? ' aria-current="true"' : ""} data-case="${LIVE_INDEX}">${icon("crosshair")}Trace a transaction<span>live, mainnet</span></button>`;
  return `<header class="topbar">
    <span class="brand">${icon("snowflake")}Icewrit</span><span class="brand-sub">From a theft transaction to a vote-ready freeze list</span>
    <nav class="tabs" aria-label="Incidents">${tabs}${liveTab}</nav>
    <span class="top-actions">
      <a class="ghost" href="https://github.com/kasbsquall/icewrit" target="_blank" rel="noopener">Source<span class="sr-only"> (opens in a new tab)</span></a>
      <a class="ghost" href="https://youtu.be/xVL1k6_G7Ag" target="_blank" rel="noopener">Video<span class="sr-only"> (opens in a new tab)</span></a>
      <button class="ghost ghost--sound" data-action="mute" aria-pressed="${!state.isMuted}">${icon(state.isMuted ? "speakerSlash" : "speakerHigh")}Sound</button>
    </span>
  </header>`;
}

function liveStatus(): string {
  if (live.status === "running") {
    return `<p class="trace-status" role="status"><i class="pulse"></i><span id="live-progress">${live.requests === 0 ? "Reading the theft transactions from Horizon" : `${plural(live.requests, "ledger request")} so far`}</span></p>`;
  }
  if (live.status === "error") return `<p class="trace-status trace-status--error" role="alert">${icon("warning")}${escapeHtml(live.error)}</p>`;
  return "";
}

function renderTraceForm(): void {
  const isRunning = live.status === "running";
  const examples = EXAMPLES.map(
    (example, index) => `<button type="button" class="ghost" data-example="${index}"${isRunning ? " disabled" : ""}>${escapeHtml(example.name)}, ${example.hashes.length} ${example.hashes.length === 1 ? "hash" : "hashes"}</button>`,
  ).join("");
  const steps: Array<[IconName, string, string]> = [
    ["path", "Follow", `Every transfer out of the theft is replayed in ledger order, up to ${LIVE_PARAMS.maxDepth} hops, with the stolen value leaving first.`],
    ["buildings", "Set aside", "Exchanges, contracts and busy addresses go to the operator. Accounts older than 30 days go to a person."],
    ["snowflake", "Propose", "The accounts that remain become ledger keys in a CAP-77 freeze entry, each with the transfers that link it to the theft."],
  ];
  root.innerHTML = `${topbar()}
  <section class="incident" aria-label="Live trace">
    <h1>Trace a transaction</h1>
    <dl class="facts"><div><dt>Network</dt><dd class="mono">Stellar mainnet</dd></div><div><dt>Data</dt><dd class="mono">horizon.stellar.org, read from this browser</dd></div><div><dt>Follows</dt><dd class="mono">${Number(LIVE_PARAMS.minNative).toLocaleString("en-US")} XLM or more, ${LIVE_PARAMS.maxDepth} hops</dd></div></dl>
  </section>
  <main class="desk desk--form">
    <form class="panel trace-form" id="trace-form" novalidate>
      <header class="panel-head"><h2>${icon("crosshair")}Theft transactions</h2><span class="count">1 to 10 hashes</span></header>
      <label class="field"><span class="fact-name">Transaction hashes, one per line</span>
        <textarea name="hashes" class="mono" rows="5" spellcheck="false" autocomplete="off" placeholder="3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657"${isRunning ? " disabled" : ""}>${escapeHtml(live.hashes)}</textarea></label>
      <label class="field"><span class="fact-name">Trace end, UTC (optional)</span>
        <input name="until" class="mono" type="text" spellcheck="false" autocomplete="off" placeholder="2026-02-23T00:00:00Z" value="${escapeHtml(live.until)}"${isRunning ? " disabled" : ""}>
        <small>Left empty, the trace covers the ${DEFAULT_WINDOW_HOURS} hours after the first theft transaction.</small></label>
      <div class="trace-actions"><button class="primary" type="submit"${isRunning ? " disabled" : ""}>${icon("crosshair")}${isRunning ? "Tracing" : "Trace"}</button>${liveStatus()}</div>
      <div class="examples"><span class="fact-name">Or load a real incident</span><div>${examples}</div></div>
    </form>
    <section class="panel trace-steps" aria-label="What the trace does">
      <header class="panel-head"><h2>${icon("receipt")}What you get</h2></header>
      <ol>${steps.map(([glyph, name, text]) => `<li>${icon(glyph)}<div><strong>${name}</strong><p>${text}</p></div></li>`).join("")}</ol>
      <p class="rules">Nothing is signed or submitted, and no wallet is involved. The trace only reads public ledger data, and the result is the same artefact the command line writes.</p>
    </section>
  </main>
  <footer class="command"><p class="match">${icon("checkCircle")}<span>Runs in this browser against public mainnet data</span></p><p class="tagline">No key without a trace.</p></footer>`;
}

function render(): void {
  if (isLiveTab() && live.status !== "done") {
    renderTraceForm();
    return;
  }
  const incident = currentCase();
  const desk = currentDesk();
  const { proposal } = incident;
  const check = currentCheck();
  const selectedNode = desk.nodes.find((node) => node.account.address === state.selected) ?? desk.nodes[0]!;
  const seeds = proposal.params.seedTxs;
  const theft =
    seeds.length === 1
      ? `<div><dt>Theft transaction</dt><dd><a class="mono" href="${EXPLORER}/tx/${seeds[0]}" target="_blank" rel="noreferrer">${seeds[0]!.slice(0, 8)}…${seeds[0]!.slice(-4)}${icon("arrowSquareOut")}${NEW_TAB}</a></dd></div>`
      : `<div><dt>Theft transactions</dt><dd class="mono">${seeds.length}</dd></div>`;
  const reach = desk.nodes.length === 1 ? "1 account, funds never moved on" : `${plural(desk.nodes.length, "account")}, ${plural(desk.laneCount - 1, "hop")}`;
  const traceEnd = `${utcDate(proposal.params.until)}, <span class="nowrap">${proposal.params.until.slice(11, 16)} UTC</span>`;
  const accountWord = proposal.freeze.length === 1 ? "account" : `${proposal.freeze.length} accounts`;
  const heldOther = desk.frozenOther.map((other) => `${formatUnits(other.amount)} ${other.code}`).join(" and ");
  const hero =
    desk.stolenNative > 0n
      ? `<p class="hero-figure">${desk.frozenPercent.toFixed(1)}<span>%</span></p>
        <p class="hero-label">of the stolen XLM is still in the ${accountWord} to freeze</p>
        <p class="hero-amount mono">${formatUnits(desk.frozenNative)} of ${formatUnits(desk.stolenNative)} XLM at trace end, ${traceEnd}${heldOther ? `<br>also holds ${heldOther}` : ""}</p>`
      : `<p class="hero-figure">${proposal.freeze.length}</p>
        <p class="hero-label">${proposal.freeze.length === 1 ? "account" : "accounts"} to freeze</p>
        <p class="hero-amount mono">${heldOther ? `holding ${heldOther} at trace end, ${traceEnd}` : proposal.freeze.length === 0 ? `the traced value sits with operators or awaits review at trace end, ${traceEnd}` : `no traced value held at trace end, ${traceEnd}`}</p>`;
  const again = incident.isLive ? `<button class="ghost" data-action="new-trace">${icon("crosshair")}New trace</button>` : "";
  const notify = desk.nodes.filter((node) => node.role === "notify");
  const review = desk.nodes.filter((node) => node.role === "review");
  root.innerHTML = `${topbar()}
  <section class="incident" aria-label="Incident summary">
    <h1>${escapeHtml(incident.title)}</h1>${again}
    <dl class="facts">
      <div><dt>Stolen</dt><dd class="mono">${formatHoldings(proposal.stolen).map(escapeHtml).join(", ")}</dd></div>
      ${theft}
      <div><dt>Theft time</dt><dd class="mono">${utcDate(proposal.incidentStart)}, ${utcTime(proposal.incidentStart)}</dd></div>
      <div><dt>Last traced transfer</dt><dd class="mono">${utcDate(desk.lastMovement)}, ${desk.lastMovement.slice(11, 16)} UTC</dd></div>
      <div><dt>Trace reach</dt><dd class="mono">${reach}</dd></div>
      ${incident.anchorTx ? `<div><dt>Anchored on testnet</dt><dd><a class="mono" href="${TESTNET_EXPLORER}/tx/${incident.anchorTx}" target="_blank" rel="noreferrer">${incident.anchorTx.slice(0, 8)}…${incident.anchorTx.slice(-4)}${icon("arrowSquareOut")}${NEW_TAB}</a></dd></div>` : ""}
    </dl>
  </section>
  <main class="desk">
    <div class="rail">
      <section class="panel hero" aria-label="Share of stolen value the freeze would hold">
        ${hero}
      </section>
      <section class="panel panel--freeze"><header class="panel-head"><h2>${icon("snowflake")}To freeze</h2><span class="count">${plural(proposal.freeze.length, "account")}, one ledger key each</span></header>${freezeTable(desk, check, incident)}</section>
      <section class="panel panel--review"><header class="panel-head"><h2>${icon("hourglass")}Needs review</h2><span class="count">${review.length > 0 ? `${plural(review.length, "account")}, ` : ""}a person decides</span></header>${sideList(review, "No account older than 30 days holds traced value in this incident.")}</section>
      <section class="panel"><header class="panel-head"><h2>${icon("buildings")}Notify operator</h2><span class="count">${notify.length > 0 ? `${plural(notify.length, "account")}, ` : ""}never frozen</span></header>${sideList(notify, "No exchange or contract received traced value in this incident.")}</section>
    </div>
    <section class="panel flow" aria-label="Money flow">
      <header class="panel-head"><h2>${icon("path")}Money flow</h2>
        <ul class="legend"><li class="legend--frozen">${icon("snowflake")}${ROLE_WORD.frozen}</li><li class="legend--review">${icon("hourglass")}${ROLE_WORD.review}</li><li class="legend--notify">${icon("buildings")}${ROLE_WORD.notify}</li><li class="legend--passed"><i class="dot"></i>${ROLE_WORD.passed}</li></ul>
      </header>
      <div class="graph-scroll">${renderGraph(desk, selectedNode.account.address)}</div>
      <p class="rules">Followed: transfers of ${Number(proposal.params.minNative).toLocaleString("en-US")} XLM or more (${Number(proposal.params.minOther).toLocaleString("en-US")} units of any other asset), up to ${proposal.params.maxDepth} hops. Trace ends ${traceEnd}. Line width shows traced value. An account first active more than 30 days before the theft needs review. Exchanges, contracts and accounts with over 2,000 payments in the trace window are notified and never frozen.</p>
    </section>
    <aside class="panel receipt" aria-label="Trace receipt">${receiptPanel(desk, check, selectedNode)}</aside>
  </main>
  <footer class="command">${commandBar(incident, check)}<p class="tagline">No key without a trace.</p></footer>`;
}

function renderFailure(error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  root.innerHTML = `<main class="failure"><h1>This proposal could not be read</h1><p>${escapeHtml(detail)}</p><p>Check the file with the verify command in the README.</p></main>`;
}

/** Swaps the selection in place: scroll position, running animations and the toast survive. */
function select(address: string, origin: Element | null): void {
  if (address === state.selected) return;
  const desk = currentDesk();
  const node = desk.nodes.find((candidate) => candidate.account.address === address);
  if (!node) return;
  state.selected = address;
  root.querySelectorAll<HTMLElement | SVGElement>("[data-select]").forEach((element) => {
    const isOn = element.dataset.select === address;
    element.classList.toggle("is-selected", isOn);
    if (isOn) element.setAttribute("aria-current", "true");
    else element.removeAttribute("aria-current");
  });
  const receipt = root.querySelector<HTMLElement>(".receipt")!;
  receipt.innerHTML = receiptPanel(desk, currentCheck(), node);
  receipt.scrollTop = 0;
  play("select");
  announcer.textContent = `${node.name}, ${ROLE_WORD[node.role]}, ${nodeAmounts(node).join(", ")}, ${plural(node.account.receipt.length, "transfer")}`;

  const zone = origin?.closest(".graph") ? ".graph" : ".rail";
  const target =
    root.querySelector<HTMLElement>(`${zone} [data-select="${address}"]`) ?? root.querySelector<HTMLElement>(`[data-select="${address}"]`);
  target?.focus({ preventScroll: true });
  // On stacked layouts the receipt sits below the fold: bring the result of the click into view.
  if (receipt.getBoundingClientRect().top > window.innerHeight - 160) {
    const isReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    receipt.scrollIntoView({ block: "start", behavior: isReduced ? "auto" : "smooth" });
  } else {
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function switchCase(index: number): void {
  if (index === state.caseIndex) return;
  state.caseIndex = index;
  state.selected = index === LIVE_INDEX ? (live.desk ? firstSelection(live.desk) : "") : firstSelection(desks.get(CASES[index]!.id)!);
  safeRender();
  play("select");
  root.querySelector<HTMLElement>(`[data-case="${index}"]`)?.focus();
}

function toggleMute(): void {
  state.isMuted = !state.isMuted;
  try {
    localStorage.setItem(MUTE_KEY, state.isMuted ? "1" : "0");
  } catch {
    // the preference simply does not persist
  }
  const button = root.querySelector<HTMLElement>('[data-action="mute"]')!;
  button.setAttribute("aria-pressed", String(!state.isMuted));
  button.innerHTML = `${icon(state.isMuted ? "speakerSlash" : "speakerHigh")}Sound`;
  toast(state.isMuted ? "Sound off" : "Sound on");
}

async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    play("copy");
    toast(done);
  } catch {
    const field = manualCopy.querySelector("textarea")!;
    field.value = text;
    manualCopy.showModal();
    field.select();
  }
}

function traceCommand(incident: Incident): string {
  const { params } = incident.proposal;
  const seeds = params.seedTxs.map((hash) => `--tx ${hash}`).join(" ");
  return `npm run icewrit -- trace ${seeds} --until ${params.until} --snapshot live-snapshot --out live-proposal.json`;
}

function liveFailure(error: unknown): string {
  if (error instanceof TraceInputError) return error.message;
  const detail = error instanceof Error ? error.message : String(error);
  if (detail.startsWith("Transaction not found")) return `${detail.slice(0, 60)}… Check that the hash is from mainnet.`;
  if (detail.startsWith("Could not fetch")) return "Horizon did not answer. Check the connection and trace again.";
  return detail;
}

async function runTrace(): Promise<void> {
  const runId = (live.runId += 1);
  const started = Date.now();
  live.status = "running";
  live.requests = 0;
  safeRender();
  try {
    const hashes = parseHashes(live.hashes);
    const ledger = new Ledger(
      new MemorySource((count) => {
        if (runId !== live.runId) return;
        live.requests = count;
        const progress = document.querySelector("#live-progress");
        if (progress) progress.textContent = `${plural(count, "ledger request")} so far`;
      }),
    );
    const until = await resolveUntil(ledger, hashes, live.until);
    const proposal = await proposalFromTrace(ledger, { seedTxs: hashes, until, ...LIVE_PARAMS });
    if (runId !== live.runId) return;
    const known = CASES.find((incident) => incident.slp?.entryBase64 === proposal.upgrade.configSettingEntryBase64);
    live.seconds = (Date.now() - started) / 1000;
    live.incident = {
      id: "live",
      name: "Live trace",
      title: known ? `${known.title}, traced live` : "Live trace",
      date: utcDate(proposal.incidentStart),
      proposal,
      slp: known?.slp ?? null,
      verifyCommand: "",
      isLive: true,
    };
    live.incident.verifyCommand = traceCommand(live.incident);
    live.desk = buildDesk(proposal);
    live.status = "done";
    if (isLiveTab()) {
      state.selected = firstSelection(live.desk);
      safeRender();
      play("copy");
      const outcome = `Trace finished in ${live.seconds.toFixed(1)} s with ${plural(live.requests, "ledger request")}: ${plural(proposal.freeze.length, "account")} to freeze`;
      toast(outcome);
      announcer.textContent = outcome;
    }
  } catch (error) {
    if (runId !== live.runId) return;
    live.status = "error";
    live.error = liveFailure(error);
    if (isLiveTab()) safeRender();
  }
}

function resetLive(): void {
  live.runId += 1;
  live.status = "idle";
  live.incident = null;
  live.desk = null;
  state.selected = "";
  safeRender();
  root.querySelector<HTMLTextAreaElement>('textarea[name="hashes"]')?.focus();
}

function loadExample(index: number): void {
  const example = EXAMPLES[index]!;
  live.hashes = example.hashes.join("\n");
  live.until = example.until;
  live.status = "idle";
  safeRender();
  root.querySelector<HTMLButtonElement>('#trace-form button[type="submit"]')?.focus();
}

function hasDesk(): boolean {
  return !isLiveTab() || live.status === "done";
}

function step(direction: 1 | -1): void {
  if (!hasDesk()) return;
  const order = currentDesk().nodes.map((node) => node.account.address);
  const next = order[(order.indexOf(state.selected) + direction + order.length) % order.length]!;
  select(next, document.activeElement);
}

function runAction(action: string): void {
  if (action === "mute") toggleMute();
  else if (action === "new-trace") resetLive();
  else if (!hasDesk()) return;
  else if (action === "copy") {
    if (currentCase().proposal.freeze.length > 0) void copyText(upgradeJson(currentCase()), ENCODE_HINT);
  } else if (action === "verify") {
    const done = currentCase().isLive ? "Trace command copied. Run it in the repository to repeat this trace with the CLI." : "Verify command copied. Run it in the repository; it works offline.";
    void copyText(currentCase().verifyCommand, done);
  }
}

function safeRender(): void {
  try {
    render();
  } catch (error) {
    renderFailure(error);
  }
}

root.addEventListener("click", (event) => {
  const target = (event.target as Element).closest<HTMLElement>("[data-select], [data-case], [data-action], [data-example]");
  if (!target) return;
  if (target.dataset.example) {
    loadExample(Number(target.dataset.example));
    return;
  }
  if (target.dataset.select) select(target.dataset.select, target);
  else if (target.dataset.case) switchCase(Number(target.dataset.case));
  else if (target.dataset.action) runAction(target.dataset.action);
});

root.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  live.hashes = (form.elements.namedItem("hashes") as HTMLTextAreaElement).value;
  live.until = (form.elements.namedItem("until") as HTMLInputElement).value;
  void runTrace();
});

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat || manualCopy.open) return;
  const origin = event.target instanceof Element ? event.target : null;
  const node = origin?.closest<HTMLElement>(".graph [data-select]");
  if (node && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    select(node.dataset.select!, node);
    return;
  }
  if (origin?.closest("a, input, textarea, select, [contenteditable]")) return;
  const key = event.key.toLowerCase();
  if (key === "c") runAction("copy");
  else if (key === "v") runAction("verify");
  else if (key === "j") step(1);
  else if (key === "k") step(-1);
});

safeRender();
