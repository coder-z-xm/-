<template>
	<view class="page page-mine" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header active="mine" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<text class="eyebrow" lang="en">Profile · Since 2026</text>
				<text class="page-title">我的</text>
				<text class="title-english" lang="en">A life, one note at a time.</text>
				<text class="page-desc">记录生活，也记录成长。</text>
			</view>

			<!-- 资料卡 -->
			<view class="profile">
				<view class="profile-main">
					<view class="avatar" role="button" tabindex="0" aria-label="编辑头像与资料" @click="openAccount" @keydown.enter="openAccount"><profile-avatar :src="user.avatar" :name="avatarText" /></view>

					<view class="profile-copy">
						<text class="profile-name">{{ profileName }}</text>
						<text class="profile-hint">{{ profileHint }}</text>
						<text class="profile-id">{{ profileId }}</text>
					</view>

					<text class="profile-edit" @click="openAccount">{{ profileAction }}</text>
				</view>

				<view class="stats">
					<view class="stat" v-for="item in stats" :key="item.label">
						<text class="stat-value">{{ item.value }}</text>
						<text class="stat-label">{{ item.label }}</text>
					</view>
					<button class="stat stat-friends" :aria-expanded="String(friendsOpen)" aria-controls="profile-friends" :aria-label="friendsOpen?'收起好友列表':'查看好友列表'" @click="friendsOpen=!friendsOpen"><text class="stat-value">{{friendCount}}</text><text class="stat-label">好友 ↗</text></button>
				</view>
				<view v-if="friendsOpen" id="profile-friends" class="profile-friends"><contacts-manager /></view>
			</view>

			<!-- 账号 -->
			<view class="group">
				<text class="eyebrow group-title">Account</text>

				<view class="group-card">
					<view class="row" @click="openAccount">
						<text class="row-index">A1</text>

						<view class="row-copy">
							<text class="row-title">{{ user.loggedIn ? '账号资料' : '登录 / 注册' }}</text>
							<text class="row-desc">
								{{
									user.loggedIn
										? user.account || '未填写账号'
										: '登录后显示昵称与本机身份'
								}}
							</text>
						</view>

						<text class="row-action">{{ user.loggedIn ? '编辑' : '登录' }}</text>
						<text class="row-arrow">→</text>
					</view>

					<view v-if="user.cloud" class="row" @click="syncNow">
						<text class="row-index">A2</text>

						<view class="row-copy">
							<text class="row-title">云端同步</text>
							<text class="row-desc">{{ syncDesc }}</text>
						</view>

						<text class="row-action">{{ storeState.syncing ? '同步中' : '同步' }}</text>
						<text class="row-arrow">→</text>
					</view>

					<view class="row" @click="goPage('/pages/local-migration/local-migration')">
						<text class="row-index">{{ user.cloud ? 'A3' : 'A2' }}</text>

						<view class="row-copy">
							<text class="row-title">本机笔记迁移</text>
							<text class="row-desc">{{ localMigrationDesc }}</text>
						</view>

						<text class="row-action">{{ localMigrationAction }}</text>
						<text class="row-arrow">→</text>
					</view>

					<view v-if="user.loggedIn" class="row" @click="confirmLogout">
						<text class="row-index">{{ user.cloud ? 'A4' : 'A3' }}</text>

						<view class="row-copy">
							<text class="row-title">退出登录</text>
							<text class="row-desc">
								{{ user.cloud ? '只清除登录状态，不删除笔记' : '只清除本机身份，不删除笔记' }}
							</text>
						</view>

						<text class="row-action">退出</text>
						<text class="row-arrow">→</text>
					</view>
				</view>
			</view>

			<!-- 外观 · 深浅色 -->
			<view class="group">
				<text class="eyebrow group-title">Theme</text>

				<view class="group-card">
					<view class="row">
						<view class="row-copy">
							<text class="row-title">深色模式</text>
							<text class="row-desc">手动切换深浅；自动规则在下方。</text>
						</view>

						<switch :checked="isDark" :color="currentAccent(isDark)" @change="onThemeChange" />
					</view>

					<view class="row">
						<view class="row-copy">
							<text class="row-title">夜间自动深色</text>
							<text class="row-desc">19:00–07:00 或系统为深色时自动切换。</text>
						</view>

						<switch :checked="autoTimeEnabled" :color="currentAccent(isDark)" @change="onAutoTimeChange" />
					</view>

					<view class="row">
						<view class="row-copy">
							<text class="row-title">低电量自动深色</text>
							<text class="row-desc">{{ batteryDesc }}</text>
						</view>

						<switch
							:checked="autoBatteryEnabled"
							:disabled="!batterySupported"
							:color="currentAccent(isDark)"
							@change="onAutoBatteryChange"
						/>
					</view>

					<view class="row">
						<view class="row-copy">
							<text class="row-title">当前状态</text>
							<text class="row-desc">{{ autoStatus }}</text>
						</view>
					</view>
				</view>
			</view>

			<!-- 外观 · 知识换肤 -->
			<view class="group">
				<text class="eyebrow group-title">Appearance</text>

				<view class="group-card palette-card">
					<view class="palette-head">
						<view class="row-copy">
							<text class="row-title">知识换肤</text>
							<text class="row-desc">自动每 20 秒轮播四套配色，也可以手动指定一套。</text>
						</view>

						<text class="palette-current">
							{{ paletteMode === 'auto' ? '自动轮播' : '手动' }} · {{ paletteInfo.name }}
						</text>
					</view>

					<view class="palette-options">
						<view
							v-for="item in paletteOptions"
							:key="item.id"
							class="palette-chip"
							:class="{
								'is-active': paletteMode === item.id,
								'is-current': paletteMode === 'auto' && paletteInfo.id === item.id
							}"
							@click="choosePalette(item.id)"
						>
							<text class="palette-dot" :style="{ background: item.dot }"></text>
							<text class="palette-name">{{ item.name }}</text>
						</view>
					</view>

					<view class="palette-preview">
						<text class="palette-preview-label">{{ paletteInfo.desc }}</text>
						<view class="palette-preview-bar"></view>
					</view>
				</view>
			</view>

			<!-- 内容 -->
			<view class="group">
				<text class="eyebrow group-title">Content</text>

				<view class="group-card">
					<view
					class="row"
					v-for="item in contentRows"
					:key="item.title"
					@click="item.to ? goPage(item.to) : tip(item.title)"
				>
						<text class="row-index">{{ item.index }}</text>

						<view class="row-copy">
							<text class="row-title">{{ item.title }}</text>
							<text class="row-desc">{{ item.desc }}</text>
						</view>

						<text class="row-action">{{ item.action }}</text>
						<text class="row-arrow">→</text>
					</view>
				</view>
			</view>

			<!-- 系统 -->
			<view class="group">
				<text class="eyebrow group-title">System</text>

				<view class="group-card">
					<view
						class="row"
						v-for="item in systemRows"
						:key="item.title"
						@click="item.to ? goPage(item.to) : tip(item.title)"
					>
						<text class="row-index">{{ item.index }}</text>

						<view class="row-copy">
							<text class="row-title">{{ item.title }}</text>
							<text class="row-desc">{{ item.desc }}</text>
						</view>

						<text class="row-action">{{ item.action }}</text>
						<text class="row-arrow">→</text>
					</view>
				</view>
			</view>

			<text class="version">知序 · 笔记管理系统　v0.1</text>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import ProfileAvatar from '../../components/profile-avatar/profile-avatar.vue'
