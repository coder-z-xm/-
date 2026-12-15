<template>
	<view class="page page-login" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<text class="eyebrow" lang="en">{{ eyebrow }}</text>
				<text class="page-title">{{ pageTitle }}</text>
				<text class="title-english" lang="en">Be yourself. Keep growing.</text>
				<text class="page-desc">{{ pageDesc }}</text>
			</view>

			<!-- 云端已登录：资料编辑 -->
			<view v-if="user.cloud" class="panel">
				<view class="account-line">
					<text class="account-badge">云端账号</text>
					<text class="account-name">{{ user.account }}</text>
				</view>

				<view class="field"><avatar-picker v-model="avatar" :name="name" :identity="user.id" :disabled="busy" @busy="avatarBusy = $event" /></view>

				<view class="field">
					<text class="label">昵称 / Name</text>
					<input
						class="input"
						v-model="name"
						maxlength="20"
						placeholder="给自己起个昵称"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="field">
					<text class="label">简介 / Bio（可选）</text>
					<input
						class="input"
						v-model="bio"
						maxlength="40"
						placeholder="一句话介绍自己"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="security">
					<text class="security-mark">云端</text>
					<text class="security-text">
						登录状态只保存在这台设备上；笔记先存本机，再在后台排队同步，能否送达以实际服务状态为准。退出登录不会删除任何笔记，也不会动尚未迁移的本机笔记。
					</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary btn-block" @click="saveCloudProfile">
						{{ busy ? '保存中…' : '保存资料' }}
					</view>
					<text class="logout" @click="doLogout">退出登录</text>
				</view>
			</view>

			<!-- 云端登录 / 注册 -->
			<view v-else-if="mode === 'cloud'" class="panel">
				<view class="mode-tabs">
					<text
						class="mode-tab"
						:class="{ 'is-active': cloudMode === 'login' }"
						@click="cloudMode = 'login'"
					>登录</text>
					<text
						class="mode-tab"
						:class="{ 'is-active': cloudMode === 'register' }"
						@click="cloudMode = 'register'"
					>注册</text>
				</view>

				<view class="field">
					<text class="label">账号 / Account</text>
					<input
						class="input"
						v-model="account"
						maxlength="32"
						placeholder="3–32 位字母、数字或 _ @ . + -"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view v-if="cloudMode === 'register'" class="field">
					<text class="label">昵称 / Nickname</text>
					<input
						class="input"
						v-model="name"
						maxlength="20"
						placeholder="别人看到的名字"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="field">
					<text class="label">密码 / Password</text>
					<input
						class="input"
						v-model="password"
						:password="true"
						maxlength="64"
						placeholder="至少 6 位"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="security">
					<text class="security-mark">账号</text>
					<text class="security-text">
						账号用于在你的设备之间取回笔记；这里不保存明文密码。需要把本机笔记保存到这个账号时，请在「我的 → 本机笔记迁移」逐条确认。
					</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary btn-block" @click="submitCloud">
						{{ busy ? '请稍候…' : cloudMode === 'register' ? '注册并登录' : '登录' }}
					</view>
					<text class="switch-mode" @click="mode = 'local'">先使用本机身份</text>
				</view>
			</view>

			<!-- 本机身份（未连接云服务空间时的兜底） -->
			<view v-else class="panel">
				<view class="field"><avatar-picker v-model="avatar" :name="name" :identity="user.id" :disabled="busy" @busy="avatarBusy = $event" /></view>
				<view class="field">
					<text class="label">昵称 / Name</text>
					<input
						class="input"
						v-model="name"
						maxlength="20"
						placeholder="给自己起个昵称"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="field">
					<text class="label">账号 / Account（可选）</text>
					<input
						class="input"
						v-model="account"
						maxlength="40"
						placeholder="手机号或邮箱，仅本机保存"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="field">
					<text class="label">简介 / Bio（可选）</text>
					<input
						class="input"
						v-model="bio"
						maxlength="40"
						placeholder="一句话介绍自己"
						placeholder-style="color: var(--faint)"
					/>
				</view>

				<view class="security">
					<text class="security-mark">本地</text>
					<text class="security-text">
						未连接云端账号时使用；身份只保存在本机浏览器，不保存密码。
					</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary btn-block" @click="submitLocal">
						{{ user.loggedIn ? '保存资料' : '登录' }}
					</view>
					<text v-if="cloudReady" class="switch-mode" @click="mode = 'cloud'">
						使用云端账号
					</text>
					<text v-if="user.loggedIn" class="logout" @click="doLogout">退出登录</text>
				</view>
			</view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import AvatarPicker from '../../components/avatar-picker/avatar-picker.vue'
