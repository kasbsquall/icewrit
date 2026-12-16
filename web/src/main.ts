import "@fontsource-variable/commissioner";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles.css";
import type { ReceiptLink, TracedAccount } from "../../src/types.ts";
import { CASES, type IncidentCase } from "./cases.ts";
import { checkEntry, type EntryCheck } from "./check.ts";
import { escapeHtml, renderGraph } from "./graph.ts";
import { icon, type IconName } from "./icons.ts";
import { assetCode, buildDesk, formatHoldings, formatUnits, shortAddress, toStroops, type Desk, type DeskNode, type NodeRole } from "./model.ts";

const EXPLORER = "https://stellar.expert/explorer/public";
const MUTE_KEY = "icewrit.muted";
const TOAST_MS = 2600;
const SOUND_VOLUME = 0.28;

interface State {
  caseIndex: number;
  selected: string;
  isMuted: boolean;
}

const root = document.querySelector<HTMLDivElement>("#app")!;
const desks = new Map<string, Desk>(CASES.map((incident) => [incident.id, buildDesk(incident.proposal)]));
const sounds = { select: new Audio("./sfx/select.ogg"), copy: new Audio("./sfx/copy.ogg") };
const state: State = { caseIndex: 0, selected: CASES[0]!.proposal.freeze[0]!, isMuted: localStorage.getItem(MUTE_KEY) === "1" };
let toastTimer = 0;

function play(name: keyof typeof sounds): void {
  if (state.isMuted) return;
  const sound = sounds[name];
  sound.volume = SOUND_VOLUME;
  sound.currentTime = 0;
  void sound.play().catch(() => undefined); // blocked autoplay is not an error worth surfacing
}

function toast(message: string): void {
  const box = document.querySelector<HTMLDivElement>("#toast")!;
  box.textContent = message;
  box.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box.classList.remove("is-visible"), TOAST_MS);
}

function utcTime(iso: string): string {
  return `${iso.slice(11, 19)} UTC`;
}

function utcDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function upgradeJson(incident: IncidentCase): string {
  const delta = { keys_to_freeze: incident.proposal.upgrade.keysToFreezeHex, keys_to_unfreeze: [] };
  return JSON.stringify({ updated_entry: [{ frozen_ledger_keys_delta: delta }] }, null, 2);
}

const ROLE_LABEL: Record<NodeRole, string> = { frozen: "Freeze", notify: "Notify operator", review: "Needs review", passed: "Passed value on" };
const ROLE_GLYPH: Record<NodeRole, IconName> = { frozen: "snowflake", notify: "buildings", review: "hourglass", passed: "path" };

function row(node: DeskNode, cells: string[], selected: string): string {
  const isSelected = node.account.address === selected;
  return `<button class="row${isSelected ? " is-selected" : ""}" data-select="${node.account.address}" aria-pressed="${isSelected}" style="--i:${Math.min(node.slot, 7)}">${cells.join("")}</button>`;
}

/** First asset on the main line, any others underneath. */
function heldCell(node: DeskNode): string {
  const [first = "none", ...others] = formatHoldings(node.account.held);
  const rest = others.length > 0 ? `<small>${escapeHtml(others.join(" · "))}</small>` : "";
  return `<span class="cell cell--num mono">${escapeHtml(first)}${rest}</span>`;
}

function freezeTable(desk: Desk, check: EntryCheck, incident: IncidentCase): string {
  const rows = desk.nodes
    .filter((node) => node.role === "frozen")
    .map((node) => {
      const matches = check.keyMatches.get(node.account.address) === true && check.matchesPublished;
      const status = matches
        ? `<span class="status status--ok"><i class="dot"></i>${incident.slp.name}</span>`
        : `<span class="status status--warn"><i class="dot"></i>Not in ${incident.slp.name}</span>`;
      return row(
        node,
        [
          `<span class="cell mono">${escapeHtml(shortAddress(node.account.address))}</span>`,
          heldCell(node),
          `<span class="cell cell--num mono">${node.account.receipt.length} ${node.account.receipt.length === 1 ? "link" : "links"}</span>`,
          `<span class="cell">${status}</span>`,
        ],
        state.selected,
      );
    })
    .join("");
  return `<div class="table table--freeze"><div class="table-head"><span>Key</span><span class="cell--num">Held</span><span class="cell--num">Receipt</span><span>Voted in</span></div>${rows}</div>`;
}

