<template>
	<view class="page segplus-page" :class="[{ 'theme-dark': isDarkMode }, paletteClass]">
		<app-header :back="true" />

		<view class="segplus-stage">
			<view class="segshare-shell">
		<view v-if="loading" class="state">
			<text class="state-text">正在打开分享…</text>
		</view>

		<view v-else-if="error" class="state">
			<text class="state-title">{{ error }}</text>
			<text class="state-sub">分享可能已过期、被撤销，或项目已被删除</text>
			<view class="btn state-btn" @click="goIndex"><text class="btn-text">打开本地阅读器</text></view>
		</view>

		<template v-else>
			<view class="app" :class="'view-' + mobileView">
				<view class="sidebar">
					<view class="side-head">
						<text class="side-title">{{ project.name }}</text>
						<text class="side-sub">{{ project.ownerName }} 分享 · 只读</text>
					</view>
					<scroll-view class="file-list" scroll-y>
						<view
							v-for="f in files"
							:key="f.fileId"
							class="file-row"
							:class="{ active: f.fileId === selectedFileId }"
							@click="openFileFromList(f)"
						>
							<view class="ico ico-file"><text class="ico-letter">{{ letterOf(f) }}</text></view>
							<text class="file-name">{{ f.path }}</text>
						</view>
						<view v-if="!files.length" class="file-empty">
							<text class="file-empty-text">分享里没有文件</text>
						</view>
					</scroll-view>
					<view class="side-foot">
						<text class="side-foot-text">有效至 {{ expireText }}</text>
					</view>
				</view>

				<view class="main">
					<view class="header">
						<view class="header-row">
							<view class="back-btn" @click="mobileView = 'tree'">
								<text class="back-icon">‹</text>
							</view>
							<view class="header-main">
								<text class="h1">{{ currentFile ? currentFile.path : '选择文件' }}</text>
								<text class="sub">{{ subtitle }}</text>
							</view>
						</view>
						<view v-if="currentFile" class="header-actions">
							<view class="btn" @click="copyContent"><text class="btn-text">复制</text></view>
							<view class="btn" @click="changeFont(-1)"><text class="btn-text">A−</text></view>
							<view class="btn" @click="changeFont(1)"><text class="btn-text">A+</text></view>
						</view>
					</view>

					<scroll-view class="body" scroll-y>
						<view v-if="fileLoading" class="empty"><text class="empty-text">正在读取文件…</text></view>
						<view v-else-if="!currentFile" class="empty"><text class="empty-text">从左侧选择文件</text></view>
						<scroll-view v-else class="code-scroll" scroll-x>
							<view class="code" :style="{ fontSize: codeFontSize + 'px' }">
								<view v-for="(line, li) in lines" :key="li" class="code-line">
									<text class="ln" space="nbsp">{{ li + 1 }}</text>
									<text
										v-for="(tok, ti) in line"
										:key="ti"
										:style="{ color: tok.color }"
										space="nbsp"
									>{{ tok.text }}</text>
								</view>
							</view>
						</scroll-view>
					</scroll-view>

					<view class="footer">
						<text class="footer-text">只读分享 · 内容按需从云端读取，不在本机持久化</text>
					</view>
				</view>
			</view>
		</template>
			</view>
		</view>

		<app-footer />
	</view>
</template>

