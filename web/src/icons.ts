import arrowSquareOut from "@phosphor-icons/core/assets/light/arrow-square-out-light.svg?raw";
import buildings from "@phosphor-icons/core/assets/light/buildings-light.svg?raw";
import checkCircle from "@phosphor-icons/core/assets/light/check-circle-light.svg?raw";
import copy from "@phosphor-icons/core/assets/light/copy-light.svg?raw";
import crosshair from "@phosphor-icons/core/assets/light/crosshair-simple-light.svg?raw";
import cube from "@phosphor-icons/core/assets/light/cube-light.svg?raw";
import hourglass from "@phosphor-icons/core/assets/light/hourglass-medium-light.svg?raw";
import receipt from "@phosphor-icons/core/assets/light/receipt-light.svg?raw";
import warning from "@phosphor-icons/core/assets/light/warning-light.svg?raw";
import close from "@phosphor-icons/core/assets/light/x-light.svg?raw";
import path from "@phosphor-icons/core/assets/light/path-light.svg?raw";
import snowflake from "@phosphor-icons/core/assets/light/snowflake-light.svg?raw";
import speakerHigh from "@phosphor-icons/core/assets/light/speaker-high-light.svg?raw";
import speakerSlash from "@phosphor-icons/core/assets/light/speaker-slash-light.svg?raw";
import terminal from "@phosphor-icons/core/assets/light/terminal-window-light.svg?raw";

const RAW = { arrowSquareOut, buildings, checkCircle, copy, crosshair, cube, hourglass, path, snowflake, speakerHigh, speakerSlash, terminal, receipt, warning, close };

export type IconName = keyof typeof RAW;

function inner(name: IconName): string {
  return RAW[name].replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

/** Inline icon for HTML. Decorative: the text next to it carries the meaning. */
export function icon(name: IconName, className = ""): string {
  return `<svg class="icon ${className}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${inner(name)}</svg>`;
}

/** Icon placed inside another SVG, centred on (cx, cy). */
export function iconAt(name: IconName, cx: number, cy: number, size: number): string {
  return `<svg x="${cx - size / 2}" y="${cy - size / 2}" width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${inner(name)}</svg>`;
}
