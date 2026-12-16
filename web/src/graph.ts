/** Money-flow graph: one lane per hop, edge width by traced value. */
import { iconAt, type IconName } from "./icons.ts";
import { assetCode, formatHoldings, formatUnits, shortAddress, type Desk, type DeskNode, type NodeRole } from "./model.ts";

const LANE_LEFT = 46;
const LANE_GAP = 188;
const LABEL_WIDTH = 164;
const NAME_MAX = 16;
const MIN_WIDTH = 620;
const ROW_HEIGHT = 92;
const TOP = 62;
const MIN_EDGE = 1.2;
const MAX_EDGE = 15;
const MAX_OTHER_EDGE = 5;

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

const ROLE_WORD: Record<NodeRole, string> = {
  frozen: "freeze",
  notify: "notify operator",
  review: "needs review",
  passed: "passed value on",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function nodeAmount(node: DeskNode): string {
  const held = formatHoldings(node.account.held);
  if (node.role !== "passed" && held.length > 0) return held.join(" · ");
  const received = formatHoldings(node.account.received);
  return received.length > 0 ? `passed ${received.join(" · ")}` : "no traced value held";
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

function clip(name: string): string {
  return name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1)}…` : name;
}

export function renderGraph(desk: Desk, selected: string): string {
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
      const bend = Math.max((to.x - from.x) / 2, 16);
      const d = `M${from.x} ${from.y} C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`;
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
      return `<text class="node-amount" x="${at.x - 15}" y="${at.y - 28}">stolen from ${escapeHtml(shortAddress(from[0]!))}${more}</text>`;
    })
    .join("");

  const nodes = desk.nodes
    .map((node) => {
      const at = positions.get(node.account.address)!;
      const isSelected = node.account.address === selected;
      const label = `${node.name}, ${ROLE_WORD[node.role]}, ${nodeAmount(node)}`;
      return `<g class="node node--${node.role}${isSelected ? " is-selected" : ""}" data-select="${node.account.address}" tabindex="0" role="button" aria-pressed="${isSelected}" aria-label="${escapeHtml(label)}"><rect class="node-hit" x="${at.x - 24}" y="${at.y - 25}" width="${LABEL_WIDTH + 10}" height="82" rx="2"/>${shape(node.role, at)}<text class="node-name" x="${at.x - 15}" y="${at.y + 34}">${escapeHtml(clip(node.name))}</text><text class="node-amount" x="${at.x - 15}" y="${at.y + 50}">${escapeHtml(nodeAmount(node))}</text></g>`;
    })
    .join("");

  const lanes = Array.from({ length: laneCount }, (_, lane) => {
    return `<text class="lane-name" x="${laneX(lane) - 15}" y="20">Hop ${lane}</text><line class="lane-rule" x1="${laneX(lane)}" y1="30" x2="${laneX(lane)}" y2="${height - 6}"/>`;
  }).join("");

  return `<svg class="graph" style="max-width:${Math.round(width * 1.25)}px" viewBox="0 0 ${width} ${height}" role="group" aria-label="Money flow by hop">${lanes}<g class="edges">${edges}</g>${sourceNote}${nodes}</svg>`;
}