import {
	cloudAvailable,
	cloudLogin,
	cloudRegister,
	ensureUserLoaded,
	login,
	logout,
	updateCloudProfile,
	user
} from '../../src/core/userStore.js'
import { syncNotesFromCloud } from '../../src/core/notesStore.js'

const cloudReady = ref(false)
const mode = ref('local')
const cloudMode = ref('login')
const name = ref('')
const account = ref('')
const password = ref('')
const bio = ref('')
const avatar = ref('')
const avatarBusy = ref(false)
const busy = ref(false)
watch(() => user.id, () => { avatar.value = user.avatar || '' }, { immediate: true })
watch(() => user.avatar, (value, previous) => { if (avatar.value === (previous || '')) avatar.value = value || '' })

const eyebrow = computed(() => {
	if (user.cloud) return 'Identity · Cloud'
	return mode.value === 'cloud' ? 'Identity · Cloud' : 'Identity · Local'
})

const pageTitle = computed(() => {
	if (user.cloud) return '编辑云端资料'
	if (mode.value === 'cloud') return cloudMode.value === 'register' ? '注册云端账号' : '登录知序'
	return user.loggedIn ? '编辑本机身份' : '登录知序'
})

const pageDesc = computed(() => {
	if (user.cloud) return '昵称与简介会保存到当前账号；账号本身创建后不能修改。'
	if (mode.value === 'cloud') {
		return cloudMode.value === 'register'
			? '用账号和密码创建云端身份；本机已有笔记不会自动上传，需要你逐条确认迁移。'
			: '登录后新建和修改的笔记会先存本机再排队同步；能否送达以实际服务状态为准。'
	}
	return user.loggedIn
		? '修改昵称或账号，只影响本机显示。'
		: '创建一个本机身份，开始整理你的笔记。'
})

onLoad((query = {}) => {
	ensureUserLoaded()
	cloudReady.value = cloudAvailable()

	// 新用户优先云端；已有本机身份时停在「本机身份」，避免一进来就被换成云端表单
	const hasLocalIdentity = user.loggedIn && !user.cloud
	mode.value = query.mode === 'cloud' || cloudReady.value && !hasLocalIdentity ? 'cloud' : 'local'

	if (user.loggedIn) {
		name.value = user.name || ''
		bio.value = user.bio || ''
		if (!user.cloud) account.value = user.account || ''
	}
})

onShow(() => {
	ensureUserLoaded()
	if (!name.value && user.loggedIn) name.value = user.name || ''
})

async function submitCloud() {
	if (busy.value) return

	const nick = name.value.trim()
	const accountValue = account.value.trim()

	if (!accountValue) {
		uni.showToast({ title: '请填写账号', icon: 'none' })
		return
	}
	if (password.value.length < 6) {
		uni.showToast({ title: '密码至少 6 位', icon: 'none' })
		return
	}
	if (cloudMode.value === 'register' && !nick) {
		uni.showToast({ title: '请填写昵称', icon: 'none' })
		return
	}

	busy.value = true

	try {
		if (cloudMode.value === 'register') {
			await cloudRegister({
				username: accountValue,
				password: password.value,
				nickname: nick
			})
			uni.showToast({ title: '注册成功，已登录', icon: 'none' })
		} else {
			await cloudLogin({ username: accountValue, password: password.value })
			uni.showToast({ title: '登录成功', icon: 'none' })
		}

		password.value = ''
		// 后台拉取当前账号的云端笔记；不会自动上传本机原有笔记，
		// 迁移由用户在「我的 → 本机笔记迁移」逐条确认。不阻塞返回。
		syncNotesFromCloud().catch(() => {})
		setTimeout(goBack, 400)
	} catch (error) {
		uni.showToast({ title: error?.message || '云端请求失败', icon: 'none' })
	} finally {
		busy.value = false
	}
}

