import type {
  GraphLayoutMode,
  VisualEdge,
  VisualGroup,
  VisualNode,
} from '../../../shared/visual.js';

export interface NodeBox {
  id: string;
  x: number; // center x
  y: number; // center y
  w: number;
  h: number;
}

export interface GroupBox {
  id: string;
  label: string;
  tone?: VisualGroup['tone'];
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EdgeCurve {
  id: string;
  d: string;
  labelX: number;
  labelY: number;
  p0: { x: number; y: number };
  p1: { x: number; y: number };
  p2: { x: number; y: number };
  p3: { x: number; y: number };
}

export interface GraphLayoutResult {
  boxes: Record<string, NodeBox>;
  groups: GroupBox[];
  width: number;
  height: number;
}

function estimateTextWidth(text: string, charPx = 7.4): number {
  let w = 0;
  for (const ch of text) {
    // Wide CJK glyphs take ~1.7x Latin width
    w += /[\u3000-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(ch) ? charPx * 1.65 : charPx;
  }
  return w;
}

export function measureNodeBox(node: {
  label: string;
  sub?: string;
  value?: string | number;
  slots?: string[];
}): { w: number; h: number } {
  const labelW = estimateTextWidth(node.label, 7.6);
  const subW = node.sub ? estimateTextWidth(node.sub, 6.2) : 0;
  const valW = node.value !== undefined ? estimateTextWidth(String(node.value), 6.5) + 20 : 0;
  const slotsW = node.slots?.length
    ? node.slots.reduce((acc, s) => acc + Math.max(28, estimateTextWidth(s, 6.2) + 12), 0) +
      Math.max(0, node.slots.length - 1) * 4
    : 0;

  const w = Math.min(248, Math.max(116, Math.ceil(Math.max(labelW, subW, valW, slotsW) + 28)));
  let h = 44;
  if (node.sub) h += 16;
  if (node.value !== undefined && String(node.value).trim() !== '') h += 20;
  if (node.slots && node.slots.length > 0) h += 28;
  return { w, h };
}

/**
 * Computes topological ranks for a possibly-cyclic directed graph using Kahn + cycle breaking.
 */
function assignLayers(nodes: VisualNode[], edges: VisualEdge[]): Map<string, number> {
  const ids = nodes.map((n) => n.id);
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of ids) {
    inDeg.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    if (e.from === e.to) continue;
    adj.get(e.from)?.push(e.to);
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
  }

  const order: string[] = [];
  const remaining = new Set(ids);
  const rank = new Map<string, number>();

  while (remaining.size > 0) {
    const roots = ids.filter((id) => remaining.has(id) && (inDeg.get(id) ?? 0) === 0);
    const batch =
      roots.length > 0
        ? roots
        : [ids.find((id) => remaining.has(id))!]; // break cycle deterministically

    for (const u of batch) {
      if (!remaining.has(u)) continue;
      remaining.delete(u);
      order.push(u);
      const uRank = rank.get(u) ?? 0;
      rank.set(u, uRank);
      for (const v of adj.get(u) ?? []) {
        if (remaining.has(v)) {
          rank.set(v, Math.max(rank.get(v) ?? 0, uRank + 1));
          inDeg.set(v, Math.max(0, (inDeg.get(v) ?? 1) - 1));
        }
      }
    }
  }

  // Ensure every node has a finite rank
  for (const id of order) {
    if (!rank.has(id)) rank.set(id, 0);
  }
  return rank;
}

export function computeGroupBoxes(
  groups: VisualGroup[],
  nodes: VisualNode[],
  boxes: Record<string, NodeBox>,
): GroupBox[] {
  const result: GroupBox[] = [];
  const padX = 20;
  const padTop = 34;
  const padBottom = 18;

  for (const g of groups) {
    const members = nodes.filter((n) => n.group === g.id && boxes[n.id]);
    if (members.length === 0) continue;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of members) {
      const b = boxes[m.id];
      minX = Math.min(minX, b.x - b.w / 2);
      minY = Math.min(minY, b.y - b.h / 2);
      maxX = Math.max(maxX, b.x + b.w / 2);
      maxY = Math.max(maxY, b.y + b.h / 2);
    }

    result.push({
      id: g.id,
      label: g.label,
      tone: g.tone,
      x: minX - padX,
      y: minY - padTop,
      w: Math.max(120, maxX - minX + padX * 2),
      h: Math.max(76, maxY - minY + padTop + padBottom),
    });
  }