function sideList(desk: Desk, role: NodeRole, emptyText: string): string {
  const nodes = desk.nodes.filter((node) => node.role === role && formatHoldings(node.account.held).length > 0);
  if (nodes.length === 0) return `<p class="empty">${emptyText}</p>`;
  return `<div class="table table--side">${nodes
    .map((node) =>
      row(
        node,
        [
          `<span class="cell"><span${node.account.scope.label ? "" : ' class="mono"'}>${escapeHtml(node.name)}</span><small>${escapeHtml(node.account.scope.reason)}</small></span>`,
          `<span class="cell cell--num mono">${escapeHtml(formatHoldings(node.account.held).join(" · "))}</span>`,
        ],
        state.selected,
      ),
    )
    .join("")}</div>`;
}

function receiptLink(link: ReceiptLink): string {
  const traced = `${formatUnits(toStroops(link.traced))} ${assetCode(link.asset)}`;
  const full = link.traced === link.amount ? "" : `<small>of ${formatUnits(toStroops(link.amount))} sent</small>`;
  return `<li class="link"><span class="link-time mono">${utcTime(link.time)}</span><span class="link-body"><span class="mono">${traced}</span>${full}<small>${link.kind.replace("_", " ")} from <span class="mono">${escapeHtml(shortAddress(link.from))}</span></small></span><a class="link-tx mono" href="${EXPLORER}/tx/${link.tx}" target="_blank" rel="noreferrer" aria-label="Open transaction ${link.tx.slice(0, 8)} on Stellar Expert">${link.tx.slice(0, 8)}${icon("arrowSquareOut")}</a></li>`;
}

function receiptPanel(desk: Desk, check: EntryCheck, account: TracedAccount, role: NodeRole): string {
  const received = formatHoldings(account.received).join(" · ") || "none";
  const held = formatHoldings(account.held).join(" · ") || "none";
  const keyIndex = desk.proposal.freeze.indexOf(account.address);
  const keyBlock =
    keyIndex < 0
      ? ""
      : `<div class="fact"><span class="fact-name">LedgerKey, hex</span><span class="mono wrap">${desk.proposal.upgrade.keysToFreezeHex[keyIndex]}</span><small>${check.keyMatches.get(account.address) ? "Re-encoded from the address in this browser: identical." : "Re-encoding in this browser gives different bytes."}</small></div>`;
  return `<header class="panel-head"><h2>Trace receipt</h2><span class="chip chip--${role}">${icon(ROLE_GLYPH[role])}${ROLE_LABEL[role]}</span></header>
    <div class="fact"><span class="fact-name">${account.scope.label ? escapeHtml(account.scope.label) : "Address"}</span><a class="mono wrap" href="${EXPLORER}/account/${account.address}" target="_blank" rel="noreferrer">${account.address}</a><small>${escapeHtml(account.scope.reason)}</small></div>
    <div class="facts-2"><div class="fact"><span class="fact-name">Traced value received</span><span class="mono">${escapeHtml(received)}</span></div><div class="fact"><span class="fact-name">Still held at window close</span><span class="mono">${escapeHtml(held)}</span></div></div>
    ${keyBlock}
    <h3>${account.receipt.length} ${account.receipt.length === 1 ? "link" : "links"} back to the theft</h3>
    <ol class="links">${account.receipt.map(receiptLink).join("")}</ol>`;
}

