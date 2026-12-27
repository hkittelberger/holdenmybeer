<script lang="ts">
	import { applyAction, enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import type { SubmitFunction } from '@sveltejs/kit';
	import CourseForm from '$lib/admin/golf/CourseForm.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import Notice from '$lib/admin/golf/Notice.svelte';
	import Spinner from '$lib/admin/Spinner.svelte';
	import { outline, solid } from '$lib/admin/styles';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let form = $state<CourseForm>();
	let asking = $state(false);
	let deleting = $state(false);
	let failed = $state('');

	const remove: SubmitFunction = () => {
		deleting = true;
		failed = '';
		return async ({ result }) => {
			deleting = false;
			if (result.type === 'success') {
				form?.discard();
				await goto('/admin/golf', { state: { deleted: data.course.name } });
			} else if (result.type === 'failure') failed = 'Not deleted. Log in again, then try again.';
			else if (result.type === 'error') failed = 'Not deleted. The connection dropped.';
			else await applyAction(result);
		};
	};
</script>

<GolfPage
	title="Edit a course"
	crumb={{ label: 'Edit', href: `/admin/golf/${data.id}` }}
	current="Courses"
	add
>
	{#key data.id}
		<CourseForm
			bind:this={form}
			course={data.course}
			id={data.id}
			pictures={data.pictures}
			action="?/save"
			save="Save changes"
			architects={data.architects}
			paste
		/>
	{/key}

	<form method="POST" action="?/delete" use:enhance={remove} class="mt-5 border-t border-rule pt-4">
		{#if asking}
			<Notice>
				<p>
					Delete {data.course.name}? It leaves the map, the list, your top 10 and your count of
					{data.count}.
				</p>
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
			<button type="button" class={outline} onclick={() => (asking = true)}>Delete course</button>
		{/if}
	</form>
</GolfPage>
