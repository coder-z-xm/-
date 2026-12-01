<template>
	<view class="page page-login" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<app-header :back="true" />

		<view class="shell">
			<!-- 页头 -->
			<view class="page-head">
				<text class="eyebrow">Identity · Local</text>
				<text class="page-title">{{ user.loggedIn ? '编辑本地身份' : '登录知序' }}</text>
				<text class="page-desc">
					{{
						user.loggedIn
							? '修改昵称或账号，只影响本机显示。'
							: '创建一个本机身份，开始整理你的笔记。'
					}}
				</text>
			</view>

			<!-- 身份表单 -->
			<view class="panel">
				<view class="field">
					<text class="label">昵称 / Name</text>
					<input
						class="input"
						v-model="name"
						maxlength="20"
						placeholder="给自己起个昵称"
						:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
					/>
				</view>

				<view class="field">
					<text class="label">账号 / Account（可选）</text>
					<input
						class="input"
						v-model="account"
						maxlength="40"
						placeholder="手机号或邮箱，仅本机保存"
						:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
					/>
				</view>

				<view class="field">
					<text class="label">简介 / Bio（可选）</text>
					<input
						class="input"
						v-model="bio"
						maxlength="40"
						placeholder="一句话介绍自己"
						:placeholder-style="isDark ? 'color: #9a85a8' : 'color: #8c8c8f'"
					/>
				</view>

				<view class="security">
					<text class="security-mark">本地</text>
					<text class="security-text">
						未接云端，身份只保存在本机浏览器；不保存密码，也不会上传。
					</text>
				</view>

				<view class="actions">
					<view class="btn btn-primary btn-block" @click="submit">
						{{ user.loggedIn ? '保存资料' : '登录' }}
					</view>
					<text v-if="user.loggedIn" class="logout" @click="doLogout">退出登录</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script setup>
import { ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { isDark } from '../../src/theme.js'
import { paletteClass } from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import { user, ensureUserLoaded, login, logout } from '../../src/core/userStore.js'

const name = ref('')
const account = ref('')
const bio = ref('')

onLoad(() => {
	ensureUserLoaded()
	name.value = user.name || ''
	account.value = user.account || ''
	bio.value = user.bio || ''
})

onShow(() => {
	ensureUserLoaded()
})

function submit() {
	const nick = name.value.trim()

	if (!nick) {
		uni.showToast({ title: '请先填写昵称', icon: 'none' })
		return
	}

	const wasLoggedIn = user.loggedIn
	login({ name: nick, account: account.value, bio: bio.value })

	uni.showToast({
		title: wasLoggedIn ? '资料已更新' : '已登录',
		icon: 'none'
	})

	setTimeout(goBack, 350)
}

function doLogout() {
	uni.showModal({
		title: '退出登录',
		content: '只清除本机身份，不会删除你的笔记。',
		success(result) {
			if (!result.confirm) return

			logout()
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
	line-height: 1.7;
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

.field {
	padding: 22px 0;
	border-bottom: 1px solid var(--line);
}

.label {
	display: block;
	font-family: var(--font-mono);
	font-size: 9px;
	letter-spacing: 0.12em;
	text-transform: uppercase;
	color: var(--faint);
}

.input {
	width: 100%;
	height: 38px;
	margin-top: 8px;
	padding: 0;
	background: transparent;
	border: 0;
	color: var(--ink);
	font-size: 15px;
	line-height: 38px;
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
	font-size: 9px;
	letter-spacing: 0.06em;
}

.security-text {
	color: var(--muted);
	font-size: 11px;
	line-height: 1.7;
}

.actions {
	padding: 24px 0;
}

.logout {
	display: block;
	margin-top: 16px;
	text-align: center;
	color: var(--clay);
	font-size: 11px;
	cursor: pointer;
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
