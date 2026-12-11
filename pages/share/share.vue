<template>
	<view class="page page-share" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header active="share" action="新建笔记" @action="create" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<text class="eyebrow">Commons · {{ pad(sharedNotes.length) }} Shared</text>
				<text class="page-title">共享广场</text>
				<text class="page-desc">看看大家正在记录什么。</text>
			</view>
			<view class="social-sync">
				<text>{{ socialSyncState.message }}</text>
				<button size="mini" :disabled="socialSyncState.syncing" @click="refreshSocial">{{ socialSyncState.syncing ? '同步中' : '刷新社交状态' }}</button>
			</view>

			<!-- 横幅 -->
			<view class="banner">
				<view class="banner-copy">
					<text class="eyebrow eyebrow-light">Open Notebook</text>
					<text class="banner-title">好想法，值得被看见。</text>
					<text class="banner-desc">把笔记分享给更多人，下一次灵感也许就来自这里。</text>
					<view class="banner-action" @click="manageShares">
						<text>分享我的笔记</text>
						<text class="banner-arrow">→</text>
					</view>
				</view>
				<text class="banner-index">02</text>
			</view>

			<!-- 推荐优先关注作者；云端同步成功后使用真实点赞计数。 -->
			<view class="filters">
				<view class="filters-list">
					<text v-for="option in sortOptions" :key="option.id" class="filter" :class="{ 'is-active': sortMode === option.id }" role="button" :aria-pressed="sortMode === option.id" tabindex="0" @click="sortMode = option.id" @keydown.enter="sortMode = option.id" @keydown.space.prevent="sortMode = option.id">{{ option.label }}</text>
				</view>
				<text class="filters-note">{{ sortHint }} · 共 {{ pad(sharedNotes.length) }} 篇</text>
			</view>

			<!-- 公开笔记 -->
			<view class="feed">
				<view class="post" v-for="(note, index) in sharedNotes" :key="note.id" @click="detail(note.id)" @contextmenu.prevent="requestNoteDelete(note)">
					<view class="post-head">
						<view class="avatar">{{ note.author.slice(0, 1) }}</view>

						<view class="author">
							<text class="author-name">{{ note.author }}</text>
							<text class="author-meta">{{ note.category }} · {{ formatUpdatedAt(note.updatedAt) }}</text>
						</view>

						<text
							class="follow"
							:class="{ 'is-active': isFollowing(note) }"
							@click.stop="toggleFollow(note)"
							>{{ isFollowing(note) ? '已关注' : '＋ 关注' }}</text>
					</view>

					<text class="post-title">{{ note.title }}</text>
					<text class="post-desc">{{ notePreviewText(note) }}</text>
					<note-metrics :note="note" />

					<view class="chips">
						<text class="chip" v-for="tag in note.tags" :key="tag">#{{ tag }}</text>
					</view>

					<view class="post-foot">
						<view class="post-actions">
							<text
								class="post-action"
								:class="{ 'is-active': isLiked(note.id) }"
								@click.stop="toggleLike(note.id, note.title)"
							>
								{{ isLiked(note.id) ? '♥' : '♡' }} {{ likeCount(note.id) }}
							</text>
							<text class="post-action" @click.stop="shareNote(note)">↗ 分享</text>
							<text
								class="post-action"
								:class="{ 'is-active': isFavorite(note.id) }"
								@click.stop="toggleFavorite(note.id, note.title)"
							>
								{{ isFavorite(note.id) ? '★ 已收藏' : '＋ 收藏' }}
							</text>
							<note-actions :note="note" compact />
						</view>

						<text class="post-index">{{ pad(index + 1) }}</text>
					</view>
				</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import NoteMetrics from '../../components/note-metrics/note-metrics.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'
