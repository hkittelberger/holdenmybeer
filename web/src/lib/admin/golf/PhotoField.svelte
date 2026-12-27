<script lang="ts" module>
	/** What saving will do: nothing, take the photo away, or store this one. */
	export type PhotoChange = null | 'remove' | { file: Blob; url: string };
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import Spinner from '$lib/admin/Spinner.svelte';
	import { formLabel, outline } from '$lib/admin/styles';
	import { photoUrl } from '$lib/golf/course';
	import Notice from './Notice.svelte';

	let { saved, change = $bindable() }: { saved: string | null; change: PhotoChange } = $props();

	let input: HTMLInputElement;
	let working = $state(false);
	let problem = $state('');
	let over = $state(false);

	const shown = $derived(
		change === 'remove' ? null : change ? change.url : saved ? photoUrl(saved) : null
	);

	let gone = false;
	onDestroy(() => (gone = true));

	/** A `blob:` address would be shorter, but the security policy only allows `data:`. */
	const preview = (file: Blob) =>
		new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = () => reject(new Error('That photo couldn’t be read.'));
			reader.readAsDataURL(file);
		});

	async function choose(file: File | undefined) {
		if (!file || working) return;
		working = true;
		problem = '';
		try {
			const { shrinkPhoto } = await import('$lib/golf/shrink-photo');
			const small = await shrinkPhoto(file);
			const url = await preview(small);
			if (!gone) change = { file: small, url };
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			working = false;
			input.value = '';
		}
	}
</script>

<div role="group" aria-label="Photo">
	<span class={formLabel}>Photo</span>
	<input
		bind:this={input}
		type="file"
		accept="image/jpeg,image/png,image/webp"
		aria-label="Photo file"
		class="hidden"
		onchange={() => choose(input.files?.[0])}
	/>
	{#if shown}
		<img
			src={shown}
			alt="The course, as chosen"
			class="block h-[124px] w-full rounded-sm object-cover max-[780px]:h-[148px]"
		/>
		<div class="mt-2.5 flex items-center gap-2">
			<button type="button" class={outline} disabled={working} onclick={() => input.click()}
				>Replace</button
			>
			<button
				type="button"
				class={outline}
				disabled={working}
				onclick={() => {
					change = saved ? 'remove' : null;
					problem = '';
				}}>Remove</button
			>
			{#if working}<Spinner />{/if}
		</div>
	{:else}
		<button
			type="button"
			disabled={working}
			onclick={() => input.click()}
			ondragover={(e) => {
				e.preventDefault();
				over = true;
			}}
			ondragleave={() => (over = false)}
			ondrop={(e) => {
				e.preventDefault();
				over = false;
				choose(e.dataTransfer?.files[0]);
			}}
			class="flex h-[124px] w-full items-center justify-center gap-2.5 rounded-sm border border-dashed bg-paper text-[15px] hover:border-copper {over
				? 'border-copper'
				: 'border-border-strong'}"
		>
			{#if working}<Spinner />Making it smaller…{:else}Choose a photo, or drop one here{/if}
		</button>
	{/if}
	{#if problem}<div class="mt-2.5"><Notice>{problem}</Notice></div>{/if}
	<p class="mt-2 text-[13px] leading-[18px] text-ink-muted">
		Location and time are stripped from the file before it uploads.
	</p>
</div>
