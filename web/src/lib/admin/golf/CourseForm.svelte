<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import type { SubmitFunction } from '@sveltejs/kit';
	import MetricToggle from '$lib/design/MetricToggle.svelte';
	import SaveButton from '$lib/admin/SaveButton.svelte';
	import { field, formLabel, outline, solid } from '$lib/admin/styles';
	import {
		NOTE_MAX,
		lookAlikes,
		missing,
		parseYears,
		whenPlayed,
		type CourseFields,
		type CourseRow,
		type Pictures
	} from '$lib/golf/course';
	import { COUNTRIES, STATES, fromRegionKey, placeName, regionKey } from '$lib/golf/places';
	import AerialField from './AerialField.svelte';
	import DateFirstPlayed, { localToday, openWhen, readWhen } from './DateFirstPlayed.svelte';
	import NameTags, { withName } from './NameTags.svelte';
	import Notice from './Notice.svelte';
	import PasteCoordinates from './PasteCoordinates.svelte';
	import PhotoField, { type PhotoChange } from './PhotoField.svelte';
	import PinMap from './PinMap.svelte';

	let {
		course,
		action,
		save,
		architects,
		others = [],
		paste = false,
		id,
		pictures = { photo: null, aerial: null },
		onsaved,
		extra
	}: {
		/** what the form opens with; later changes to it are ignored */
		course: CourseFields;
		action?: string;
		/** the button: "Save course" */
		save: string;
		/** names to suggest */
		architects: string[];
		/** courses to compare a new one with */
		others?: CourseRow[];
		/** offer "Paste coordinates" */
		paste?: boolean;
		/** the course being edited; none when adding */
		id?: number;
		pictures?: Pictures;
		onsaved?: (data: Record<string, unknown> | undefined) => void;
		/** beside the save button */
		extra?: Snippet;
	} = $props();

	const openPlace = (c: CourseFields) => ({
		name: c.name,
		city: c.city,
		region: regionKey(c),
		position: c.position
	});
	const open = (c: CourseFields) => ({
		...openPlace(c),
		when: openWhen(c.played),
		architects: c.architects,
		architectText: '',
		former: c.formerNames,
		formerText: '',
		usOpen: !!c.usOpenYears?.length,
		usOpenText: (c.usOpenYears ?? []).join(', '),
		pgaTour: c.pgaTourSite,
		college: c.collegeHome !== null,
		school: c.collegeHome ?? '',
		status: c.closed ? 'Closed' : 'Open',
		aerialHidden: c.aerialHidden,
		note: c.privateNote
	});
	// svelte-ignore state_referenced_locally
	let draft = $state(open(course));
	let photo = $state.raw<PhotoChange>(null);
	let aerial = $state<AerialField>();
	/** the look-alikes that are other courses */
	let different = $state<number[]>([]);

	const fields = $derived<CourseFields>({
		name: draft.name.trim(),
		formerNames: withName(draft.former, draft.formerText),
		city: draft.city.trim(),
		...fromRegionKey(draft.region),
		position: draft.position,
		played: readWhen(draft.when),
		architects: withName(draft.architects, draft.architectText),
		usOpenYears: draft.usOpen ? parseYears(draft.usOpenText) : [],
		pgaTourSite: draft.pgaTour,
		collegeHome: draft.college ? draft.school.trim() : null,
		closed: draft.status === 'Closed',
		aerialHidden: draft.aerialHidden,
		privateNote: draft.note.trim()
	});

	const alike = $derived(lookAlikes(fields, others).filter((c) => !different.includes(c.id)));
	const problem = $derived(
		alike.length ? 'Answer the question above to save.' : missing(fields, localToday())
	);

	// ── saving ─────────────────────────────────────────────────────────────
	let busy = $state(false);
	let failed = $state('');
	/** the draft as last opened or saved */
	// svelte-ignore state_referenced_locally
	let kept = $state(JSON.stringify(draft));
	let saved = $state(false);
	const changed = $derived(JSON.stringify(draft) !== kept || photo !== null);
	/** the pin as last opened or saved */
	// svelte-ignore state_referenced_locally
	let keptPin = $state(JSON.stringify([draft.position, draft.region]));
	const moved = $derived(JSON.stringify([draft.position, draft.region]) !== keptPin);

	const submit: SubmitFunction = ({ formData, cancel }) => {
		if (busy || problem) return cancel();
		const sent = $state.snapshot(fields);
		draft.architects = sent.architects;
		draft.former = sent.formerNames;
		draft.architectText = draft.formerText = '';
		formData.set('course', JSON.stringify(sent));
		formData.set('different', JSON.stringify(different));
		if (photo === 'remove') formData.set('removePhoto', '1');
		else if (photo) formData.set('photo', photo.file, 'photo.jpg');
		busy = true;
		saved = false;
		failed = '';
		return async ({ result }) => {
			if (result.type === 'success') {
				kept = JSON.stringify(draft);
				onsaved?.(result.data);
				// the new pictures first, so nothing blinks or asks for a deleted one
				await invalidateAll();
				keptPin = JSON.stringify([draft.position, draft.region]);
				photo = null;
				busy = false;
				saved = true;
				if (result.data?.aerial) aerial?.refresh();
			} else {
				busy = false;
				failed =
					(result.type === 'failure' && result.data?.error) ||
					'Not saved. The connection dropped, and everything you entered is still here.';
				// someone, maybe this form a moment ago, added it already: show the question
				if (result.type === 'failure' && result.status === 409) await invalidateAll();
			}
		};
	};

	// ── leaving ────────────────────────────────────────────────────────────
	let leaving = false;
	/** Leave without asking: the course is gone. */
	export function discard() {
		leaving = true;
	}
	beforeNavigate((nav) => {
		if (leaving || !changed) return;
		// closing the tab: the browser asks in its own words
		if (nav.willUnload || !confirm('Leave without saving your changes?')) nav.cancel();
	});

	/** Another search result: what was typed about the round stays. */
	export function place(c: CourseFields) {
		Object.assign(draft, openPlace(c));
		different = [];
		failed = '';
	}

	const badge = 'min-h-9 rounded-sm border px-3 font-mono text-[12px] max-[780px]:min-h-11';
	const on = 'border-copper bg-copper text-copper-text';
	const off = 'border-border-strong bg-raised text-ink-muted hover:border-copper hover:text-copper';
	const hint = 'mt-2 text-[13px] leading-[18px] text-ink-muted';
	const pair = 'grid grid-cols-2 items-start gap-5 max-[780px]:grid-cols-1';
