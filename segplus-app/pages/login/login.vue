<template>
  <view class="page segplus-page" :class="[{ 'theme-dark': isDark }, paletteClass]">
    <app-header :back="true" />
    <view class="segplus-stage login-stage"><view class="login-shell"><view class="card">
      <text class="logo">Segplus</text>
      <text class="subtitle">与知序共用账号，登录、退出和资料修改同步生效。</text>
      <view v-if="user.cloud" class="who"><text class="who-name">{{ user.name }}</text><text class="who-meta">@{{ user.username }} · 知序账号</text></view>
      <text class="hint">{{ linking ? '正在同步账号…' : session ? '账号已同步，可以使用云端代码库。' : user.cloud ? '账号已登录，云端代码库暂未连接。检查网络后可重试。' : '登录知序账号后，即可使用 Segplus 云端代码库。' }}</text>
      <view class="actions">
        <button class="btn primary" @click="manageAccount">{{ user.cloud ? '管理知序账号' : '登录知序账号' }}</button>
        <button v-if="user.cloud && !session" class="btn" :disabled="linking" @click="syncSession">重新同步</button>
        <button class="btn" @click="goHome">回到阅读器</button>
      </view>
    </view></view></view>
    <app-footer />
  </view>
</template>
<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { ensureCloudSession, subscribeCloudSession } from '../../common/cloud.js'
import { user, ensureUserLoaded } from '../../../src/core/userStore.js'
import { isDark } from '../../../src/theme.js'
import { paletteClass } from '../../../src/core/palette.js'
import AppHeader from '../../../components/app-header/app-header.vue'
import AppFooter from '../../../components/app-footer/app-footer.vue'
const session = ref(null), linking = ref(false)
let sequence = 0
async function syncSession() {
  ensureUserLoaded()
  const run = ++sequence
  linking.value = true
  const linked = await ensureCloudSession()
  if (run === sequence) { session.value = linked; linking.value = false }
}
const unsubscribe = subscribeCloudSession(linked => { session.value = linked })
onShow(syncSession)
onBeforeUnmount(() => { sequence++; unsubscribe() })
function manageAccount() { uni.navigateTo({ url: '/pages/login/login?mode=cloud' }) }
function goHome() {
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
  if (pages.length > 1) uni.navigateBack()
  else uni.reLaunch({ url: '/segplus-app/pages/index/index' })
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
