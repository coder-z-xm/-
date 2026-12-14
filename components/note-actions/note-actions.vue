<template>
	<view
		v-if="manageable"
		class="note-actions"
		:class="{ 'is-compact': compact }"
		@pointerdown.stop
		@touchstart.stop
		@click.stop
		@contextmenu.stop.prevent
	>
		<button
			type="default"
			class="note-action note-action-edit"
			role="button"
			tabindex="0"
			:disabled="deleting"
			@click.stop="editNote"
			@keydown.enter.stop.prevent="editNote"
			@keydown.space.stop.prevent="editNote"
		>编辑</button>
		<button
			type="default"
			class="note-action note-action-delete"
			role="button"
			tabindex="0"
			:disabled="deleting"
			:aria-busy="deleting"
			@click.stop="removeNote"
			@keydown.enter.stop.prevent="removeNote"
			@keydown.space.stop.prevent="removeNote"
		>{{ deleting ? '处理中…' : '删除' }}</button>
	</view>
</template>

<script setup>
import { computed, ref } from 'vue'
import { canEditNote } from '../../src/core/permissions.js'
import { getNoteById } from '../../src/core/notesStore.js'
import { requestNoteDelete } from '../../src/core/noteActions.js'

const props = defineProps({
	note: { type: Object, required: true },
	compact: { type: Boolean, default: false }
})

// 只有本机存在完整记录、且当前账号可编辑时才显示；纯云端只读副本不直接进编辑器。
const manageable = computed(() => Boolean(props.note?.id) && canEditNote(props.note) && Boolean(getNoteById(props.note.id)))
const deleting = ref(false)

function editNote() {
	const id = props.note?.id
	if (!id || deleting.value || !manageable.value) return
	uni.navigateTo({ url: '/pages/editor/editor?id=' + encodeURIComponent(id) })
}

async function removeNote() {
	if (deleting.value || !manageable.value) return
	deleting.value = true
	try { await requestNoteDelete(props.note) }
	finally { deleting.value = false }
}
</script>

<style scoped>
.note-actions {
	position: relative;
	z-index: 2;
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	gap: 8px;
}

.note-action {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 40px;
	min-width: 62px;
	margin: 0;
	padding: 9px 15px;
	box-sizing: border-box;
	border: 1px solid var(--line-strong);
	border-radius: 9px;
	background: var(--card);
	color: var(--ink);
	font-family: inherit;
	font-size: var(--type-cta-size);
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	cursor: pointer;
	touch-action: manipulation;
	user-select: none;
	transition: background 160ms ease, color 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
	font-weight: var(--type-cta-weight);
}

.note-action-delete {
	border-color: var(--clay);
	background: var(--clay);
	color: var(--on-danger);
	font-weight: 500;
}


.note-action:focus-visible {
	outline: 2px solid var(--blue);
	outline-offset: 2px;
}

.note-actions.is-compact .note-action {
	min-height: 40px;
	padding: 9px 12px;
	font-size: var(--type-cta-size);
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

@media (hover: hover) {
	.note-action-edit:hover {
		border-color: var(--blue);
		background: var(--blue-wash);
		color: var(--blue);
	}

	.note-action-delete:hover {
		box-shadow: 0 5px 12px -7px var(--clay);
	}
}

@media (pointer: coarse) {
	.note-action, .note-actions.is-compact .note-action { min-height: 44px; min-width: 68px; }
}

@media (prefers-reduced-motion: reduce) {
	.note-action {
		transition: none;
	}

	.note-action:hover {
		transform: none;
	}
}
</style>