  return result;
}

export function computeGraphLayout(
  nodes: VisualNode[],
  edges: VisualEdge[],
  groups: VisualGroup[],
  layout: GraphLayoutMode,
): GraphLayoutResult {
  const sizes = new Map<string, { w: number; h: number }>();
  for (const n of nodes) {
    sizes.set(n.id, measureNodeBox(n));
  }

  const boxes: Record<string, NodeBox> = {};
  const pad = 42;

  if (layout === 'ring' && nodes.length >= 2) {
    const maxW = Math.max(...nodes.map((n) => sizes.get(n.id)!.w));
    const maxH = Math.max(...nodes.map((n) => sizes.get(n.id)!.h));
    const rx = Math.max(145, (nodes.length * (maxW + 24)) / (2 * Math.PI));
    const ry = Math.max(105, (nodes.length * (maxH + 30)) / (2 * Math.PI));
    const cx = rx + maxW / 2 + pad;
    const cy = ry + maxH / 2 + pad;
    nodes.forEach((n, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / nodes.length;
      const sz = sizes.get(n.id)!;
      boxes[n.id] = {
        id: n.id,
        x: Math.round(cx + rx * Math.cos(angle)),
        y: Math.round(cy + ry * Math.sin(angle)),
        w: sz.w,
        h: sz.h,
      };
    });
  } else if (layout === 'grid') {
    const cols = Math.max(2, Math.ceil(Math.sqrt(nodes.length)));
    const gapX = 48;
    const gapY = 44;
    const colWidths = new Array<number>(cols).fill(130);
    const rowCount = Math.ceil(nodes.length / cols);
    const rowHeights = new Array<number>(rowCount).fill(56);

    nodes.forEach((n, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const sz = sizes.get(n.id)!;
      colWidths[col] = Math.max(colWidths[col], sz.w);
      rowHeights[row] = Math.max(rowHeights[row], sz.h);
    });

    const colCenters: number[] = [];
    let curX = pad;
    for (let c = 0; c < cols; c++) {
      colCenters.push(curX + colWidths[c] / 2);
      curX += colWidths[c] + gapX;
    }

    const rowCenters: number[] = [];
    let curY = pad;
    for (let r = 0; r < rowCount; r++) {
      rowCenters.push(curY + rowHeights[r] / 2);
      curY += rowHeights[r] + gapY;
    }

    nodes.forEach((n, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const sz = sizes.get(n.id)!;
      boxes[n.id] = {
        id: n.id,
        x: Math.round(colCenters[col]),
        y: Math.round(rowCenters[row]),
        w: sz.w,
        h: sz.h,
      };
    });
  } else if (groups.length > 0 && nodes.some((n) => n.group)) {
    // Use swimlane layout when there are 2+ distinct lanes; single-group graphs use topological lr/tb + enclosing group box
    const groupedIds = new Set(groups.map((g) => g.id));
    const lanes: Array<{ key: string; members: VisualNode[] }> = [];
    for (const g of groups) {
      const members = nodes.filter((n) => n.group === g.id);
      if (members.length > 0) lanes.push({ key: g.id, members });
    }
    const ungrouped = nodes.filter((n) => !n.group || !groupedIds.has(n.group));
    if (ungrouped.length > 0) {
      lanes.push({ key: '__ungrouped__', members: ungrouped });
    }

    if (lanes.length >= 2) {
      if (layout === 'lr') {
        const laneGapX = 88;
        const itemGapY = 58;
        let cursorX = pad + 20;
        for (const lane of lanes) {
          const laneW = Math.max(...lane.members.map((m) => sizes.get(m.id)!.w), 130);
          let cursorY = pad + 42;
          for (const m of lane.members) {
            const sz = sizes.get(m.id)!;
            boxes[m.id] = {
              id: m.id,
              x: Math.round(cursorX + laneW / 2),
              y: Math.round(cursorY + sz.h / 2),
              w: sz.w,
              h: sz.h,
            };
            cursorY += sz.h + itemGapY;
          }
          cursorX += laneW + laneGapX;
        }
      } else {
        const laneGapY = 86;
        const itemGapX = 48;
        let cursorY = pad + 42;
        for (const lane of lanes) {
          const laneH = Math.max(...lane.members.map((m) => sizes.get(m.id)!.h), 56);
          let cursorX = pad + 24;
          for (const m of lane.members) {
            const sz = sizes.get(m.id)!;
            boxes[m.id] = {
              id: m.id,
              x: Math.round(cursorX + sz.w / 2),
              y: Math.round(cursorY + laneH / 2),
              w: sz.w,
              h: sz.h,
            };
            cursorX += sz.w + itemGapX;
          }
          cursorY += laneH + laneGapY;
        }
      }
    }
  }

  if (Object.keys(boxes).length === 0) {
    // Topological layered layout ('lr' or 'tb')
    const rankMap = assignLayers(nodes, edges);
    const maxRank = Math.max(0, ...Array.from(rankMap.values()));
    const layers: VisualNode[][] = Array.from({ length: maxRank + 1 }, () => []);
    for (const n of nodes) {
      layers[rankMap.get(n.id) ?? 0].push(n);
    }

    // Simple barycenter ordering pass to reduce edge crossings
    const posIndex = new Map<string, number>();
    layers.forEach((layer) => layer.forEach((n, i) => posIndex.set(n.id, i)));
    for (let r = 1; r < layers.length; r++) {
      layers[r].sort((a, b) => {
        const predsA = edges.filter((e) => e.to === a.id).map((e) => posIndex.get(e.from) ?? 0);
        const predsB = edges.filter((e) => e.to === b.id).map((e) => posIndex.get(e.from) ?? 0);
        const avgA = predsA.length ? predsA.reduce((s, v) => s + v, 0) / predsA.length : 0;
        const avgB = predsB.length ? predsB.reduce((s, v) => s + v, 0) / predsB.length : 0;
        return avgA - avgB;
      });
      layers[r].forEach((n, i) => posIndex.set(n.id, i));
    }

    if (layout === 'lr') {
      const colGap = 94;
      const rowGap = 48;
      const colWidths = layers.map((l) =>
        Math.max(120, ...l.map((n) => sizes.get(n.id)!.w)),
      );
      const colHeights = layers.map(
        (l) =>
          l.reduce((s, n) => s + sizes.get(n.id)!.h, 0) +
          Math.max(0, l.length - 1) * rowGap,
      );
      const maxH = Math.max(...colHeights, 100);

      let curX = pad;
      layers.forEach((layer, c) => {
        const startY = pad + (maxH - colHeights[c]) / 2;
        let curY = startY;
        for (const n of layer) {
          const sz = sizes.get(n.id)!;
          boxes[n.id] = {
            id: n.id,
            x: Math.round(curX + colWidths[c] / 2),
            y: Math.round(curY + sz.h / 2),
            w: sz.w,
            h: sz.h,
          };
          curY += sz.h + rowGap;
        }
        curX += colWidths[c] + colGap;
      });
    } else {
      const rowGap = 68;
      const colGap = 40;
      const rowHeights = layers.map((l) =>
        Math.max(52, ...l.map((n) => sizes.get(n.id)!.h)),
      );
      const rowWidths = layers.map(
        (l) =>
          l.reduce((s, n) => s + sizes.get(n.id)!.w, 0) +
          Math.max(0, l.length - 1) * colGap,
      );
      const maxW = Math.max(...rowWidths, 240);

      let curY = pad;
      layers.forEach((layer, r) => {
        const startX = pad + (maxW - rowWidths[r]) / 2;
        let curX = startX;
        for (const n of layer) {
          const sz = sizes.get(n.id)!;
          boxes[n.id] = {
            id: n.id,
            x: Math.round(curX + sz.w / 2),
            y: Math.round(curY + rowHeights[r] / 2),
            w: sz.w,
            h: sz.h,
          };
          curX += sz.w + colGap;
        }
        curY += rowHeights[r] + rowGap;
      });
    }
  }

  const groupBoxes = computeGroupBoxes(groups, nodes, boxes);

  // Normalize so minimum coordinate starts cleanly inside padding
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of Object.values(boxes)) {
    minX = Math.min(minX, b.x - b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    maxY = Math.max(maxY, b.y + b.h / 2);
  }
  for (const g of groupBoxes) {
    minX = Math.min(minX, g.x);
    minY = Math.min(minY, g.y);
    maxX = Math.max(maxX, g.x + g.w);
    maxY = Math.max(maxY, g.y + g.h);
  }

  const shiftX = Number.isFinite(minX) ? pad - minX : 0;
  const shiftY = Number.isFinite(minY) ? pad - minY : 0;

  if (shiftX !== 0 || shiftY !== 0) {
    for (const b of Object.values(boxes)) {
      b.x += shiftX;
      b.y += shiftY;
    }
    for (const g of groupBoxes) {
      g.x += shiftX;
      g.y += shiftY;
    }
  }

  const width = Math.max(420, Math.round((Number.isFinite(maxX) ? maxX - minX : 360) + pad * 2));
  const height = Math.max(200, Math.round((Number.isFinite(maxY) ? maxY - minY : 160) + pad * 2));

  return { boxes, groups: groupBoxes, width, height };
}

