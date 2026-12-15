<template>
	<view class="note-markdown">
		<!-- H5 使用 v-html，但内容来自 markdown.js，原始 HTML 已在渲染时全部转义 -->
		<!-- #ifdef H5 -->
		<view v-if="hasContent" class="note-markdown__body" v-html="rendered.html"></view>
		<!-- #endif -->

		<!-- App / 小程序使用 uni-app rich-text nodes，避免注入原始 HTML -->
		<!-- #ifndef H5 -->
		<rich-text v-if="hasContent" class="note-markdown__body" :nodes="rendered.nodes"></rich-text>
		<!-- #endif -->

		<text v-if="!hasContent" class="note-markdown__empty">还没有正文</text>
		<text v-if="rendered.truncated" class="note-markdown__truncated">内容过长，仅展示前 {{ maxLength }} 字</text>
	</view>
</template>

<script setup>
import { computed } from 'vue'
import { MAX_MARKDOWN_LENGTH, renderMarkdown } from '../../src/core/markdown.js'
import '../../src/vendor/katex/katex.min.css'
import '../../src/styles/markdown.css'

const props = defineProps({
	content: { type: String, default: '' }
})

const maxLength = MAX_MARKDOWN_LENGTH
const hasContent = computed(() => Boolean(String(props.content || '').trim()))
const rendered = computed(() => renderMarkdown(props.content || ''))
</script>

<style scoped>
/* 阅读正文使用独立字号，不跟随全站 UI 的 --type-* 缩放。 */
.note-markdown {
	width: 100%;
	max-width: 100%;
	min-width: 0;
	box-sizing: border-box;
	color: var(--ink, #19191c);
	font-family: var(--font-sans, "Zhixu LaTeX", "PingFang SC", "Microsoft YaHei", sans-serif);
	font-size: 15px;
	font-weight: 400;
	letter-spacing: normal;
	line-height: 1.75;
	text-align: left;
	overflow-wrap: anywhere;
	word-break: break-word;
}

.note-markdown__body {
	width: 100%;
	max-width: 100%;
	min-width: 0;
	box-sizing: border-box;
}

.note-markdown__empty {
	display: block;
	color: var(--faint, #8c8c93);
	font-size: 14px;
}

.note-markdown__truncated {
	display: block;
	margin-top: 10px;
	color: var(--faint, #8c8c93);
	font-size: 12px;
}

/* 以下 :deep 适用于 H5 v-html 生成的节点；rich-text 端主要依赖渲染器写入的行内样式 */
.note-markdown :deep(.md-heading) {
	font-family: var(--font-display);
	margin: 18px 0 8px;
	color: var(--ink, #19191c);
	font-weight: 700;
	line-height: 1.35;
}

.note-markdown :deep(.md-heading:first-child) {
	margin-top: 0;
}

.note-markdown :deep(.md-h1) { font-size: 24px; }
.note-markdown :deep(.md-h2) { font-size: 21px; }
.note-markdown :deep(.md-h3) { font-size: 18px; }
.note-markdown :deep(.md-h4) { font-size: 16px; }
.note-markdown :deep(.md-h5) { font-size: 15px; }
.note-markdown :deep(.md-h6) { font-size: 14px; color: var(--muted, #6e6e75); }
.note-markdown :deep(.md-h4), .note-markdown :deep(.md-h5), .note-markdown :deep(.md-h6) { font-family: var(--font-sans); }

.note-markdown :deep(.md-p) {
	margin: 0 0 12px;
}

.note-markdown :deep(.md-p:last-child) {
	margin-bottom: 0;
}

.note-markdown :deep(.md-link) {
	color: var(--blue, #6b57ff);
	text-decoration: underline;
	text-underline-offset: 2px;
	overflow-wrap: anywhere;
}

.note-markdown :deep(.md-inline-code) {
	padding: 1px 5px;
	border-radius: 4px;
	background: var(--blue-wash, rgba(107, 87, 255, 0.08));
	color: var(--ink, #19191c);
	font-family: var(--font-code, "JetBrains Mono", Consolas, monospace);
	font-size: 0.9em;
	overflow-wrap: anywhere;
}

.note-markdown :deep(.md-pre) {
	box-sizing: border-box;
	max-width: 100%;
	margin: 12px 0;
	padding: 12px 14px;
	overflow-x: auto;
	overflow-y: hidden;
	border: 1px solid var(--line, rgba(25, 25, 28, 0.08));
	border-radius: 8px;
	background: var(--blue-wash, rgba(107, 87, 255, 0.08));
	-webkit-overflow-scrolling: touch;
}

.note-markdown :deep(.md-code) {
	display: block;
	min-width: max-content;
	color: var(--ink, #19191c);
	font-family: var(--font-code, "JetBrains Mono", Consolas, monospace);
	font-size: 13px;
	line-height: 1.6;
	white-space: pre;
	word-break: normal;
	overflow-wrap: normal;
	tab-size: 4;
}

.note-markdown :deep(.md-quote) {
	margin: 12px 0;
	padding: 2px 0 2px 12px;
	border-left: 3px solid var(--blue, #6b57ff);
	color: var(--muted, #6e6e75);
}

.note-markdown :deep(.md-quote .md-p) {
	margin: 4px 0;
}

.note-markdown :deep(.md-list) {
	margin: 8px 0 12px;
	padding-left: 1.5em;
}

.note-markdown :deep(.md-li) {
	margin: 4px 0;
}

.note-markdown :deep(.md-li > .md-list) {
	margin: 4px 0 0;
}

.note-markdown :deep(.md-image) {
	display: block;
	max-width: 100%;
	height: auto;
	margin: 10px 0;
	border-radius: 8px;
}

.note-markdown :deep(.md-hr) {
	margin: 18px 0;
	border: 0;
	border-top: 1px solid var(--line, rgba(25, 25, 28, 0.08));
}
</style>
