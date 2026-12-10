<template>
	<view class="page segplus-page" :class="[{ 'theme-dark': isDarkMode }, paletteClass]">
		<app-header :back="true" />

		<view class="segplus-stage login-stage">
			<view class="login-shell">
		<view class="card">
			<text class="logo">Segplus</text>
			<text class="subtitle">登录后可以把源码保存到云端，并生成只读分享链接</text>

			<view v-if="!cloudReady" class="notice">
				<text class="notice-text">当前环境未连接云服务空间。请在 HBuilderX 中「运行到浏览器」并关联 uniCloud 空间后再试；命令行构建的静态包不包含服务空间。</text>
			</view>

			<view v-if="!session && linking" class="notice">
				<text class="notice-text">正在使用知序账号登录 Segplus…</text>
			</view>
			<view v-else-if="!session && zhixuLinked && cloudReady" class="notice">
				<text class="notice-text">检测到知序已登录，但自动关联失败：可能云端还没更新 segplus-auth，或 segplus-auth 与 zhixu-* 的 ZHIXU_TOKEN_SECRET 不一致。可先手动登录，或回知序重新登录后再试。</text>
			</view>

			<template v-if="session">
				<view class="who">
					<text class="who-name">{{ session.user.nickname }}</text>
					<text class="who-meta">@{{ session.user.username }}</text>
				</view>
				<text class="hint">
					{{ session.zhixuUid ? '当前 Segplus 会话由知序账号自动关联，不需单独登录；退不退出由知序主应用决定。' : '登录状态已保存在本机浏览器，token 有效期 7 天。' }}
				</text>
				<view class="actions">
					<view class="btn primary" @click="goHome"><text class="btn-text primary-text">回到阅读器</text></view>
					<view v-if="!session.zhixuUid" class="btn" @click="logout"><text class="btn-text">退出登录</text></view>
				</view>
			</template>

			<template v-else>
				<view class="tabs">
					<view class="tab" :class="{ active: mode === 'login' }" @click="mode = 'login'">
						<text class="tab-text" :class="{ active: mode === 'login' }">登录</text>
					</view>
					<view class="tab" :class="{ active: mode === 'register' }" @click="mode = 'register'">
						<text class="tab-text" :class="{ active: mode === 'register' }">注册</text>
					</view>
				</view>

				<input
					v-model="form.username"
					class="field"
					:maxlength="32"
					placeholder="账号（3–32 位字母、数字或 _ @ . + -）"
					placeholder-class="field-ph"
				/>
				<input
					v-model="form.password"
					class="field"
					type="password"
					:maxlength="64"
					placeholder="密码（6–64 位）"
					placeholder-class="field-ph"
				/>
				<input
					v-if="mode === 'register'"
					v-model="form.nickname"
					class="field"
					:maxlength="20"
					placeholder="昵称（可选，默认用账号）"
					placeholder-class="field-ph"
				/>

				<text v-if="error" class="error">{{ error }}</text>

				<view class="actions">
					<view class="btn primary" :class="{ disabled: busy }" @click="submit">
						<text class="btn-text primary-text">{{ busy ? '请稍候…' : (mode === 'login' ? '登录' : '注册并登录') }}</text>
					</view>
					<view class="btn" @click="goHome"><text class="btn-text">返回</text></view>
				</view>

				<text class="hint">已登录知序主应用时会自动关联，无需在这里登录；下面只用于独立的 Segplus 账号。密码只存 scrypt 哈希，不存明文。</text>
			</template>
			</view>
			</view>
		</view>

		<app-footer />
	</view>
</template>

<script>
	import {
		CloudError,
		cloudLogin,
		cloudLogout,
		cloudRegister,
		ensureCloudSession,
		hasZhixuSession,
		isCloudAvailable,
		readCloudSession
	} from '../../common/cloud.js'
	import AppHeader from '../../../components/app-header/app-header.vue'
	import AppFooter from '../../../components/app-footer/app-footer.vue'
	import { isDark } from '../../../src/theme.js'
	import { paletteClass as paletteClassRef } from '../../../src/core/palette.js'

	export default {
		components: { AppHeader, AppFooter },
		data() {
			return {
				cloudReady: false,
				session: null,
				zhixuLinked: false,
				linking: false,
				mode: 'login',
				busy: false,
				error: '',
				form: {
					username: '',
					password: '',
					nickname: ''
				}
			}
		},
		computed: {
			isDarkMode() {
				return isDark.value
			},
			paletteClass() {
				return paletteClassRef.value
			}
		},
		onLoad() {
			this.syncSession()
		},
		onShow() {
			this.syncSession()
		},
		methods: {
			async syncSession() {
				this.cloudReady = isCloudAvailable()
				this.zhixuLinked = hasZhixuSession()

				const cached = readCloudSession()
				if (cached) {
					this.session = cached
					return
				}

				// 知序已登录时静默换一个 Segplus 会话，成功后直接显示已登录状态
				this.linking = this.cloudReady && this.zhixuLinked
				this.session = await ensureCloudSession()
				this.linking = false
			},
			goHome() {
				const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
				if (pages.length > 1) {
					uni.navigateBack()
				} else {
					uni.reLaunch({ url: '/segplus-app/pages/index/index' })
				}
			},
			async submit() {
				if (this.busy) return

				const username = String(this.form.username || '').trim()
				const password = String(this.form.password || '')
				const nickname = String(this.form.nickname || '').trim()

				if (!username || !password) {
					this.error = '请输入账号和密码'
					return
				}
				if (this.mode === 'register' && password.length < 6) {
					this.error = '密码至少 6 位'
					return
				}

				this.busy = true
				this.error = ''
				try {
					if (this.mode === 'login') {
						await cloudLogin({ username, password })
					} else {
						await cloudRegister({ username, password, nickname })
					}
					this.session = readCloudSession()
					uni.showToast({ title: this.mode === 'login' ? '已登录' : '注册成功', icon: 'none' })
					this.goHome()
				} catch (err) {
					this.error = err instanceof CloudError ? err.message : '登录失败，请稍后再试'
				} finally {
					this.busy = false
				}
			},
			async logout() {
				if (this.busy) return
				this.busy = true
				try {
					await cloudLogout()
					this.session = null
					this.form.password = ''
					uni.showToast({ title: '已退出登录', icon: 'none' })
				} finally {
					this.busy = false
				}
			}
		}
	}
