<template>
	<view class="page page-editor" :class="{ 'theme-dark': isDark }">
		<app-header :back="true" action="保存" @action="save" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<text class="eyebrow">Writer · Draft</text>
				<text class="page-title">写一条笔记</text>
				<text class="page-desc">先记下来，之后再慢慢整理。</text>
			</view>

			<!-- 表单 -->
			<view class="sheet">
				<view class="field">
					<text class="label">标题 / Title</text>
					<input
						class="input input-title"
						v-model="title"
						placeholder="给这条笔记起个标题"
						:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
						maxlength="60"
					/>
				</view>

				<view class="field-row">
					<view class="field half">
						<text class="label">分类 / Category</text>
						<picker :range="categoryOptions" @change="pickCategory">
							<view class="picker">
								<text class="picker-value">{{ category }}</text>
								<text class="picker-arrow">⌄</text>
							</view>
						</picker>
					</view>

					<view class="field half">
						<text class="label">标签 / Tags</text>
						<input
							class="input"
							v-model="tags"
							placeholder="用逗号分隔，例如：灵感, 阅读"
							:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
							maxlength="40"
						/>
					</view>
				</view>

				<view class="field field-body">
					<view class="label-row">
						<text class="label">正文 / Body</text>
						<text class="counter">{{ content.length }} / 5000</text>
					</view>

					<textarea
						class="textarea"
						v-model="content"
						placeholder="记录此刻的想法…"
						:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
						maxlength="5000"
					/>
				</view>

				<view class="publish-row">
					<view class="publish-copy">
						<text class="publish-title">公开分享</text>
						<text class="publish-desc">开启后会出现在共享广场（云端接入后生效）</text>
					</view>

					<switch :checked="published" :color="isDark ? '#e0709f' : '#6b57ff'" @change="published = $event.detail.value" />
				</view>
			</view>

			<!-- 保存 -->
			<view class="save-row">
				<view class="btn btn-primary btn-block" @click="save">保存笔记</view>
				<text class="save-note">图文上传、草稿撤销和小程序链接分享将在后续版本接入。</text>
			</view>
		</view>
	</view>
</template>

<script setup>
import { ref } from 'vue'
import { isDark } from '../../src/theme.js'
import AppHeader from '../../components/app-header/app-header.vue'

const categoryOptions = ['学习方法', '读书摘录', '灵感', '工作记录']

const title = ref('')
const content = ref('')
const category = ref('学习方法')
const tags = ref('')
const published = ref(false)

function pickCategory(event) {
	category.value = categoryOptions[event.detail.value]
}

function save() {
	if (!title.value.trim()) {
		uni.showToast({ title: '请先填写标题', icon: 'none' })
		return
	}

	uni.showToast({ title: '演示框架暂未连接云端，内容未保存', icon: 'none' })
}
</script>

<style scoped>
/* 页头 */
.page-head {
	padding: 48px 0 28px;
}

.page-title {
	display: block;
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: clamp(30px, 6vw, 44px);
	font-weight: 600;
	line-height: 1.2;
	letter-spacing: -0.03em;
}

.page-desc {
	display: block;
	margin-top: 12px;
	color: var(--muted);
	font-size: 14px;
}

/* 表单纸面 */
.sheet {
	position: relative;
	overflow: hidden;
	padding: 0 24px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

.sheet::before {
	content: "";
	position: absolute;
	top: -110px;
	right: -70px;
	width: 300px;
	height: 300px;
	border-radius: 50%;
	background: radial-gradient(circle, var(--orb), rgba(0, 0, 0, 0) 66%);
	pointer-events: none;
}

.field {
	padding: 22px 0;
	border-bottom: 1px solid var(--line);
}

.field:last-child {
	border-bottom: 0;
}

.field-row {
	display: flex;
	flex-direction: column;
}

.label {
	display: block;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
	color: var(--faint);
}

.label-row {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 16px;
}

.counter {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
	color: var(--faint);
}

.input {
	width: 100%;
	height: 34px;
	margin-top: 8px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: 14px;
	line-height: 34px;
}

.input-title {
	height: 46px;
	font-family: var(--font-display);
	font-size: 24px;
	font-weight: 600;
	line-height: 46px;
	letter-spacing: -0.02em;
}

.picker {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	height: 34px;
	margin-top: 8px;
	cursor: pointer;
}

.picker-value {
	color: var(--ink);
	font-size: 14px;
}

.picker-arrow {
	color: var(--faint);
	font-size: 14px;
}

.textarea {
	width: 100%;
	height: 240px;
	margin-top: 12px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: 14px;
	line-height: 1.95;
}

/* 发布开关 */
.publish-row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 20px;
	padding: 22px 0;
}

.publish-copy {
	display: flex;
	flex-direction: column;
	gap: 5px;
	min-width: 0;
}

.publish-title {
	font-size: 14px;
	font-weight: 500;
}

.publish-desc {
	color: var(--muted);
	font-size: 11px;
}

.publish-row switch {
	transform: scale(0.8);
	transform-origin: right center;
}

/* 保存区 */
.save-row {
	max-width: 520px;
	margin: 28px auto 0;
	text-align: center;
}

.save-row .btn {
	min-height: 50px;
}

.save-note {
	display: block;
	margin-top: 14px;
	color: var(--faint);
	font-size: 10px;
	line-height: 1.7;
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.sheet {
		max-width: 780px;
		margin: 0 auto;
		padding: 0 32px;
	}

	.field-row {
		flex-direction: row;
		gap: 36px;
	}

	.field-row .half {
		flex: 1;
		min-width: 0;
	}

	.field-row .half + .half {
		border-bottom: 1px solid var(--line);
	}
}
</style>
