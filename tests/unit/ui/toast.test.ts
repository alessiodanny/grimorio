import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastStore } from '#lib/ui/toast.svelte.ts';

describe('ToastStore', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('shows one toast at a time and queues the others', () => {
		const toasts = new ToastStore();
		toasts.show('primo');
		toasts.show('secondo', { kind: 'error' });
		expect(toasts.current?.message).toBe('primo');
		expect(toasts.current?.kind).toBe('info');
		toasts.dismiss(toasts.current!.id);
		expect(toasts.current).toMatchObject({ message: 'secondo', kind: 'error' });
		toasts.dismiss(toasts.current!.id);
		expect(toasts.current).toBeNull();
	});

	it('dismisses a toast by itself after its timeout, then shows the next one', () => {
		const toasts = new ToastStore();
		toasts.show('primo');
		toasts.show('secondo', { timeoutMs: 1000 });
		vi.advanceTimersByTime(7999);
		expect(toasts.current?.message).toBe('primo');
		vi.advanceTimersByTime(1);
		expect(toasts.current?.message).toBe('secondo');
		vi.advanceTimersByTime(1000);
		expect(toasts.current).toBeNull();
	});

	it('ignores dismissing an unknown or already gone toast', () => {
		const toasts = new ToastStore();
		toasts.show('primo');
		const { id } = toasts.current!;
		toasts.dismiss(id + 100);
		expect(toasts.current?.id).toBe(id);
		toasts.dismiss(id);
		toasts.dismiss(id);
		expect(toasts.current).toBeNull();
	});

	it('does not repeat the same message already on screen', () => {
		const toasts = new ToastStore();
		toasts.show('limite raggiunto');
		toasts.show('limite raggiunto');
		toasts.dismiss(toasts.current!.id);
		expect(toasts.current).toBeNull();
	});
});
