/**
 * Compact declarative DSL for interactive concept diagrams (` ```visual ` blocks).
 *
 * Designed around three strict criteria:
 * 1. Single-shot speed: emitted inline in a single LLM response, auto-laid out client-side.
 * 2. Low token cost: 150-400 output tokens (zero React/HTML/CSS/coordinate boilerplate).
 * 3. Expressive power: `graph`, `sequence`, and `chart` views composable with `steps` & `params`.
 */

export type VisualKind = 'graph' | 'sequence' | 'chart';
export type VisualTone = 'neutral' | 'blue' | 'emerald' | 'amber' | 'violet' | 'rose';
export type GraphLayoutMode = 'lr' | 'tb' | 'grid' | 'ring';

export interface VisualParamOption {
  value: string | number;
  label: string;
}

export interface VisualParam {
  id: string;
  label: string;
  type: 'slider' | 'toggle' | 'select';
  value: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: VisualParamOption[];
}

export interface VisualMetric {
  label: string;
  expr: string | number;
  unit?: string;
  tone?: VisualTone;
  fmt?: 'int' | '1f' | '2f' | 'pct';
}

export interface VisualGroup {
  id: string;
  label: string;
  tone?: VisualTone;
}

export interface VisualNode {
  id: string;
  label: string;
  sub?: string;
  value?: string | number;
  slots?: string[];
  group?: string;
  tone?: VisualTone;
  detail?: string;
  when?: string;
}

export interface VisualEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  style?: 'solid' | 'dashed' | 'bi';
  tone?: VisualTone;
  detail?: string;
  when?: string;
}

export interface VisualPacket {
  from: string;
  to: string;
  label?: string;
  tone?: VisualTone;
}

export interface VisualNodePatch {
  label?: string;
  sub?: string;
  value?: string | number;
  slots?: string[];
  tone?: VisualTone;
}

export interface VisualGraphStep {
  title: string;
  explain: string;
  active?: string[];
  dim?: string[];
  packets?: VisualPacket[];
  patch?: Record<string, VisualNodePatch>;
}

export interface VisualGraphSpec {
  kind: 'graph';
  title: string;
  subtitle?: string;
  layout: GraphLayoutMode;
  groups: VisualGroup[];
  nodes: VisualNode[];
  edges: VisualEdge[];
  steps: VisualGraphStep[];
  params: VisualParam[];
  metrics: VisualMetric[];
}

export interface VisualSequenceActor {
  id: string;
  label: string;
  sub?: string;
  tone?: VisualTone;
  detail?: string;
}

export interface VisualSequenceMessage {
  id: string;
  from: string;
  to: string;
  label: string;
  detail?: string;
  style?: 'solid' | 'dashed' | 'lost';
  tone?: VisualTone;
  state?: Record<string, string>;
  when?: string;
}

export interface VisualSequenceSpec {
  kind: 'sequence';
  title: string;
  subtitle?: string;
  actors: VisualSequenceActor[];
  messages: VisualSequenceMessage[];
  params: VisualParam[];
  metrics: VisualMetric[];
}

export interface VisualChartAxis {
  label: string;
  min: number;
  max: number;
  unit?: string;
  samples?: number;
}

export interface VisualChartSeries {
  id: string;
  label: string;
  expr: string;
  tone?: VisualTone;
  detail?: string;
}

export interface VisualChartBar {
  id: string;
  label: string;
  expr: string | number;
  max?: number;
  unit?: string;
  tone?: VisualTone;
  detail?: string;
}

export interface VisualChartStep {
  title: string;
  explain: string;
  set?: Record<string, number | boolean | string>;
  xProbe?: number;
}

export interface VisualChartSpec {
  kind: 'chart';
  title: string;
  subtitle?: string;
  chartType: 'line' | 'bar';
  x?: VisualChartAxis;
  y?: { label?: string; min?: number; max?: number; unit?: string };
  series: VisualChartSeries[];
  bars: VisualChartBar[];
  steps: VisualChartStep[];
  params: VisualParam[];
  metrics: VisualMetric[];
}

export type VisualSpec = VisualGraphSpec | VisualSequenceSpec | VisualChartSpec;

export type ParseVisualResult =
  | { ok: true; spec: VisualSpec }
  | { ok: false; error: string };

const VALID_TONES = new Set<VisualTone>([
  'neutral',
  'blue',
  'emerald',
  'amber',
  'violet',
  'rose',
]);

