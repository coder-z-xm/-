<template>
	<view class="page page-heatmap" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow">Knowledge Heatmap · 知识热力图</text>
				<text class="page-title">知识，长成一片星云。</text>
				<text class="page-desc">
					圈的大小综合知识点基础权重与关联笔记数；当前是视觉原型。点击圆圈查看，像观察一张会呼吸的知识地图。
				</text>
			</view>

			<view class="heatmap-panel">
				<view class="heatmap-toolbar">
					<view class="heatmap-legend">
						<text class="legend-dot"></text>
						<text class="legend-text">笔记关联度</text>
					</view>

					<view class="heatmap-zoom" @click="zoomed = !zoomed">
						<text>{{ zoomed ? '−' : '＋' }}</text>
					</view>
				</view>

				<view class="heatmap-stage">
					<view class="heatmap-map" :class="{ 'is-zoomed': zoomed }">
						<view
							v-for="(node, index) in nodes"
							:key="node.id"
							class="heat-node"
							:class="{
								'is-active': selected === node.id,
								'is-minor': node.weight < 0.68
							}"
							:style="nodeStyle(node, index)"
							@click="selectNode(node)"
						>
							<view class="heat-blob"></view>
							<text class="heat-label">{{ node.label }}</text>
						</view>
					</view>
				</view>

				<view class="heatmap-footer">
					<text class="heatmap-selected">{{ selectedNode.label }}</text>
					<text class="heatmap-meta">
						{{
							selectedNode.count > 0
								? `${selectedNode.count} 条关联笔记 · 权重 ${selectedNode.weight.toFixed(2)}`
								: `示例知识点 · 权重 ${selectedNode.weight.toFixed(2)}`
						}}
					</text>
				</view>
			</view>

			<text class="heatmap-note">
				当前为视觉原型：热度暂用示例权重与笔记标签统计，后续可从笔记内容自动抽取知识点。
			</text>
		</view>
	</view>
</template>

<script setup>
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, visibleNotes as notes } from '../../src/core/notesStore.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

// 位置是百分比，圆圈大小由权重决定；参考力扣的知识气泡布局
const baseNodes = [
	{ id: 'algebra', label: '代数', x: 18, y: 20, weight: 0.82 },
	{ id: 'geometry', label: '几何', x: 38, y: 16, weight: 1.02 },
	{ id: 'function', label: '函数', x: 61, y: 15, weight: 1.2 },
	{ id: 'trig', label: '三角函数', x: 82, y: 26, weight: 0.96 },
	{ id: 'sequence', label: '数列', x: 31, y: 33, weight: 0.82 },
	{ id: 'vector', label: '向量', x: 51, y: 31, weight: 0.92 },
	{ id: 'probability', label: '概率', x: 69, y: 35, weight: 0.76 },
	{ id: 'derivative', label: '导数', x: 15, y: 45, weight: 1.05 },
	{ id: 'integral', label: '积分', x: 37, y: 49, weight: 0.95 },
	{ id: 'equation', label: '方程', x: 57, y: 47, weight: 0.72 },
	{ id: 'inequality', label: '不等式', x: 76, y: 49, weight: 0.82 },
	{ id: 'complex', label: '复数', x: 11, y: 68, weight: 0.62 },
	{ id: 'solid', label: '立体几何', x: 29, y: 69, weight: 1.0 },
	{ id: 'analytic', label: '解析几何', x: 48, y: 65, weight: 0.86 },
	{ id: 'statistics', label: '统计', x: 67, y: 63, weight: 0.72 },
	{ id: 'calculus', label: '微积分', x: 86, y: 65, weight: 0.9 },
	{ id: 'matrix', label: '矩阵', x: 89, y: 43, weight: 0.66 },
	{ id: 'linear', label: '线性代数', x: 84, y: 81, weight: 0.76 },
	{ id: 'number', label: '数论', x: 67, y: 83, weight: 0.56 },
	{ id: 'combinatorics', label: '组合', x: 47, y: 83, weight: 0.62 },
	{ id: 'set', label: '集合', x: 24, y: 85, weight: 0.58 },
	{ id: 'logic', label: '逻辑', x: 59, y: 77, weight: 0.62 },
	{ id: 'conic', label: '圆锥曲线', x: 78, y: 91, weight: 0.62 },
	{ id: 'quadratic', label: '二次函数', x: 11, y: 88, weight: 0.68 }
]

