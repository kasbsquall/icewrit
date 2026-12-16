/** Money-flow graph: one lane per hop, edge width by traced value. */
import { iconAt, type IconName } from "./icons.ts";
import { assetCode, formatHoldings, formatUnits, shortAddress, toStroops, type Desk, type DeskNode, type NodeRole } from "./model.ts";

const LANE_LEFT = 30;
const LANE_GAP = 192;
const LABEL_WIDTH = 164;
const NAME_MAX = 17;
const MIN_WIDTH = 640;
const ROW_HEIGHT = 86;
const LINE_HEIGHT = 16;
const TOP = 68;
const MIN_EDGE = 1.75;
const MAX_EDGE = 15;
const MAX_OTHER_EDGE = 5;
/** Edges run level with their source and only turn inside this channel, left of the target lane. */
const TURN_START = 36;
const INFLOW_ROW = 30;

interface Point {
  x: number;
  y: number;
}

const ROLE_ICON: Record<NodeRole, IconName | undefined> = {
  frozen: "snowflake",
  notify: "buildings",
  review: "hourglass",
  passed: undefined,
};

export const ROLE_WORD: Record<NodeRole, string> = {
  frozen: "to freeze",
  notify: "notify operator",
  review: "needs review",
  passed: "forwarded, holds none",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** What the node shows under its name: holdings, or what it forwarded when it kept nothing. */
export function nodeAmounts(node: DeskNode): string[] {
  const held = formatHoldings(node.account.held);
  if (held.length > 0) return held;
  const received = formatHoldings(node.account.received);
  return received.length > 0 ? received.map((amount) => `sent on ${amount}`) : ["holds no traced value"];
}

function shape(role: NodeRole, at: Point): string {
  const glyph = ROLE_ICON[role];
  const mark = glyph ? iconAt(glyph, at.x, at.y, 17) : "";
  if (role === "frozen") {
    return `<circle class="halo" cx="${at.x}" cy="${at.y}" r="21"/><circle class="ring" cx="${at.x}" cy="${at.y}" r="15"/>${mark}`;
  }
  if (role === "passed") return `<circle class="ring" cx="${at.x}" cy="${at.y}" r="5"/>`;
  if (role === "review") return `<circle class="ring" cx="${at.x}" cy="${at.y}" r="14"/>${mark}`;
  return `<rect class="ring" x="${at.x - 13}" y="${at.y - 13}" width="26" height="26" rx="2"/>${mark}`;
}

/**
 * Forward edges run level with their source and turn in the channel left of the target lane.
 * Edges to the same lane or back to an earlier one stay inside the channel left of the source,
 * so no edge is drawn across a label.
 */
function edgePath(from: Point, to: Point): string {
  if (to.x > from.x) {
    const turn = to.x - TURN_START;
    return `M${from.x} ${from.y} H${turn} C${to.x - 10} ${from.y} ${to.x - 26} ${to.y} ${to.x} ${to.y}`;
  }
  const channel = from.x - TURN_START + 4;
  if (to.x === from.x) return `M${from.x} ${from.y} C${channel - 8} ${from.y} ${channel - 8} ${to.y} ${to.x} ${to.y}`;
  return `M${from.x} ${from.y} C${channel} ${from.y} ${from.x - 6} ${to.y} ${channel} ${to.y} H${to.x}`;
}

function clip(name: string, isLastLane: boolean): string {
  return !isLastLane && name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name;
}

function nodeMarkup(node: DeskNode, at: Point, selected: string, isLastLane: boolean): string {
  const isSelected = node.account.address === selected;
  const amounts = nodeAmounts(node);
  const label = `${node.name}, ${ROLE_WORD[node.role]}, ${amounts.join(", ")}`;
  const lines = amounts
    .map((amount, index) => `<tspan x="${at.x - 15}" dy="${index === 0 ? 0 : LINE_HEIGHT}">${escapeHtml(amount)}</tspan>`)
    .join("");
  const hitHeight = 66 + amounts.length * LINE_HEIGHT;
  return `<g class="node node--${node.role}${isSelected ? " is-selected" : ""}" data-select="${node.account.address}" tabindex="0" role="button"${isSelected ? ' aria-current="true"' : ""} aria-label="${escapeHtml(label)}"><rect class="node-hit" x="${at.x - 24}" y="${at.y - 25}" width="${LABEL_WIDTH + 4}" height="${hitHeight}" rx="2"/>${shape(node.role, at)}<text class="node-name" x="${at.x - 15}" y="${at.y + 34}">${escapeHtml(clip(node.name, isLastLane))}</text><text class="node-amount" y="${at.y + 51}">${lines}</text></g>`;
}

/** A single account that never moved the funds: show each theft transfer arriving. */
function renderInflow(desk: Desk, selected: string): string {
  const node = desk.nodes[0]!;
  const links = node.account.receipt;
  const height = TOP + Math.max(links.length * INFLOW_ROW, ROW_HEIGHT + nodeAmounts(node).length * LINE_HEIGHT);
  const at: Point = { x: 430, y: TOP + (links.length * INFLOW_ROW) / 2 - 10 };
  const largest = links.reduce((max, link) => (toStroops(link.traced) > max ? toStroops(link.traced) : max), 1n);
  const rows = links
    .map((link, index) => {
      const y = TOP + index * INFLOW_ROW;
      const share = Number((toStroops(link.traced) * 10_000n) / largest) / 10_000;
      const width = MIN_EDGE + (MAX_EDGE - MIN_EDGE) * Math.sqrt(share) * (link.asset === "native" ? 1 : 0.4);
      const text = `${link.time.slice(11, 19)}  ${formatUnits(toStroops(link.traced))} ${assetCode(link.asset)}`;
      const d = `M250 ${y - 4} H${at.x - 120} C${at.x - 60} ${y - 4} ${at.x - 70} ${at.y} ${at.x} ${at.y}`;
      return `<text class="node-amount" x="${LANE_LEFT - 15}" y="${y}">${escapeHtml(text)}</text><g style="--i:${Math.min(index, 7)}"><path class="edge edge--frozen" d="${d}" stroke-width="${width.toFixed(1)}" pathLength="1"/><path class="edge-flow" d="${d}" stroke-width="1"/></g>`;
    })
    .join("");
  const source = shortAddress(links[0]!.from);
  return `<svg class="graph" style="max-width:${Math.round(MIN_WIDTH * 1.5)}px" viewBox="0 0 ${MIN_WIDTH} ${height}" role="group" aria-label="Theft transfers arriving at the account"><text class="lane-name" x="${LANE_LEFT - 15}" y="20">Theft transfers, UTC, from ${escapeHtml(source)}</text><text class="lane-name" x="${at.x - 15}" y="20">Funds never moved on</text><g class="edges">${rows}</g>${nodeMarkup(node, at, selected, true)}</svg>`;
}

export function renderGraph(desk: Desk, selected: string): string {
  if (desk.nodes.length === 1) return renderInflow(desk, selected);
  const laneCount = desk.laneCount;
  const width = Math.max(LANE_LEFT + (laneCount - 1) * LANE_GAP + LABEL_WIDTH, MIN_WIDTH);
  const rows = Math.max(...Array.from({ length: laneCount }, (_, lane) => desk.nodes.filter((node) => node.lane === lane).length));
  const height = TOP + rows * ROW_HEIGHT;
  const laneX = (lane: number) => LANE_LEFT + lane * LANE_GAP;
  const slotY = (slot: number) => TOP + slot * ROW_HEIGHT + 22;

  const positions = new Map<string, Point>();
  for (const node of desk.nodes) positions.set(node.account.address, { x: laneX(node.lane), y: slotY(node.slot) });
  // The theft itself enters from the left edge of the canvas.
  const sources = new Set(desk.seedSources);

  const maxByAsset = new Map<string, bigint>();
  for (const edge of desk.edges) {
    if ((maxByAsset.get(edge.asset) ?? 0n) < edge.traced) maxByAsset.set(edge.asset, edge.traced);
  }

  const edges = [...desk.edges]
    .sort((a, b) => Number(a.frozenPath) - Number(b.frozenPath))
    .map((edge, index) => {
      const to = positions.get(edge.to);
      if (!to) return "";
      const from = sources.has(edge.from) ? { x: 0, y: to.y } : positions.get(edge.from);
      if (!from) return "";
      const share = Number((edge.traced * 10_000n) / (maxByAsset.get(edge.asset) ?? 1n)) / 10_000;
      // Other assets are scaled among themselves, so they never outweigh the XLM bands.
      const ceiling = edge.asset === "native" ? MAX_EDGE : MAX_OTHER_EDGE;
      const width = MIN_EDGE + (ceiling - MIN_EDGE) * Math.sqrt(share);
      const d = edgePath(from, to);
      const classes = ["edge", edge.frozenPath ? "edge--frozen" : "", edge.asset === "native" ? "" : "edge--other"].join(" ");
      const title = `${formatUnits(edge.traced)} ${assetCode(edge.asset)} traced, ${shortAddress(edge.from)} to ${shortAddress(edge.to)}`;
      const flow = edge.frozenPath ? `<path class="edge-flow" d="${d}" stroke-width="${Math.max(width * 0.35, 1)}"/>` : "";
      return `<g style="--i:${Math.min(index, 7)}"><path class="${classes}" d="${d}" stroke-width="${width.toFixed(1)}" pathLength="1"><title>${escapeHtml(title)}</title></path>${flow}</g>`;
    })
    .join("");

  const sourceNote = desk.nodes
    .filter((node) => node.lane === 0 && node.account.receipt.some((link) => sources.has(link.from)))
    .map((node) => {
      const at = positions.get(node.account.address)!;
      const from = [...new Set(node.account.receipt.filter((link) => sources.has(link.from)).map((link) => link.from))];
      const more = from.length > 1 ? ` and ${from.length - 1} more` : "";
      return `<text class="node-amount" x="${at.x - 15}" y="${at.y - 34}">stolen from ${escapeHtml(shortAddress(from[0]!))}${more}</text>`;
    })
    .join("");

  const nodes = desk.nodes
    .map((node) => nodeMarkup(node, positions.get(node.account.address)!, selected, node.lane === laneCount - 1))
    .join("");

  const lanes = Array.from({ length: laneCount }, (_, lane) => {
    const name = lane === 0 ? "Theft" : `Hop ${lane}`;
    return `<text class="lane-name" x="${laneX(lane) - 15}" y="20">${name}</text>`;
  }).join("");

  return `<svg class="graph" style="max-width:${Math.round(width * 1.5)}px" viewBox="0 0 ${width} ${height}" role="group" aria-label="Transfers by hop, left to right">${lanes}<g class="edges">${edges}</g>${sourceNote}${nodes}</svg>`;
}