const TONE_ALIASES: Record<string, VisualTone> = {
  gray: 'neutral',
  grey: 'neutral',
  zinc: 'neutral',
  default: 'neutral',
  sky: 'blue',
  cyan: 'blue',
  indigo: 'blue',
  green: 'emerald',
  teal: 'emerald',
  success: 'emerald',
  yellow: 'amber',
  orange: 'amber',
  warn: 'amber',
  warning: 'amber',
  purple: 'violet',
  pink: 'rose',
  red: 'rose',
  danger: 'rose',
  error: 'rose',
};

const MAX_NODES = 32;
const MAX_EDGES = 64;
const MAX_GROUPS = 10;
const MAX_ACTORS = 8;
const MAX_MESSAGES = 28;
const MAX_STEPS = 24;
const MAX_PARAMS = 8;
const MAX_METRICS = 6;
const MAX_SERIES = 6;
const MAX_BARS = 16;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asStr(v: unknown, maxLen = 180): string | undefined {
  if (typeof v === 'string') {
    const s = v.trim();
    return s ? s.slice(0, maxLen) : undefined;
  }
  if (typeof v === 'number' && Number.isFinite(v)) {
    return String(v);
  }
  return undefined;
}

function asNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function normalizeTone(v: unknown): VisualTone | undefined {
  if (typeof v !== 'string') return undefined;
  const k = v.trim().toLowerCase();
  if (VALID_TONES.has(k as VisualTone)) return k as VisualTone;
  return TONE_ALIASES[k];
}

/**
 * Strips single-line // comments and trailing commas outside JSON string literals.
 */
function sanitizeLooseJson(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      // Models sometimes close the key after the colon: "label:".com TLD".
      // Only repair known keys in property position, outside string values.
      if (/[{,]\s*$/.test(out)) {
        const misplaced = /^"(label|title|name|sub|detail|id|from|to):"(?=[^"\s,}\]])/.exec(input.slice(i, i + 16));
        if (misplaced) {
          out += `"${misplaced[1]}":"`;
          i += misplaced[0].length - 1;
          inString = true;
          continue;
        }
      }
      inString = true;
      out += ch;
      continue;
    }

    // Strip // line comments
    if (ch === '/' && input[i + 1] === '/') {
      while (i < input.length && input[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }

    // Strip /* block comments */
    if (ch === '/' && input[i + 1] === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }

    out += ch;
  }

  // Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, '$1').trim();
}

/**
 * Repairs unbalanced closing braces/brackets outside JSON string literals
 * (e.g., an LLM emitting an extra `}` before `]` as `}}}]}` or omitting a trailing `}`).
 * Only used as a fallback after strict and loose `JSON.parse` both fail.
 */
function repairJsonDelimiters(input: string): string {
  const stack: Array<'{' | '['> = [];
  let out = '';
  let inString = false;
  let escape = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '{' || ch === '[') {
      stack.push(ch);
      out += ch;
      continue;
    }

    if (ch === '}' || ch === ']') {
      if (stack.length === 0) {
        // Drop stray closing delimiter after root container closed
        continue;
      }
      const top = stack[stack.length - 1];
      const expected = top === '{' ? '}' : ']';
      if (ch === expected) {
        stack.pop();
        out += ch;
        continue;
      }

      // Look ahead past whitespace and repeated mismatched closers
      let j = i + 1;
      while (j < input.length && (/\s/.test(input[j]) || input[j] === ch)) {
        j += 1;
      }
      if (j < input.length && input[j] === expected) {
        // Extra stray closing delimiter immediately before the expected closer (e.g. `}}}]}`)
        continue;
      }

      const opener: '{' | '[' = ch === '}' ? '{' : '[';
      const matchIdx = stack.lastIndexOf(opener);
      if (matchIdx !== -1) {
        while (stack.length - 1 > matchIdx) {
          const inner = stack.pop()!;
          out = out.replace(/,\s*$/, '');
          out += inner === '{' ? '}' : ']';
        }
        stack.pop();
        out = out.replace(/,\s*$/, '');
        out += ch;
        continue;
      }

      // Unmatched stray closer — skip it
      continue;
    }

    out += ch;
  }

  while (stack.length > 0) {
    const unclosed = stack.pop()!;
    out = out.replace(/,\s*$/, '');
    out += unclosed === '{' ? '}' : ']';
  }

  return out.replace(/,\s*([}\]])/g, '$1').trim();
}

