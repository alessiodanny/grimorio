import { describe, expect, it, vi } from 'vitest';
import { openAlerts } from '../../../src/lib/alerts/sw-click.ts';

/** A window of the installed site, as the service worker sees it. */
const win = (url: string) => ({
	url,
	navigate: vi.fn(async (to: string) => ({ ...win(to) })),
	focus: vi.fn(async function (this: unknown) {
		return this;
	})
});

describe('openAlerts (fase 10 §7.2: tapping the push)', () => {
	it("a window already on the alert centre is reloaded, not just focused: tonight's alerts show", async () => {
		const open = win('https://tapped.example/it/notifications');
		const openWindow = vi.fn();
		await openAlerts([open], 'https://tapped.example/it/notifications', openWindow);
		expect(open.navigate).toHaveBeenCalledWith('https://tapped.example/it/notifications');
		expect(openWindow).not.toHaveBeenCalled();
	});

	it('another window of the site goes to the alert centre; no window: a new one', async () => {
		const other = win('https://tapped.example/it/collection');
		await openAlerts([other], 'https://tapped.example/it/notifications', vi.fn());
		expect(other.navigate).toHaveBeenCalledWith('https://tapped.example/it/notifications');
		const openWindow = vi.fn();
		await openAlerts([], 'https://tapped.example/it/notifications', openWindow);
		expect(openWindow).toHaveBeenCalledWith('https://tapped.example/it/notifications');
	});
});