</script>

<style scoped>
	.segplus-page {
		--sp-bg: var(--page);
		--sp-card: var(--card);
		--sp-paper: var(--paper);
		--sp-ink: var(--ink);
		--sp-ink-2: var(--ink-2);
		--sp-muted: var(--muted);
		--sp-faint: var(--faint);
		--sp-line: var(--line);
		--sp-line-strong: var(--line-strong);
		--sp-accent: var(--blue);
		--sp-accent-strong: var(--blue-bright);
		--sp-accent-wash: var(--blue-wash);
		--sp-danger: var(--clay);
		--sp-on-accent: var(--on-accent);
		display: flex;
		flex-direction: column;
		height: 100vh;
		min-height: 0;
		padding-bottom: 0;
		overflow: hidden;
	}

	@supports (height: 100dvh) {
		.segplus-page {
			height: 100dvh;
		}
	}

	.segplus-stage {
		flex: 1;
		min-height: 0;
		width: 100%;
	}

	.login-stage {
		display: flex;
	}

	.login-shell {
		flex: 1;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
		box-sizing: border-box;
		overflow-y: auto;
		background-color: var(--sp-bg);
	}

	.segplus-page :deep(.app-header) {
		flex: 0 0 auto;
	}

	.segplus-page :deep(.app-footer) {
		flex: 0 0 auto;
		max-height: 76px;
		overflow-y: auto;
		margin-top: 0;
		padding-top: 8px;
		padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px));
	}

	.card {
		width: 100%;
		max-width: 420px;
		padding: 26px 24px;
		box-sizing: border-box;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 12px;
	}

	.logo {
		display: block;
		font-size: 22px;
		font-weight: 700;
		color: var(--sp-ink);
	}

	.subtitle {
		display: block;
		margin-top: 6px;
		font-size: 12px;
		line-height: 1.6;
		color: var(--sp-muted);
	}

	.tabs {
		display: flex;
		margin: 20px 0 14px;
		border-bottom: 1px solid var(--sp-line-strong);
	}

	.tab {
		flex: 1;
		padding: 8px 0;
		text-align: center;
		border-bottom: 2px solid transparent;
	}

	.tab.active {
		border-bottom-color: var(--sp-accent);
	}

	.tab-text {
		font-size: 13px;
		color: var(--sp-muted);
	}

	.tab-text.active {
		color: var(--sp-ink);
		font-weight: 600;
	}

	.field {
		width: 100%;
		height: 40px;
		margin-top: 10px;
		padding: 0 12px;
		box-sizing: border-box;
		background-color: var(--sp-bg);
		border: 1px solid var(--sp-line-strong);
		border-radius: 8px;
		font-size: 13px;
		color: var(--sp-ink);
	}

	.field-ph {
		color: var(--sp-faint);
		font-size: 12px;
	}

	.error {
		display: block;
		margin-top: 10px;
		font-size: 12px;
		line-height: 1.5;
		color: var(--sp-danger);
	}

	.notice {
		margin-top: 18px;
		padding: 10px 12px;
		background-color: var(--sp-paper);
		border: 1px solid var(--sp-line-strong);
		border-radius: 8px;
	}

	.notice-text {
		font-size: 12px;
		line-height: 1.6;
		color: var(--sp-ink-2);
	}

	.who {
		margin-top: 22px;
	}

	.who-name {
		display: block;
		font-size: 18px;
		font-weight: 600;
		color: var(--sp-ink);
	}

	.who-meta {
		display: block;
		margin-top: 4px;
		font-size: 12px;
		color: var(--sp-muted);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		margin-top: 18px;
	}

	.btn {
		margin-right: 10px;
		margin-bottom: 8px;
		padding: 8px 16px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 8px;
	}

	.btn.primary {
		background-color: var(--sp-accent);
		border-color: var(--sp-accent-strong);
	}

	.btn.disabled {
		opacity: 0.6;
	}

	.btn-text {
		font-size: 13px;
		color: var(--sp-ink-2);
	}

	.btn-text.primary-text {
		color: var(--sp-on-accent);
		font-weight: 600;
	}

	.hint {
		display: block;
		margin-top: 14px;
		font-size: 11px;
		line-height: 1.6;
		color: var(--sp-faint);
	}

	@media (max-width: 768px) {
		.login-shell {
			padding: 16px;
		}

		.card {
			padding: 22px 18px;
		}

		/* 16px 可避免 iOS 聚焦输入框时自动放大页面 */
		.field {
			height: 44px;
			font-size: 16px;
		}

		.field-ph {
			font-size: 13px;
		}

		.btn {
			padding: 10px 18px;
		}

		.btn-text {
			font-size: 14px;
		}
	}
</style>
