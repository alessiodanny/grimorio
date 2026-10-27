import { PUBLIC_SITE_URL } from '$app/env/public';
import { page } from '$app/state';

/** Base degli URL assoluti dei metadati: `PUBLIC_SITE_URL` o, se manca, l'origine della richiesta. Solo dentro un componente. */
export const siteOrigin = (): string => PUBLIC_SITE_URL ?? page.url.origin;
