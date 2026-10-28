// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			message: string;
			/** Codice dell'errore inatteso, uguale nel log del server e nella pagina d'errore. */
			id?: string;
		}
		/** Utente della sessione (fase 4), messo da `createSessionHandle`; `null` senza sessione. */
		interface Locals {
			user: import('#lib/server/auth/session.ts').SessionUser | null;
			/** Id (hash) della sessione corrente, per uscire. */
			sessionId: string | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
