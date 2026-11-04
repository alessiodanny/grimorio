/** Misure dell'anteprima al passaggio del mouse (deck, tabella delle stampe): la miniatura di Scryfall. */
export const PREVIEW = { width: 144, height: 201, margin: 8 } as const;

/**
 * Bordo superiore dell'anteprima accanto a una riga: in giù dalla riga se ci sta, altrimenti in su
 * allineata al fondo della riga, mai sopra il margine.
 */
export function previewTop(
	anchor: { top: number; bottom: number },
	viewportHeight: number
): number {
	if (anchor.top + PREVIEW.height + PREVIEW.margin <= viewportHeight) return anchor.top;
	return Math.max(PREVIEW.margin, anchor.bottom - PREVIEW.height);
}
