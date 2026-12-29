<script lang="ts" module>
	/** The list with one more name, unless it is there already. */
	export function withName(names: string[], text: string): string[] {
		const name = text.replace(/\s+/g, ' ').trim();
		return name && !names.some((n) => n.toLowerCase() === name.toLowerCase())
			? [...names, name]
			: names;
	}
</script>

<script lang="ts">
	import { field, formLabel, outline } from '$lib/admin/styles';

	let {
		label,
		note = '',
		names = $bindable(),
		text = $bindable(),
		suggestions = []
	}: {
		label: string;
		note?: string;
		names: string[];
		/** typed but not added yet; saving includes it */
		text: string;
		suggestions?: string[];
	} = $props();

	const id = $props.id();

	function add() {
		const known = suggestions.find((s) => s.toLowerCase() === text.trim().toLowerCase());
		names = withName(names, known ?? text);
		text = '';
	}
</script>

<div>
	<label for={id} class={formLabel}>
		<span>{label}</span>
		{#if note}<span class="tracking-normal normal-case">{note}</span>{/if}
	</label>
	<div class="flex gap-2">
		<input
			{id}
			type="text"
			autocomplete="off"
			list={suggestions.length ? `${id}-list` : undefined}
			placeholder="name"
			class={field}
			maxlength="200"
			bind:value={text}
			onkeydown={(e) => {
				if (e.key !== 'Enter') return;
				e.preventDefault();
				add();
			}}
		/>
		<button type="button" class={outline} disabled={!text.trim()} onclick={add}>Add</button>
	</div>
	{#if suggestions.length}
		<datalist id="{id}-list">
			{#each suggestions as s (s)}<option value={s}></option>{/each}
		</datalist>
	{/if}
	{#if names.length}
		<ul class="mt-2.5 flex flex-wrap gap-2">
			{#each names as n (n)}
				<li
					class="inline-flex min-h-9 items-center rounded-full border border-border-strong bg-raised pl-3.5 text-[14px] max-[780px]:min-h-11"
				>
					{n}
					<button
						type="button"
						aria-label="Remove {n}"
						onclick={() => (names = names.filter((x) => x !== n))}
						class="grid size-9 place-items-center rounded-full font-mono text-[13px] hover:text-copper max-[780px]:size-11"
						>×</button
					>
				</li>
			{/each}
		</ul>
	{/if}
</div>
