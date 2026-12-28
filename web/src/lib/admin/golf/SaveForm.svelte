<script lang="ts" generics="T">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import SaveButton from '$lib/admin/SaveButton.svelte';
	import { outline } from '$lib/admin/styles';
	import Notice from './Notice.svelte';

	let {
		value,
		save,
		note,
		onreset
	}: {
		/** what is saved, as the page has it now */
		value: T;
		/** the button: "Save order" */
		save: string;
		note: string;
		/** put this back: the value as last saved */
		onreset?: (kept: T) => void;
	} = $props();

	const now = $derived(JSON.stringify(value));
	// svelte-ignore state_referenced_locally
	let kept = $state(JSON.stringify(value));
	const changed = $derived(now !== kept);

	let busy = $state(false);
	let failed = $state('');
	let saved = $state(false);

	const submit: SubmitFunction = ({ formData, cancel }) => {
		if (busy || !changed) return cancel();
		const sent = now;
		formData.set('data', sent);
		busy = true;
		failed = '';
		return async ({ result }) => {
			if (result.type === 'success') {
				kept = sent;
				saved = true;
				await invalidateAll();
			} else
				failed =
					(result.type === 'failure' && result.data?.error) ||
					'Not saved. The connection dropped. Your changes are still here, so press Save to try again.';
			busy = false;
		};
	};

	beforeNavigate((nav) => {
		if (!changed) return;
		if (nav.willUnload || !confirm('Leave without saving your changes?')) nav.cancel();
	});
</script>

<form method="POST" use:enhance={submit} class="pt-4">
	{#if failed && changed}<div class="mb-3.5"><Notice>{failed}</Notice></div>{/if}
	<div class="flex items-center gap-x-6 gap-y-3 max-[780px]:flex-col max-[780px]:items-stretch">
		<p class="min-w-0 flex-1 text-[14px] leading-5 text-ink-muted">{note}</p>
		<div class="flex items-center gap-3">
			<span role="status" class="font-mono text-[12px] text-ink-muted empty:-mr-3"
				>{changed ? 'Not saved yet' : saved ? 'Saved ✓' : ''}</span
			>
			{#if onreset}
				<button
					type="button"
					class={outline}
					disabled={!changed || busy}
					onclick={() => {
						failed = '';
						onreset(JSON.parse(kept));
					}}>Reset</button
				>
			{/if}
			<div class="max-[780px]:flex-1 max-[780px]:[&>button]:w-full">
				<SaveButton label={save} {busy} disabled={!changed} />
			</div>
		</div>
	</div>
</form>