import AppFooter from '../../components/app-footer/app-footer.vue'
import ContactsManager from '../../components/contacts-manager/contacts-manager.vue'
import { computed, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { contactsState, refreshContacts } from '../../src/core/contactsStore.js'
import {
	ensureNotesLoaded,
	storeState,
	syncNotesFromCloud,
	notes as allNotes,
	visibleNotes as notes
} from '../../src/core/notesStore.js'
import { user, ensureUserLoaded, logout } from '../../src/core/userStore.js'
import { canEditNote } from '../../src/core/permissions.js'
import { ensureSocialLoaded, favoriteCount, social, syncSocialFromCloud } from '../../src/core/socialStore.js'
import {
	autoBatteryEnabled,
	autoStatus,
	autoTimeEnabled,
	batteryLevel,
	batterySupported,
	isDark,
	setAutoBattery,
	setAutoTime,
	toggleTheme
} from '../../src/theme.js'
import {
	PALETTES,
	currentAccent,
	paletteClass,
	paletteInfo,
	paletteMode,
	setPaletteMode
} from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'

onShow(() => {
	ensureNotesLoaded()
	ensureUserLoaded()
	ensureSocialLoaded()
	if(user.cloud&&user.loggedIn)refreshContacts()
})
const friendsOpen=ref(false)
const friendCount=computed(()=>user.cloud&&user.loggedIn&&contactsState.ready&&contactsState.uid===user.id?pad(contactsState.friends.length):'--')
watch(()=>[user.id,user.loggedIn,user.cloud],()=>{friendsOpen.value=false})
onHide(()=>{friendsOpen.value=false})

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

// 「我的笔记」只统计当前身份有编辑权的笔记，不含演示里别人的笔记
const myNotes = computed(() => notes.filter(canEditNote))

const stats = computed(() => [
	{ label: '我的笔记', value: pad(myNotes.value.length) },
	{ label: '已分享', value: pad(myNotes.value.filter(note => note.published).length) },
	{ label: '收藏', value: pad(favoriteCount()) }
])

const profileName = computed(() => (user.loggedIn ? user.name : '未登录'))
const avatarText = computed(() => (user.loggedIn ? user.name.slice(0, 1) : '未'))
const profileHint = computed(() => {
	if (!user.loggedIn) return '登录后管理你的个人资料'

	const scope = user.cloud ? '云端账号 · 已开启同步' : '本机身份 · 仅保存在本机'
	return user.bio ? `${user.bio} · ${scope}` : scope
})
const profileId = computed(() => (user.loggedIn ? `ID · ${user.id}` : 'LOCAL · 未登录'))
const profileAction = computed(() => (user.loggedIn ? '编辑资料' : '登录'))

const syncDesc = computed(() => {
	if (storeState.syncing) return '正在拉取云端笔记…'
	if (storeState.syncError) return storeState.syncError
	if (storeState.lastSyncAt) return `上次同步 ${formatClock(storeState.lastSyncAt)}`
	return '尚未同步，点击立即拉取'
})

// 只统计本机来源的笔记，不在入口处展示任何标题 / 摘要；
// 具体内容仅在用户主动打开迁移页后才列出。
const localMigrationCount = computed(
	() => allNotes.filter(note => note && note.ownerId === 'local').length
)

const localMigrationDesc = computed(() => {
	if (!user.cloud) return '登录云端账号后可逐条确认迁移，本机内容不会被自动认领'
	if (!localMigrationCount.value) return '当前没有待迁移的本机笔记'
	return `${localMigrationCount.value} 条本机笔记尚未迁移，打开后可逐条确认`
})

const localMigrationAction = computed(() => (localMigrationCount.value ? '查看' : '打开'))

function formatClock(timestamp) {
	const date = new Date(timestamp)
	return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

async function syncNow() {
	if (storeState.syncing) return

	const result = await syncNotesFromCloud()
	const socialResult = result.ok ? await syncSocialFromCloud().catch(error => ({ ok: false, error })) : null
	const title = result.ok
		? socialResult?.ok === false ? '笔记已同步，社交状态稍后重试' : '云端已同步'
		: result.reason === 'no-cloud-session'
			? '请先登录云端账号'
			: '同步失败，请稍后重试'

	uni.showToast({ title, icon: 'none' })
}

const followCount = computed(
	() => Object.keys(social.follows).filter(name => social.follows[name]).length
)

const contentRows = computed(() => {
	const sharedCount = myNotes.value.filter(note => note.published).length

	return [
		{ index: '01', title: '我的收藏', desc: '稍后阅读与喜欢的笔记', action: `${pad(favoriteCount())} 篇`, to: '/pages/favorites/favorites' },
		{ index: '02', title: '分享管理', desc: '管理已经公开的笔记', action: `${pad(sharedCount)} 篇`, to: '/pages/manage/manage' },
		{ index: '03', title: '导出到本地', desc: 'Markdown 下载 / 打印 PDF', action: '打开', to: '/pages/export/export' },
		{ index: '04', title: '关注列表', desc: '已关注作者的公开笔记', action: `${pad(followCount.value)} 位`, to: '/pages/follows/follows' },
		{ index: '05', title: '回收站', desc: '恢复最近 30 天在本机删除的笔记', action: '打开', to: '/pages/trash/trash' }
	]
})

const systemRows = [
	{
		index: '04',
		title: '设置与帮助',
		desc: '外观、同步状态与使用说明',
		action: '打开',
		to: '/pages/settings/settings'
	},
	{
		index: '05',
		title: '关于知序',
		desc: '版本信息与项目说明',
		action: 'v0.1',
		to: '/pages/about/about'
	}
]

// 「自动」排在最前，其余按 palette.js 的四套知识配色展开
const paletteOptions = [
	{
		id: 'auto',
		name: '自动',
		dot: 'linear-gradient(135deg, #6b57ff 0%, #198754 33%, #c2185b 66%, #b45309 100%)'
	},
	...PALETTES.map(item => ({ id: item.id, name: item.name, dot: item.accent }))
]

function choosePalette(id) {
	setPaletteMode(id)
}

const batteryDesc = computed(() => {
	if (!batterySupported.value) return '当前浏览器不支持电量检测，此开关不可用。'
	if (batteryLevel.value === null) return '电量低于 20% 时自动切深色。'

	return `电量低于 20% 时自动切深色；当前电量 ${Math.round(batteryLevel.value * 100)}%。`
})

function onThemeChange(event) {
	const next = Boolean(event?.detail?.value)
	if (next !== isDark.value) toggleTheme()
}

function onAutoTimeChange(event) {
	setAutoTime(Boolean(event?.detail?.value))
}

function onAutoBatteryChange(event) {
	setAutoBattery(Boolean(event?.detail?.value))
}

function goPage(url) {
	uni.navigateTo({ url })
}

function openAccount() {
	uni.navigateTo({ url: '/pages/login/login' })
}

function confirmLogout() {
	uni.showModal({
		title: '退出登录',
		content: user.cloud
			? '退出后会清除本机登录状态；云端与已同步的笔记都不会删除。'
			: '退出后只清除本机身份，不会删除你的笔记。',
		success(result) {
			if (!result.confirm) return

			logout()
			uni.showToast({ title: '已退出', icon: 'none' })
		}
	})
}

function tip(name) {
	uni.showToast({ title: name + '功能待接入', icon: 'none' })
}
</script>

<style scoped>
.page-mine {
	--account-card-bg: #ffffff;
	--account-frame: color-mix(in srgb, var(--blue) 70%, transparent);
	--account-frame-hover: var(--blue);
}

.page-mine.theme-dark {
	--account-card-bg: #000000;
}

/* 页头 */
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

/* 资料卡 */
.profile {
	position: relative;
	isolation: isolate;
	overflow: hidden;
	padding: 26px;
	background: var(--account-card-bg);
	border: 1px solid var(--account-frame);
	border-radius: 8px;
	outline: none;
	box-shadow: none;
	transition: border-color .1s ease, box-shadow .1s ease;
}

.profile:focus-within,
.group-card:focus-within {
	border-color: var(--account-frame-hover);
	box-shadow: inset 0 0 0 1px var(--account-frame-hover);
}
@media (hover: hover) {
	.profile:hover, .group-card:hover {
		border-color: var(--account-frame-hover);
		box-shadow: inset 0 0 0 1px var(--account-frame-hover);
	}
}
@media (prefers-reduced-motion: reduce) {
	.page-mine .profile, .page-mine .group-card { transition: none; }
}

.profile-main {
	display: flex;
	align-items: center;
	gap: 16px;
}

.avatar {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 66px;
	height: 66px;
	flex-shrink: 0;
	background: linear-gradient(155deg, var(--seal-top) 0%, var(--seal-mid) 55%, var(--seal-bottom) 100%);
	border-radius: var(--r-md);
	box-shadow:
		inset 0 1px 0 rgba(255, 255, 255, 0.3),
		inset 0 -1px 0 rgba(0, 0, 0, 0.22),
		0 12px 24px -12px var(--blue-glow);
	color: var(--on-dark);
	font-family: var(--font-display);
	font-size: 28px;
	line-height: 1;
}

.profile-copy {
	display: flex;
	flex-direction: column;
	gap: 5px;
	min-width: 0;
}

.profile-name {
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	letter-spacing: var(--type-h4-track);
	line-height: var(--type-h4-line);
}

.profile-hint {
	color: var(--muted);
	font-size: var(--type-caption-size);
	line-height: var(--type-caption-line);
	letter-spacing: var(--type-caption-track);
	font-weight: var(--type-caption-weight);
}

.profile-id {
	margin-top: 3px;
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	color: var(--faint);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.profile-edit {
	margin-left: auto;
	flex-shrink: 0;
	padding: 7px 11px;
	border: 1px solid var(--line-strong);
	border-radius: var(--r-sm);
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--muted);
	font-size: var(--type-p2-size);
	cursor: pointer;
	transition: background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

/* 统计 */
.stats {
	display: flex;
	margin-top: 26px;
	padding-top: 20px;
	border-top: 1px solid var(--line);
}

.stat {
	display: flex;
	flex-direction: column;
	gap: 5px;
	flex: 1;
	padding-left: 18px;
	border-left: 1px solid var(--line);
}

.stat:first-child {
	padding-left: 0;
	border-left: 0;
}
.stat-friends{margin:0;padding-top:0;padding-right:0;padding-bottom:0;border-top:0;border-right:0;border-bottom:0;border-radius:0;background:transparent;color:inherit;text-align:left;align-items:flex-start;cursor:pointer}
.stat-friends::after{border:0}.stat-friends:hover .stat-value,.stat-friends:focus-visible .stat-value{color:var(--blue)}
.profile-friends{margin-top:24px;padding-top:24px;border-top:1px solid var(--line)}

.stat-value {
	font-family: var(--font-display);
	font-size: var(--type-h3-size);
	font-weight: var(--type-h3-weight);
	line-height: var(--type-h3-line);
	letter-spacing: var(--type-h3-track);
}

.stat-label {
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	color: var(--faint);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

/* 分组 */
.group {
	margin-top: 32px;
}

.group-title {
	margin-bottom: 12px;
}

.group-card {
	overflow: hidden;
	background: var(--account-card-bg);
	border: 1px solid var(--account-frame);
	border-radius: 8px;
	outline: none;
	box-shadow: none;
	transition: border-color .1s ease, box-shadow .1s ease;
}

/* 知识换肤 */
.palette-card {
	padding: 20px;
}

.palette-head {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 16px;
}

.palette-current {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	color: var(--blue);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.palette-options {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 18px;
}

.palette-chip {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	padding: 8px 12px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
	color: var(--muted);
	font-size: var(--type-meta-size);
	cursor: pointer;
	transition: border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.palette-chip.is-active {
	border-color: var(--blue-line);
	color: var(--ink);
	box-shadow: var(--shadow-sm), 0 0 0 1px var(--frame);
}

.palette-chip.is-current:not(.is-active) {
	border-color: var(--blue-line);
	color: var(--ink);
}

.palette-dot {
	width: 10px;
	height: 10px;
	flex-shrink: 0;
	border-radius: 50%;
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}

.palette-name {
	letter-spacing: 0.02em;
}

.palette-preview {
	display: flex;
	align-items: center;
	gap: 12px;
	margin-top: 16px;
	padding-top: 14px;
	border-top: 1px solid var(--line);
}

.palette-preview-label {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.palette-preview-bar {
	flex: 1;
	height: 6px;
	border-radius: 999px;
	background: linear-gradient(90deg, var(--blue) 0%, var(--blue-bright) 55%, var(--tint-top) 100%);
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28);
}

.row {
	display: flex;
	align-items: center;
	gap: 14px;
	padding: 18px 20px;
	border-bottom: 1px solid var(--line);
	cursor: pointer;
	transition: background-color 0.2s ease, transform 0.2s ease;
}

.row:last-child {
	border-bottom: 0;
}

.row-index {
	width: 22px;
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	color: var(--faint);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.row-copy {
	display: flex;
	flex-direction: column;
	gap: 4px;
	flex: 1;
	min-width: 0;
}

.row-title {
	font-size: var(--type-h5-size);
	font-weight: var(--type-h5-weight);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
}

.row-desc {
	color: var(--muted);
	font-size: 12px;
	line-height: 20px;
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.row-action {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: var(--type-cta-size);
	letter-spacing: var(--type-cta-track);
	color: var(--faint);
	line-height: var(--type-cta-line);
	font-weight: var(--type-cta-weight);
}

.row-arrow {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 12px;
	transition: color 0.2s ease, transform 0.2s ease;
}

.version {
	display: block;
	margin-top: 40px;
	text-align: center;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

@media (hover: hover) {
	.profile-edit:hover {
		background: var(--card);
		transform: translateY(-1px);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
		color: var(--ink);
	}

	.row:hover {
		background: var(--hover);
		transform: translateX(2px);
	}

	.row:hover .row-arrow {
		color: var(--blue);
		transform: translateX(3px);
	}

	.palette-chip:hover {
		border-color: var(--line-strong);
		transform: translateY(-1px);
	}
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.profile {
		padding: 32px;
	}

	.group {
		margin-top: 38px;
	}

	.row {
		padding: 20px 24px;
	}
}
</style>