import AppFooter from '../../components/app-footer/app-footer.vue'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, openNewNote, visibleNotes as notes } from '../../src/core/notesStore.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import {
	ensureSocialLoaded,
	socialSyncState,
	syncSocialFromCloud,
	isFavorite,
	isFollowing,
	isLiked,
	likeCount,
	toggleFavorite,
	toggleFollow,
	toggleLike
} from '../../src/core/socialStore.js'
import { copyNoteLink } from '../../src/core/share.js'
import { recordWebActivity } from '../../src/core/webActivity.js'
import { sortPublicNotes } from '../../src/core/socialModel.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import { communityNotes } from '../../src/data/sharedSamples.js'
import { notePreviewText } from '../../src/core/noteDocument.js'
import { user } from '../../src/core/userStore.js'

onShow(() => {
	ensureSocialLoaded()
	ensureNotesLoaded().then(refreshSocial)
})

const sortMode = ref('recommended')
const sortOptions = [
	{ id: 'recommended', label: '推荐' },
	{ id: 'latest', label: '最新' },
	{ id: 'popular', label: '热门' }
]
const sortHint = computed(() => ({ recommended: '优先关注作者', latest: '按最近更新', popular: socialSyncState.lastSyncedAt ? '按云端点赞' : '按本机点赞' })[sortMode.value])
const sharedNotes = computed(() => sortPublicNotes(communityNotes(notes, user.id), sortMode.value, { likeCount, isFollowing }))

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function detail(id) {
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) })
}

function create() {
	openNewNote()
}

function shareNote(note) {
	copyNoteLink(note.id)
	recordWebActivity('share', { targetId: note.id, title: note.title })
}

function manageShares() {
	uni.navigateTo({ url: '/pages/manage/manage' })
}

function refreshSocial() {
	return syncSocialFromCloud(notes.map(note => note.id))
}
</script>

<style scoped>
.social-sync { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; color: var(--muted); font-size: 11px; }
.social-sync button { margin: 0; background: var(--paper); color: var(--ink); border: 1px solid var(--line); }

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

