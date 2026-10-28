import { nlEnabled } from '#lib/server/nl/instance.ts';
import type { LayoutServerLoad } from './$types';

/** Dati di tutte le pagine: se la ricerca in linguaggio naturale è accesa (l'interruttore c'è solo allora). */
export const load: LayoutServerLoad = () => ({ nlEnabled: nlEnabled() });