function parseParams(raw: unknown): VisualParam[] {
  if (!Array.isArray(raw)) return [];
  const out: VisualParam[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (out.length >= MAX_PARAMS) break;
    if (!isRecord(item)) continue;
    const id = asStr(item.id ?? item.name, 40);
    if (!id || seen.has(id)) continue;
    const label = asStr(item.label ?? id, 60) ?? id;

    let options: VisualParamOption[] | undefined;
    if (Array.isArray(item.options)) {
      const parsedOpts: VisualParamOption[] = [];
      for (const opt of item.options.slice(0, 10)) {
        if (typeof opt === 'string' || typeof opt === 'number') {
          parsedOpts.push({ value: opt, label: String(opt).slice(0, 40) });
        } else if (isRecord(opt)) {
          const ov =
            typeof opt.value === 'number' || typeof opt.value === 'string'
              ? opt.value
              : asStr(opt.id, 40);
          if (ov !== undefined) {
            parsedOpts.push({
              value: ov,
              label: asStr(opt.label ?? ov, 40) ?? String(ov),
            });
          }
        }
      }
      if (parsedOpts.length > 0) options = parsedOpts;
    }

    const rawType = asStr(item.type, 16)?.toLowerCase();
    let type: VisualParam['type'];
    if (rawType === 'toggle' || rawType === 'boolean' || rawType === 'switch') {
      type = 'toggle';
    } else if (rawType === 'select' || rawType === 'enum' || options) {
      type = 'select';
    } else if (rawType === 'slider' || rawType === 'number' || rawType === 'range') {
      type = 'slider';
    } else if (typeof item.value === 'boolean' || typeof item.default === 'boolean') {
      type = 'toggle';
    } else {
      type = 'slider';
    }

    const rawVal = item.value ?? item.default;
    if (type === 'toggle') {
      out.push({
        id,
        label,
        type: 'toggle',
        value: Boolean(rawVal),
      });
      seen.add(id);
    } else if (type === 'select' && options && options.length > 0) {
      const chosen =
        typeof rawVal === 'string' || typeof rawVal === 'number'
          ? rawVal
          : options[0].value;
      out.push({
        id,
        label,
        type: 'select',
        value: chosen,
        options,
      });
      seen.add(id);
    } else {
      const min = asNum(item.min) ?? 0;
      const maxCandidate = asNum(item.max) ?? Math.max(min + 10, 100);
      const max = maxCandidate > min ? maxCandidate : min + 10;
      const defaultNum = asNum(rawVal);
      const value =
        defaultNum !== undefined
          ? Math.min(max, Math.max(min, defaultNum))
          : min + (max - min) / 2;
      const span = max - min;
      const rawStep = asNum(item.step);
      const step =
        rawStep && rawStep > 0
          ? rawStep
          : span <= 2
            ? 0.05
            : span <= 20
              ? 0.5
              : span <= 200
                ? 1
                : Math.max(1, Math.round(span / 100));
      out.push({
        id,
        label,
        type: 'slider',
        value,
        min,
        max,
        step,
        unit: asStr(item.unit, 16),
      });
      seen.add(id);
    }
  }

  return out;
}

function parseMetrics(raw: unknown): VisualMetric[] {
  if (!Array.isArray(raw)) return [];
  const out: VisualMetric[] = [];
  for (const item of raw) {
    if (out.length >= MAX_METRICS) break;
    if (!isRecord(item)) continue;
    const label = asStr(item.label ?? item.name, 48);
    const expr =
      typeof item.expr === 'number'
        ? item.expr
        : asStr(item.expr ?? item.value, 240);
    if (!label || expr === undefined) continue;
    const rawFmt = asStr(item.fmt ?? item.format, 8);
    const fmt =
      rawFmt === 'int' || rawFmt === '1f' || rawFmt === '2f' || rawFmt === 'pct'
        ? rawFmt
        : undefined;
    out.push({
      label,
      expr,
      unit: asStr(item.unit, 16),
      tone: normalizeTone(item.tone),
      fmt,
    });
  }
  return out;
}

