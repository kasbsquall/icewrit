import "@fontsource-variable/commissioner";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";
import type { ReceiptLink } from "../../src/types.ts";
import { CASES, type IncidentCase } from "./cases.ts";
import { checkEntry, type EntryCheck } from "./check.ts";
import { escapeHtml, nodeAmounts, renderGraph, ROLE_WORD } from "./graph.ts";
import { icon, type IconName } from "./icons.ts";
import { assetCode, buildDesk, formatHoldings, formatUnits, shortAddress, toStroops, type Desk, type DeskNode, type NodeRole } from "./model.ts";

const EXPLORER = "https://stellar.expert/explorer/public";
const MUTE_KEY = "icewrit.muted";
const TOAST_MS = 4200;
const SOUND_VOLUME = 0.28;
const ADDRESS_CHUNK = 28;
const HEX_CHUNK = 24;
const NEW_TAB = '<span class="sr-only"> (opens in a new tab)</span>';
const ENCODE_HINT = "Upgrade JSON copied. Next: stellar xdr encode --type ConfigUpgradeSet";

interface State {
  caseIndex: number;
  selected: string;
  isMuted: boolean;
}

const root = document.querySelector<HTMLDivElement>("#app")!;
const toastBox = document.querySelector<HTMLDivElement>("#toast")!;
const announcer = document.querySelector<HTMLParagraphElement>("#announce")!;
const manualCopy = document.querySelector<HTMLDialogElement>("#manual-copy")!;
const desks = new Map<string, Desk>(CASES.map((incident) => [incident.id, buildDesk(incident.proposal)]));
const sounds = { select: new Audio("./sfx/select.ogg"), copy: new Audio("./sfx/copy.ogg") };
const state: State = { caseIndex: 0, selected: CASES[0]!.proposal.freeze[0]!, isMuted: readMuted() };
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

