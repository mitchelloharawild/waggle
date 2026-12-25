/**
 * Hives drawn from their assets. Width follows the frame count, height follows
 * the depth and one line stands for each frame. Brood is worked out from the
 * excluder and the order of the boxes. 140 units wide.
 */
import { nestsOf, type Nest } from "@/lib/hive/brood";
import { frameWidth } from "@/lib/hive/resolve";
import type { AssetRow, Depth, HiveDrawing as DrawingName } from "@/lib/hive/types";

export interface DrawnPart {
  id: string;
  asset: Pick<AssetRow, "kind" | "frames" | "depth">;
  /** The hive type of this part; mixed stacks are fine. */
  drawing: DrawingName;
}

/** One piece of the picture, bottom edge flush with the next piece. */
export interface Piece {
  /** The part's id, or "excluder". */
  id: string;
  height: number;
  node: React.ReactNode;
}

const DEPTH: Record<Depth, number> = { deep: 58, medium: 48, ideal: 42, shallow: 36, custom: 48 };
export const DEFAULT_FRAMES: Record<DrawingName, number> = { nuc: 5, mating: 3, langstroth: 8, flow: 8, warre: 0, topbar: 9, long: 10, sugarbag: 0, custom: 8 };
const line = { stroke: "var(--drawing-line)", strokeWidth: 2 } as const;
const thin = { stroke: "var(--drawing-line)", strokeWidth: 1.5 } as const;

/** The brood in a box, drawn under its frames. */
function Brood({ nest, x, width, height }: { nest: Nest; x: number; width: number; height: number }) {
  if (nest === "none") return null;
  const [left, right, bottom] = [x + 1, x + width - 1, height - 1];
  const at = (part: number) => x + width * part;
  const d = {
    full: `M${left} 1H${right}V${bottom}H${left}Z`,
    arch: `M${left} ${bottom}V${height * 0.62}C${at(0.14)} ${height * 0.1} ${at(0.86)} ${height * 0.1} ${right} ${height * 0.62}V${bottom}Z`,
    dome: `M${at(0.09)} ${bottom}C${at(0.17)} ${height * 0.3} ${at(0.83)} ${height * 0.3} ${at(0.91)} ${bottom}Z`,
  }[nest];
  return <path data-nest={nest} d={d} fill="var(--drawing-brood)" />;
}

/** Outer width of a part in drawing units. */
function widthOf(part: DrawnPart): number {
  if (part.drawing === "warre") return 70;
  if (part.drawing === "sugarbag") return 68;
  if (part.drawing === "topbar" || part.drawing === "long") return 124;
  return Math.min(124, 11 * (frameWidth(part.asset) || DEFAULT_FRAMES[part.drawing]) + 14);
}

function Frames({ x, width, count, top, bottom }: { x: number; width: number; count: number; top: number; bottom: number }) {
  if (count < 1) return null;
  const inset = Math.min(12.5, width / 4);
  const gap = count > 1 ? (width - 2 * inset) / (count - 1) : 0;
  return Array.from({ length: count }, (_, i) => {
    const at = count > 1 ? x + inset + i * gap : 70;
    return <line key={i} x1={at} x2={at} y1={top} y2={bottom} {...thin} />;
  });
}

