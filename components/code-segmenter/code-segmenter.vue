<template>
	<view class="code-segmenter">
		<text class="segment-title">代码分割</text>
		<text class="heading-english" lang="en">Code Segmentation</text>
		<text class="segment-hint">导入或粘贴源码，按函数、类型或段落分割，选择需要的片段保存为私有笔记。自动分割结果请核对。</text>
		<view class="segment-tools">
			<input v-model="filename" :disabled="busy" class="segment-input" placeholder="文件名，例如 main.py" maxlength="160" />
			<button class="segment-button" :disabled="busy" @click="chooseSource">选择源码文件</button>
		</view>
		<textarea v-model="source" :disabled="busy" class="segment-source" placeholder="在这里粘贴源码…" :maxlength="524288" />
		<view class="segment-tools">
			<button class="segment-button" :disabled="busy || !source.trim()" @click="split">分割代码</button>
			<button v-if="segments.length" class="segment-button" :disabled="busy" @click="selectAll">{{ selected.length === segments.length ? '取消全选' : '全选' }}</button>
			<button v-if="segments.length" class="segment-button" :disabled="busy || !selected.length" @click="saveSelected">{{ busy ? '处理中…' : `保存选中片段（${selected.length}）` }}</button>
			<button v-if="busy" class="segment-button" @click="cancel">取消后续操作</button>
		</view>
		<text v-if="message" role="status">{{ message }}</text>
		<view v-for="segment in segments" :key="segment.id" class="segment-item">
			<view class="segment-tools">
				<button class="segment-button" :disabled="busy || !!saved[segment.id]" :aria-pressed="selected.includes(segment.id)" @click="toggle(segment.id)">{{ saved[segment.id] ? '已保存' : selected.includes(segment.id) ? '☑' : '☐' }}</button>
				<text>{{ segment.title }} · {{ segment.start }}–{{ segment.end }} 行</text>
			</view>
			<scroll-view scroll-x class="segment-code"><text selectable>{{ segment.code }}</text></scroll-view>
		</view>
	</view>
</template>
<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import { segmentSource, segmentToMarkdown, isSupportedName } from '../../src/lib/code-segmentation/index.js'
import { pickFile, readFileAsText } from '../../src/core/fileImport.js'
import { saveNote, createNoteId } from '../../src/core/notesStore.js'
import { user } from '../../src/core/userStore.js'
import { currentAuthorName } from '../../src/core/permissions.js'
const filename = ref('source.py'), source = ref(''), segments = ref([]), selected = ref([]), saved = ref({})
const busy = ref(false), message = ref(''), language = ref('plain')
let controller = null
const identity = () => `${user.cloud}:${user.loggedIn}:${user.id || ''}`
function cancel() { controller?.abort() }
onHide(cancel); onBeforeUnmount(cancel)
watch(identity, () => { cancel(); source.value = ''; segments.value = []; message.value = ''; selected.value = []; saved.value = {} }, { flush: 'sync' })
watch([source, filename], () => { segments.value = []; selected.value = []; saved.value = {}; message.value = '' })
function split() {
	try { const result = segmentSource(source.value, filename.value); language.value = result.language; segments.value = result.segments; selected.value = []; saved.value = {}; message.value = `已分割为 ${result.segments.length} 段，原文未修改` }
	catch (error) { message.value = error.message }
}
function toggle(id) { selected.value = selected.value.includes(id) ? selected.value.filter(value => value !== id) : [...selected.value, id] }
function selectAll() {
	const available = segments.value.filter(segment => !saved.value[segment.id]).map(segment => segment.id)
	selected.value = selected.value.length === available.length ? [] : available
}
async function chooseSource() {
	if (busy.value) return
	const owner = identity(); controller = new AbortController(); busy.value = true
	try {
		const file = await pickFile({ signal: controller.signal, accept: '' })
		if (!file || controller.signal.aborted || identity() !== owner) return
		if (!isSupportedName(file.name)) throw new Error('请选择源码或文本文件')
		if (file.size > 2 * 1024 * 1024) throw new Error('文件不能超过 2MB')
		const text = await readFileAsText(file, { signal: controller.signal })
		if (controller.signal.aborted || identity() !== owner) return
		segmentSource(text, file.name)
		filename.value = file.name; source.value = text
	} catch (error) { if (identity() === owner && error.name !== 'AbortError') message.value = error.message }
	finally { busy.value = false; controller = null }
}
async function saveSelected() {
	if (busy.value) return
	const owner = identity(), pending = segments.value.filter(segment => selected.value.includes(segment.id) && !saved.value[segment.id])
	controller = new AbortController(); busy.value = true
	let count = 0
	try {
		for (const segment of pending) {
			if (controller.signal.aborted || identity() !== owner) break
			const note = await saveNote({ id: createNoteId(), title: segment.title, content: segmentToMarkdown(segment, filename.value, language.value), author: currentAuthorName(), category: '代码片段', tags: [language.value], published: false, attachments: [], cards: [] })
			if (identity() !== owner) break
			if (!note?.id) throw new Error('片段保存未完成，请重试')
			saved.value = { ...saved.value, [segment.id]: note.id }; selected.value = selected.value.filter(id => id !== segment.id); count++
		}
		if (identity() === owner) message.value = `本次已保存 ${count} 篇私有笔记，未保存片段可继续选择`
	} catch (error) { if (identity() === owner) message.value = `已保存 ${count} 篇；${error.message}，其余片段可重试` }
	finally { busy.value = false; controller = null }
}
</script>
<style scoped>
.code-segmenter { display: grid; gap: 12px; margin: 20px 0; padding: 20px; border: 1px solid var(--line); border-radius: var(--r-sm); }
.segment-title { font-size: var(--type-h4-size); font-weight: var(--type-h4-weight); line-height: var(--type-h4-line); letter-spacing: var(--type-h4-track); }
.segment-hint { font-size: var(--type-caption-size); color: var(--muted); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.segment-tools { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.segment-input {
	box-sizing: border-box;
	flex: 1;
	min-width: 160px;
	height: 44px;
	min-height: 44px;
	padding: 0 10px;
	border: 1px solid var(--line);
	font-family: var(--font-sans);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	color: var(--ink);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}
.segment-source { width: 100%; height: 200px; padding: 10px; box-sizing: border-box; border: 1px solid var(--line); font-family: var(--font-code); font-size: var(--type-code-snippet-size); line-height: var(--type-code-snippet-line); letter-spacing: var(--type-code-snippet-track); font-weight: var(--type-code-snippet-weight); }
.segment-button { margin: 0; padding: 5px 10px; font-size: var(--type-cta-size); line-height: var(--type-cta-line); background: var(--card); color: var(--ink); border: 1px solid var(--line); border-radius: var(--r-sm); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.segment-item { padding: 12px 0; border-top: 1px solid var(--line); }
.segment-code { max-height: 240px; margin-top: 10px; white-space: pre; font-family: var(--font-code); font-size: var(--type-code-snippet-size); line-height: var(--type-code-snippet-line); letter-spacing: var(--type-code-snippet-track); font-weight: var(--type-code-snippet-weight); }
</style>