<script>
	import { highlightLines } from '../../common/highlight.js'
	import { langFromName } from '../../common/languages.js'
	import { CloudError, cloudOpenShare, cloudReadShareFile, isCloudAvailable } from '../../common/cloud.js'
	import AppHeader from '../../../components/app-header/app-header.vue'
	import AppFooter from '../../../components/app-footer/app-footer.vue'
	import { isDark } from '../../../src/theme.js'
	import { paletteClass as paletteClassRef } from '../../../src/core/palette.js'

	const pad2 = n => String(n).padStart(2, '0')

	export default {
		components: { AppHeader, AppFooter },
		data() {
			return {
				shareId: '',
				loading: true,
				fileLoading: false,
				error: '',
				share: null,
				project: {},
				files: [],
				selectedFileId: '',
				currentFile: null,
				content: '',
				lang: 'plain',
				lines: [],
				codeFontSize: 13,
				// 移动端两页式导航：tree = 文件列表，reader = 阅读
				mobileView: 'tree'
			}
		},
		computed: {
			isDarkMode() {
				return isDark.value
			},
			paletteClass() {
				return paletteClassRef.value
			},
			subtitle() {
				if (!this.currentFile) return '只读分享'
				const lns = this.lines.length
				return `${lns} 行 · ${this.formatBytes(this.currentFile.size)}`
			},
			expireText() {
				if (!this.share || !this.share.expiresAt) return '未知'
				const d = new Date(this.share.expiresAt)
				return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
			}
		},
		onLoad(options) {
			this.shareId = String((options && options.shareId) || '')
			this.load()
		},
		methods: {
			formatBytes(n) {
				const size = Number(n) || 0
				if (size < 1024) return `${size} B`
				if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
				return `${(size / 1024 / 1024).toFixed(1)} MB`
			},
			letterOf(file) {
				const path = String((file && (file.path || file.name)) || '')
				const i = path.lastIndexOf('.')
				return i < 0 ? '·' : path.slice(i + 1).charAt(0).toUpperCase()
			},
			changeFont(delta) {
				this.codeFontSize = Math.min(26, Math.max(10, this.codeFontSize + delta))
			},
			goIndex() {
				uni.reLaunch({ url: '/segplus-app/pages/index/index' })
			},
			async load() {
				this.loading = true
				this.error = ''
				try {
					if (!isCloudAvailable()) {
						throw new CloudError(
							'CLOUD_UNAVAILABLE',
							'当前环境未连接云服务空间'
						)
					}
					if (!this.shareId) {
						throw new CloudError('INVALID_PARAM', '缺少分享 ID')
					}
					const opened = await cloudOpenShare({ shareId: this.shareId })
					this.share = opened.share
					this.project = opened.project || {}
					this.files = opened.files || []
					if (this.files.length) {
						await this.openFile(this.files[0])
					}
				} catch (err) {
					this.error =
						err instanceof CloudError
							? this.friendlyMessage(err)
							: '分享打不开，请稍后再试'
				} finally {
					this.loading = false
				}
			},
			friendlyMessage(err) {
				if (err.code === 'SHARE_NOT_FOUND') return '分享不存在或已过期'
				if (err.code === 'CLOUD_UNAVAILABLE') return '当前环境未连接云服务空间'
				return err.message || '分享打不开'
			},
			openFileFromList(file) {
				this.mobileView = 'reader'
				this.openFile(file)
			},
			async openFile(file) {
				if (!file || this.fileLoading) return
				this.selectedFileId = file.fileId
				this.fileLoading = true
				try {
					const data = await cloudReadShareFile({
						shareId: this.shareId,
						fileId: file.fileId
					})
					this.currentFile = data
					this.content = data.content || ''
					this.lang = data.lang || langFromName(data.path || data.name || '')
					this.lines = highlightLines(this.content, this.lang)
				} catch (err) {
					uni.showToast({
						title: err instanceof CloudError ? err.message : '读取失败',
						icon: 'none'
					})
				} finally {
					this.fileLoading = false
				}
			},
			copyContent() {
				if (!this.content) return
				uni.setClipboardData({
					data: this.content,
					success: () => uni.showToast({ title: '已复制', icon: 'none' })
				})
			}
		}
	}
</script>

