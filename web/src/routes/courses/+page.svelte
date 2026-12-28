<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Breadcrumbs from '$lib/components/Breadcrumbs.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import Courses from '$lib/golf/Courses.svelte';
	import CoursesLoading from '$lib/golf/CoursesLoading.svelte';

	let { data } = $props();
</script>

<Breadcrumbs
	items={[
		{ label: 'Home', href: '/' },
		{ label: 'Courses', href: '/courses' }
	]}
/>

<div class="mx-auto max-w-[1180px] px-[22px] pt-10 pb-16">
	<h1 class="sr-only">Golf courses</h1>
	<!-- already here on the first load, on its way when coming from another page -->
	{#await data.golf}
		<Seo title="Golf courses" description="My golf courses." path="/courses" />
		<CoursesLoading />
	{:then golf}
		<Courses data={golf} />
	{:catch}
		<Seo title="Golf courses" description="My golf courses." path="/courses" noindex />
		<div class="py-24 text-center" role="alert">
			<h2 class="u-caps font-display text-2xl font-bold text-ink">The courses didn’t load</h2>
			<button
				type="button"
				onclick={() => invalidateAll()}
				class="mt-5 min-h-11 rounded-sm bg-ink px-4 text-sm text-paper transition-colors duration-150 hover:bg-copper hover:text-copper-text"
				>Try again</button
			>
		</div>
	{/await}
</div>
