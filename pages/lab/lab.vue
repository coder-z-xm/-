<template>
	<view class="page page-lab" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" :back-hook="handleBack" />
		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">More Than Formulas</text>
				<text class="page-title">公式不只是文本</text>
				<text class="title-english" lang="en">Change. Observe. Learn.</text>
				<text class="page-desc">选一个公式，改参数、看曲线、验证结论，再把当前卡片加入笔记。</text>
			</view>
			<view class="lab-toolbar">
				<view class="lab-tool-capsule" role="group" aria-label="公式工具">
				<button class="tool-button" :class="{'is-active':showCatalog}" :aria-expanded="showCatalog" aria-controls="formula-catalog" @click="toggleCatalog">{{ showCatalog ? '返回当前卡片' : '公式目录 · ' + templates.length }}</button>
				<button class="tool-button" :class="{'is-active':!showCatalog && activeCard.type==='custom'}" @click="selectFormula('custom')">自由绘图</button>
				<button v-if="activeCard.type !== 'custom'" class="tool-button" :class="{'is-active':favoriteIds.includes(activeCard.type)}" :aria-pressed="favoriteIds.includes(activeCard.type)" @click="toggleFavorite(activeCard.type)">{{ favoriteIds.includes(activeCard.type) ? '★ 已收藏公式' : '☆ 收藏公式' }}</button>
				</view>
				<text class="toolbar-note">{{ activeTemplate.name }} · 参数在当前页面保留</text>
			</view>
			<view v-if="showCatalog" id="formula-catalog" class="catalog">
				<view class="catalog-head"><input v-model="query" class="catalog-search" placeholder="搜索公式、分类或表达式" maxlength="80" /><text class="catalog-count">{{ filteredTemplates.length }} 个公式</text></view>
				<view class="catalog-layout">
					<view class="categories" role="group" aria-label="公式分类">
						<text class="category-caption">公式分类</text>
						<button v-for="item in categories" :key="item" class="category-button" :class="{ active: category === item }" :aria-pressed="category === item" @click="category = item"><text>{{ item }}</text><text class="category-count">{{ item === '全部' ? templates.length : templates.filter(template => template.category === item).length }}</text></button>
						<button class="category-button favorite-filter" :class="{ active: onlyFavorites }" :aria-pressed="onlyFavorites" @click="onlyFavorites = !onlyFavorites"><text>★ 收藏</text><text class="category-count">{{ favoriteIds.length }}</text></button>
					</view>
					<view class="catalog-results">
				<view class="catalog-grid">
					<view v-for="item in filteredTemplates" :key="item.id" class="catalog-item" role="button" tabindex="0" @click="selectFormula(item.id)" @keydown.enter="selectFormula(item.id)">
						<view class="catalog-item-top"><text class="catalog-category">{{ item.category }}</text><button class="favorite-button" :aria-label="(favoriteIds.includes(item.id) ? '取消收藏' : '收藏') + item.name" @click.stop="toggleFavorite(item.id)">{{ favoriteIds.includes(item.id) ? '★' : '☆' }}</button></view>
						<text class="catalog-title">{{ item.name }}</text>
						<math-display class="catalog-formula" :latex="formulaToLatex(item)" :text="item.expression" />
					</view>
				</view>
				<text v-if="!filteredTemplates.length" class="empty-state">没有匹配的公式，试试其他关键词。</text>
					</view>
				</view>
			</view>
			<formula-card v-else :key="activeCard.type" v-model="activeCard" :show-actions="true" workspace @add-to-note="addToNote" @change="rememberCard" />
			<view class="lab-foot">
				<text class="lab-foot-title">把实验留在笔记里</text>
				<text class="lab-foot-desc">卡片保存公式类型和参数，重新打开可继续调整。图形按数值采样绘制；定义域外与无穷值会断开，不进行通用符号求解。</text>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import { createFormulaCard, decodeFormulaCard, encodeFormulaCard, formulaFavoritesKey, formulaTemplates, getFormulaTemplate, normalizeFormulaCard } from '../../src/core/formulaCards.js'
import { ensureUserLoaded, user } from '../../src/core/userStore.js'
import AppHeader from '../../components/app-header/app-header.vue'
import FormulaCard from '../../components/formula-card/formula-card.vue'
import MathDisplay from '../../components/math-display/math-display.vue'
import { formulaToLatex } from '../../src/core/formulaLatex.js'