</script>

<form method="POST" {action} enctype="multipart/form-data" use:enhance={submit}>
	<div class="space-y-[22px] transition-opacity {busy ? 'opacity-45' : ''}" inert={busy}>
		{#if alike.length}
			<div role="alert" class="rounded-sm border border-copper bg-copper-wash p-4">
				<p class="text-[15px] font-semibold">
					{alike.length > 1 ? 'These look like the same place' : 'You may have added this already'}
				</p>
				<ul class="my-3 max-h-[290px] overflow-y-auto rounded-sm bg-raised">
					{#each alike as c (c.id)}
						<li class="flex items-center gap-3 border-b border-rule px-3 py-2 last:border-0">
							<span class="min-w-0 flex-1">
								<span class="block text-[15px] leading-5">{c.name}</span>
								<span class="block text-[13px] leading-[18px] text-ink-muted"
									>{placeName(c)} · first played {whenPlayed(c.played)}</span
								>
							</span>
							<a
								href="/admin/golf/{c.id}"
								aria-label="Edit {c.name}"
								class="{outline} inline-flex items-center">Edit</a
							>
						</li>
					{/each}
				</ul>
				<button
					type="button"
					class={solid}
					onclick={() => (different = [...different, ...alike.map((c) => c.id)])}
					>It’s a different course</button
				>
			</div>
		{/if}

		<div class={pair}>
			<label class="block">
				<span class={formLabel}>Course name</span>
				<input
					type="text"
					autocomplete="off"
					maxlength="200"
					class={field}
					bind:value={draft.name}
				/>
			</label>
			<div class={pair}>
				<label class="block">
					<span class={formLabel}>City</span>
					<input
						type="text"
						autocomplete="off"
						maxlength="200"
						class={field}
						bind:value={draft.city}
					/>
				</label>
				<label class="block">
					<span class={formLabel}>State or country</span>
					<select class={field} bind:value={draft.region}>
						<option value="">Choose</option>
						<optgroup label="States">
							{#each Object.entries(STATES) as [code, name] (code)}
								<option value="US-{code}">{name}</option>
							{/each}
						</optgroup>
						<optgroup label="Countries">
							{#each COUNTRIES as c (c.code)}<option value={c.code}>{c.name}</option>{/each}
						</optgroup>
					</select>
				</label>
			</div>
		</div>

		<div>
			<div class={formLabel}>
				<span>Map pin</span>
				{#if draft.position}
					<span class="tracking-normal"
						>{draft.position.lat.toFixed(4)}, {draft.position.lng.toFixed(4)}</span
					>
				{/if}
			</div>
			{#if draft.position}
				<div class="relative"><PinMap lat={draft.position.lat} lng={draft.position.lng} /></div>
				<p class={hint}>
					{draft.position.source === 'osm'
						? 'Position © OpenStreetMap contributors'
						: draft.position.source === 'manual'
							? 'From pasted coordinates'
							: 'From your Google map'}
				</p>
			{/if}
			{#if paste}
				<div class={draft.position ? 'mt-4' : ''}>
					<PasteCoordinates
						onplace={(at) =>
							(draft.position = {
								...at,
								source: 'manual',
								osmType: null,
								osmId: null,
								bbox: null
							})}
					/>
				</div>
			{/if}
		</div>

		<div class={pair}>
			<DateFirstPlayed bind:when={draft.when} />
			<div class="space-y-[22px]">
				<NameTags
					label="Architect"
					note="More than one is fine"
					suggestions={architects}
					bind:names={draft.architects}
					bind:text={draft.architectText}
				/>
			</div>
		</div>

		<div class={pair}>
			<div class="space-y-[22px]">
				<PhotoField saved={pictures.photo} bind:change={photo} />
				{#if id}
					<AerialField
						bind:this={aerial}
						{id}
						saved={pictures.aerial}
						inUs={draft.region.startsWith('US-')}
						{moved}
						bind:hidden={draft.aerialHidden}
					/>
				{:else if draft.region.startsWith('US-')}
					<p class="text-[13px] leading-[18px] text-ink-muted">
						Without a photo, the map shows an aerial view. It is fetched after you save.
					</p>
				{/if}
			</div>
			<div class="space-y-5">
				<div role="group" aria-label="Badges">
					<span class={formLabel}>Badges</span>
					<div class="flex flex-wrap gap-2">
						<button
							type="button"
							aria-pressed={draft.usOpen}
							class="{badge} {draft.usOpen ? on : off}"
							onclick={() => (draft.usOpen = !draft.usOpen)}>US Open</button
						>
						<button
							type="button"
							aria-pressed={draft.pgaTour}
							class="{badge} {draft.pgaTour ? on : off}"
							onclick={() => (draft.pgaTour = !draft.pgaTour)}>PGA Tour site</button
						>
						<button
							type="button"
							aria-pressed={draft.college}
							class="{badge} {draft.college ? on : off}"
							onclick={() => (draft.college = !draft.college)}>College home course</button
						>
					</div>
					{#if draft.usOpen}
						<label class="mt-2.5 flex items-center gap-2.5 text-[14px]">
							<span class="shrink-0">US Open years</span>
							<input
								type="text"
								autocomplete="off"
								placeholder="1999, 2005"
								class="{field} font-mono"
								bind:value={draft.usOpenText}
							/>
						</label>
					{/if}
					{#if draft.college}
						<label class="mt-2.5 flex items-center gap-2.5 text-[14px]">
							<span class="shrink-0">School</span>
							<input
								type="text"
								autocomplete="off"
								maxlength="200"
								class={field}
								bind:value={draft.school}
							/>
						</label>
					{/if}
					<p class={hint}>Public and US ranks are added from Rankings.</p>
				</div>
				<div>
					<span class={formLabel}>Status</span>
					<MetricToggle options={['Open', 'Closed']} name="Status" tall bind:value={draft.status} />
				</div>
				<NameTags
					label="Formerly"
					note="Old names, shown on hover"
					bind:names={draft.former}
					bind:text={draft.formerText}
				/>
			</div>
		</div>

		<label class="block">
			<span class={formLabel}>
				<span>Private note</span>
				<span class="tracking-normal">{draft.note.length} / {NOTE_MAX}</span>
			</span>
			<textarea
				rows="4"
				maxlength={NOTE_MAX}
				placeholder="who with, the round, anything"
				class="{field} block"
				bind:value={draft.note}></textarea>
			<span class="{hint} block">Never sent to the public page.</span>
		</label>
	</div>

	{#if failed}
		<div class="mt-[22px]"><Notice>{failed}</Notice></div>
	{/if}
	<div class="mt-[22px] flex flex-wrap items-center gap-3.5">
		<div class="max-[780px]:flex max-[780px]:flex-1 max-[780px]:[&>button]:flex-1">
			<SaveButton label={save} {busy} disabled={!!problem} />
		</div>
		{@render extra?.()}
		<p role="status" class="text-[14px] text-ink-muted empty:hidden max-[780px]:w-full">
			{#if !busy}{problem || (saved && !changed ? 'Saved ✓' : '')}{/if}
		</p>
	</div>
</form>