const selected = ref('function')
const zoomed = ref(false)

onShow(() => {
	ensureNotesLoaded()
})

// 笔记里出现过的标签 / 分类 / 知识点，会轻微增加对应圈的权重
const topicCounts = computed(() => {
	const counts = Object.create(null)

	notes.forEach(note => {
		// 同一篇笔记即使分类、标签、正文都命中同一个知识点，也只算 1 条
		const matched = new Set()
		const keys = [note.category, ...(note.tags || [])].filter(Boolean)

		keys.forEach(key => matched.add(key))

		const text = `${note.title || ''} ${note.content || ''}`

		baseNodes.forEach(node => {
			if (text.includes(node.label)) matched.add(node.label)
		})

		matched.forEach(key => {
			counts[key] = (counts[key] || 0) + 1
		})
	})

	return counts
})

const nodes = computed(() =>
	baseNodes.map(node => {
		const count = topicCounts.value[node.label] || 0
		const weight = Math.min(1.35, node.weight + count * 0.08)

		return {
			...node,
			count,
			weight
		}
	})
)

const selectedNode = computed(
	() => nodes.value.find(node => node.id === selected.value) || nodes.value[0]
)

function selectNode(node) {
	selected.value = node.id
}

function nodeStyle(node, index) {
	return {
		left: node.x + '%',
		top: node.y + '%',
		zIndex: selected.value === node.id ? 99 : index + 1,
		'--w': node.weight,
		'--dur': `${8 + (index % 5)}s`,
		'--delay': `-${(index % 7) * 0.9}s`,
		'--dx': `${3 + (index % 4)}px`,
		'--dy': `${-4 - (index % 3)}px`
	}
}
</script>

<style scoped>
.page-heatmap {
	padding-bottom: 88px;
}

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
	max-width: 620px;
	margin-top: 12px;
	color: var(--muted);
	font-size: 14px;
	line-height: 1.8;
}

/* 深色知识气泡面板 */
.heatmap-panel {
	position: relative;
	margin-top: 12px;
	padding: 18px;
	background: #18181a;
	border: 1px solid rgba(255, 255, 255, 0.08);
	border-radius: 26px;
	box-shadow:
		0 1px 2px rgba(0, 0, 0, 0.4),
		0 28px 70px -40px rgba(0, 0, 0, 0.8),
		inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.heatmap-toolbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 2px 4px 14px;
}

.heatmap-legend {
	display: flex;
	align-items: center;
	gap: 9px;
}

.legend-dot {
	width: 8px;
	height: 8px;
	border-radius: 50%;
	background: #6ee787;
	box-shadow: 0 0 14px rgba(110, 231, 135, 0.7);
}

.legend-text {
	color: #8b8b91;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
}

.heatmap-zoom {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 38px;
	height: 38px;
	background: rgba(255, 255, 255, 0.03);
	border: 1px solid rgba(255, 255, 255, 0.14);
	border-radius: 10px;
	color: #d8d8dc;
	font-family: var(--font-mono);
	font-size: 18px;
	line-height: 1;
	cursor: pointer;
	transition: background-color 0.2s ease, border-color 0.2s ease;
}

