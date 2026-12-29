<script lang="ts">
	import { field, formLabel, outline } from '$lib/admin/styles';
	import { parseCoordinates } from '$lib/golf/course';

	let { onplace }: { onplace: (at: { lat: number; lng: number }) => void } = $props();

	const id = $props.id();
	let text = $state('');
	let problem = $state('');

	function place() {
		problem = '';
		if (!text.trim()) return;
		const at = parseCoordinates(text);
		if ('error' in at) problem = at.error;
		else {
			onplace(at);
			text = '';
		}
	}
</script>

<div>
	<label for={id} class={formLabel}>Paste coordinates</label>
	<div class="flex max-w-[440px] gap-2">
		<input
			{id}
			type="text"
			autocomplete="off"
			placeholder="43.2449, -88.4018"
			class="{field} font-mono"
			aria-invalid={problem ? 'true' : undefined}
			aria-describedby="{id}-help"
			bind:value={text}
			oninput={() => (problem = '')}
			onchange={place}
			onkeydown={(e) => {
				if (e.key !== 'Enter') return;
				e.preventDefault();
				place();
			}}
		/>
		<button
			type="button"
			class="{outline} whitespace-nowrap"
			disabled={!text.trim()}
			onclick={place}>Set pin</button
		>
	</div>
	<p
		id="{id}-help"
		role={problem ? 'alert' : undefined}
		class="mt-2 text-[13px] leading-[18px] {problem ? 'text-copper' : 'text-ink-muted'}"
	>
		{problem || 'In Google Maps, right-click the clubhouse and click the numbers to copy them.'}
	</p>
</div>