/* 横幅：深蓝纸面 + 方格 */
.banner {
	position: relative;
	display: flex;
	align-items: flex-end;
	min-height: 220px;
	padding: 28px;
	overflow: hidden;
	background-color: var(--hero-a);
	background-image:
		linear-gradient(rgba(255, 255, 255, 0.075) 1px, transparent 1px),
		linear-gradient(90deg, rgba(255, 255, 255, 0.075) 1px, transparent 1px),
		var(--banner-bg);
	background-size: 26px 26px, 26px 26px, 100% 100%;
	border: 1px solid rgba(255, 255, 255, 0.18);
	border-radius: var(--r-lg);
	box-shadow:
		0 1px 2px rgba(0, 0, 0, 0.12),
		0 26px 52px -30px var(--blue-glow),
		inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.banner::before {
	content: "";
	position: absolute;
	inset: 0;
	background: radial-gradient(70% 120% at 0% 0%, var(--banner-glow), rgba(255, 255, 255, 0) 55%);
	pointer-events: none;
}

.banner::after {
	content: "";
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	height: 2px;
	background: var(--jet-brand);
	opacity: 0.85;
	pointer-events: none;
}

.banner-copy {
	position: relative;
	z-index: 1;
	max-width: 560px;
}

.eyebrow-light {
	color: rgba(247, 247, 245, 0.56);
}

.banner-title {
	display: block;
	margin-top: 16px;
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: clamp(26px, 5vw, 36px);
	font-weight: 600;
	line-height: 1.3;
	letter-spacing: -0.02em;
}

.banner-desc {
	display: block;
	max-width: 420px;
	margin-top: 12px;
	color: rgba(247, 247, 245, 0.64);
	font-size: 12px;
	line-height: 1.8;
}

.banner-action {
	display: inline-flex;
	align-items: center;
	gap: 10px;
	margin-top: 22px;
	padding: 9px 14px;
	border: 1px solid rgba(247, 247, 245, 0.28);
	border-radius: var(--r-sm);
	background: rgba(255, 255, 255, 0.08);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 8px 18px -12px rgba(0, 0, 0, 0.55);
	color: var(--on-dark);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.banner-arrow {
	font-size: 12px;
}

.banner-index {
	position: absolute;
	right: 18px;
	bottom: -40px;
	font-family: var(--font-display);
	font-size: 180px;
	line-height: 1;
	letter-spacing: -0.06em;
	color: rgba(247, 247, 245, 0.07);
	pointer-events: none;
}

/* 排序 */
.filters {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 20px;
	margin-top: 28px;
	padding-bottom: 14px;
	border-bottom: 1px solid var(--line);
}

.filters-list {
	display: flex;
	align-items: center;
	gap: 22px;
}

.filter {
	position: relative;
	cursor: pointer;
	padding-bottom: 4px;
	color: var(--faint);
	font-size: 13px;
}

.filter:focus-visible {
	outline: 2px solid var(--blue);
	outline-offset: 5px;
}

.filter.is-active {
	color: var(--ink);
	font-weight: 600;
}

.filter.is-active::after {
	content: "";
	position: absolute;
	left: 0;
	right: 0;
	bottom: -15px;
	height: 2px;
	background: var(--blue);
}

.filters-note {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.08em;
	color: var(--faint);
}

/* 笔记流 */
.feed {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 14px;
	margin-top: 18px;
}

.post {
	display: flex;
	flex-direction: column;
	padding: 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	transform: perspective(1000px) rotateX(0deg) translateY(0);
	transform-style: preserve-3d;
	cursor: pointer;
	transition: border-color 0.2s ease, box-shadow 0.3s ease, transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
}

.post-head {
	display: flex;
	align-items: center;
	gap: 11px;
}

.avatar {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 36px;
	height: 36px;
	flex-shrink: 0;
	background: linear-gradient(160deg, var(--tint-soft-top) 0%, var(--tint-soft-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight), 0 4px 10px -7px var(--blue-glow);
	color: var(--blue);
	font-family: var(--font-display);
	font-size: 15px;
	line-height: 1;
}

.author {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}

.author-name {
	font-size: 12px;
	font-weight: 600;
}

.author-meta {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
	color: var(--faint);
}

.follow.is-active {
	color: var(--muted);
	box-shadow: none;
}

.follow {
	margin-left: auto;
	flex-shrink: 0;
	padding: 6px 10px;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--blue);
	font-size: 10px;
	cursor: pointer;
	transition: background 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}

.post-title {
	display: block;
	margin-top: 20px;
	font-family: var(--font-display);
	font-size: 21px;
	font-weight: 600;
	line-height: 1.35;
	letter-spacing: -0.02em;
}

.post-desc {
	display: block;
	margin-top: 10px;
	color: var(--muted);
	font-size: 12px;
	line-height: 1.85;
}

.chips {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 14px;
}

.chip {
	padding: 4px 8px;
	background: linear-gradient(180deg, var(--chip-top) 0%, var(--chip-bottom) 100%);
	border-radius: var(--r-sm);
	box-shadow: inset 0 1px 0 var(--surface-highlight);
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.04em;
}

.post-foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	margin-top: 20px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.post-actions {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 12px 18px;
}

.post-action.is-active {
	color: var(--blue);
}

.post-action {
	color: var(--muted);
	font-size: 11px;
	cursor: pointer;
	transition: color 0.2s ease;
}

.post-action:first-child {
	color: var(--clay);
}

.post-index {
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.1em;
	color: var(--faint);
}

@media (hover: hover) {
	.banner-action:hover {
		background: rgba(255, 255, 255, 0.14);
		border-color: rgba(247, 247, 245, 0.48);
		transform: translateY(-1px);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.24), 0 12px 24px -14px rgba(0, 0, 0, 0.6);
	}

	.post:hover {
		border-color: var(--line-strong);
		transform: perspective(1000px) rotateX(0.8deg) translateY(-5px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}

	.follow:hover {
		background: var(--card);
		transform: translateY(-1px);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
	}

	.post-action:hover {
		color: var(--blue);
	}
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.banner {
		min-height: 260px;
		padding: 40px;
	}

	.feed {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
	}

	.post {
		padding: 26px;
	}
}
</style>