function render(): void {
  const incident = CASES[state.caseIndex]!;
  const desk = desks.get(incident.id)!;
  const { proposal } = incident;
  const check = checkEntry(proposal.freeze, proposal.upgrade.keysToFreezeHex, proposal.upgrade.configSettingEntryBase64, incident.slp.entryBase64);
  const selectedNode = desk.nodes.find((node) => node.account.address === state.selected) ?? desk.nodes[0]!;
  const stolen = formatHoldings(proposal.stolen).join(" · ");
  const keyWord = proposal.freeze.length === 1 ? "key" : "keys";
  const seeds = proposal.params.seedTxs;
  const exploit =
    seeds.length === 1
      ? `<a class="mono" href="${EXPLORER}/tx/${seeds[0]}" target="_blank" rel="noreferrer">${seeds[0]!.slice(0, 8)}…${seeds[0]!.slice(-4)}${icon("arrowSquareOut")}</a>`
      : `<span class="mono">${seeds.length} transactions</span>`;
  const match = check.matchesStored && check.matchesPublished;
  const tabs = CASES.map(
    (item, index) =>
      `<button class="tab" role="tab" aria-selected="${index === state.caseIndex}" data-case="${index}">${escapeHtml(item.title.split(" ").slice(0, 2).join(" "))}<span>${item.date}</span></button>`,
  ).join("");

  root.innerHTML = `
  <header class="topbar">
    <span class="brand">${icon("snowflake")}Icewrit</span><span class="brand-sub">Freeze desk</span>
    <nav class="tabs" role="tablist" aria-label="Incident">${tabs}</nav>
    <button class="ghost" data-action="mute" aria-pressed="${state.isMuted}">${icon(state.isMuted ? "speakerSlash" : "speakerHigh")}${state.isMuted ? "Sound off" : "Sound on"}</button>
  </header>
  <section class="incident" aria-label="Incident">
    <h1>${escapeHtml(incident.title)}</h1>
    <dl class="facts">
      <div><dt>Stolen</dt><dd class="mono">${escapeHtml(stolen)}</dd></div>
      <div><dt>Theft</dt><dd>${exploit}</dd></div>
      <div><dt>Started</dt><dd class="mono">${utcDate(proposal.incidentStart)}, ${utcTime(proposal.incidentStart)}</dd></div>
      <div><dt>Last traced movement</dt><dd class="mono">${utcDate(desk.lastMovement)}, ${utcTime(desk.lastMovement)}</dd></div>
      <div><dt>Traced</dt><dd class="mono">${desk.nodes.length} ${desk.nodes.length === 1 ? "address" : "addresses"}, ${desk.laneCount - 1} ${desk.laneCount === 2 ? "hop" : "hops"}</dd></div>
    </dl>
  </section>
  <main class="desk">
    <div class="rail">
      <section class="panel hero" aria-label="Frozen share">
        <p class="hero-figure mono">${desk.frozenPercent.toFixed(1)}<span>%</span></p>
        <p class="hero-label">of the stolen XLM sits in ${proposal.freeze.length} ${keyWord}</p>
        <p class="hero-amount mono">${formatUnits(desk.frozenNative)} of ${formatUnits(desk.stolenNative)} XLM${desk.frozenOther.map((other) => `<br>plus ${formatUnits(other.amount)} ${other.code}`).join("")}</p>
      </section>
      <section class="panel"><header class="panel-head"><h2>${icon("snowflake")}Freeze</h2><span class="count">${proposal.freeze.length} ${keyWord}</span></header>${freezeTable(desk, check, incident)}</section>
      <section class="panel"><header class="panel-head"><h2>${icon("buildings")}Notify operator</h2><span class="count">never frozen</span></header>${sideList(desk, "notify", "No shared infrastructure received traced value in this incident.")}</section>
      <section class="panel"><header class="panel-head"><h2>${icon("hourglass")}Needs review</h2><span class="count">a person decides</span></header>${sideList(desk, "review", "No pre-existing account holds traced value in this incident.")}</section>
    </div>
    <section class="panel flow" aria-label="Money flow">
      <header class="panel-head"><h2>${icon("path")}Money flow</h2>
        <ul class="legend"><li class="legend--frozen">${icon("snowflake")}freeze</li><li class="legend--notify">${icon("buildings")}notify operator</li><li class="legend--review">${icon("hourglass")}needs review</li><li class="legend--passed"><i class="dot"></i>passed value on</li></ul>
      </header>
      <div class="graph-scroll">${renderGraph(desk, selectedNode.account.address)}</div>
      <p class="rules">Followed: transfers of ${Number(proposal.params.minNative).toLocaleString("en-US")} XLM or more (${Number(proposal.params.minOther).toLocaleString("en-US")} units of any other asset), up to ${proposal.params.maxDepth} hops, until ${utcDate(proposal.params.until)}, ${utcTime(proposal.params.until)}. Line width shows traced value. An account active more than 30 days before the theft needs review. Exchanges, contracts and addresses with over 2,000 payments are notified and never frozen.</p>
    </section>
    <aside class="panel receipt" aria-label="Trace receipt" aria-live="polite">${receiptPanel(desk, check, selectedNode.account, selectedNode.role)}</aside>
  </main>
  <footer class="command">
    <button class="primary" data-action="copy">${icon("copy")}Copy proposal</button>
    <p class="match ${match ? "match--ok" : "match--warn"}">${icon("checkCircle")}<span>${match ? `Re-encoded in this browser: identical to <a href="${incident.slp.url}" target="_blank" rel="noreferrer">${incident.slp.name}</a>, byte for byte` : `Re-encoded entry differs from ${incident.slp.name}`}</span></p>
    <ul class="keys" aria-label="Keyboard shortcuts"><li><kbd>C</kbd>copy proposal</li><li><kbd>V</kbd>copy verify command</li><li><kbd>J</kbd><kbd>K</kbd>next, previous address</li></ul>
    <p class="tagline">No key without a trace.</p>
  </footer>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>`;
}

