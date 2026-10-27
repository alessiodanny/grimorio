import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	DATABASE_URL: { description: 'The database connection string.' },
	PUBLIC_SITE_URL: {
		public: true,
		// Facoltativa: senza, gli URL assoluti (SEO) usano l'origine della richiesta.
		schema: (value) => value?.trim().replace(/\/+$/, '') || undefined,
		description: 'Public base URL of the site, used for absolute links in metadata.'
	},
	CARDMARKET_AFFILIATE_PARAMS: {
		// Facoltativa: parametri di affiliazione aggiunti ai link Cardmarket (es. `referrer=tapped`).
		schema: (value) => value?.trim() || undefined,
		description: 'Affiliate query params appended to Cardmarket links.'
	},
	CARDTRADER_AFFILIATE_PARAMS: {
		schema: (value) => value?.trim() || undefined,
		description: 'Affiliate query params appended to CardTrader links.'
	},
	PUBLIC_CONTACT_EMAIL: {
		public: true,
		// Facoltativa: senza, la pagina privacy non mostra il contatto.
		schema: (value) => value?.trim() || undefined,
		description: 'Contact address shown on the privacy page.'
	}
});
