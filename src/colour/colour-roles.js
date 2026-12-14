// Colour roles are separate from visual styles. A role names a job; the mode config binds it to a
// palette slot. Changing a role binding touches paint only, never geometry.

export const ROLES = [
  { id: 'background', label: 'Background' },
  { id: 'foreground', label: 'Primary foreground' },
  { id: 'secondary', label: 'Secondary foreground' },
  { id: 'accent', label: 'Accent' },
  { id: 'outline', label: 'Outline' },
  { id: 'shadow', label: 'Shadow' },
  { id: 'typography', label: 'Typography' },
];

/** Node roles that bypass distribution and use a bound slot instead. */
export const NODE_ROLE_TO_BINDING = {
  secondary: 'secondary',
  accent: 'accent',
  outline: 'outline',
  shadow: 'shadow',
  typography: 'typography',
};

/** Default bindings for a palette of `n` colours, in palette order: background, primary, secondary, accent. */
export function defaultRoles(n) {
  const at = (i) => (i < n ? i : null);
  return {
    background: at(0),
    foreground: at(1) ?? at(0),
    secondary: at(2) ?? at(1) ?? at(0),
    accent: at(3) ?? at(2) ?? at(1) ?? at(0),
    outline: at(1) ?? at(0),
    shadow: at(0),
    typography: at(3) ?? at(1) ?? at(0),
  };
}

/**
 * Bind roles from an ordering of palette slots: order[0] is the background, then primary, secondary, accent.
 * Palette order, a shuffle and "make this swatch the background" are all just different orderings.
 * Returns the roles and the slots that paint elements (every slot except the background, in order).
 */
export function rolesFromOrder(order) {
  const d = defaultRoles(order.length);
  const roles = Object.fromEntries(Object.entries(d).map(([k, i]) => [k, i === null ? null : order[i]]));
  return { roles, activeSlots: order.length > 1 ? order.slice(1) : [order[0]] };
}

export function swapBackgroundForeground(roles) {
  return { ...roles, background: roles.foreground, foreground: roles.background };
}

/** Bind a role to a slot index (or null to unbind). Out-of-range indices are rejected. */
export function bindRole(roles, role, slot, paletteSize) {
  if (!ROLES.some((r) => r.id === role)) return roles;
  if (slot !== null && (!Number.isInteger(slot) || slot < 0 || slot >= paletteSize)) return roles;
  return { ...roles, [role]: slot };
}

/** Global colour replacement: every role and active slot pointing at `from` now points at `to`. */
export function replaceSlot(roles, activeSlots, from, to) {
  const r = {};
  for (const [k, v] of Object.entries(roles)) r[k] = v === from ? to : v;
  const dedup = [];
  for (const s of activeSlots.map((s) => (s === from ? to : s))) if (!dedup.includes(s)) dedup.push(s);
  return { roles: r, activeSlots: dedup };
}