function select(address: string, shouldFocus = false): void {
  if (address === state.selected) return;
  state.selected = address;
  document.body.classList.add("is-settled"); // entry choreography runs once per incident, not on every selection
  render();
  play("select");
  if (shouldFocus) document.querySelector<HTMLElement>(`.rail [data-select="${address}"], .graph [data-select="${address}"]`)?.focus();
}

function switchCase(index: number): void {
  if (index === state.caseIndex) return;
  state.caseIndex = index;
  state.selected = CASES[index]!.proposal.freeze[0]!;
  document.body.classList.remove("is-settled");
  render();
  play("select");
  document.querySelector<HTMLElement>(`[data-case="${index}"]`)?.focus();
}

async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    play("copy");
    toast(done);
  } catch {
    toast("The browser blocked the clipboard. Use the command in the README instead.");
  }
}

function step(direction: 1 | -1): void {
  const order = desks.get(CASES[state.caseIndex]!.id)!.nodes.map((node) => node.account.address);
  const next = order[(order.indexOf(state.selected) + direction + order.length) % order.length]!;
  select(next, true);
}

root.addEventListener("click", (event) => {
  const target = (event.target as Element).closest<HTMLElement>("[data-select], [data-case], [data-action]");
  if (!target) return;
  if (target.dataset.select) select(target.dataset.select, true);
  else if (target.dataset.case) switchCase(Number(target.dataset.case));
  else if (target.dataset.action === "copy") void copyText(upgradeJson(CASES[state.caseIndex]!), "Upgrade JSON copied. Encode it with: stellar xdr encode --type ConfigUpgradeSet");
  else if (target.dataset.action === "mute") {
    state.isMuted = !state.isMuted;
    localStorage.setItem(MUTE_KEY, state.isMuted ? "1" : "0");
    document.body.classList.add("is-settled");
    render();
    document.querySelector<HTMLElement>('[data-action="mute"]')?.focus();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const node = event.target instanceof Element ? event.target.closest<HTMLElement>(".graph [data-select]") : null;
  if (node && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    select(node.dataset.select!, true);
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "c") void copyText(upgradeJson(CASES[state.caseIndex]!), "Upgrade JSON copied. Encode it with: stellar xdr encode --type ConfigUpgradeSet");
  else if (key === "v") void copyText(CASES[state.caseIndex]!.verifyCommand, "Verify command copied. Run it in the repository, offline.");
  else if (key === "j") step(1);
  else if (key === "k") step(-1);
});

render();