.heatmap-stage {
	position: relative;
	height: clamp(440px, 64vh, 680px);
	overflow: hidden;
	background:
		radial-gradient(circle at 48% 42%, #232326 0%, #19191b 58%, #151517 100%);
	border: 1px solid rgba(255, 255, 255, 0.04);
	border-radius: 18px;
}

.heatmap-map {
	position: absolute;
	inset: 0;
	transform-origin: 50% 50%;
	transition: transform 0.6s cubic-bezier(0.22, 1, 0.36, 1);
}

.heatmap-map.is-zoomed {
	transform: scale(1.12);
}

.heat-node {
	--size: calc(clamp(34px, 7vw, 112px) * var(--w));
	position: absolute;
	display: flex;
	align-items: center;
	justify-content: center;
	width: var(--size);
	height: var(--size);
	margin-top: calc(var(--size) * -0.5);
	margin-left: calc(var(--size) * -0.5);
	cursor: pointer;
	-webkit-tap-highlight-color: transparent;
}

.heat-blob {
	position: absolute;
	inset: 0;
	background:
		radial-gradient(circle at 36% 28%, rgba(255, 255, 255, 0.1) 0%, rgba(255, 255, 255, 0.035) 48%, rgba(0, 0, 0, 0.18) 100%);
	border-radius: 50%;
	box-shadow:
		inset 0 -2px 0 rgba(110, 231, 135, 0.16),
		inset 0 1px 0 rgba(255, 255, 255, 0.1),
		0 20px 45px -24px rgba(0, 0, 0, 0.9);
	animation: blob-breathe var(--dur) ease-in-out var(--delay) infinite alternate;
	will-change: transform, border-radius;
}

.heat-blob::after {
	content: '';
	position: absolute;
	right: 22%;
	bottom: 8%;
	left: 22%;
	height: 2px;
	background: rgba(110, 231, 135, 0.34);
	border-radius: 999px;
	filter: blur(0.3px);
}

.heat-label {
	position: relative;
	z-index: 2;
	padding: 0 12%;
	color: #6ee787;
	font-family: var(--font-mono);
	font-size: clamp(8px, 1.05vw, 12px);
	line-height: 1.25;
	text-align: center;
	white-space: nowrap;
	pointer-events: none;
}

.heat-node.is-minor {
	opacity: 0.72;
}

.heat-node.is-active {
	z-index: 99;
}

.heat-node.is-active .heat-blob {
	background:
		radial-gradient(circle at 36% 28%, #d7ffdd 0%, #6ee787 48%, #329b46 100%);
	box-shadow:
		0 0 0 1px rgba(180, 255, 190, 0.8),
		0 0 38px rgba(110, 231, 135, 0.45),
		0 24px 48px -24px rgba(0, 0, 0, 0.8);
}

.heat-node.is-active .heat-blob::after {
	background: rgba(10, 38, 16, 0.35);
}

.heat-node.is-active .heat-label {
	color: #0e1f12;
	font-weight: 700;
}

.heatmap-footer {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 16px;
	padding: 16px 6px 4px;
}

.heatmap-selected {
	color: #6ee787;
	font-family: var(--font-display);
	font-size: 18px;
	font-weight: 600;
	letter-spacing: 0.02em;
}

.heatmap-meta {
	color: #77777e;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.06em;
	text-align: right;
}

.heatmap-note {
	display: block;
	margin-top: 14px;
	color: var(--faint);
	font-size: 10px;
	line-height: 1.7;
	text-align: center;
}

@keyframes blob-breathe {
	0% {
		border-radius: 48% 52% 50% 50% / 50% 48% 52% 50%;
		transform: translate(calc(var(--dx) * -1), calc(var(--dy) * -1)) scale(0.98) rotate(-1deg);
	}

	50% {
		border-radius: 52% 48% 50% 50% / 48% 52% 50% 50%;
		transform: translate(var(--dx), var(--dy)) scale(1.02) rotate(1deg);
	}

	100% {
		border-radius: 50%;
		transform: translate(calc(var(--dx) * -0.5), calc(var(--dy) * 0.5)) scale(1) rotate(0);
	}
}

@media (hover: hover) {
	.heatmap-zoom:hover {
		background: rgba(255, 255, 255, 0.08);
		border-color: rgba(255, 255, 255, 0.24);
	}
}

@media (max-width: 600px) {
	.heatmap-panel {
		padding: 12px;
		border-radius: 20px;
	}

	.heatmap-stage {
		height: 480px;
	}

	.heat-node {
		--size: calc(clamp(30px, 11vw, 82px) * var(--w));
	}

	.heat-label {
		font-size: 8px;
	}

	.heat-node.is-minor {
		opacity: 0.5;
	}

	.heatmap-footer {
		flex-direction: column;
		gap: 4px;
	}

	.heatmap-meta {
		text-align: left;
	}
}

@media (prefers-reduced-motion: reduce) {
	.heat-blob {
		animation: none;
	}
}
</style>
