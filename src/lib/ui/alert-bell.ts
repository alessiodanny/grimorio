/** The number on the bell (spec fase 10 §7.1): nothing at 0, «9+» over 9. */
export const badgeText = (count: number): string | null =>
	count <= 0 ? null : count > 9 ? '9+' : String(count);
