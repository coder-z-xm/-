<template>
	<view class="symbol-mask" @click.self="$emit('close')" @keydown.esc.stop="$emit('close')">
		<view ref="dialog" class="symbol-dialog" role="dialog" aria-modal="true" aria-label="插入字符">
			<view class="symbol-head"><text class="symbol-title">插入字符</text><button class="symbol-close" role="button" tabindex="0" aria-label="关闭字符表" @click="$emit('close')">×</button></view>
			<view class="symbol-tabs" role="tablist" aria-label="字符分类">
				<button v-for="table in symbolTables" :key="table.id" class="symbol-tab" role="tab" tabindex="0" :aria-selected="String(category === table.id)" :class="{ active: category === table.id }" @click="selectTable(table)">{{ table.name }}</button>
			</view>
			<input ref="searchInput" v-model="query" class="symbol-search" aria-label="搜索字符或名称" placeholder="搜索字符、名称或 Unicode 编码" />
			<view class="symbol-grid" role="group" aria-label="字符表">
				<button v-for="item in filtered" :key="item.value" class="symbol-cell" role="button" tabindex="0" :class="{ selected: selected?.value === item.value }" :aria-label="item.name + ' ' + item.code" :aria-pressed="String(selected?.value === item.value)" :title="item.name + ' · ' + item.code" @click="selected = item" @dblclick="insert(item)">{{ item.value }}</button>
				<text v-if="!filtered.length" class="symbol-empty">未找到匹配字符</text>
			</view>
			<view class="symbol-foot"><view class="symbol-preview"><text class="symbol-glyph">{{ selected?.value }}</text><view><text class="symbol-name">{{ selected?.name || '选择字符' }}</text><text class="symbol-code">{{ selected?.code }}</text></view></view><button class="symbol-insert" role="button" tabindex="0" :disabled="!selected" @click="insert(selected)">插入</button></view>
		</view>
	</view>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { symbolTables } from '../../src/core/symbols.js'
const emit = defineEmits(['close', 'insert'])
const category = ref('math'), query = ref(''), selected = ref(symbolTables[0].symbols[0]), searchInput = ref(null), dialog = ref(null)
const filtered = computed(() => {
	const q = query.value.trim().toLowerCase()
	const items = q ? symbolTables.flatMap(table => table.symbols).filter((item, index, all) => all.findIndex(other => other.value === item.value) === index) : symbolTables.find(table => table.id === category.value).symbols
	return items.filter(item => !q || `${item.value} ${item.name} ${item.code}`.toLowerCase().includes(q))
})
function selectTable(table) { category.value = table.id; query.value = ''; selected.value = table.symbols[0] }
function insert(item) { if (item) emit('insert', item.value) }
let previousFocus, previousOverflow, dialogNode
onMounted(async () => {
	// #ifdef H5
	previousFocus = document.activeElement; previousOverflow = document.body.style.overflow
	document.body.style.overflow = 'hidden'
	await nextTick()
	dialogNode = dialog.value?.$el || dialog.value
	dialogNode?.addEventListener('keydown', onKeydown)
	const el = searchInput.value?.$el || searchInput.value
	;(el?.querySelector?.('input') || el)?.focus?.()
	// #endif
})
onBeforeUnmount(() => {
	// #ifdef H5
	document.body.style.overflow = previousOverflow || ''
	dialogNode?.removeEventListener('keydown', onKeydown)
	previousFocus?.focus?.()
	// #endif
})
function trapFocus(event) {
	const elements = [...event.currentTarget.querySelectorAll('button:not(:disabled), uni-button:not([disabled]), input')].filter(el => el.offsetParent !== null && !el.classList.contains('uni-button-disabled'))
	const first = elements[0], last = elements[elements.length - 1]
	if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
	else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
}
function activateButton(event) {
	if (!['Enter', ' '].includes(event.key) || event.target.tagName !== 'UNI-BUTTON') return
	if (event.target.hasAttribute('disabled') || event.target.classList.contains('uni-button-disabled')) return
	event.preventDefault(); event.target.click()
}
function onKeydown(event) {
	if (event.key === 'Escape') { event.stopPropagation(); emit('close') }
	else if (event.key === 'Tab') trapFocus(event)
	else activateButton(event)
}
</script>
<style scoped>
.symbol-mask { position: fixed; z-index: 10050; inset: 0; display: flex; align-items: center; justify-content: center; padding: 20px; background: var(--overlay); }
.symbol-dialog { width: 650px; max-width: 100%; max-height: 88vh; display: flex; flex-direction: column; padding: 24px; box-sizing: border-box; background: var(--surface-top); color: var(--ink); border: 1px solid var(--frame-strong); border-radius: var(--r-lg); box-shadow: var(--shadow-lg); }
.symbol-head, .symbol-foot { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.symbol-title { font-size: var(--type-h4-size); font-weight: var(--type-h4-weight); line-height: var(--type-h4-line); letter-spacing: var(--type-h4-track); }
.symbol-close, .symbol-tab, .symbol-cell, .symbol-insert { margin: 0; color: var(--ink); background: transparent; border: 1px solid var(--line); border-radius: var(--r-sm); line-height: 1.4; }
.symbol-close::after, .symbol-tab::after, .symbol-cell::after, .symbol-insert::after { border: 0; }
.symbol-close { padding: 4px 12px; font-size: 24px; }
.symbol-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 20px 0 12px; }
.symbol-tab { padding: 8px 10px; font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.symbol-tab.active, .symbol-cell.selected { background: var(--blue-wash); border-color: var(--blue); color: var(--blue); }
.symbol-search { border: 1px solid var(--line); background: var(--paper); color: var(--ink); padding: 10px 12px; min-height: 24px; border-radius: var(--r-sm); font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.symbol-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(48px, 1fr)); gap: 5px; margin: 16px 0; min-height: 145px; max-height: 38vh; overflow-y: auto; padding: 2px; }
.symbol-cell { min-height: 48px; padding: 7px 2px; font-size: 26px; font-family: 'Cambria Math', 'STIX Two Math', serif; }
.symbol-cell:hover { border-color: var(--blue); background: var(--blue-wash); }
.symbol-empty { grid-column: 1 / -1; color: var(--muted); padding: 16px; }
.symbol-foot { padding-top: 14px; border-top: 1px solid var(--line); }
.symbol-preview { display: flex; align-items: center; gap: 16px; min-width: 0; }
.symbol-glyph { font-size: 42px; min-width: 48px; text-align: center; font-family: 'Cambria Math', serif; }
.symbol-name, .symbol-code { display: block; font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.symbol-code { color: var(--muted); margin-top: 5px; font-family: var(--font-code); }
.symbol-insert { padding: 11px 24px; background: var(--blue); color: var(--on-accent); font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
@media (max-width: 500px) { .symbol-mask { padding: 10px; } .symbol-dialog { padding: 16px; } .symbol-cell { min-height: 44px; } }
</style>
