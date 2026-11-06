<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import * as m from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { browserPushSupport, type PushSupport } from './push-support.ts';

	/**
	 * Push on this device (spec fase 10 §7.2): the browser asks for permission only after the click,
	 * never when the site opens. On iPhone outside the home screen, how to add it instead.
	 */
	let { publicKey }: { publicKey: string } = $props();

	let support = $state<PushSupport | null>(null);
	let active = $state(false);
	let busy = $state(false);
	let problem = $state<string | null>(null);

	onMount(() => {
		support = browserPushSupport();
		if (support !== 'ok') return;
		void navigator.serviceWorker.ready
			.then((r) => r.pushManager.getSubscription())
			.then((s) => (active = !!s));
	});

	async function turnOn() {
		busy = true;
		problem = null;
		try {
			if ((await Notification.requestPermission()) !== 'granted') {
				problem = m.push_denied();
				return;
			}
			const registration = await navigator.serviceWorker.ready;
			const subscription = await registration.pushManager.subscribe({
				userVisibleOnly: true,
				// the base64url VAPID key, as the Push API takes it
				applicationServerKey: publicKey
			});
			const json = subscription.toJSON();
			const res = await fetch(resolve('/api/me/push'), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys, locale: getLocale() })
			});
			if (!res.ok) {
				await subscription.unsubscribe();
				problem = m.push_error();
				return;
			}
			active = true;
		} catch {
			problem = m.push_error();
		} finally {
			busy = false;
		}
	}

	async function turnOff() {
		busy = true;
		problem = null;
		try {
			const registration = await navigator.serviceWorker.ready;
			const subscription = await registration.pushManager.getSubscription();
			if (subscription) {
				await fetch(
					`${resolve('/api/me/push')}?endpoint=${encodeURIComponent(subscription.endpoint)}`,
					{ method: 'DELETE' }
				);
				await subscription.unsubscribe();
			}
			active = false;
		} catch {
			problem = m.push_error();
		} finally {
			busy = false;
		}
	}

	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg disabled:opacity-50';
</script>

<div class="mt-3" data-testid="push-toggle">
	{#if support === 'ios-home'}
		<p class="text-sm">{m.push_ios_home()}</p>
	{:else if support === 'unsupported'}
		<p class="text-sm text-text-2">{m.push_unsupported()}</p>
	{:else if support === 'ok'}
		{#if active}
			<button type="button" class={button} disabled={busy} onclick={turnOff}>{m.push_off()}</button>
		{:else}
			<button type="button" class={button} disabled={busy} onclick={turnOn}>{m.push_on()}</button>
		{/if}
		{#if problem}<p class="mt-2 text-sm text-danger" role="alert">{problem}</p>{/if}
	{/if}
	<p class="mt-2 text-xs text-text-2">{m.push_once_a_day()}</p>
</div>
