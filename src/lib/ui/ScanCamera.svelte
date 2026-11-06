<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import * as m from '#lib/paraglide/messages.js';
	import { coverCrop, photoFromFile, photoFromVideo } from '#lib/scan/image.ts';

	/**
	 * The camera of the scan (spec fase 10 parte H §3): the back camera inside the page with a
	 * card-shaped guide and a big «Scatta», never blocked by the readings in flight. It starts by
	 * itself only when the permission is already there; otherwise after «Usa la fotocamera». Photos
	 * from the device are always possible, several at once.
	 */
	let { onphoto }: { onphoto: (photo: Blob) => void } = $props();

	let video: HTMLVideoElement | undefined = $state();
	let guide: HTMLDivElement | undefined = $state();
	let stream: MediaStream | null = $state.raw(null);
	let status: 'off' | 'starting' | 'on' | 'unavailable' = $state('off');
	let flash = $state(false);
	// «Scatta» waits for the first frame: before it the video has no size and nothing to shoot
	let ready = $state(false);

	async function start() {
		if (!navigator.mediaDevices?.getUserMedia) {
			status = 'unavailable';
			return;
		}
		status = 'starting';
		try {
			const opened = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } },
				audio: false
			});
			// another app took the camera, or the phone ended it: no stale frames behind «Scatta»
			for (const track of opened.getVideoTracks()) track.addEventListener('ended', stop);
			stream = opened;
			status = 'on';
		} catch {
			status = 'unavailable';
		}
	}

	function stop() {
		stream?.getTracks().forEach((track) => track.stop());
		stream = null;
		ready = false;
		status = 'off';
	}

	$effect(() => {
		if (video && stream && status === 'on') {
			video.srcObject = stream;
			void video.play().catch(() => {});
		}
	});

	// in the background (another app, a locked phone) the camera goes off, and comes back on return
	let resume = false;
	function visibility() {
		if (document.hidden) {
			resume = status === 'on' || status === 'starting';
			if (resume) stop();
		} else if (resume) {
			resume = false;
			void start();
		}
	}

	onMount(async () => {
		document.addEventListener('visibilitychange', visibility);
		try {
			const permission = await navigator.permissions?.query({ name: 'camera' as PermissionName });
			if (permission?.state === 'granted') await start();
		} catch {
			// browsers without the camera permission query: the button is there
		}
	});
	onDestroy(() => {
		if (typeof document !== 'undefined')
			document.removeEventListener('visibilitychange', visibility);
		stop();
	});

	async function shoot() {
		if (!video || !guide || !video.videoWidth || video.paused || video.readyState < 2) return;
		const view = video.getBoundingClientRect();
		const box = guide.getBoundingClientRect();
		const crop = coverCrop(
			{ w: video.videoWidth, h: video.videoHeight },
			{ w: view.width, h: view.height },
			{ x: box.left - view.left, y: box.top - view.top, w: box.width, h: box.height }
		);
		flash = true;
		setTimeout(() => (flash = false), 150);
		onphoto(await photoFromVideo(video, crop));
	}

	async function upload(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		for (const file of [...(input.files ?? [])]) {
			try {
				onphoto(await photoFromFile(file));
			} catch {
				// a file the browser cannot open is skipped
			}
		}
		input.value = '';
	}

	const button =
		'rounded border border-accent bg-surface px-4 py-2 font-medium text-accent hover:bg-bg disabled:opacity-50';
</script>

{#if status === 'on' || status === 'starting'}
	<div
		class="relative mx-auto aspect-[3/4] max-h-[70vh] w-full max-w-md overflow-hidden rounded bg-black"
	>
		<video
			bind:this={video}
			class="h-full w-full object-cover"
			playsinline
			muted
			onplaying={() => (ready = true)}
			aria-label={m.scan_camera_label()}
		></video>
		<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
			<div
				bind:this={guide}
				class="aspect-[63/88] h-[80%] rounded-[4.5%] border-2 border-white/90 shadow-[0_0_0_100vmax_rgba(0,0,0,0.35)]"
			></div>
		</div>
		{#if flash}<div class="absolute inset-0 bg-white/40"></div>{/if}
	</div>
	<div class="mt-3 flex flex-wrap items-center justify-center gap-3">
		<button
			type="button"
			class="rounded-full bg-accent px-8 py-3 text-lg font-semibold text-bg hover:opacity-90"
			disabled={status !== 'on' || !ready}
			onclick={shoot}>{m.scan_shoot()}</button
		>
		<button type="button" class="text-sm text-text-2 underline hover:text-accent" onclick={stop}
			>{m.scan_camera_stop()}</button
		>
	</div>
{:else}
	{#if status === 'unavailable'}
		<p class="text-sm text-text-2" role="status">{m.scan_camera_unavailable()}</p>
	{/if}
	<div class="mt-2 flex flex-wrap gap-3">
		{#if status !== 'unavailable'}
			<button type="button" class={button} onclick={start}>{m.scan_camera_start()}</button>
		{/if}
	</div>
{/if}
<label class="mt-3 inline-block cursor-pointer {button}">
	{m.scan_upload()}
	<input type="file" accept="image/*" multiple class="sr-only" onchange={upload} />
</label>