function box(part: DrawnPart, scale: number, nest: Nest): Piece {
  const { asset, drawing } = part;
  const width = widthOf(part);
  const x = 70 - width / 2;
  const frames = asset.frames ?? DEFAULT_FRAMES[drawing];
  if (asset.kind === "flowSuper") {
    return {
      id: part.id,
      height: 44,
      node: (
        <>
          <rect x={x} y={0} width={width} height={44} rx={1} fill="var(--drawing-box)" {...line} />
          <rect x={x + 10} y={7} width={width - 20} height={30} rx={1} fill="var(--drawing-brood)" {...line} />
          {Array.from({ length: Math.max(0, (asset.frames ?? 6) - 1) }, (_, i) => {
            const at = x + 10 + ((width - 20) / (asset.frames ?? 6)) * (i + 1);
            return <line key={i} x1={at} x2={at} y1={7} y2={37} {...thin} />;
          })}
        </>
      ),
    };
  }
  if (drawing === "topbar") {
    return {
      id: part.id,
      height: 41,
      node: (
        <>
          <polygon points="14,0 126,0 104,41 36,41" fill={nest === "full" ? "var(--drawing-brood)" : "var(--drawing-box)"} {...line} strokeLinejoin="round" />
          {(nest === "arch" || nest === "dome") && <path data-nest={nest} d="M36.8 40L29.4 26C46 5 94 5 110.6 26L103.2 40Z" fill="var(--drawing-brood)" />}
          <Frames x={13.5} width={113} count={frames} top={0} bottom={7} />
          <line x1={58} x2={82} y1={33} y2={33} stroke="var(--drawing-line)" strokeWidth={4} />
        </>
      ),
    };
  }
  if (drawing === "sugarbag") {
    return {
      id: part.id,
      height: 32,
      node: (
        <>
          <rect x={x} y={0} width={width} height={32} rx={1} fill="var(--drawing-box)" {...line} />
          {(nest === "full" || nest === "arch") && <circle cx={94} cy={24} r={3} fill="var(--drawing-line)" />}
          {(nest === "full" || nest === "arch") && (
            <>
              <circle cx={70} cy={16} r={12} fill="var(--drawing-brood)" {...line} />
              <path d="M70 16c3.5 0 3.5 5 0 5-5.6 0-5.6-9 0-9 8.5 0 8.5 13.4 0 13.4" fill="none" {...thin} />
            </>
          )}
        </>
      ),
    };
  }
  if (drawing === "warre") {
    return {
      id: part.id,
      height: 30,
      node: (
        <>
          <rect x={x} y={0} width={width} height={30} rx={1} fill="var(--drawing-box)" {...line} />
          <Brood nest={nest} x={x} width={width} height={30} />
          <line x1={60} x2={80} y1={15} y2={15} stroke="var(--drawing-line)" strokeWidth={3} />
        </>
      ),
    };
  }
  const height = drawing === "long" ? 42 : DEPTH[asset.depth ?? "deep"] * scale;
  return {
    id: part.id,
    height,
    node: (
      <>
        <rect x={x} y={0} width={width} height={height} rx={1} fill="var(--drawing-box)" {...line} />
        <Brood nest={nest} x={x} width={width} height={height} />
        <Frames x={x} width={width} count={frames} top={6} bottom={height - 6} />
      </>
    ),
  };
}

function lid(part: DrawnPart, below: number): Piece {
  const width = below + 6;
  const x = 70 - width / 2;
  if (part.drawing === "flow" || part.drawing === "warre") {
    return {
      id: part.id,
      height: 27,
      node: <polygon points={`${x - 3},27 70,1 ${x + width + 3},27`} fill="var(--drawing-lid)" {...line} strokeLinejoin="round" />,
    };
  }
  return { id: part.id, height: 11, node: <rect x={x} y={1} width={width} height={10} rx={1} fill="var(--drawing-lid)" {...line} /> };
}

function base(part: DrawnPart, above: number): Piece {
  if (part.drawing === "topbar") {
    return {
      id: part.id,
      height: 29,
      node: (
        <>
          <line x1={38} y1={0} x2={28} y2={28} {...line} />
          <line x1={102} y1={0} x2={112} y2={28} {...line} />
        </>
      ),
    };
  }
  if (part.drawing === "long") {
    return {
      id: part.id,
      height: 28,
      node: (
        <>
          <line x1={20} x2={20} y1={0} y2={27} {...line} />
          <line x1={120} x2={120} y1={0} y2={27} {...line} />
        </>
      ),
    };
  }
  if (part.drawing === "sugarbag") {
    return { id: part.id, height: 21, node: <line x1={70} x2={70} y1={0} y2={21} stroke="var(--drawing-line)" strokeWidth={5} /> };
  }
  const width = above + 6;
  const x = 70 - width / 2;
  const entrance = width * 0.236;
  return {
    id: part.id,
    height: 20,
    node: (
      <>
        <rect x={x} y={1} width={width} height={8} rx={1} fill="var(--drawing-box)" {...line} />
        <line x1={70 - entrance} x2={70 + entrance} y1={5} y2={5} stroke="var(--drawing-line)" strokeWidth={4} />
        <line x1={x + 9} x2={x + 9} y1={9} y2={19} {...line} />
        <line x1={x + width - 9} x2={x + width - 9} y1={9} y2={19} {...line} />
      </>
    ),
  };
}

/** Boxes that already show where the bees go in. */
const OWN_ENTRANCE: ReadonlySet<DrawingName> = new Set(["topbar", "sugarbag"]);

