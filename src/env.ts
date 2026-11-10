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
	// Ricerca in linguaggio naturale (fase 3): spenta senza chiave e modello; vedi src/lib/server/nl/config.ts.
	ANTHROPIC_API_KEY: {
		schema: (value) => value?.trim() || undefined,
		description: 'Anthropic API key for the natural-language search.'
	},
	NL_MODEL: {
		schema: (value) => value?.trim() || undefined,
		description: 'Claude model that translates phrases into queries.'
	},
	NL_EFFORT: {
		schema: (value) => value?.trim() || undefined,
		description: 'Effort of the translation: low, medium or high.'
	},
	NL_RATE_LIMIT_PER_HOUR: {
		schema: (value) => value?.trim() || undefined,
		description: 'New translations per IP per hour.'
	},
	NL_DAILY_BUDGET_USD: {
		schema: (value) => value?.trim() || undefined,
		description: 'Daily spend cap of the natural-language search, in USD.'
	},
	// Scansione delle carte (fase 10 parte H): stessa chiave; vedi src/lib/server/scan/config.ts.
	SCAN_MODEL: {
		schema: (value) => value?.trim() || undefined,
		description: 'Claude model that reads the card photos.'
	},
	SCAN_EFFORT: {
		schema: (value) => value?.trim() || undefined,
		description: 'Effort of the card reading: low, medium or high.'
	},
	SCAN_DAILY_BUDGET_USD: {
		schema: (value) => value?.trim() || undefined,
		description: 'Daily spend cap of the card scan, in USD.'
	},
	TAPPED_FAKE_TRANSLATOR: {
		// Solo per gli e2e: con "1" la ricerca in linguaggio naturale usa un traduttore finto, senza rete.
		schema: (value) => value?.trim() || undefined,
		description: 'Tests only: "1" uses the fake natural-language translator.'
	},
	// Accesso (fase 4): un provider compare solo con id e segreto; vedi src/lib/server/auth/config.ts.
	GOOGLE_CLIENT_ID: {
		schema: (value) => value?.trim() || undefined,
		description: 'OAuth client id of the Google sign-in.'
	},
	GOOGLE_CLIENT_SECRET: {
		schema: (value) => value?.trim() || undefined,
		description: 'OAuth client secret of the Google sign-in.'
	},
	DISCORD_CLIENT_ID: {
		schema: (value) => value?.trim() || undefined,
		description: 'OAuth client id of the Discord sign-in.'
	},
	DISCORD_CLIENT_SECRET: {
		schema: (value) => value?.trim() || undefined,
		description: 'OAuth client secret of the Discord sign-in.'
	},
	TAPPED_FAKE_OAUTH: {
		// Solo per i test: con "1" compare un provider finto che accetta qualsiasi nome, senza rete.
		schema: (value) => value?.trim() || undefined,
		description: 'Tests only: "1" enables the fake sign-in provider.'
	},
	TAPPED_API_LIMIT_PER_MINUTE: {
		// Solo per gli e2e: tutti i worker arrivano da 127.0.0.1, un solo IP per l'intera suite.
		schema: (value) => value?.trim() || undefined,
		description: 'Tests only: API requests per IP per minute (default 120).'
	},
	// Proposte (fase 8): gli account del proprietario, `provider:id` separati da virgole; vedi src/lib/server/auth/admin.ts.
	ADMIN_ACCOUNTS: {
		schema: (value) => value?.trim() || undefined,
		description: 'Sign-in accounts of the site owner, as provider:id separated by commas.'
	},
	// Notifiche push (fase 10 §7.2): la pagina dell'account usa la chiave pubblica; senza, le push sono spente.
	VAPID_PUBLIC_KEY: {
		schema: (value) => value?.trim() || undefined,
		description: 'Public VAPID key for Web Push notifications; push is off without it.'
	},
	PUBLIC_CONTACT_EMAIL: {
		public: true,
		// Facoltativa: senza, la pagina privacy non mostra il contatto.
		schema: (value) => value?.trim() || undefined,
		description: 'Contact address shown on the privacy page.'
	}
});
