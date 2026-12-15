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
						confirm-type="done"
						@confirm="saveCloudProfile"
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
						confirm-type="done"
						@confirm="saveCloudProfile"
					/>
				</view>

				<view class="field recovery-fields">
					<text class="label">找回邮箱 / Recovery email</text>
					<text class="recovery-hint">{{ user.recoveryEmailHint ? '已绑定 ' + user.recoveryEmailHint + '，可验证新邮箱后更换。' : '验证并绑定邮箱，忘记密码时可通过邮件找回。' }}</text>
					<input class="input" v-model="recoveryEmail" type="text" maxlength="254" placeholder="输入要绑定的邮箱" confirm-type="done" @confirm="sendEmailVerification" />
					<view class="verification-row"><input class="input" v-model="emailCode" type="number" maxlength="6" placeholder="6 位邮箱验证码" confirm-type="done" @confirm="bindRecoveryEmail" /><button :disabled="busy || mailBusy || codeCooldown > 0" @click="sendEmailVerification">{{ mailBusy ? '发送中…' : codeCooldown ? codeCooldown + ' 秒后重发' : '发送验证码' }}</button></view>
					<button class="bind-email" :disabled="busy || mailBusy || !emailChallenge" @click="bindRecoveryEmail">{{ busy ? '请稍候…' : '验证并绑定邮箱' }}</button>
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
						@click="!busy && (cloudMode = 'login')"
					>登录</text>
					<text
						class="mode-tab"
						:class="{ 'is-active': cloudMode === 'register' }"
						@click="!busy && (cloudMode = 'register')"
					>注册</text>
					<text v-if="cloudMode === 'reset'" class="mode-tab is-active">找回密码</text>
				</view>

				<view class="field">
					<text class="label">账号 / Account</text>
					<input
						class="input"
						v-model="account"
						maxlength="32"
						placeholder="3–32 位字母、数字或 _ @ . + -"
						placeholder-style="color: var(--faint)"
						confirm-type="done"
						@confirm="submitCloud"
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
						confirm-type="done"
						@confirm="submitCloud"
					/>
				</view>

				<view class="field">
					<text class="label">{{ cloudMode === 'reset' ? '新密码 / New password' : '密码 / Password' }}</text>
					<input
						class="input"
						v-model="password"
						:password="true"
						maxlength="64"
						placeholder="至少 6 位"
						placeholder-style="color: var(--faint)"
						confirm-type="done"
						@confirm="submitCloud"
					/>
				</view>

				<view v-if="cloudMode !== 'login'" class="field">
					<text class="label">确认密码 / Confirm password</text>
					<input
						class="input"
						v-model="passwordConfirmation"
						:password="true"
						maxlength="64"
						placeholder="请再输入一次密码"
						placeholder-style="color: var(--faint)"
						confirm-type="done"
						@confirm="submitCloud"
					/>
				</view>

				<view v-if="cloudMode === 'reset'" class="field recovery-fields">
					<text class="label">已绑定邮箱 / Recovery email</text>
					<input class="input" v-model="recoveryEmail" type="text" maxlength="254" placeholder="输入账号已验证绑定的邮箱" confirm-type="done" @confirm="sendEmailVerification" />
					<view class="verification-row"><input class="input" v-model="emailCode" type="number" maxlength="6" placeholder="6 位邮箱验证码" confirm-type="done" @confirm="submitCloud" /><button :disabled="busy || mailBusy || codeCooldown > 0" @click="sendEmailVerification">{{ mailBusy ? '发送中…' : codeCooldown ? codeCooldown + ' 秒后重发' : '发送验证码' }}</button></view>
					<text class="recovery-hint">验证码验证成功后设置新密码，再用新密码登录。</text>
				</view>

				<view v-if="cloudMode !== 'reset'" class="security">
					<text class="security-mark">账号</text>
					<text class="security-text">
						账号用于在你的设备之间取回笔记；这里不保存明文密码。注册后可在账号资料中绑定找回邮箱。需要把本机笔记保存到这个账号时，请在「我的 → 本机笔记迁移」逐条确认。
					</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary btn-block" @click="submitCloud">
						{{ busy ? '请稍候…' : cloudMode === 'register' ? '注册并登录' : cloudMode === 'reset' ? '重置密码' : '登录' }}
					</view>
					<button v-if="cloudMode === 'login'" class="forgot-password" :disabled="busy" @click="cloudMode = 'reset'">找回密码</button>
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
						confirm-type="done"
						@confirm="submitLocal"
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
						confirm-type="done"
						@confirm="submitLocal"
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
						confirm-type="done"
						@confirm="submitLocal"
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
import { computed, onBeforeUnmount, ref, watch } from 'vue'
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
import { cloudBindEmail, cloudResetPassword, requestEmailCode } from '../../src/core/cloud.js'

const cloudReady = ref(false)
const mode = ref('local')
const cloudMode = ref('login')
const name = ref('')
const account = ref('')
const password = ref('')
const passwordConfirmation = ref('')
const bio = ref('')
const avatar = ref('')
const avatarBusy = ref(false)
const busy = ref(false)
const recoveryEmail = ref(''), emailCode = ref(''), emailChallenge = ref(''), mailBusy = ref(false), codeCooldown = ref(0)
let codeTimer, disposed = false
function clearEmailChallenge() { emailChallenge.value = ''; emailCode.value = ''; codeCooldown.value = 0; clearInterval(codeTimer) }
watch([account, recoveryEmail, cloudMode, mode, () => user.id], clearEmailChallenge)
onBeforeUnmount(() => { disposed = true; clearInterval(codeTimer) })
watch(() => user.id, () => { avatar.value = user.avatar || '' }, { immediate: true })
watch(() => user.avatar, (value, previous) => { if (avatar.value === (previous || '')) avatar.value = value || '' })
watch([cloudMode, mode], () => { passwordConfirmation.value = '' })
watch(cloudMode, () => { password.value = '' })