function upgradeJson(incident: IncidentCase): string {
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

function currentCase(): IncidentCase {
  return CASES[state.caseIndex]!;
}

function currentDesk(): Desk {
  return desks.get(currentCase().id)!;
}

function currentCheck(): EntryCheck {
  const { proposal, slp } = currentCase();
  return checkEntry(proposal.freeze, proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, slp.entryBase64);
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

function freezeTable(desk: Desk, check: EntryCheck, incident: IncidentCase): string {
  const rows = desk.nodes
    .filter((node) => node.role === "frozen")
    .map((node) => {
      const isVoted = check.keyMatches.get(node.account.address) === true && check.inPublished.get(node.account.address) === true;
      const vote = isVoted ? `In ${incident.slp.name}` : `Not in ${incident.slp.name}`;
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
  return `<div class="table table--freeze"><div class="table-head"><span>Account</span><span class="cell--num">Held</span><span class="cell--num cell--trace">Trace</span><span>Validator vote</span></div>${rows}</div>`;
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

function commandBar(incident: IncidentCase, check: EntryCheck): string {
  const isMatch = check.matchesStored && check.matchesPublished;
  const slpLink = `<a href="${incident.slp.url}" target="_blank" rel="noreferrer">${incident.slp.name}${icon("arrowSquareOut")}${NEW_TAB}</a>`;
  const verdict = isMatch
    ? `<span class="match-long">Freeze entry rebuilt in this browser: identical, byte for byte, to ${slpLink}, the proposal validators voted on</span><span class="match-short">Identical to ${incident.slp.name}</span>`
    : `<span>${check.matchesStored ? `Freeze entry rebuilt in this browser differs from ${incident.slp.name}` : "Freeze entry rebuilt in this browser differs from the stored proposal"}</span>`;
  return `<button class="primary${isMatch ? "" : " primary--warn"}" data-action="copy">${icon("copy")}${isMatch ? "Copy upgrade JSON" : "Copy anyway (unverified)"}<kbd>C</kbd></button>
    <button class="ghost" data-action="verify">${icon("terminal")}Copy verify command<kbd>V</kbd></button>
    <p class="match ${isMatch ? "match--ok" : "match--warn"}">${icon(isMatch ? "checkCircle" : "warning")}${verdict}</p>
    <p class="keys"><kbd>J</kbd><kbd>K</kbd>next, previous account</p>`;
}

function render(): void {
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
  const traceEnd = `${utcDate(proposal.params.until)}, ${proposal.params.until.slice(11, 16)} UTC`;
  const accountWord = proposal.freeze.length === 1 ? "account" : `${proposal.freeze.length} accounts`;
  const notify = desk.nodes.filter((node) => node.role === "notify");
  const review = desk.nodes.filter((node) => node.role === "review");
  const tabs = CASES.map(
    (item, index) =>
      `<button class="tab"${index === state.caseIndex ? ' aria-current="true"' : ""} data-case="${index}">${escapeHtml(item.name)}<span>${item.date}</span></button>`,
  ).join("");

  root.innerHTML = `
  <header class="topbar">
    <span class="brand">${icon("snowflake")}Icewrit</span><span class="brand-sub">From a theft transaction to a vote-ready freeze list</span>
    <nav class="tabs" aria-label="Incidents">${tabs}</nav>
    <button class="ghost ghost--sound" data-action="mute" aria-pressed="${!state.isMuted}">${icon(state.isMuted ? "speakerSlash" : "speakerHigh")}Sound</button>
  </header>
  <section class="incident" aria-label="Incident summary">
    <h1>${escapeHtml(incident.title)}</h1>
    <dl class="facts">
      <div><dt>Stolen</dt><dd class="mono">${formatHoldings(proposal.stolen).map(escapeHtml).join(", ")}</dd></div>
      ${theft}
      <div><dt>Theft time</dt><dd class="mono">${utcDate(proposal.incidentStart)}, ${utcTime(proposal.incidentStart)}</dd></div>
      <div><dt>Last traced transfer</dt><dd class="mono">${utcDate(desk.lastMovement)}, ${desk.lastMovement.slice(11, 16)} UTC</dd></div>
      <div><dt>Trace reach</dt><dd class="mono">${reach}</dd></div>
    </dl>
  </section>
  <main class="desk">
    <div class="rail">
      <section class="panel hero" aria-label="Share of stolen value the freeze would hold">
        <p class="hero-figure">${desk.frozenPercent.toFixed(1)}<span>%</span></p>
        <p class="hero-label">of the stolen XLM is still in the ${accountWord} to freeze</p>
        <p class="hero-amount mono">${formatUnits(desk.frozenNative)} of ${formatUnits(desk.stolenNative)} XLM at trace end, ${traceEnd}${desk.frozenOther.length > 0 ? `<br>also holds ${desk.frozenOther.map((other) => `${formatUnits(other.amount)} ${other.code}`).join(" and ")}` : ""}</p>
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
  state.selected = CASES[index]!.proposal.freeze[0]!;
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

function step(direction: 1 | -1): void {
  const order = currentDesk().nodes.map((node) => node.account.address);
  const next = order[(order.indexOf(state.selected) + direction + order.length) % order.length]!;
  select(next, document.activeElement);
}

function runAction(action: string): void {
  if (action === "copy") void copyText(upgradeJson(currentCase()), ENCODE_HINT);
  else if (action === "verify") void copyText(currentCase().verifyCommand, "Verify command copied. Run it in the repository; it works offline.");
  else if (action === "mute") toggleMute();
}

function safeRender(): void {
  try {
    render();
  } catch (error) {
    renderFailure(error);
  }
}

root.addEventListener("click", (event) => {
  const target = (event.target as Element).closest<HTMLElement>("[data-select], [data-case], [data-action]");
  if (!target) return;
  if (target.dataset.select) select(target.dataset.select, target);
  else if (target.dataset.case) switchCase(Number(target.dataset.case));
  else if (target.dataset.action) runAction(target.dataset.action);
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
