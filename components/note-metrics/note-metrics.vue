<template>
	<view class="note-metrics">
		<text>浏览 {{ counts.views }} · 下载 {{ counts.downloads }} · {{ counts.source === 'cloud' ? '云端统计' : '本机记录' }}{{ counts.pending ? ' · 待同步' : '' }}</text>
		<text v-if="!counts.durable" class="metrics-hint">统计记录仅保留在本次会话</text>
		<text v-if="counts.limited" class="metrics-hint">统计队列已满，本次未计入；已有记录保留待重试</text>
		<text v-if="explain" class="metrics-hint">浏览在同一身份/浏览器30分钟内去重；下载记录成功发起的Markdown导出，打印和复制不计入。</text>
	</view>
</template>
<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'
import { user } from '../../src/core/userStore.js'
import { noteMetrics } from '../../src/core/noteMetricsStore.js'
import { recordWebActivity } from '../../src/core/webActivity.js'
const props = defineProps({ note: { type: Object, required: true }, recordView: Boolean, explain: Boolean })
const counts = ref({ views: 0, downloads: 0, source: 'local', durable: true, pending: 0 })
let epoch = 0
onBeforeUnmount(() => { epoch++ })
watch(() => [props.note.id, user.cloud, user.loggedIn, user.id, props.recordView], async () => {
	const current = ++epoch, note = props.note
	if (!note?.id) return
	counts.value = noteMetrics.snapshot(note)
	if (props.recordView) {
		await noteMetrics.record(note, 'view')
		recordWebActivity('view', { targetId: note.id, title: note.title })
	}
	const result = await noteMetrics.refresh(note)
	if (current === epoch && result) counts.value = result
}, { immediate: true })
async function recordDownload() {
	const current = epoch, result = await noteMetrics.record(props.note, 'download')
	recordWebActivity('download', { targetId: props.note.id, title: props.note.title })
	if (current === epoch && result) counts.value = result
}
defineExpose({ recordDownload })
</script>
<style scoped>
.note-metrics { display: grid; gap: 4px; font-size: var(--type-p2-size); line-height: var(--type-p2-line); color: var(--muted); margin: 10px 0; letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.metrics-hint { font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
</style>
