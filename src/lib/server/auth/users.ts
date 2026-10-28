/**
 * Users and their linked providers (spec fase 4 §4.2, §4.4). Without email there is no automatic
 * merge: a second provider is linked by hand, while signed in.
 */
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { accounts, users } from '../db/schema.ts';
import type { ProviderId, ProviderIdentity } from './providers.ts';
import type { SessionUser } from './session.ts';

export type SignInResult =
	| { kind: 'signed-in' | 'created' | 'linked'; userId: string }
	/** The provider account belongs to another user. */
	| { kind: 'taken' }
	/** The signed-in user already has another account of this provider. */
	| { kind: 'provider-linked' };

/**
 * Signs in with a provider identity. With `current` (a session is open) the identity is linked to that
 * user instead; `fallbackName` names a new user whose provider gave no name.
 */
export async function signIn(
	db: Db,
	provider: ProviderId,
	identity: ProviderIdentity,
	current: SessionUser | null,
	fallbackName: string
): Promise<SignInResult> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ userId: accounts.userId })
			.from(accounts)
			.where(and(eq(accounts.provider, provider), eq(accounts.providerUserId, identity.id)));
		if (existing) {
			if (current && current.id !== existing.userId) return { kind: 'taken' };
			return { kind: 'signed-in', userId: existing.userId };
		}
		if (current) {
			const [other] = await tx
				.select({ provider: accounts.provider })
				.from(accounts)
				.where(and(eq(accounts.userId, current.id), eq(accounts.provider, provider)));
			if (other) return { kind: 'provider-linked' };
			await tx
				.insert(accounts)
				.values({ provider, providerUserId: identity.id, userId: current.id });
			return { kind: 'linked', userId: current.id };
		}
		const [user] = await tx
			.insert(users)
			.values({ displayName: identity.name || fallbackName })
			.returning({ id: users.id });
		await tx.insert(accounts).values({ provider, providerUserId: identity.id, userId: user.id });
		return { kind: 'created', userId: user.id };
	});
}
