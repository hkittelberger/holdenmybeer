<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Spinner from '$lib/admin/Spinner.svelte';
	import { formLabel, outline } from '$lib/admin/styles';
	import Switch from '$lib/design/Switch.svelte';
	import { photoUrl } from '$lib/golf/course';
	import { fetchAerial } from './aerial';
	import Notice from './Notice.svelte';

	let {
		id,
		saved,
		inUs,
		moved,
		hidden = $bindable()
	}: {
		id: number;
		saved: string | null;
		inUs: boolean;
		/** the pin was changed and not saved yet */
		moved: boolean;
		hidden: boolean;
	} = $props();

	let busy = $state(false);
	let problem = $state('');

	/** Also called after a save that moved the pin. */
	export async function refresh() {
		if (busy) return;
		busy = true;
		problem = '';
		try {
			await fetchAerial(id);
			await invalidateAll();
		} catch (e) {
			problem = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<div role="group" aria-label="Aerial view">
	<span class={formLabel}>Aerial view</span>
	{#if !inUs}
		<p class="text-[14px] text-ink-muted">Only courses in the US have one.</p>
	{:else}
		{#if saved && !moved}
			<div class="relative overflow-hidden rounded-sm">
				<img
					src={photoUrl(saved)}
					alt="The course from above"
					width="816"
					height="360"
					class="block h-auto w-full transition-opacity {hidden ? 'opacity-35' : ''}"
				/>
				<span
					class="absolute right-1.5 bottom-1.5 rounded-sm bg-raised/85 px-1.5 text-[11px] leading-[17px]"
					>Aerial: USGS</span
				>
			</div>
		{:else}
			<p
				role="status"
				class="flex min-h-[76px] items-center gap-2.5 rounded-sm border border-dashed border-border-strong px-4 text-[14px]"
			>
				{#if busy}<Spinner />Fetching the aerial view…
				{:else if moved}Fetched for the new pin after you save.
				{:else}None yet.{/if}
			</p>
		{/if}
		{#if problem}<div class="mt-2.5"><Notice>{problem}</Notice></div>{/if}
		<div class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
			<Switch label="Hide it on the map" bind:checked={hidden} />
			{#if !saved && !moved && !busy}
				<button type="button" class={outline} onclick={refresh}>Try again</button>
			{/if}
		</div>
		<p class="mt-1 text-[13px] leading-[18px] text-ink-muted">
			Used when there is no photo. Hidden, the state’s outline shows instead.
		</p>
	{/if}
</div>
