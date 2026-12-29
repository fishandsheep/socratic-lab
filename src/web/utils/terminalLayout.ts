export type SplitDirection = 'vertical' | 'horizontal';

export type TerminalLayoutNode =
  | { type: 'pane'; id: string }
  | {
      type: 'split';
      id: string;
      direction: SplitDirection;
      ratio: number;
      first: TerminalLayoutNode;
      second: TerminalLayoutNode;
    };

export const MAX_TERMINAL_PANES = 4;
export const MIN_SPLIT_RATIO = 0.18;
export const MAX_SPLIT_RATIO = 0.82;

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
}

export function listPaneIds(node: TerminalLayoutNode): string[] {
  if (node.type === 'pane') return [node.id];
  return [...listPaneIds(node.first), ...listPaneIds(node.second)];
}

export function splitPaneNode(
  root: TerminalLayoutNode,
  targetPaneId: string,
  newPaneId: string,
  direction: SplitDirection,
  splitId: string,
  initialRatio = 0.5,
): TerminalLayoutNode {
  if (root.type === 'pane') {
    if (root.id !== targetPaneId) return root;
    return {
      type: 'split',
      id: splitId,
      direction,
      ratio: clampSplitRatio(initialRatio),
      first: root,
      second: { type: 'pane', id: newPaneId },
    };
  }

  const nextFirst = splitPaneNode(
    root.first,
    targetPaneId,
    newPaneId,
    direction,
    splitId,
    initialRatio,
  );
  if (nextFirst !== root.first) {
    return { ...root, first: nextFirst };
  }

  const nextSecond = splitPaneNode(
    root.second,
    targetPaneId,
    newPaneId,
    direction,
    splitId,
    initialRatio,
  );
  if (nextSecond !== root.second) {
    return { ...root, second: nextSecond };
  }

  return root;
}

export function removePaneNode(
  root: TerminalLayoutNode,
  paneId: string,
): TerminalLayoutNode | null {
  if (root.type === 'pane') {
    return root.id === paneId ? null : root;
  }

  const nextFirst = removePaneNode(root.first, paneId);
  if (nextFirst === null) {
    return root.second;
  }

  const nextSecond = removePaneNode(root.second, paneId);
  if (nextSecond === null) {
    return root.first;
  }

  if (nextFirst === root.first && nextSecond === root.second) {
    return root;
  }

  return {
    ...root,
    first: nextFirst,
    second: nextSecond,
  };
}

export function updateSplitRatio(
  root: TerminalLayoutNode,
  splitId: string,
  ratio: number,
): TerminalLayoutNode {
  if (root.type === 'pane') return root;
  if (root.id === splitId) {
    return { ...root, ratio: clampSplitRatio(ratio) };
  }

  const nextFirst = updateSplitRatio(root.first, splitId, ratio);
  if (nextFirst !== root.first) {
    return { ...root, first: nextFirst };
  }

  const nextSecond = updateSplitRatio(root.second, splitId, ratio);
  if (nextSecond !== root.second) {
    return { ...root, second: nextSecond };
  }

  return root;
}

export function getNextActivePaneId(
  root: TerminalLayoutNode,
  removedPaneId: string,
): string | null {
  const ids = listPaneIds(root);
  const idx = ids.indexOf(removedPaneId);
  if (idx === -1) return ids[0] ?? null;
  const remaining = ids.filter((id) => id !== removedPaneId);
  if (remaining.length === 0) return null;
  return remaining[Math.max(0, idx - 1)] ?? remaining[0];
}
