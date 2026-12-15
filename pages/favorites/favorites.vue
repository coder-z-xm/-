<template>
	<view class="page page-favorites" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">Saved · {{ pad(favoriteNotes.length) }} Notes</text>
				<text class="page-title">我的收藏</text>
				<text class="title-english" lang="en">Keep what stays with you.</text>
				<text class="page-desc">把想再读一遍的笔记留在这里。</text>
			</view>
			<view class="social-sync">
				<text>{{ socialSyncState.message }}</text>
				<button size="mini" :disabled="socialSyncState.syncing" @click="refreshSocial">{{ socialSyncState.syncing ? '同步中' : '刷新社交状态' }}</button>
			</view>

			<view v-if="favoriteNotes.length" class="fav-list">
				<view
					v-for="note in favoriteNotes"
					:key="note.id"
					class="fav-item"
					@click="openNote(note.id)"
					@contextmenu.prevent="requestNoteDelete(note)"
				>
					<view class="fav-main">
						<view class="fav-top">
							<text class="fav-category">{{ note.category }}</text>
							<text class="fav-date">{{ formatUpdatedAt(note.updatedAt) }}</text>
						</view>
						<text class="fav-title">{{ note.title }}</text>
						<text class="fav-desc">{{ note.summary }}</text>
					</view>
					<note-actions :note="note" compact />
					<text class="fav-arrow">→</text>
				</view>
			</view>
			<button v-if="unloadedIds.length" class="load-favorites" :disabled="loadingFavorites" @click="loadMoreFavorites">{{ loadingFavorites ? '正在获取收藏笔记…' : `继续加载 ${unloadedIds.length} 篇收藏` }}</button>

			<view v-if="!favoriteNotes.length" class="fav-empty">
				<text class="empty-mark">☆</text>
				<text class="empty-title">{{ favoriteTotal ? '收藏笔记尚未载入' : '还没有收藏' }}</text>
				<text class="empty-desc">{{ favoriteTotal ? '可刷新社交状态后重试；不可访问的笔记不会显示。' : '在笔记详情或共享广场点「收藏」，就会出现在这里。' }}</text>
				<view class="btn btn-ghost empty-btn" @click="goNotes">去笔记仓库</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { computed, ref, watch } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, visibleNotes as notes } from '../../src/core/notesStore.js'
import { ensureSocialLoaded, isFavorite, social, socialSyncState, syncSocialFromCloud } from '../../src/core/socialStore.js'
import { cloudGetNote } from '../../src/core/cloud.js'
import { fromCloudNote } from '../../src/core/cloudModel.js'
import { user } from '../../src/core/userStore.js'
import { socialScope } from '../../src/core/socialModel.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'

onShow(() => {
	ensureSocialLoaded()
	ensureNotesLoaded().then(refreshSocial)
})

const remoteFavorites = ref([])
const unloadedIds = ref([])
const loadingFavorites = ref(false)
let loadEpoch = 0

watch(() => socialScope(user), () => {
	loadEpoch += 1
	remoteFavorites.value = []
	unloadedIds.value = []
	loadingFavorites.value = false
}, { flush: 'sync' })

async function refreshSocial() {
	const scope = socialScope(user)
	const result = await syncSocialFromCloud(notes.map(note => note.id))
	if (scope !== socialScope(user) || !user.cloud) return result
	const loaded = new Set([...notes, ...remoteFavorites.value].map(note => note.id))
	unloadedIds.value = Object.keys(social.favorites).filter(id => social.favorites[id] && !loaded.has(id) && /^[A-Za-z0-9_-]{6,64}$/.test(id))
	await loadMoreFavorites()
	return result
}

async function loadMoreFavorites() {
	if (loadingFavorites.value || !user.cloud) return
	loadingFavorites.value = true
	const epoch = ++loadEpoch
	const scope = socialScope(user)
	const batch = unloadedIds.value.slice(0, 20)
	for (let offset = 0; offset < batch.length; offset += 5) {
		const resolved = await Promise.all(batch.slice(offset, offset + 5).map(async id => {
			try { return fromCloudNote(await cloudGetNote(id)) } catch { return null }
		}))
		if (epoch !== loadEpoch || scope !== socialScope(user)) return
		const fetched = batch.slice(offset, offset + 5)
		unloadedIds.value = unloadedIds.value.filter(id => !fetched.includes(id))
		remoteFavorites.value = [...remoteFavorites.value, ...resolved.filter(Boolean)]
	}
	if (epoch === loadEpoch) loadingFavorites.value = false
}

const favoriteTotal = computed(() => Object.keys(social.favorites).filter(id => social.favorites[id]).length)
const favoriteNotes = computed(() => [...new Map([...notes, ...remoteFavorites.value].map(note => [note.id, note])).values()].filter(note => isFavorite(note.id)))

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function openNote(id) {
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) })
}

function goNotes() {
	uni.switchTab({ url: '/pages/notes/notes' })
}
</script>

<style scoped>
.social-sync { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.social-sync button { margin: 0; background: var(--paper); color: var(--ink); border: 1px solid var(--line); }
.load-favorites { margin: 20px auto; max-width: 820px; background: var(--paper); color: var(--ink); font-size: var(--type-p2-size); line-height: var(--type-p2-line); letter-spacing: var(--type-p2-track); font-weight: var(--type-p2-weight); }

.page-head {
	padding: 48px 0 28px;
}

.page-title {
	display: block;
	margin-top: 10px;
	font-family: var(--font-display);
	font-size: var(--type-h1-size);
	font-weight: var(--type-h1-weight);
	line-height: var(--type-h1-line);
	letter-spacing: var(--type-h1-track);
}

.page-desc {
	display: block;
	margin-top: 12px;
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.fav-list {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.fav-item {
	display: flex;
	align-items: center;
	gap: 16px;
	padding: 20px 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	cursor: pointer;
	transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.fav-main {
	display: flex;
	flex-direction: column;
	gap: 7px;
	flex: 1;
	min-width: 0;
}

.fav-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
}

.fav-category {
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.fav-date {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.fav-title {
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.fav-desc {
	overflow: hidden;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	text-overflow: ellipsis;
	white-space: nowrap;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.fav-arrow {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 14px;
}

.fav-empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 72px 24px;
	text-align: center;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.empty-mark {
	color: var(--blue);
	font-size: 34px;
	line-height: 1;
}

.empty-title {
	margin-top: 16px;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.empty-desc {
	margin-top: 8px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-btn {
	margin-top: 24px;
}

@media (hover: hover) {
	.fav-item:hover {
		transform: translateY(-2px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.fav-list {
		max-width: 820px;
		margin: 0 auto;
	}
}
</style>
