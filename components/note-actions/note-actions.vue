<template>
	<view
		v-if="manageable"
		class="note-actions"
		:class="{ 'is-compact': compact }"
		@pointerdown.stop
		@click.stop
		@contextmenu.stop.prevent
	>
		<text
			class="note-action note-action-edit"
			role="button"
			tabindex="0"
			@click.stop="editNote"
			@keydown.enter.stop.prevent="editNote"
		>编辑</text>
		<text
			class="note-action note-action-delete"
			role="button"
			tabindex="0"
			@click.stop="removeNote"
			@keydown.enter.stop.prevent="removeNote"
		>删除</text>
	</view>
</template>

<script setup>
import { computed } from 'vue'
import { canEditNote } from '../../src/core/permissions.js'
import { getNoteById } from '../../src/core/notesStore.js'
import { requestNoteDelete } from '../../src/core/noteActions.js'

const props = defineProps({
	note: { type: Object, required: true },
	compact: { type: Boolean, default: false }
})

// 只有本机存在完整记录、且当前账号可编辑时才显示；纯云端只读副本不直接进编辑器。
const manageable = computed(() => Boolean(props.note?.id) && canEditNote(props.note) && Boolean(getNoteById(props.note.id)))

function editNote() {
	const id = props.note?.id
	if (!id) return
	uni.navigateTo({ url: '/pages/editor/editor?id=' + encodeURIComponent(id) })
}

function removeNote() {
	requestNoteDelete(props.note)
}
</script>

<style scoped>
.note-actions {
	display: inline-flex;
	align-items: center;
	flex-shrink: 0;
	gap: 8px;
}

.note-action {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 32px;
	padding: 7px 15px;
	box-sizing: border-box;
	border: 1px solid var(--line-strong);
	border-radius: 9px;
	background: var(--card);
	color: var(--ink);
	font-family: inherit;
	font-size: 13px;
	line-height: 1.45;
	letter-spacing: 0.01em;
	cursor: pointer;
	transition: background 160ms ease, color 160ms ease, border-color 160ms ease, box-shadow 160ms ease, transform 160ms ease;
}

.note-action-delete {
	border-color: var(--clay);
	background: var(--clay);
	color: #ffffff;
	font-weight: 600;
}

.theme-dark .note-action-delete {
	color: #2a1019;
}

.note-action:focus-visible {
	outline: 2px solid var(--blue);
	outline-offset: 2px;
}

.note-actions.is-compact .note-action {
	min-height: 30px;
	padding: 6px 12px;
	font-size: 12px;
}

@media (hover: hover) {
	.note-action-edit:hover {
		border-color: var(--blue);
		background: var(--blue-wash);
		color: var(--blue);
		transform: translateY(-1px);
	}

	.note-action-delete:hover {
		box-shadow: 0 5px 12px -7px var(--clay);
		transform: translateY(-1px);
	}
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
