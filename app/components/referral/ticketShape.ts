// The referral ticket's outline: notched corners and serrated top / bottom
// edges, in a 200 × 290 box. Used by the on-screen ticket (SVG) and by the
// shareable PNG (canvas), so both look the same.

export const TICKET_WIDTH = 200;
export const TICKET_HEIGHT = 290;

const NOTCH = 13;
const TOOTH_PITCH = 5;
const TOOTH_DEPTH = 2.4;

function serrated(fromX: number, toX: number, y: number, inward: number): string {
  const direction = toX > fromX ? 1 : -1;
  const length = Math.abs(toX - fromX);
  const teeth = Math.max(1, Math.round(length / TOOTH_PITCH));
  const step = (length / teeth) * direction;
  let path = "";
  for (let i = 0; i < teeth; i++) {
    const start = fromX + step * i;
    path += ` L ${(start + step / 2).toFixed(2)} ${(y + inward).toFixed(2)} L ${(start + step).toFixed(2)} ${y}`;
  }
  return path;
}

/** SVG path data (also accepted by `new Path2D()`). */
export function ticketPath(width = TICKET_WIDTH, height = TICKET_HEIGHT, notch = NOTCH): string {
  const w = width;
  const h = height;
  const r = notch;
  return [
    `M 0 ${r}`,
    `A ${r} ${r} 0 0 0 ${r} 0`,
    serrated(r, w - r, 0, TOOTH_DEPTH),
    `A ${r} ${r} 0 0 0 ${w} ${r}`,
    `L ${w} ${h - r}`,
    `A ${r} ${r} 0 0 0 ${w - r} ${h}`,
    serrated(w - r, r, h, -TOOTH_DEPTH),
    `A ${r} ${r} 0 0 0 0 ${h - r}`,
    "Z",
  ].join(" ");
}

export const TICKET_PATH = ticketPath();

/** Brand colours of the ticket (fixed, so it looks the same in both themes). */
export const TICKET_COLORS = {
  paper: "#c4ff61",
  paperShade: "#a9e443",
  ink: "#0a0a0a",
  inkSoft: "rgba(10, 10, 10, 0.62)",
};
