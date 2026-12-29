<script lang="ts">
	import { applyAction } from '$app/forms';
	import { goto } from '$app/navigation';
	import CourseForm from '$lib/admin/golf/CourseForm.svelte';
	import DeleteButton from '$lib/admin/golf/DeleteButton.svelte';
	import GolfPage from '$lib/admin/golf/GolfPage.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	let form = $state<CourseForm>();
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

	<DeleteButton
		label="Delete course"
		question="Delete {data.course
			.name}? It leaves the map, the list, your top 10 and your count of {data.count}."
		ondeleted={async () => {
			form?.discard();
			await goto('/admin/golf', { state: { deleted: data.course.name } });
		}}
		onother={applyAction}
	/>
</GolfPage>
