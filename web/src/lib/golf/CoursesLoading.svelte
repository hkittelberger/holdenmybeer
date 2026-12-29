<!--
  /courses while its data is on the way, when coming from another page of the
  site. Everything has about its final height, so little moves when it arrives.
-->
<script lang="ts">
	import SectionHeader from '$lib/design/SectionHeader.svelte';
	import * as desktop from './HoleDesktop.svelte';
	import * as phone from './HolePhone.svelte';
	import MapSpace from './MapSpace.svelte';
	import { PAGE } from './filters';
	import { GOAL } from './public';

	const bar = 'block h-[11px] rounded-sm bg-border motion-safe:animate-pulse';
	const block = 'mat rounded-[3px] bg-rule motion-safe:animate-pulse';
	// uneven, like names are
	const widths = [88, 74, 60, 85, 71, 57, 82, 68, 54, 79];
</script>

{#snippet search()}
	<div aria-hidden="true" class="h-[62px] pt-5 max-[780px]:h-16">
		<div class="h-[42px] rounded-sm border border-border bg-field max-[780px]:h-11"></div>
	</div>
{/snippet}

<p role="status" class="sr-only">Loading courses</p>
<section aria-label="The goal">
	<div class="[&>div]:mb-5">
		<SectionHeader
			wide
			kicker="Section A — The goal"
			title="Play {GOAL} golf courses"
			aside="After the 13th at Augusta"
		/>
	</div>
	<div
		class="{block} max-[780px]:hidden"
		style="aspect-ratio:{desktop.width}/{desktop.height}"
	></div>
	<div class="min-[780px]:hidden">
		<div class="h-[102px]"></div>
		<div
			class="{block} mx-auto max-w-[480px]"
			style="aspect-ratio:{phone.width}/{phone.height}"
		></div>
		<div class="h-8"></div>
	</div>
	<div class="{block} mt-8 h-[191px] min-[780px]:h-[104px]"></div>
	<div class="{block} mt-8 h-[356px] min-[780px]:mt-12 min-[780px]:h-[297px]"></div>
	<div class="{block} mt-6 h-[1051px] min-[780px]:h-[514px]"></div>
</section>

<section aria-label="The map" class="mt-24 max-[780px]:mt-16">
	<SectionHeader wide kicker="Section B — The map" title="Where I’ve played" />
	<div class="mb-6">{@render search()}</div>
	<div inert><MapSpace /></div>
	<div class="{block} mt-7 h-[200px] min-[780px]:mt-[30px] min-[780px]:h-[107px]"></div>
</section>

<section aria-label="Every course" class="mt-24 max-[780px]:mt-16">
	<SectionHeader
		wide
		kicker="Section C — The courses"
		title="Every course so far"
		aside="Each opens on the map."
	/>
	{@render search()}
	<div aria-hidden="true" class="mat mt-[76px] bg-paper min-[780px]:mt-[106px]">
		{#each widths.slice(0, PAGE) as width, i (i)}
			<div
				class="grid h-[87px] grid-cols-[20px_minmax(0,1fr)_40px] items-center gap-5 px-3 even:bg-zebra min-[780px]:h-16 min-[780px]:grid-cols-[30px_minmax(0,13fr)_minmax(0,6fr)_60px_minmax(0,8fr)] min-[1180px]:h-14 min-[1180px]:grid-cols-[34px_minmax(0,33fr)_minmax(0,18fr)_minmax(0,13fr)_60px_minmax(0,22fr)]"
			>
				<span class="{bar} w-4"></span>
				<span class={bar} style="width:{width}%"></span>
				<span class="{bar} max-[1180px]:hidden" style="width:{width - 10}%"></span>
				<span class="{bar} w-4/5 max-[780px]:hidden"></span>
				<span class={bar}></span>
				<span class="{bar} max-[780px]:hidden" style="width:{i % 3 ? 45 : 80}%"></span>
			</div>
		{/each}
	</div>
</section>

<section aria-label="The wishlist" class="mt-24 max-[780px]:mt-16">
	<SectionHeader wide kicker="Section D — The wishlist" title="Still to play" />
	<div class="{block} h-[1330px] min-[780px]:h-[1780px] min-[1180px]:h-[1230px]"></div>
</section>
