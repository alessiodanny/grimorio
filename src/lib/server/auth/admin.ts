/**
 * The site's owner (spec fase 8 §2): the sign-in accounts listed in `ADMIN_ACCOUNTS`, as
 * `provider:id` separated by commas (`google:1234,discord:5678`). The account, not the user id: it
 * is known before the first sign-in and the same in every database.
 */
import { and, eq, or } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { accounts } from '../db/schema.ts';

export type AdminAccount = { provider: string; id: string };

export function parseAdminAccounts(raw: string | undefined): AdminAccount[] {
	return (raw ?? '')
		.split(',')
		.map((entry) => entry.trim())
		.flatMap((entry) => {
			const at = entry.indexOf(':');
			const provider = entry.slice(0, at);
			const id = entry.slice(at + 1);
			return at > 0 && id ? [{ provider, id }] : [];
		});
}

export async function isAdmin(
	db: Db,
	userId: string | null | undefined,
	admins: AdminAccount[]
): Promise<boolean> {
	if (!userId || admins.length === 0) return false;
	const rows = await db
		.select({ userId: accounts.userId })
		.from(accounts)
		.where(
			and(
				eq(accounts.userId, userId),
				or(
					...admins.map((a) =>
						and(eq(accounts.provider, a.provider), eq(accounts.providerUserId, a.id))
					)
				)
			)
		)
		.limit(1);
	return rows.length > 0;
}