/** A box with its own closed top, floor or both, for a hive without a separate lid or base. */
function enclosed(part: DrawnPart, piece: Piece, top: boolean, floor: boolean): Piece {
  const above = top ? 6 : 0;
  const below = floor && !OWN_ENTRANCE.has(part.drawing) ? 8 : 0;
  if (!above && !below) return piece;
  // A top bar hive is drawn narrower than its lid.
  const width = part.drawing === "topbar" ? 112 : widthOf(part);
  const x = 70 - width / 2;
  const bottom = above + piece.height;
  const entrance = width * 0.236;
  return {
    id: piece.id,
    height: bottom + below,
    node: (
      <>
        <g transform={`translate(0 ${above})`}>{piece.node}</g>
        {above > 0 && <rect x={x} y={0} width={width} height={above} rx={1} fill="var(--drawing-lid)" {...line} />}
        {below > 0 && (
          <>
            <rect x={x} y={bottom} width={width} height={below} rx={1} fill="var(--drawing-box)" {...line} />
            <line x1={70 - entrance} x2={70 + entrance} y1={bottom + 4} y2={bottom + 4} stroke="var(--drawing-line)" strokeWidth={4} />
          </>
        )}
      </>
    ),
  };
}

/** One part by itself, without brood, or null for a part that is not drawn. */
export function partPiece(part: DrawnPart): Piece | null {
  if (part.asset.kind === "other") return null;
  if (part.asset.kind === "lid") return lid(part, 102);
  return part.asset.kind === "base" ? base(part, 102) : box(part, 1, "none");
}

/**
 * The pieces of a hive from the top down. `parts` count up from the bottom; the
 * excluder sits under one of them. A hive with no base or lid recorded has them
 * built in, so its bottom or top box is drawn with them.
 */
export function hivePieces(parts: DrawnPart[], excluderBelow: string | null = null, scale = 1): Piece[] {
  const boxes = parts.filter((p) => p.asset.kind !== "base" && p.asset.kind !== "lid" && p.asset.kind !== "other");
  const widest = boxes.length ? widthOf(boxes[0]) : 102;
  const top = boxes.length ? widthOf(boxes[boxes.length - 1]) : 102;
  const hasBase = parts.some((p) => p.asset.kind === "base");
  const hasLid = parts.some((p) => p.asset.kind === "lid");
  const nests = nestsOf(parts, excluderBelow);
  const out: Piece[] = [];
  parts.forEach((part, i) => {
    if (part.id === excluderBelow) {
      const half = widthOf(part) / 2 + 1;
      out.push({ id: "excluder", height: 10, node: <line x1={70 - half} x2={70 + half} y1={5} y2={5} stroke="var(--drawing-line)" strokeWidth={3} /> });
    }
    if (part.asset.kind === "lid") out.push(lid(part, top));
    else if (part.asset.kind === "base") out.push(base(part, widest));
    else if (part.asset.kind !== "other") out.push(enclosed(part, box(part, scale, nests[i]), !hasLid && part === boxes.at(-1), !hasBase && part === boxes[0]));
  });
  return out.reverse();
}

/** One piece on its own, to set beside a label. */
export function PieceDrawing({ piece, width = 140 }: { piece: Piece; width?: number }) {
  return (
    <svg aria-hidden viewBox={`0 0 140 ${piece.height}`} width={width} height={(piece.height * width) / 140} className="block flex-none overflow-visible">
      {piece.node}
    </svg>
  );
}

/** A whole hive. `label` describes it for screen readers; leave it out beside text that says the same. */
export function HiveDrawing({
  parts,
  excluderBelow = null,
  width = 120,
  scale = 1,
  label,
}: {
  parts: DrawnPart[];
  excluderBelow?: string | null;
  width?: number;
  scale?: number;
  label?: string;
}) {
  const pieces = hivePieces(parts, excluderBelow, scale);
  const height = pieces.reduce((sum, p) => sum + p.height, 0) + 2;
  const tops = pieces.map((_, i) => 1 + pieces.slice(0, i).reduce((sum, p) => sum + p.height, 0));
  return (
    <svg
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      viewBox={`0 0 140 ${height}`}
      width={width}
      height={(height * width) / 140}
      className="block flex-none"
    >
      {pieces.map((p, i) => (
        <g key={p.id} transform={`translate(0 ${tops[i]})`}>
          {p.node}
        </g>
      ))}
    </svg>
  );
}