const templates = formulaTemplates()
const activeCard = ref(createFormulaCard('shm'))
const remembered = new Map()
const showCatalog = ref(false)
const query = ref('')
const category = ref('全部')
const onlyFavorites = ref(false)
const favoriteIds = ref([])
const favoriteKey = computed(() => formulaFavoritesKey(user))
const categories = ['全部', ...new Set(templates.map(item => item.category))]
const activeTemplate = computed(() => getFormulaTemplate(activeCard.value))
const filteredTemplates = computed(() => {
	const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
	return templates.filter(item => (!onlyFavorites.value || favoriteIds.value.includes(item.id)) && (category.value === '全部' || category.value === item.category) && terms.every(term => `${item.name} ${item.category} ${item.expression}`.toLowerCase().includes(term)))
})
watch(favoriteKey, key => {
	try {
		const raw = uni.getStorageSync(key)
		const saved = typeof raw === 'string' && raw ? JSON.parse(raw) : raw
		favoriteIds.value = Array.isArray(saved) ? [...new Set(saved)].filter(id => templates.some(item => item.id === id)) : []
	} catch { favoriteIds.value = [] }
}, { immediate: true })

onLoad(options => {
	ensureUserLoaded()
	if (options?.card) {
		const card = decodeFormulaCard(options.card)
		if (card) activeCard.value = card
	} else if (options?.type && getFormulaTemplate(options.type)) {
		activeCard.value = createFormulaCard(options.type)
	}
})
// 卡片视图是「公式目录」的下一级：返回时先回目录，再按一次才离开页面。
// 用一个同 URL 的 history 条目承载这一层，浏览器返回键和页头返回键都能生效。
function browserHistoryAvailable() {
	return typeof window !== 'undefined' && typeof window.history !== 'undefined' && typeof window.history.pushState === 'function'
}
function pushCardHistory() {
	if (!browserHistoryAvailable() || showCatalog.value) return
	if (window.history.state?.zhixuLabCard) return
	try { window.history.pushState({ zhixuLabCard: true }, '', window.location.href) } catch { /* 浏览器不支持时退回页面内状态 */ }
}
function handlePopState() {
	if (window.history.state?.zhixuLabCard) showCatalog.value = false
	else if (!showCatalog.value) showCatalog.value = true
}
function handleBack() {
	if (!showCatalog.value) {
		if (browserHistoryAvailable() && window.history.state?.zhixuLabCard) window.history.back()
		else showCatalog.value = true
		return true
	}
	return false
}
function toggleCatalog() {
	if (showCatalog.value) { showCatalog.value = false; return }
	handleBack()
}
onMounted(() => {
	if (browserHistoryAvailable()) window.addEventListener('popstate', handlePopState)
	pushCardHistory()
})
onBeforeUnmount(() => {
	if (browserHistoryAvailable()) window.removeEventListener('popstate', handlePopState)
})
watch(showCatalog, value => { if (!value) pushCardHistory() })
function rememberCard(card = activeCard.value) {
	const normalized = normalizeFormulaCard(card)
	if (normalized) remembered.set(normalized.type, normalized)
}
function selectFormula(type) {
	rememberCard()
	activeCard.value = remembered.get(type) || createFormulaCard(type)
	showCatalog.value = false
}
function addToNote(card) {
	const payload = encodeFormulaCard(card)
	if (!payload) return
	uni.navigateTo({ url: '/pages/editor/editor?card=' + payload })
}
function toggleFavorite(id) {
	favoriteIds.value = favoriteIds.value.includes(id) ? favoriteIds.value.filter(item => item !== id) : [...favoriteIds.value, id]
	try { uni.setStorageSync(favoriteKey.value, JSON.stringify(favoriteIds.value)) }
	catch { uni.showToast({ title: '存储不可用，收藏仅保留本次页面', icon: 'none' }) }
}
</script>

