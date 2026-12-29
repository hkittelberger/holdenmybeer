<!-- How far north, south, east and west I've played. -->
<script lang="ts">
	import { siteName } from './pins';
	import { placeName } from './places';
	import { farthest, type Farthest, type PublicCourse } from './public';

	let {
		courses,
		onpick
	}: { courses: PublicCourse[]; onpick: (point: Farthest, e: MouseEvent) => void } = $props();

	const points = $derived(farthest(courses));
</script>

{#if points.length}
	<section aria-label="Farthest points, US only" class="mat mt-[30px] bg-paper max-[780px]:mt-7">
		<div class="mb-[9px] flex items-baseline justify-between font-mono text-[11px] leading-[14px]">
			<h3 class="u-caps tracking-[0.14em] text-ink-faint">Farthest points played</h3>
			<span class="tracking-[0.04em] text-ink-muted">US only</span>
		</div>
		<div
			class="grid grid-cols-2 border-t border-b border-t-ink border-b-border min-[780px]:grid-cols-4"
		>
			{#each points as p (p.side)}
				<button
					type="button"
					onclick={(e) => onpick(p, e)}
					class="flex flex-col gap-[3px] border-border px-3 pt-[13px] pb-3.5 text-left hover:bg-rowhover focus-visible:-outline-offset-2 max-[780px]:odd:pl-0 max-[780px]:even:border-l max-[780px]:nth-[n+3]:border-t min-[780px]:not-first:border-l min-[780px]:not-first:pl-[22px] min-[780px]:first:pl-0"
				>
					<span class="u-caps font-mono text-[11px] leading-[14px] tracking-[0.14em] text-ink-faint"
						>{p.side}</span
					>
					<span
						class="text-[15px] leading-5 font-medium text-ink max-[780px]:text-[14px] max-[780px]:leading-[19px]"
						>{p.courses.length > 1 ? siteName(p.courses) : p.courses[0].name}</span
					>
					<span class="font-mono text-[12px] leading-4 text-ink-muted"
						>{placeName(p.courses[0])}</span
					>
				</button>
			{/each}
		</div>
	</section>
{/if}
