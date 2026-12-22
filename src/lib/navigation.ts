/** Back-navigation target passed to a page through React Router location state. */
export interface BackLinkTarget {
  to: string;
  label: string;
}

export interface BackNavState {
  backTo: string;
  backLabel: string;
}

/** Builds location state pointing back to a page inside the app. */
export function backState(to: string, label: string): BackNavState {
  return { backTo: to, backLabel: label };
}

/** Reads a back-navigation target from location state, ignoring malformed values. */
export function readBackState(state: unknown): BackLinkTarget | null {
  if (typeof state !== 'object' || state === null) return null;
  const { backTo, backLabel } = state as Record<string, unknown>;
  if (typeof backTo !== 'string' || !backTo.startsWith('/') || backTo.startsWith('//')) return null;
  if (typeof backLabel !== 'string' || backLabel.trim() === '') return null;
  return { to: backTo, label: backLabel };
}