<style scoped>
.page-lab { padding-bottom: 88px; }
.page-head { padding: 48px 0 28px; }
.page-title { display: block; margin-top: 10px; font-family: var(--font-display); font-size: var(--type-h1-size); font-weight: var(--type-h1-weight); line-height: var(--type-h1-line); letter-spacing: var(--type-h1-track); }
.page-desc { display: block; max-width: 620px; margin-top: 12px; color: var(--muted); font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.lab-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 16px; }
.tool-button,.category-button { margin: 0; padding: 7px 12px; border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--surface-top); color: var(--ink); font-size: var(--type-cta-size); line-height: var(--type-cta-line); cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.tool-button::after,.category-button::after,.catalog-item::after { border: 0; }
.toolbar-note { color: var(--muted); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.catalog-head { display: flex; align-items: center; gap: 16px; margin-bottom: 20px; }
.catalog-search { flex: 1; min-width: 0; height: 44px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: var(--r-md); background: var(--surface-top); color: var(--ink); font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.catalog-count { flex-shrink: 0; color: var(--muted); font-family: var(--font-mono); font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.catalog-layout { display: grid; grid-template-columns: 164px minmax(0, 1fr); gap: 18px; align-items: start; }
.categories { display: grid; gap: 4px; padding: 8px; border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface-top); }
.category-caption { padding: 4px 9px 10px; color: var(--faint); font-size: var(--type-caption-size); letter-spacing: var(--type-caption-track); line-height: var(--type-caption-line); font-weight: var(--type-caption-weight); }
.category-button { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; padding: 7px 8px; border-color: transparent; background: transparent; text-align: left; white-space: normal; }
.category-count { opacity: .6; font-family: var(--font-mono); font-size: var(--type-meta-size); line-height: var(--type-meta-line); letter-spacing: var(--type-meta-track); font-weight: var(--type-meta-weight); }
.favorite-filter { margin-top: 8px; border-top-color: var(--line); }
.catalog-results { min-width: 0; }
.category-button.active { background: var(--fill); color: var(--onfill); }
.catalog-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 14px; }
.catalog-item { margin: 0; padding: 15px; border: 1px solid var(--surface-border); border-radius: var(--r-md); background: var(--surface-top); color: var(--ink); text-align: left; white-space: normal; line-height: 1.5; cursor: pointer; }
.catalog-category,.catalog-title,.catalog-formula { display: block; }
.catalog-category { color: var(--muted); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }
.catalog-item-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.favorite-button { margin: 0; padding: 0 4px; background: transparent; color: var(--ink); font-size: var(--type-cta-size); line-height: var(--type-cta-line); cursor: pointer; letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.favorite-button::after { border: 0; }
.catalog-title { margin-top: 8px; font-size: var(--type-h5-size); font-weight: var(--type-h5-weight); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); }
.catalog-formula { margin-top: 10px; padding: 5px 0; color: var(--ink-2); font-size: var(--type-code-snippet-size); line-height: var(--type-code-snippet-line); letter-spacing: var(--type-code-snippet-track); font-weight: var(--type-code-snippet-weight); }
.empty-state { display: block; padding: 36px 0; color: var(--muted); text-align: center; }
.lab-foot { max-width: 680px; margin: 28px auto 0; text-align: center; }
.lab-foot-title { display: block; color: var(--ink-2); font-size: var(--type-h5-size); font-weight: var(--type-h5-weight); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); }
.lab-foot-desc { display: block; margin-top: 6px; color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.page-lab .shell { max-width: 1040px; }
@media (min-width:1300px) { .catalog-grid { grid-template-columns: repeat(3,minmax(0,1fr)); } }
@media (max-width:760px) { .catalog-layout { grid-template-columns: minmax(0, 1fr); gap: 16px; } .categories { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px; } .category-caption { width: 100%; padding: 2px 4px 4px; } .category-button { gap: 6px; padding: 7px 9px; border-color: var(--line); font-size: var(--type-cta-size); line-height: var(--type-cta-line); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); } .favorite-filter { margin-top: 0; } }
@media (max-width:600px) { .catalog-grid { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px; } .catalog-item { padding: 14px; } .catalog-title { font-size: var(--type-h5-size); line-height: var(--type-h5-line); letter-spacing: var(--type-h5-track); font-weight: var(--type-h5-weight); } }
@media (max-width:360px) { .catalog-grid { grid-template-columns: 1fr; } }
.lab-tool-capsule{display:inline-flex;align-items:center;gap:4px;max-width:100%;box-sizing:border-box;padding:4px;border:1px solid var(--line-strong);border-radius:999px;background:var(--card);overflow-x:auto}
.lab-tool-capsule .tool-button{flex-shrink:0;padding:9px 15px;border:0;border-radius:999px;background:transparent;color:var(--muted);white-space:nowrap}
.lab-tool-capsule .tool-button.is-active{background:var(--blue-wash);color:var(--blue)}
.lab-tool-capsule .tool-button:hover{background:var(--line)}
.page-lab :deep(.formula-card .card-title){font-size:clamp(20px,3vw,24px);line-height:1.3}
.page-lab :deep(.entry-label){font-size:13px;line-height:21px}
.page-lab :deep(.entry-input){font-size:14px;height:38px}
.page-lab :deep(.entry-hint),.page-lab :deep(.entry-error){font-size:11.5px;line-height:19px}
</style>