function parseGraphSpec(obj: Record<string, unknown>, title: string): ParseVisualResult {
  const rawNodes = Array.isArray(obj.nodes) ? obj.nodes : [];
  const nodes: VisualNode[] = [];
  const nodeIds = new Set<string>();

  for (const item of rawNodes) {
    if (nodes.length >= MAX_NODES) break;
    if (!isRecord(item)) continue;
    const id = asStr(item.id, 48);
    if (!id || nodeIds.has(id)) continue;
    const label = asStr(item.label ?? item.title ?? id, 80) ?? id;
    const slots = Array.isArray(item.slots)
      ? item.slots
          .slice(0, 8)
          .map((s) => asStr(s, 32))
          .filter((s): s is string => Boolean(s))
      : undefined;
    const rawValue = item.value;
    const value =
      typeof rawValue === 'number'
        ? rawValue
        : asStr(rawValue, 64);

    nodes.push({
      id,
      label,
      sub: asStr(item.sub ?? item.subtitle, 96),
      value,
      slots: slots && slots.length > 0 ? slots : undefined,
      group: asStr(item.group, 48),
      tone: normalizeTone(item.tone),
      detail: asStr(item.detail ?? item.desc ?? item.description, 420),
      when: asStr(item.when, 180),
    });
    nodeIds.add(id);
  }

  if (nodes.length === 0) {
    return { ok: false, error: 'Graph spec requires at least one node.' };
  }

  const rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
  const groups: VisualGroup[] = [];
  const groupIds = new Set<string>();
  for (const item of rawGroups) {
    if (groups.length >= MAX_GROUPS) break;
    if (!isRecord(item)) continue;
    const id = asStr(item.id, 48);
    if (!id || groupIds.has(id)) continue;
    groups.push({
      id,
      label: asStr(item.label ?? id, 64) ?? id,
      tone: normalizeTone(item.tone),
    });
    groupIds.add(id);
  }

  const rawEdges = Array.isArray(obj.edges)
    ? obj.edges
    : Array.isArray(obj.links)
      ? obj.links
      : [];
  const edges: VisualEdge[] = [];
  const edgeIdCounts = new Map<string, number>();

  for (const item of rawEdges) {
    if (edges.length >= MAX_EDGES) break;
    if (!isRecord(item)) continue;
    const from = asStr(item.from ?? item.source, 48);
    const to = asStr(item.to ?? item.target, 48);
    if (!from || !to || !nodeIds.has(from) || !nodeIds.has(to)) continue;

    const baseId = asStr(item.id, 64) ?? `${from}->${to}`;
    const count = edgeIdCounts.get(baseId) ?? 0;
    edgeIdCounts.set(baseId, count + 1);
    const id = count === 0 ? baseId : `${baseId}#${count + 1}`;

    const rawStyle = asStr(item.style, 16)?.toLowerCase();
    const style: VisualEdge['style'] =
      rawStyle === 'dashed' || rawStyle === 'dotted'
        ? 'dashed'
        : rawStyle === 'bi' || rawStyle === 'both' || rawStyle === 'bidirectional'
          ? 'bi'
          : 'solid';

    edges.push({
      id,
      from,
      to,
      label: asStr(item.label, 64),
      style,
      tone: normalizeTone(item.tone),
      detail: asStr(item.detail ?? item.desc, 360),
      when: asStr(item.when, 180),
    });
  }

  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps: VisualGraphStep[] = [];
  for (const item of rawSteps) {
    if (steps.length >= MAX_STEPS) break;
    if (!isRecord(item)) continue;
    const stepTitle = asStr(item.title ?? item.label, 96);
    const explain = asStr(item.explain ?? item.detail ?? item.desc, 420) ?? '';
    if (!stepTitle && !explain) continue;

    const active = Array.isArray(item.active)
      ? item.active
          .map((a) => asStr(a, 64))
          .filter((a): a is string => Boolean(a))
      : undefined;
    const dim = Array.isArray(item.dim)
      ? item.dim
          .map((d) => asStr(d, 64))
          .filter((d): d is string => Boolean(d))
      : undefined;

    const rawPackets = Array.isArray(item.packets)
      ? item.packets
      : isRecord(item.packet)
        ? [item.packet]
        : Array.isArray(item.packet)
          ? item.packet
          : [];
    const packets: VisualPacket[] = [];
    for (const p of rawPackets.slice(0, 6)) {
      if (!isRecord(p)) continue;
      const pFrom = asStr(p.from, 48);
      const pTo = asStr(p.to, 48);
      if (pFrom && pTo && nodeIds.has(pFrom) && nodeIds.has(pTo)) {
        packets.push({
          from: pFrom,
          to: pTo,
          label: asStr(p.label, 48),
          tone: normalizeTone(p.tone),
        });
      }
    }

    let patch: Record<string, VisualNodePatch> | undefined;
    if (isRecord(item.patch)) {
      const parsedPatch: Record<string, VisualNodePatch> = {};
      for (const [nodeId, rawP] of Object.entries(item.patch)) {
        if (!nodeIds.has(nodeId) || !isRecord(rawP)) continue;
        const slots = Array.isArray(rawP.slots)
          ? rawP.slots
              .slice(0, 8)
              .map((s) => asStr(s, 32))
              .filter((s): s is string => Boolean(s))
          : undefined;
        const val =
          typeof rawP.value === 'number' ? rawP.value : asStr(rawP.value, 64);
        parsedPatch[nodeId] = {
          ...(asStr(rawP.label, 80) !== undefined ? { label: asStr(rawP.label, 80) } : {}),
          ...(asStr(rawP.sub, 96) !== undefined ? { sub: asStr(rawP.sub, 96) } : {}),
          ...(val !== undefined ? { value: val } : {}),
          ...(slots ? { slots } : {}),
          ...(normalizeTone(rawP.tone) ? { tone: normalizeTone(rawP.tone) } : {}),
        };
      }
      if (Object.keys(parsedPatch).length > 0) patch = parsedPatch;
    }

    steps.push({
      title: stepTitle ?? `Step ${steps.length + 1}`,
      explain,
      active,
      dim,
      packets: packets.length > 0 ? packets : undefined,
      patch,
    });
  }

  const rawLayout = asStr(obj.layout ?? obj.dir ?? obj.direction, 16)?.toLowerCase();
  const layout: GraphLayoutMode =
    rawLayout === 'tb' || rawLayout === 'td' || rawLayout === 'vertical'
      ? 'tb'
      : rawLayout === 'grid'
        ? 'grid'
        : rawLayout === 'ring' || rawLayout === 'circle' || rawLayout === 'radial'
          ? 'ring'
          : 'lr';

  return {
    ok: true,
    spec: {
      kind: 'graph',
      title,
      subtitle: asStr(obj.subtitle ?? obj.summary, 160),
      layout,
      groups,
      nodes,
      edges,
      steps,
      params: parseParams(obj.params),
      metrics: parseMetrics(obj.metrics),
    },
  };
}

