<script lang="ts">
	import { applyAction } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import DeleteButton from '$lib/admin/golf/DeleteButton.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import RankingMatch, { type Matches } from '$lib/admin/golf/RankingMatch.svelte';
	import { LISTS } from '$lib/golf/rankings';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const name = $derived(`${LISTS[data.edition.list].short}, ${data.edition.edition}`);
	const saved = $derived(
		data.entries.flatMap((e): Matches => (e.courseId ? [[e.rank, e.courseId]] : []))
	);
	let match = $state<RankingMatch>();
</script>

{#snippet back()}
	<a href="/admin/golf/rankings" class="text-copper underline underline-offset-3">← All rankings</a>
{/snippet}

<GolfPage
	title={name}
	note={data.edition.newest ? 'On the site' : 'Kept for Best and Former badges'}
	crumb={{ label: 'Rankings', href: '/admin/golf/rankings' }}
	current="Rankings"
	above={back}
	add
	bare
>
	{#key data.edition.id}
		<RankingMatch
			bind:this={match}
			ranked={data.entries}
			mine={data.courses}
			known={data.known}
			{saved}
			action="?/save"
			payload={(matches) => matches}
			save="Save changes"
			onsaved={() => invalidateAll()}
		/>
	{/key}
	<DeleteButton
		label="Delete edition"
		question="Delete {name}? Its 100 ranks and their matches go, and with them any badge that comes only from this edition. Your courses stay."
		ondeleted={async () => {
			match?.discard();
			await goto('/admin/golf/rankings', { state: { deleted: name } });
		}}
		onother={applyAction}
	/>
</GolfPage>
