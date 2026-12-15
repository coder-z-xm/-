<template>
	<view class="page page-follows" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<view class="page-head">
				<text class="eyebrow" lang="en">Following · {{ pad(followed.length) }} Authors</text>
				<text class="page-title">关注列表</text>
				<text class="title-english" lang="en">Follow curious minds.</text>
				<text class="page-desc">在共享广场关注作者后，会在这里看到他们的公开笔记。</text>
			</view>
			<view class="social-sync">
				<text>{{ socialSyncState.message }}</text>
				<button size="mini" :disabled="socialSyncState.syncing" @click="refreshSocial">{{ socialSyncState.syncing ? '同步中' : '刷新社交状态' }}</button>
			</view>

			<view v-if="followed.length" class="follow-list">
				<view v-for="item in followed" :key="item.key" class="follow-item">
					<view class="follow-head">
						<view class="follow-avatar">{{ item.name.slice(0, 1) }}</view>
						<view class="follow-copy">
							<text class="follow-name">{{ item.name }}</text>
							<text class="follow-meta">{{ item.notes.length }} 篇公开笔记</text>
						</view>
						<text class="follow-action" @click="unfollow(item)">取消关注</text>
					</view>

					<view v-if="item.notes.length" class="follow-notes">
						<view
							v-for="note in item.notes"
							:key="note.id"
							class="follow-note"
							@contextmenu.prevent="requestNoteDelete(note)"
						>
							<text class="follow-note-title" @click="openNote(note.id)">{{ note.title }} →</text>
							<note-actions :note="note" compact />
						</view>
					</view>
					<text v-else class="follow-empty">关注后还没有拉到这位作者的笔记。</text>
				</view>
			</view>

			<view v-else class="empty">
				<text class="empty-mark">＋</text>
				<text class="empty-title">还没有关注任何人</text>
				<text class="empty-desc">去共享广场看看，点作者旁的「关注」即可。</text>
				<view class="btn btn-ghost empty-btn" @click="goShare">去共享广场</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, visibleNotes as notes } from '../../src/core/notesStore.js'
import {
	ensureSocialLoaded,
	socialSyncState,
	syncSocialFromCloud,
	followedAuthors,
	toggleFollow
} from '../../src/core/socialStore.js'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'

onShow(() => {
	ensureSocialLoaded()
	ensureNotesLoaded().then(refreshSocial)
})

function refreshSocial() { return syncSocialFromCloud(notes.map(note => note.id)) }

const followed = computed(() => followedAuthors(notes))

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function unfollow(author) {
	toggleFollow(author)
	uni.showToast({ title: '已取消关注', icon: 'none' })
}

function openNote(id) {
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) })
}

function goShare() {
	uni.switchTab({ url: '/pages/share/share' })
}
</script>

<style scoped>
.social-sync { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; color: var(--muted); font-size: var(--type-caption-size); line-height: var(--type-caption-line); letter-spacing: var(--type-caption-track); font-weight: var(--type-caption-weight); }
.social-sync button { margin: 0; background: var(--paper); color: var(--ink); border: 1px solid var(--line); }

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

.follow-list {
	display: flex;
	flex-direction: column;
	gap: 14px;
}

.follow-item {
	padding: 20px 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.follow-head {
	display: flex;
	align-items: center;
	gap: 14px;
}

.follow-avatar {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 40px;
	height: 40px;
	background: var(--blue-wash);
	border-radius: 50%;
	color: var(--blue);
	font-family: var(--font-display);
	font-size: 17px;
	font-weight: 500;
}

.follow-copy {
	display: flex;
	flex-direction: column;
	gap: 4px;
	flex: 1;
	min-width: 0;
}

.follow-name {
	color: var(--ink);
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.follow-meta {
	color: var(--faint);
	font-size: var(--type-meta-size);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.follow-action {
	flex-shrink: 0;
	padding: 7px 12px;
	border: 1px solid var(--surface-border);
	border-radius: var(--r-sm);
	color: var(--clay);
	font-size: var(--type-cta-size);
	cursor: pointer;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.follow-action:hover {
	border-color: var(--clay);
}

.follow-notes {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin-top: 16px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.follow-note {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.follow-note-title {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	color: var(--muted);
	text-overflow: ellipsis;
	white-space: nowrap;
	cursor: pointer;
}

.follow-note-title:hover {
	color: var(--blue);
}

.follow-empty {
	display: block;
	margin-top: 14px;
	padding-top: 12px;
	border-top: 1px solid var(--line);
	color: var(--faint);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 90px 20px;
	text-align: center;
}

.empty-mark {
	color: var(--faint);
	font-size: 34px;
}

.empty-title {
	margin-top: 14px;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.empty-desc {
	margin-top: 10px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.empty-btn {
	margin-top: 24px;
}
</style>