function parseSequenceSpec(obj: Record<string, unknown>, title: string): ParseVisualResult {
  const rawActors = Array.isArray(obj.actors)
    ? obj.actors
    : Array.isArray(obj.participants)
      ? obj.participants
      : [];
  const actors: VisualSequenceActor[] = [];
  const actorIds = new Set<string>();

  for (const item of rawActors) {
    if (actors.length >= MAX_ACTORS) break;
    if (typeof item === 'string') {
      const id = item.trim().slice(0, 48);
      if (id && !actorIds.has(id)) {
        actors.push({ id, label: id });
        actorIds.add(id);
      }
      continue;
    }
    if (!isRecord(item)) continue;
    const id = asStr(item.id, 48);
    if (!id || actorIds.has(id)) continue;
    actors.push({
      id,
      label: asStr(item.label ?? item.name ?? id, 64) ?? id,
      sub: asStr(item.sub ?? item.role, 64),
      tone: normalizeTone(item.tone),
      detail: asStr(item.detail ?? item.desc, 360),
    });
    actorIds.add(id);
  }

  const rawMessages = Array.isArray(obj.messages)
    ? obj.messages
    : Array.isArray(obj.steps)
      ? obj.steps
      : [];
  const messages: VisualSequenceMessage[] = [];

  for (let i = 0; i < rawMessages.length && messages.length < MAX_MESSAGES; i++) {
    const item = rawMessages[i];
    if (!isRecord(item)) continue;
    const from = asStr(item.from ?? item.source, 48);
    const to = asStr(item.to ?? item.target, 48);
    const label = asStr(item.label ?? item.title, 120);
    if (!from || !to || !label) continue;

    // Auto-create actors if model referenced one without declaring it
    for (const ref of [from, to]) {
      if (!actorIds.has(ref) && actors.length < MAX_ACTORS) {
        actors.push({ id: ref, label: ref });
        actorIds.add(ref);
      }
    }
    if (!actorIds.has(from) || !actorIds.has(to)) continue;

    const rawStyle = asStr(item.style, 16)?.toLowerCase();
    const style: VisualSequenceMessage['style'] =
      rawStyle === 'dashed' || rawStyle === 'dotted'
        ? 'dashed'
        : rawStyle === 'lost' || rawStyle === 'drop' || rawStyle === 'dropped'
          ? 'lost'
          : 'solid';

    let state: Record<string, string> | undefined;
    if (isRecord(item.state)) {
      const parsedState: Record<string, string> = {};
      for (const [k, v] of Object.entries(item.state)) {
        const sv = asStr(v, 48);
        if (actorIds.has(k) && sv) parsedState[k] = sv;
      }
      if (Object.keys(parsedState).length > 0) state = parsedState;
    }

    messages.push({
      id: asStr(item.id, 48) ?? `m-${i}`,
      from,
      to,
      label,
      detail: asStr(item.detail ?? item.explain ?? item.desc, 420),
      style,
      tone: normalizeTone(item.tone),
      state,
      when: asStr(item.when, 180),
    });
  }

  if (actors.length < 1 || messages.length === 0) {
    return {
      ok: false,
      error: 'Sequence spec requires at least 1 actor and 1 message.',
    };
  }

  return {
    ok: true,
    spec: {
      kind: 'sequence',
      title,
      subtitle: asStr(obj.subtitle ?? obj.summary, 160),
      actors,
      messages,
      params: parseParams(obj.params),
      metrics: parseMetrics(obj.metrics),
    },
  };
}

