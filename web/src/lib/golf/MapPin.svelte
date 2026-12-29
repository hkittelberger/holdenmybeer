<!-- One pin. The button is bigger than the dot, so it can be hit. -->
<script lang="ts">
	import { isShared, siteName, type Pin, type WishPin } from './pins';
	import { placeName } from './places';

	let {
		pin,
		x,
		y,
		onpick,
		ontip
	}: {
		pin: Pin | WishPin;
		/** its middle, on the map */
		x: number;
		y: number;
		onpick: (e: MouseEvent) => void;
		/** the pointer or the keyboard is on it, or has left */
		ontip: (on: boolean) => void;
	} = $props();

	const wish = $derived(pin.kind === 'wishlist');
	const shared = $derived(pin.kind === 'wishlist' ? pin.places.length > 1 : isShared(pin));
	const label = $derived.by(() => {
		if (pin.kind === 'wishlist')
			return `${pin.places.map((w) => w.name).join(', ')}, wishlist, not yet played`;
		if (pin.kind === 'group') return `${pin.courses.length} courses, zoom in`;
		if (shared) return `${siteName(pin.courses)}, ${pin.courses.length} courses`;
		const [c] = pin.courses;
		return `${c.name}, ${placeName(c)}${pin.top ? `, number ${pin.top} in the top 10` : ''}`;
	});
	const ring = $derived(
		pin.selected
			? 'shadow-[0_0_0_2px_var(--color-raised),0_0_0_5px_var(--color-copper)]'
			: shared
				? pin.kind === 'top10'
					? 'shadow-[0_0_0_2px_var(--color-raised),0_0_0_3.5px_var(--color-copper)]'
					: 'shadow-[0_0_0_2px_var(--color-raised),0_0_0_3.5px_var(--color-ink)]'
				: pin.kind === 'group' && pin.top
					? 'shadow-[0_0_0_2px_var(--color-raised),0_0_0_4px_var(--color-copper)]'
					: wish
						? ''
						: 'shadow-[0_0_0_1.5px_var(--color-raised)]'
	);
	const level = $derived(
		pin.selected
			? 'z-[6]'
			: pin.kind === 'top10'
				? 'z-[5]'
				: pin.kind === 'played'
					? 'z-[4]'
					: wish
						? 'z-[2]'
						: 'z-[3]'
	);

	// letting go of the map over the pin it was dragged by isn't a click
	let from = { x: 0, y: 0 };
</script>

<button
	type="button"
	data-pin={pin.key}
	aria-label={label}
	aria-pressed={pin.kind === 'group' ? undefined : pin.selected}
	onpointerdown={(e) => (from = { x: e.clientX, y: e.clientY })}
	onclick={(e) => {
		if (e.detail && Math.hypot(e.clientX - from.x, e.clientY - from.y) >= 5) return;
		onpick(e);
	}}
	onpointerenter={(e) => e.pointerType === 'mouse' && ontip(true)}
	onpointerleave={() => ontip(false)}
	onfocus={(e) => e.currentTarget.matches(':focus-visible') && ontip(true)}
	onblur={() => ontip(false)}
	class="group pointer-events-auto absolute top-0 left-0 grid cursor-pointer place-items-center rounded-full outline-none! hover:z-[7] focus-visible:z-[7] {level}"
	style="width:{pin.hit}px;height:{pin.hit}px;transform:translate({x - pin.hit / 2}px,{y -
		pin.hit / 2}px)"
>
	<span
		class="grid place-items-center rounded-full font-mono leading-none font-semibold transition-transform duration-[120ms] group-hover:scale-125 group-focus-visible:outline-2 group-focus-visible:outline-offset-[5px] group-focus-visible:outline-copper motion-reduce:transition-none {pin.kind ===
			'group' && pin.size > 28
			? 'text-[12px]'
			: 'text-[11px]'} {pin.kind === 'top10'
			? 'bg-copper text-copper-text'
			: wish
				? 'border-[1.5px] border-ink bg-raised'
				: 'bg-ink text-raised'} {ring}"
		style="width:{pin.size}px;height:{pin.size}px"
		>{pin.kind === 'group'
			? pin.courses.length
			: pin.kind === 'wishlist'
				? ''
				: (pin.top ?? '')}</span
	>
</button>
