<template>
	<view class="note-document">
		<template v-for="(block, index) in blocks" :key="block.kind === 'card' ? block.card.id : 'text-' + index">
			<note-markdown v-if="block.kind === 'markdown'" :content="block.content" />
			<view v-else class="document-card">
				<inline-formula :model-value="cardDrafts[block.card.id] || block.card" :saveable="saveable" @update:model-value="$emit('update-card', $event)" @save="$emit('save-card', $event)" />
				<slot name="card-actions" :card="block.card" :inline="block.inline" />
			</view>
		</template>
		<note-markdown v-if="!blocks.length" content="" />
	</view>
</template>

<script setup>
import { computed } from 'vue'
import { splitNoteDocument } from '../../src/core/noteDocument.js'
import NoteMarkdown from '../note-markdown/note-markdown.vue'
import InlineFormula from '../inline-formula/inline-formula.vue'
const props = defineProps({
	content: { type: String, default: '' },
	cards: { type: Array, default: () => [] },
	cardDrafts: { type: Object, default: () => ({}) },
	saveable: { type: Boolean, default: false }
})
defineEmits(['update-card', 'save-card'])
const blocks = computed(() => splitNoteDocument(props.content, props.cards))
</script>

<style scoped>
.note-document { display: grid; gap: 16px; min-width: 0; }
.document-card { min-width: 0; }
</style>
