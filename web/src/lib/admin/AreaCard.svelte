<script lang="ts">
	import { solid } from './styles';

	let {
		title,
		note,
		add,
		rows
	}: {
		title: string;
		note: string;
		add: { label: string; href: string };
		rows: { label: string; note: string; href: string; count?: string | number }[];
	} = $props();
</script>

<section class="mat rounded-card border border-border bg-raised">
	<div class="p-5 max-[780px]:p-4">
		<h2
			class="u-caps font-display text-[21px] leading-6 font-bold"
			style="font-variation-settings:'wdth' 116"
		>
			{title}
		</h2>
		<p class="mt-1.5 font-mono text-[12px] leading-[18px] text-ink-muted">{note}</p>
		<a
			href={add.href}
			class="{solid} mt-3.5 inline-flex items-center justify-center max-[780px]:w-full"
			>{add.label}</a
		>
	</div>
	<ul>
		{#each rows as r (r.label)}
			<li class="border-t border-rule">
				<a
					href={r.href}
					class="flex min-h-[57px] items-center gap-3.5 px-5 py-2 hover:bg-rowhover focus-visible:-outline-offset-2 max-[780px]:px-4"
				>
					<span class="min-w-0 flex-1">
						<span class="block text-[15px] leading-5">{r.label}</span>
						<span class="block text-[13px] leading-[19px] text-ink-muted">{r.note}</span>
					</span>
					<span class="font-mono text-[13px] whitespace-nowrap">{r.count ?? ''}</span>
					<span aria-hidden="true" class="font-mono text-[13px] text-ink-muted">→</span>
				</a>
			</li>
		{/each}
	</ul>
</section>
