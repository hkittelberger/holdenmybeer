<script lang="ts">
	import type { ActionResult, SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';
	import Spinner from '$lib/admin/Spinner.svelte';
	import { outline, solid } from '$lib/admin/styles';
	import Notice from './Notice.svelte';

	let {
		label,
		question,
		ondeleted,
		onother
	}: {
		/** "Delete course" */
		label: string;
		question: string;
		ondeleted: () => void | Promise<void>;
		/** a redirect */
		onother: (result: ActionResult) => void | Promise<void>;
	} = $props();

	let asking = $state(false);
	let deleting = $state(false);
	let failed = $state('');

	const remove: SubmitFunction = () => {
		deleting = true;
		failed = '';
		return async ({ result }) => {
			deleting = false;
			if (result.type === 'success') await ondeleted();
			else if (result.type === 'failure') failed = 'Not deleted. Log in again, then try again.';
			else if (result.type === 'error') failed = 'Not deleted. The connection dropped.';
			else await onother(result);
		};
	};
</script>

<!-- asks first, on the page; posts to the page's `delete` action -->
<form method="POST" action="?/delete" use:enhance={remove} class="mt-5 border-t border-rule pt-4">
	{#if asking}
		<Notice>
			<p>{question}</p>
			{#if failed}<p class="mt-1 font-semibold">{failed}</p>{/if}
			<div class="mt-3 flex gap-2">
				<button class="{solid} inline-flex items-center gap-2" disabled={deleting}>
					{#if deleting}<Spinner />Deleting…{:else}Delete it{/if}
				</button>
				<button
					type="button"
					class={outline}
					disabled={deleting}
					{@attach (b) => b.focus()}
					onclick={() => (asking = false)}>Keep it</button
				>
			</div>
		</Notice>
	{:else}
		<button type="button" class={outline} onclick={() => (asking = true)}>{label}</button>
	{/if}
</form>