function parseChartSpec(obj: Record<string, unknown>, title: string): ParseVisualResult {
  const rawBars = Array.isArray(obj.bars) ? obj.bars : [];
  const rawSeries = Array.isArray(obj.series) ? obj.series : [];
  const rawType = asStr(obj.chartType ?? obj.mode, 16)?.toLowerCase();
  const chartType: 'line' | 'bar' =
    rawType === 'bar' || (rawType !== 'line' && rawBars.length > 0 && rawSeries.length === 0)
      ? 'bar'
      : 'line';

  const series: VisualChartSeries[] = [];
  for (let i = 0; i < rawSeries.length && series.length < MAX_SERIES; i++) {
    const item = rawSeries[i];
    if (!isRecord(item)) continue;
    const label = asStr(item.label ?? item.name, 64);
    const expr = asStr(item.expr ?? item.fn ?? item.y, 240);
    if (!label || !expr) continue;
    series.push({
      id: asStr(item.id, 40) ?? `s-${i}`,
      label,
      expr,
      tone: normalizeTone(item.tone),
      detail: asStr(item.detail ?? item.desc, 320),
    });
  }

  const bars: VisualChartBar[] = [];
  for (let i = 0; i < rawBars.length && bars.length < MAX_BARS; i++) {
    const item = rawBars[i];
    if (!isRecord(item)) continue;
    const label = asStr(item.label ?? item.name, 64);
    const expr =
      typeof item.expr === 'number'
        ? item.expr
        : typeof item.value === 'number'
          ? item.value
          : asStr(item.expr ?? item.value, 240);
    if (!label || expr === undefined) continue;
    bars.push({
      id: asStr(item.id, 40) ?? `b-${i}`,
      label,
      expr,
      max: asNum(item.max),
      unit: asStr(item.unit, 16),
      tone: normalizeTone(item.tone),
      detail: asStr(item.detail ?? item.desc, 320),
    });
  }

  let x: VisualChartAxis | undefined;
  if (isRecord(obj.x)) {
    const min = asNum(obj.x.min) ?? 0;
    const maxCandidate = asNum(obj.x.max) ?? min + 10;
    const max = maxCandidate > min ? maxCandidate : min + 10;
    const rawSamples = asNum(obj.x.samples);
    x = {
      label: asStr(obj.x.label, 48) ?? 'x',
      min,
      max,
      unit: asStr(obj.x.unit, 16),
      samples: rawSamples
        ? Math.min(120, Math.max(12, Math.round(rawSamples)))
        : 60,
    };
  } else if (chartType === 'line') {
    x = { label: 'x', min: 1, max: 16, samples: 60 };
  }

  let y: VisualChartSpec['y'];
  if (isRecord(obj.y)) {
    y = {
      label: asStr(obj.y.label, 48),
      min: asNum(obj.y.min),
      max: asNum(obj.y.max),
      unit: asStr(obj.y.unit, 16),
    };
  }

  const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
  const steps: VisualChartStep[] = [];
  for (const item of rawSteps) {
    if (steps.length >= MAX_STEPS) break;
    if (!isRecord(item)) continue;
    const stepTitle = asStr(item.title ?? item.label, 96);
    const explain = asStr(item.explain ?? item.detail ?? item.desc, 420) ?? '';
    if (!stepTitle && !explain) continue;

    let set: Record<string, number | boolean | string> | undefined;
    if (isRecord(item.set)) {
      const parsedSet: Record<string, number | boolean | string> = {};
      for (const [k, v] of Object.entries(item.set)) {
        if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
          parsedSet[k] = v;
        }
      }
      if (Object.keys(parsedSet).length > 0) set = parsedSet;
    }

    steps.push({
      title: stepTitle ?? `Step ${steps.length + 1}`,
      explain,
      set,
      xProbe: asNum(item.xProbe),
    });
  }

  if (chartType === 'line' && series.length === 0) {
    return { ok: false, error: 'Line chart spec requires at least one series.' };
  }
  if (chartType === 'bar' && bars.length === 0) {
    return { ok: false, error: 'Bar chart spec requires at least one bar.' };
  }

  return {
    ok: true,
    spec: {
      kind: 'chart',
      title,
      subtitle: asStr(obj.subtitle ?? obj.summary, 160),
      chartType,
      x,
      y,
      series,
      bars,
      steps,
      params: parseParams(obj.params),
      metrics: parseMetrics(obj.metrics),
    },
  };
}