<style scoped>
	.segplus-page {
		--sp-bg: var(--sp-canvas);
		--sp-panel: var(--sp-canvas);
		--sp-card: var(--sp-canvas);
		--sp-paper: var(--sp-canvas);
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
		--sp-code-bg: var(--sp-canvas);
		display: flex;
		flex-direction: column;
		height: 100vh;
		min-height: 0;
		padding-bottom: 0;
		overflow: hidden;
	}

	/* 移动浏览器地址栏会吃掉 100vh，dvh 才等于实际可视高度 */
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

	.segshare-shell {
		height: 100%;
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

	.state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 100%;
		padding: 24px;
		box-sizing: border-box;
	}

	.state-text {
		font-size: var(--type-caption-size);
		color: var(--sp-muted);
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	.state-title {
		font-size: var(--type-h4-size);
		font-weight: var(--type-h4-weight);
		color: var(--sp-ink);
		text-align: center;
		line-height: var(--type-h4-line);
		letter-spacing: var(--type-h4-track);
	}

	.state-sub {
		margin-top: 8px;
		font-size: var(--type-caption-size);
		color: var(--sp-muted);
		text-align: center;
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	.state-btn {
		margin-top: 18px;
	}

	.app {
		display: flex;
		flex-direction: row;
		height: 100%;
	}

	/* ---------- 左侧文件列表 ---------- */

	.sidebar {
		width: 260px;
		flex: 0 0 260px;
		display: flex;
		flex-direction: column;
		background-color: var(--sp-panel);
		border-right: 1px solid var(--sp-line-strong);
	}

	.side-head {
		padding: 12px;
		border-bottom: 1px solid var(--sp-line);
	}

	.side-title {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-h5-size);
		font-weight: var(--type-h5-weight);
		color: var(--sp-ink);
		line-height: var(--type-h5-line);
		letter-spacing: var(--type-h5-track);
	}

	.side-sub {
		display: block;
		margin-top: 3px;
		font-size: var(--type-p2-size);
		color: var(--sp-muted);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.file-list {
		flex: 1;
		height: 0;
		padding: 4px 0;
	}

	.file-row {
		display: flex;
		align-items: center;
		padding: 5px 12px;
	}

	.file-row.active {
		background-color: var(--sp-accent-wash);
		box-shadow: inset 2px 0 0 var(--sp-accent);
	}

	.file-row.active .file-name {
		color: var(--sp-ink);
	}

	/* #ifdef H5 */
	.file-row:hover {
		background-color: var(--sp-card);
	}
	/* #endif */

	.ico {
		flex: 0 0 15px;
		width: 15px;
		height: 15px;
		margin-right: 7px;
	}

	.ico-file {
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--sp-accent-wash);
		border-radius: 3px;
	}

	.ico-letter {
		font-size: 9px;
		font-weight: 500;
		line-height: 1;
		color: var(--sp-accent);
	}

	.file-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-p2-size);
		color: var(--sp-ink-2);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.file-empty {
		padding: 12px;
	}

	.file-empty-text {
		font-size: var(--type-p2-size);
		color: var(--sp-faint);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.side-foot {
		padding: 8px 12px;
		border-top: 1px solid var(--sp-line);
	}

	.side-foot-text {
		font-size: var(--type-caption-size);
		color: var(--sp-faint);
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	/* ---------- 右侧内容 ---------- */

	.main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.header {
		padding: 12px 14px;
		background-color: var(--sp-card);
		border-bottom: 1px solid var(--sp-line-strong);
	}

	.header-row {
		display: flex;
		align-items: center;
	}

	.header-main {
		flex: 1;
		min-width: 0;
	}

	/* 移动端返回按钮，桌面隐藏 */
	.back-btn {
		display: none;
	}

	.h1 {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-h4-size);
		font-weight: var(--type-h4-weight);
		color: var(--sp-ink);
		line-height: var(--type-h4-line);
		letter-spacing: var(--type-h4-track);
	}

	.sub {
		display: block;
		margin-top: 3px;
		font-size: var(--type-caption-size);
		color: var(--sp-muted);
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	.header-actions {
		display: flex;
		flex-wrap: wrap;
		margin-top: 8px;
	}

	.btn {
		margin-right: 8px;
		padding: 5px 12px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 6px;
	}

	.btn-text {
		font-size: var(--type-cta-size);
		color: var(--sp-muted);
		line-height: var(--type-cta-line);
		letter-spacing: var(--type-cta-track);
		font-weight: var(--type-cta-weight);
	}

	.body {
		flex: 1;
		height: 0;
		background-color: var(--sp-code-bg);
	}

	.empty {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 80px 20px;
	}

	.empty-text {
		font-size: var(--type-p2-size);
		color: var(--sp-muted);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.code-scroll {
		width: 100%;
		white-space: nowrap;
	}

	.code {
		display: inline-block;
		padding: 12px 14px 12px 0;
		font-family: var(--font-code);
		font-size: var(--type-code-snippet-size);
		line-height: var(--type-code-snippet-line);
		letter-spacing: var(--type-code-snippet-track);
		font-weight: var(--type-code-snippet-weight);
	}

	.code-line {
		display: flex;
		align-items: baseline;
		white-space: nowrap;
	}

	.ln {
		flex: 0 0 auto;
		width: 3.6em;
		padding-right: 1em;
		font-family: var(--font-code);
		font-size: inherit;
		line-height: 1.55;
		color: var(--sp-faint);
		text-align: right;
	}

	.footer {
		padding: 8px 14px;
		border-top: 1px solid var(--sp-line);
	}

	.footer-text {
		font-size: var(--type-caption-size);
		color: var(--sp-faint);
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	/* #ifdef H5 */
	.body ::-webkit-scrollbar,
	.code-scroll ::-webkit-scrollbar,
	.file-list ::-webkit-scrollbar {
		width: 6px;
		height: 6px;
	}

	.body ::-webkit-scrollbar-thumb,
	.code-scroll ::-webkit-scrollbar-thumb {
		background-color: var(--sp-line-strong);
		border-radius: 3px;
	}
	/* #endif */

	/* ---------- 移动端：文件列表 / 阅读页 两页切换 ---------- */

	@media (max-width: 768px) {
		.app {
			flex-direction: column;
		}

		/* 一次只显示一页 */
		.app.view-tree .main {
			display: none;
		}

		.app.view-reader .sidebar {
			display: none;
		}

		/* ---------- 第一页：文件列表 ---------- */

		.sidebar {
			width: 100%;
			flex: 1 1 auto;
			min-height: 0;
			border-right: none;
		}

		.side-head {
			padding: 12px 14px;
		}

		.side-title {
			font-size: var(--type-h5-size);
			line-height: var(--type-h5-line);
			letter-spacing: var(--type-h5-track);
			font-weight: var(--type-h5-weight);
		}

		.side-sub {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		.file-row {
			padding: 10px 12px;
		}

		.ico {
			flex-basis: 18px;
			width: 18px;
			height: 18px;
		}

		.ico-letter {
			font-size: 10px;
		}

		.file-name {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		.file-empty {
			padding: 16px;
		}

		.file-empty-text {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		.side-foot {
			padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
		}

		/* ---------- 第二页：阅读 ---------- */

		.main {
			width: 100%;
			flex: 1 1 auto;
			min-height: 0;
		}

		.header {
			padding: 8px 12px;
		}

		.back-btn {
			display: flex;
			align-items: center;
			justify-content: center;
			flex: 0 0 44px;
			width: 44px;
			height: 44px;
			margin-right: 4px;
			margin-left: -8px;
			border-radius: 8px;
		}

		.back-icon {
			margin-top: -2px;
			font-size: 32px;
			line-height: 1;
			color: var(--sp-ink-2);
		}

		.h1 {
			font-size: var(--type-h4-size);
			line-height: var(--type-h4-line);
			letter-spacing: var(--type-h4-track);
			font-weight: var(--type-h4-weight);
		}

		.sub {
			font-size: var(--type-caption-size);
			line-height: var(--type-caption-line);
			letter-spacing: var(--type-caption-track);
			font-weight: var(--type-caption-weight);
		}

		.header-actions {
			margin-top: 6px;
			flex-wrap: nowrap;
			overflow-x: auto;
		}

		.header-actions .btn {
			flex: 0 0 auto;
			padding: 8px 12px;
		}

		.header-actions .btn-text {
			font-size: var(--type-cta-size);
			line-height: var(--type-cta-line);
			letter-spacing: var(--type-cta-track);
			font-weight: var(--type-cta-weight);
		}

		.empty {
			padding: 56px 20px;
		}

		.body {
			flex: 1;
			min-height: 0;
		}

		.code {
			padding: 12px 14px 12px 0;
		}

		.footer {
			padding: 10px 14px calc(10px + env(safe-area-inset-bottom));
		}
	}
</style>