async function saveCloudProfile() {
	if (busy.value || avatarBusy.value) return

	const nick = name.value.trim()
	if (!nick) {
		uni.showToast({ title: '请先填写昵称', icon: 'none' })
		return
	}

	busy.value = true

	try {
		await updateCloudProfile({ nickname: nick, bio: bio.value.trim(), avatar: avatar.value })
		uni.showToast({ title: '资料已更新', icon: 'none' })
	} catch (error) {
		uni.showToast({ title: error?.message || '保存失败', icon: 'none' })
	} finally {
		busy.value = false
	}
}

function submitLocal() {
	if (busy.value || avatarBusy.value) return
	const nick = name.value.trim()

	if (!nick) {
		uni.showToast({ title: '请先填写昵称', icon: 'none' })
		return
	}

	const wasLoggedIn = user.loggedIn
	login({ name: nick, account: account.value, bio: bio.value, avatar: avatar.value })

	uni.showToast({
		title: wasLoggedIn ? '资料已更新' : '已登录',
		icon: 'none'
	})

	setTimeout(goBack, 350)
}

function doLogout() {
	uni.showModal({
		title: '退出登录',
		content: user.cloud
			? '退出后只清除这台设备上的登录状态；云端笔记和本机笔记都不会删除，尚未迁移的本机笔记仍留在本机。'
			: '只清除本机身份，不会删除你的笔记。',
		success(result) {
			if (!result.confirm) return

			logout()
			cloudMode.value = 'login'
			password.value = ''
			uni.showToast({ title: '已退出', icon: 'none' })
			setTimeout(goBack, 300)
		}
	})
}

function goBack() {
	const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []

	if (pages.length > 1) {
		uni.navigateBack()
		return
	}

	uni.switchTab({ url: '/pages/mine/mine' })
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

/* 表单纸面 */
.panel {
	position: relative;
	overflow: hidden;
	padding: 0 24px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

/* 登录 / 注册切换 */
.mode-tabs {
	display: flex;
	gap: 20px;
	padding: 20px 0 4px;
	border-bottom: 1px solid var(--line);
}

.mode-tab {
	padding-bottom: 12px;
	color: var(--faint);
	font-size: var(--type-cta-size);
	cursor: pointer;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.mode-tab.is-active {
	color: var(--ink);
	font-weight: 500;
	box-shadow: inset 0 -2px 0 var(--blue);
}

/* 已登录账号行 */
.account-line {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 20px 0;
	border-bottom: 1px solid var(--line);
}

.account-badge {
	padding: 4px 8px;
	background: var(--blue-wash);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.account-name {
	color: var(--muted);
	font-family: var(--font-mono);
	font-size: var(--type-h5-size);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
	font-weight: var(--type-h5-weight);
}

.field {
	padding: 22px 0;
	border-bottom: 1px solid var(--line);
}

.label {
	display: block;
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	color: var(--faint);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.input {
	width: 100%;
	height: 38px;
	margin-top: 8px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.security {
	display: flex;
	align-items: flex-start;
	gap: 10px;
	padding: 18px 0;
	border-bottom: 1px solid var(--line);
}

.security-mark {
	flex-shrink: 0;
	padding: 4px 8px;
	background: var(--blue-wash);
	border-radius: var(--r-sm);
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-p2-size);
	letter-spacing: var(--type-p2-track);
	line-height: var(--type-p2-line);
	font-weight: var(--type-p2-weight);
}

.security-text {
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.actions {
	padding: 24px 0;
}

.switch-mode {
	display: block;
	margin-top: 16px;
	text-align: center;
	color: var(--blue);
	font-size: var(--type-cta-size);
	cursor: pointer;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

.logout {
	display: block;
	margin-top: 16px;
	text-align: center;
	color: var(--clay);
	font-size: var(--type-cta-size);
	cursor: pointer;
	line-height: var(--type-cta-line);
	letter-spacing: var(--type-cta-track);
	font-weight: var(--type-cta-weight);
}

@media (min-width: 900px) {
	.page-head {
		padding-top: 64px;
	}

	.panel {
		max-width: 640px;
		margin: 0 auto;
		padding: 0 32px;
	}
}
</style>