/**
 * Intersects a ray from box center toward target point with the node's rounded rectangle boundary.
 */
function intersectBoxBorder(
  box: NodeBox,
  targetX: number,
  targetY: number,
  margin = 4,
): { x: number; y: number } {
  const dx = targetX - box.x;
  const dy = targetY - box.y;
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
    return { x: box.x, y: box.y };
  }
  const hw = box.w / 2 + margin;
  const hh = box.h / 2 + margin;
  const tx = Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: box.x + dx * t, y: box.y + dy * t };
}

export function evalCubicBezier(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

/**
 * Computes smooth cubic Bezier curves for edges, handling self-loops and parallel opposite edges.
 */
export function computeEdgeCurve(
  edge: VisualEdge,
  boxes: Record<string, NodeBox>,
  hasReverseEdge: boolean,
  parallelIndex = 0,
): EdgeCurve | null {
  const src = boxes[edge.from];
  const dst = boxes[edge.to];
  if (!src || !dst) return null;

  // Self-loop above top edge of node
  if (edge.from === edge.to) {
    const p0 = { x: src.x - 16, y: src.y - src.h / 2 - 2 };
    const p3 = { x: src.x + 16, y: src.y - src.h / 2 - 2 };
    const loopH = 44 + parallelIndex * 16;
    const p1 = { x: src.x - 36, y: src.y - src.h / 2 - loopH };
    const p2 = { x: src.x + 36, y: src.y - src.h / 2 - loopH };
    const mid = evalCubicBezier(p0, p1, p2, p3, 0.5);
    return {
      id: edge.id,
      d: `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`,
      labelX: mid.x,
      labelY: mid.y - 8,
      p0,
      p1,
      p2,
      p3,
    };
  }

  const dx = dst.x - src.x;
  const dy = dst.y - src.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;

  const bendBase = hasReverseEdge ? 26 : 0;
  const bend = bendBase + parallelIndex * 22;

  const midCtrlX = (src.x + dst.x) / 2 + nx * bend;
  const midCtrlY = (src.y + dst.y) / 2 + ny * bend;

  const p0 = intersectBoxBorder(src, midCtrlX, midCtrlY, 3);
  const p3 = intersectBoxBorder(dst, midCtrlX, midCtrlY, 6);

  let p1: { x: number; y: number };
  let p2: { x: number; y: number };

  if (bend !== 0) {
    p1 = {
      x: p0.x + (midCtrlX - p0.x) * 0.72,
      y: p0.y + (midCtrlY - p0.y) * 0.72,
    };
    p2 = {
      x: p3.x + (midCtrlX - p3.x) * 0.72,
      y: p3.y + (midCtrlY - p3.y) * 0.72,
    };
  } else if (Math.abs(dx) >= Math.abs(dy)) {
    const c = (p3.x - p0.x) * 0.42;
    p1 = { x: p0.x + c, y: p0.y };
    p2 = { x: p3.x - c, y: p3.y };
  } else {
    const c = (p3.y - p0.y) * 0.42;
    p1 = { x: p0.x, y: p0.y + c };
    p2 = { x: p3.x, y: p3.y - c };
  }

  const mid = evalCubicBezier(p0, p1, p2, p3, 0.5);
  const mostlyVertical = Math.abs(dy) > Math.abs(dx) * 1.15;
  return {
    id: edge.id,
    d: `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`,
    labelX: mid.x,
    labelY: mostlyVertical ? mid.y : mid.y - 10,
    p0,
    p1,
    p2,
    p3,
  };
}