const eyebrow = computed(() => {
	if (user.cloud) return 'Identity · Cloud'
	return mode.value === 'cloud' ? 'Identity · Cloud' : 'Identity · Local'
})

const pageTitle = computed(() => {
	if (user.cloud) return '编辑云端资料'
	if (mode.value === 'cloud') return cloudMode.value === 'register' ? '注册云端账号' : cloudMode.value === 'reset' ? '找回密码' : '登录知序'
	return user.loggedIn ? '编辑本机身份' : '登录知序'
})

const pageDesc = computed(() => {
	if (user.cloud) return '昵称与简介会保存到当前账号；账号本身创建后不能修改。'
	if (mode.value === 'cloud') {
		if (cloudMode.value === 'reset') return '通过已验证绑定的邮箱设置新密码。'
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
	if (cloudMode.value !== 'login' && password.value !== passwordConfirmation.value) {
		uni.showToast({ title: passwordConfirmation.value ? '两次输入的密码不一致' : '请再次输入密码', icon: 'none' })
		return
	}
	if (cloudMode.value === 'reset' && (!emailChallenge.value || !/^\d{6}$/.test(emailCode.value))) {
		uni.showToast({ title: '请先获取并填写邮箱验证码', icon: 'none' })
		return
	}

	busy.value = true

	try {
		if (cloudMode.value === 'reset') {
			await cloudResetPassword({ username: accountValue, email: recoveryEmail.value.trim(), code: emailCode.value, challengeId: emailChallenge.value, password: password.value })
			password.value = ''; passwordConfirmation.value = ''; clearEmailChallenge(); cloudMode.value = 'login'
			uni.showToast({ title: '密码已重置，请用新密码登录', icon: 'none' })
			return
		} else if (cloudMode.value === 'register') {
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
		passwordConfirmation.value = ''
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

function emailRequestKey() { return [user.id, user.cloud ? 'bind' : cloudMode.value, account.value.trim(), recoveryEmail.value.trim().toLowerCase()].join('\n') }
async function sendEmailVerification() {
	if (busy.value || mailBusy.value || codeCooldown.value) return
	const email = recoveryEmail.value.trim().toLowerCase(), key = emailRequestKey()
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { uni.showToast({ title: '请输入有效的邮箱地址', icon: 'none' }); return }
	if (!user.cloud && !account.value.trim()) { uni.showToast({ title: '请填写登录账号', icon: 'none' }); return }
	mailBusy.value = true
	try {
		const result = await requestEmailCode({ username: account.value.trim(), email, purpose: user.cloud ? 'bind' : 'reset' })
		if (disposed || key !== emailRequestKey()) return
		emailChallenge.value = result.challengeId; codeCooldown.value = 60
		clearInterval(codeTimer); codeTimer = setInterval(() => { codeCooldown.value--; if (!codeCooldown.value) clearInterval(codeTimer) }, 1000)
		uni.showToast({ title: user.cloud ? '验证码已发送，请查收邮箱' : '若账号与绑定邮箱匹配，验证码将发送至邮箱', icon: 'none', duration: 3500 })
	} catch (error) { if (!disposed && key === emailRequestKey()) uni.showToast({ title: error?.message || '验证码发送失败', icon: 'none' }) }
	finally { mailBusy.value = false }
}
async function bindRecoveryEmail() {
	if (busy.value || mailBusy.value) return
	if (!emailChallenge.value || !/^\d{6}$/.test(emailCode.value)) { uni.showToast({ title: '请先获取并填写邮箱验证码', icon: 'none' }); return }
	busy.value = true
	try {
		await cloudBindEmail({ email: recoveryEmail.value.trim(), code: emailCode.value, challengeId: emailChallenge.value })
		clearEmailChallenge(); uni.showToast({ title: '找回邮箱已绑定', icon: 'none' })
	} catch (error) { uni.showToast({ title: error?.message || '邮箱绑定失败', icon: 'none' }) }
	finally { busy.value = false }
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
			passwordConfirmation.value = ''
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
.recovery-hint { display:block;margin-top:10px;font-size:12px;line-height:1.7;color:var(--muted); }
.verification-row { display:flex;align-items:center;gap:12px;margin-top:10px; }
.verification-row .input { min-width:0;flex:1; }
.verification-row button,.bind-email { flex-shrink:0;margin:0;padding:7px 12px;border:1px solid var(--line-strong);border-radius:999px;background:var(--blue-wash);color:var(--blue);font-size:12px;line-height:22px; }
.bind-email { margin-top:16px; }
.verification-row button::after,.bind-email::after,.forgot-password::after { border:0; }
.forgot-password { margin:0;padding:0;border:0;background:transparent;color:var(--blue);font-size:14px;line-height:24px; }
.verification-row button[disabled],.bind-email[disabled],.forgot-password[disabled] { opacity:.5; }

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
