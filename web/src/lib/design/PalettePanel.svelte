<script lang="ts">
	// Preview only (see +layout.svelte): try the trial palette's roles live.
	import { onMount } from 'svelte';

	const COLOURS = ['ivory', 'sienna', 'olive', 'slate'] as const;
	const LOOKS = [
		{ id: '', name: 'Current site' },
		{ id: 'soft', name: '1. Soft ivory' },
		{ id: 'full', name: '2. Full ivory' },
		{ id: 'olive', name: '3. Olive accent' },
		{ id: 'dark', name: '4. Dark slate' }
	];
	type Role = 'page' | 'text' | 'accent' | 'second';
	type Roles = Record<Role, (typeof COLOURS)[number]>;
	const ROLES: { id: Role; name: string }[] = [
		{ id: 'page', name: 'Background' },
		{ id: 'text', name: 'Text' },
		{ id: 'accent', name: 'Accent' },
		{ id: 'second', name: 'Secondary' }
	];
	const base: Roles = { page: 'ivory', text: 'slate', accent: 'sienna', second: 'olive' };
	const PRESET: Record<string, { roles: Roles; strength: number }> = {
		'': { roles: base, strength: 38 },
		soft: { roles: base, strength: 38 },
		full: { roles: base, strength: 100 },
		olive: { roles: { ...base, accent: 'olive', second: 'sienna' }, strength: 38 },
		dark: { roles: { ...base, page: 'slate', text: 'ivory' }, strength: 100 }
	};

	let open = $state(true);
	let look = $state('soft');
	let roles = $state<Roles>({ ...base });
	let strength = $state(38);
	let ready = $state(false);

	function pick(id: string) {
		look = id;
		roles = { ...PRESET[id].roles };
		strength = PRESET[id].strength;
	}
	/** Taking a colour another role has swaps the two. */
	function assign(role: Role, colour: Roles[Role]) {
		const other = ROLES.find((r) => r.id !== role && roles[r.id] === colour);
		if (other) roles[other.id] = roles[role];
		roles[role] = colour;
		if (!look) look = 'soft';
	}

	onMount(() => {
		try {
			const saved = JSON.parse(localStorage.getItem('palette-trial') ?? 'null');
			if (saved) ({ look, roles, strength, open } = saved);
		} catch {
			/* start fresh */
		}
		ready = true;
	});
	$effect(() => {
		if (!ready) return;
		const el = document.documentElement;
		if (look) el.dataset.palette = look;
		else delete el.dataset.palette;
		for (const r of ROLES)
			if (look) el.style.setProperty(`--role-${r.id}`, `var(--wada-${roles[r.id]})`);
			else el.style.removeProperty(`--role-${r.id}`);
		if (look) el.style.setProperty('--page-strength', `${strength}%`);
		else el.style.removeProperty('--page-strength');
		localStorage.setItem('palette-trial', JSON.stringify({ look, roles, strength, open }));
	});
</script>

<!-- its own fixed colours, so it stays readable whatever is being tried -->
<aside
	aria-label="Palette trial"
	class="fixed bottom-3 left-3 z-[60] w-[216px] rounded-[4px] border border-[#999] bg-[#fff] font-sans text-[13px] text-[#222] shadow-[0_8px_28px_rgba(0,0,0,.28)]"
>
	<button
		type="button"
		aria-expanded={open}
		onclick={() => (open = !open)}
		class="flex w-full items-center justify-between px-3 py-2 font-semibold"
	>
		Try colours <span aria-hidden="true">{open ? '–' : '+'}</span>
	</button>
	{#if open}
		<div class="border-t border-[#ddd] px-3 pt-2 pb-3">
			{#each LOOKS as l (l.id)}
				<label class="flex min-h-7 cursor-pointer items-center gap-2">
					<input type="radio" name="look" checked={look === l.id} onchange={() => pick(l.id)} />
					{l.name}
				</label>
			{/each}
			{#if look}
				<div class="mt-2 space-y-1.5 border-t border-[#ddd] pt-2">
					{#each ROLES as r (r.id)}
						<div class="flex items-center justify-between" role="group" aria-label={r.name}>
							<span>{r.name}</span>
							<span class="flex gap-1">
								{#each COLOURS as c (c)}
									<button
										type="button"
										title={c}
										aria-label="{r.name}: {c}"
										aria-pressed={roles[r.id] === c}
										onclick={() => assign(r.id, c)}
										class="size-6 rounded-[3px] border-2 {roles[r.id] === c
											? 'border-[#111]'
											: 'border-transparent opacity-55'}"
										style="background:var(--wada-{c})"
									></button>
								{/each}
							</span>
						</div>
					{/each}
					<label class="block pt-1">
						Background strength {strength}%
						<input type="range" min="15" max="100" bind:value={strength} class="w-full" />
					</label>
				</div>
			{/if}
		</div>
	{/if}
</aside>