/**
 * Tolerantly parses and validates a raw ` ```visual ` JSON payload.
 */
export function parseVisualSpec(raw: string): ParseVisualResult {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Empty visual diagram payload.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const loose = sanitizeLooseJson(cleaned);
    try {
      parsed = JSON.parse(loose);
    } catch (looseErr) {
      try {
        parsed = JSON.parse(repairJsonDelimiters(loose));
      } catch {
        return {
          ok: false,
          error: `Invalid visual JSON: ${looseErr instanceof Error ? looseErr.message : String(looseErr)}`,
        };
      }
    }
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Visual spec must be a JSON object.' };
  }

  const rawKind = asStr(parsed.kind ?? parsed.type, 24)?.toLowerCase();
  let kind: VisualKind | null = null;
  if (rawKind === 'graph' || rawKind === 'flow' || rawKind === 'state' || rawKind === 'dag') {
    kind = 'graph';
  } else if (rawKind === 'sequence' || rawKind === 'protocol' || rawKind === 'timeline') {
    kind = 'sequence';
  } else if (rawKind === 'chart' || rawKind === 'plot' || rawKind === 'bar' || rawKind === 'line') {
    kind = 'chart';
  } else if (Array.isArray(parsed.actors) || Array.isArray(parsed.messages)) {
    kind = 'sequence';
  } else if (Array.isArray(parsed.series) || Array.isArray(parsed.bars)) {
    kind = 'chart';
  } else if (Array.isArray(parsed.nodes)) {
    kind = 'graph';
  }

  if (!kind) {
    return { ok: false, error: 'Unsupported or missing visual "kind" (expected graph, sequence, or chart).' };
  }

  const title = asStr(parsed.title ?? parsed.name, 96) ?? 'Interactive Diagram';

  if (kind === 'graph') return parseGraphSpec(parsed, title);
  if (kind === 'sequence') return parseSequenceSpec(parsed, title);
  return parseChartSpec(parsed, title);
}

/**
 * Best-effort extraction of title & kind from an incomplete streaming `visual` JSON block
 * so the loading skeleton card can immediately show what is being built.
 */
export function extractStreamingVisualMeta(partial: string): {
  kind?: VisualKind;
  title?: string;
} {
  const kindMatch = /"(?:kind|type)"\s*:\s*"(graph|flow|state|dag|sequence|protocol|timeline|chart|plot|bar|line)"/i.exec(
    partial,
  );
  const titleMatch = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(partial);

  let kind: VisualKind | undefined;
  if (kindMatch) {
    const k = kindMatch[1].toLowerCase();
    if (k === 'sequence' || k === 'protocol' || k === 'timeline') kind = 'sequence';
    else if (k === 'chart' || k === 'plot' || k === 'bar' || k === 'line') kind = 'chart';
    else kind = 'graph';
  }

  let title: string | undefined;
  if (titleMatch) {
    try {
      title = JSON.parse(`"${titleMatch[1]}"`) as string;
    } catch {
      title = titleMatch[1];
    }
  }

  return { kind, title };
}
