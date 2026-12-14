<template>
	<view class="page segplus-page" :class="[{ 'theme-dark': isDarkMode }, paletteClass]">
		<app-header :back="true" />

		<view class="segplus-stage">
	<view class="app" :class="'view-' + mobileView">
		<!-- 左：文件资源管理器（移动端为第一页） -->
		<view class="sidebar">
			<view class="side-head">
				<text class="side-title">资源管理器</text>
				<view class="user-chip" @click="openAccount">
					<text class="user-chip-text">{{ accountLabel }}</text>
				</view>
			</view>
			<view class="side-actions">
				<view class="sbtn" @click="pickFiles"><text class="sbtn-text">文件</text></view>
				<!-- #ifdef H5 -->
				<view class="sbtn" @click="pickFolder"><text class="sbtn-text">文件夹</text></view>
				<!-- #endif -->
				<view class="sbtn" @click="pasteOpen = true"><text class="sbtn-text">粘贴</text></view>
				<view class="sbtn" @click="openCloud"><text class="sbtn-text">云端</text></view>
			</view>
			<scroll-view class="tree" scroll-y>
				<view
					v-for="row in treeRows"
					:key="row.id"
					class="tree-row"
					:class="{ active: row.id === selectedId, dim: row.type === 'file' && !row.supported }"
					@click="selectNode(row)"
				>
					<view v-for="d in row.depth" :key="d" class="guide" />
					<text class="chevron">{{ row.type === 'dir' ? (dirOpen[row.id] ? '▾' : '▸') : '' }}</text>
					<view v-if="row.type === 'dir'" class="ico ico-dir" :class="{ open: dirOpen[row.id] }"></view>
					<view v-else class="ico ico-file" :class="'ext-' + (row.ext || 'x')">
						<text class="ico-letter">{{ extLetter(row) }}</text>
					</view>
					<text class="tree-name">{{ row.name }}</text>
				</view>
				<view v-if="treeRows.length === 0" class="tree-empty"><text class="tree-empty-text">还没有导入文件</text></view>
			</scroll-view>
			<!-- #ifdef H5 -->
			<view class="side-hint"><text class="side-hint-text">把文件 / 文件夹拖进来</text></view>
			<!-- #endif -->
		</view>

		<!-- 右：分段内容（移动端为第二页） -->
		<view class="main">
			<view class="header">
				<view class="header-row">
					<view class="back-btn" @click="mobileView = 'tree'">
						<text class="back-icon">‹</text>
					</view>
					<view class="header-main">
						<text class="h1">{{ selectedName || '未选择文件' }}</text>
						<text v-if="showPath" class="path">{{ selectedPath }}</text>
						<text class="sub">{{ subtitle }}</text>
					</view>
				</view>
			</view>

			<scroll-view v-if="segments.length" class="nav" scroll-x>
				<view
					v-for="seg in segments"
					:key="seg.id"
					class="chip"
					:class="{ active: openSet[seg.id] }"
					@click="jump(seg.id)"
				>
					<text class="chip-text">{{ pad(seg.id) }} {{ shortTitle(seg.title) }}</text>
				</view>
			</scroll-view>

			<view v-if="segments.length" class="toolbar">
				<view class="btn" @click="toggleAll(true)"><text class="btn-text">全部展开</text></view>
				<view class="btn" @click="toggleAll(false)"><text class="btn-text">全部收起</text></view>
				<view class="btn" @click="changeFont(-1)"><text class="btn-text">A−</text></view>
				<view class="btn" @click="changeFont(1)"><text class="btn-text">A+</text></view>
				<text class="counter">{{ openedCount }}/{{ segments.length }}</text>
			</view>

			<scroll-view
				class="body"
				scroll-y
				:scroll-into-view="scrollInto"
			>
				<view class="list">
					<view v-if="segments.length === 0" class="empty">
						<text class="empty-title">把文件或文件夹拖进来</text>
						<text class="empty-sub">支持 C/C++、Python、Java、JS、Go、Rust 等常见源码和其他文本文件，自动分段</text>
					</view>
					<view
						v-for="seg in segments"
						:key="seg.id"
						:id="'seg' + seg.id"
						class="seg"
					>
						<view class="seg-head" @click="toggle(seg.id)">
							<text class="num">{{ pad(seg.id) }}</text>
							<text class="t">{{ seg.title }}</text>
							<text class="meta">L{{ seg.start }}–{{ seg.end }} · {{ seg.lines }}行</text>
							<text class="arrow" :class="{ rot: openSet[seg.id] }">{{ openSet[seg.id] ? '▼' : '▶' }}</text>
						</view>

						<template v-if="openSet[seg.id]">
							<view class="note"><text class="note-text">{{ seg.note }}</text></view>
							<view class="code-wrap">
								<view class="copy-btn" @click.stop="copyCode(seg)"><text class="copy-text">复制</text></view>
								<scroll-view class="code-scroll" scroll-x>
									<view class="code" :style="{ fontSize: codeFontSize + 'px' }">
										<view v-for="(line, li) in linesFor(seg)" :key="li" class="code-line">
											<text class="ln" space="nbsp">{{ seg.start + li }}</text>
											<text
												v-for="(tok, ti) in line"
												:key="ti"
												:style="{ color: tok.color }"
												space="nbsp"
											>{{ tok.text }}</text>
										</view>
									</view>
								</scroll-view>
							</view>
						</template>
					</view>

					<view v-if="segments.length" class="footer">
						<text class="footer-text">{{ footerText }}</text>
					</view>
				</view>
			</scroll-view>
		</view>

		<!-- 拖拽提示 -->
		<view v-if="dragging" class="drop-mask">
			<view class="drop-box"><text class="drop-text">松开导入文件 / 文件夹</text></view>
		</view>

		<!-- 粘贴导入 -->
		<view v-if="pasteOpen" class="mask">
			<view class="paste-box">
				<text class="paste-title">粘贴源码</text>
				<textarea v-model="pasteText" class="paste-area" placeholder="在此粘贴源码…" />
				<view class="paste-actions">
					<view class="btn" @click="pasteOpen = false"><text class="btn-text">取消</text></view>
					<view class="btn" @click="importPaste"><text class="btn-text">导入并分割</text></view>
				</view>
			</view>
		</view>

		<!-- 云端项目 -->
		<view v-if="cloudOpen" class="mask" @click.self="cloudOpen = false">
			<view class="cloud-box">
				<view class="cloud-head">
					<text class="cloud-title">云端代码库</text>
					<text class="cloud-close" @click="cloudOpen = false">×</text>
				</view>

				<view v-if="!session" class="cloud-empty">
					<text class="cloud-empty-text">Segplus 与知序共用账号。登录知序后自动同步；已登录却未连接时，可在账号页重新同步。</text>
					<text v-if="!cloudReady" class="cloud-empty-text">当前环境未连接云服务空间：命令行构建的静态包不包含服务空间，请在 HBuilderX 中运行或发行。</text>
					<view class="btn cloud-login-btn" @click="goLogin"><text class="btn-text">登录 / 注册</text></view>
				</view>

				<template v-else>
					<view class="cloud-user">
						<text class="cloud-user-name">{{ session.user.nickname }}</text>
						<text class="cloud-user-meta">@{{ session.user.username }}{{ session.zhixuUid ? ' · 知序账号' : '' }}</text>
						<view class="btn small" @click="manageAccount"><text class="btn-text">管理账号</text></view>
					</view>

					<view class="cloud-save">
						<input
							v-model="projectNameInput"
							class="cloud-input"
							:placeholder="currentCloudProjectName ? '当前项目：' + currentCloudProjectName : '新项目名称'"
							placeholder-class="cloud-input-ph"
						/>
						<view class="btn primary" :class="{ disabled: busy }" @click="saveToCloud">
							<text class="btn-text primary-text">{{ busy ? '保存中…' : (currentCloudProjectId ? '保存' : '新建并保存') }}</text>
						</view>
					</view>

					<view class="cloud-toolbar">
						<view class="btn small" @click="loadProjects"><text class="btn-text">刷新列表</text></view>
						<text v-if="cloudError" class="cloud-error">{{ cloudError }}</text>
					</view>

					<scroll-view class="cloud-list" scroll-y>
						<view
							v-for="p in cloudProjects"
							:key="p.projectId"
							class="cloud-item"
							:class="{ current: p.projectId === currentCloudProjectId }"
						>
							<view class="cloud-item-main" @click="openCloudProject(p)">
								<text class="cloud-item-name">{{ p.name }}</text>
								<text class="cloud-item-meta">{{ p.fileCount }} 个文件 · {{ formatBytes(p.totalBytes) }}</text>
							</view>
							<view class="cloud-item-actions">
								<view class="btn small" @click.stop="shareProject(p)"><text class="btn-text">分享</text></view>
								<view class="btn small" @click.stop="removeCloudProject(p)"><text class="btn-text">删除</text></view>
							</view>
						</view>
						<view v-if="!cloudProjects.length" class="cloud-empty">
							<text class="cloud-empty-text">还没有云端项目。导入文件后点「新建并保存」。</text>
						</view>
					</scroll-view>
				</template>
			</view>
		</view>

		<!-- 分享链接 -->
		<view v-if="shareOpen" class="mask" @click.self="shareOpen = false">
			<view class="share-box">
				<text class="share-title">分享链接已生成</text>
				<text class="share-sub">{{ shareName }} · 有效 7 天 · 只读</text>
				<text class="share-link" selectable>{{ shareUrl }}</text>
				<view class="share-actions">
					<view class="btn" @click="shareOpen = false"><text class="btn-text">关闭</text></view>
					<view class="btn primary" @click="copyShareUrl(false)"><text class="btn-text primary-text">复制链接</text></view>
				</view>
			</view>
		</view>
	</view>
		</view>

		<app-footer />
	</view>
</template>

<script>
	import { highlightLines } from '../../common/highlight.js'
	import { autoSplit } from '../../common/auto-split.js'
	import { langFromName, isSupportedName } from '../../common/languages.js'
	import {
		CloudError,
		cloudCreateProject,
		cloudCreateShare,
		cloudDeleteProject,
		cloudGetFile,
		cloudListFiles,
		cloudListProjects,
		cloudLogout,
		cloudSaveFiles,
		ensureCloudSession,
		isCloudAvailable,
		readCloudSession,
		subscribeCloudSession
	} from '../../common/cloud.js'
	import AppHeader from '../../../components/app-header/app-header.vue'
	import AppFooter from '../../../components/app-footer/app-footer.vue'
	import { isDark } from '../../../src/theme.js'
	import { user, ensureUserLoaded } from '../../../src/core/userStore.js'
	import { subscribeCloudSession as subscribeZhixuSession } from '../../../src/core/cloud.js'
	import { paletteClass as paletteClassRef } from '../../../src/core/palette.js'

	// 高亮结果按段缓存，不放进 data，避免大对象被响应式追踪。
	const lineCache = {}
	// 文件句柄（File 或已读取的文本），不放进 data。
	const fileMap = new Map()

	let seq = 0
	const nextId = () => 'n' + (++seq)

	const extOf = name => {
		const i = String(name).lastIndexOf('.')
		return i < 0 ? '' : String(name).slice(i + 1).toLowerCase()
	}

	const clearLineCache = () => {
		Object.keys(lineCache).forEach(k => { delete lineCache[k] })
	}

	function sortNodes(nodes) {
		return nodes.slice().sort((a, b) => {
			if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
			return a.name.localeCompare(b.name)
		})
	}

	function sortTree(node) {
		if (node.children) {
			node.children = sortNodes(node.children)
			node.children.forEach(sortTree)
		}
		return node
	}

	function firstSupported(nodes) {
		for (const n of nodes) {
			if (n.type === 'file' && n.supported) return n
			if (n.children) {
				const hit = firstSupported(n.children)
				if (hit) return hit
			}
		}
		return null
	}

	// 仅在 H5 有 File 对象时调用
	function readText(file) {
		return new Promise((resolve, reject) => {
			const reader = new FileReader()
			reader.onload = () => resolve(String(reader.result == null ? '' : reader.result))
			reader.onerror = () => reject(reader.error || new Error('read error'))
			reader.readAsText(file, 'utf-8')
		})
	}

	export default {
		components: { AppHeader, AppFooter },
		data() {
			return {
				tree: [],
				dirOpen: {},
				selectedId: '',
				selectedName: '',
				selectedPath: '',
				segments: [],
				openSet: {},
				scrollInto: '',
				totalLines: 0,
				lang: 'plain',
				codeFontSize: 13,
				// 移动端两页式导航：tree = 资源管理器，reader = 分段阅读
				mobileView: 'tree',
				pasteOpen: false,
				pasteText: '',
				dragging: false,
				// 云端
				session: null,
				cloudReady: false,
				cloudOpen: false,
				cloudProjects: [],
				cloudError: '',
				projectNameInput: '',
				currentCloudProjectId: '',
				currentCloudProjectName: '',
				busy: false,
				shareOpen: false,
				shareUrl: '',
				shareName: ''
			}
		},
		computed: {
			isDarkMode() {
				return isDark.value
			},
			paletteClass() {
				return paletteClassRef.value
			},
			openedCount() {
				return this.segments.reduce((n, s) => n + (this.openSet[s.id] ? 1 : 0), 0)
			},
			subtitle() {
				if (!this.segments.length) return '导入源码，自动分段'
				return `自动分割 · ${this.segments.length} 段 / ${this.totalLines} 行`
			},
			showPath() {
				return this.selectedPath && this.selectedPath !== this.selectedName
			},
			accountLabel() {
				return user.cloud ? user.name : '登录'
			},
			footerText() {
				if (this.currentCloudProjectId) {
					return '已保存到云端 · ' + this.currentCloudProjectName
				}
				return '导入内容 · 本地自动分割，未上传'
			},
			treeRows() {
				const rows = []
				const walk = (nodes, depth) => {
					for (const n of nodes) {
						rows.push({ id: n.id, name: n.name, path: n.path, type: n.type, ext: n.ext, supported: n.supported, depth })
						if (n.type === 'dir' && this.dirOpen[n.id]) walk(n.children || [], depth + 1)
					}
				}
				walk(this.tree, 0)
				return rows
			}
		},
		async onShow() {
			ensureUserLoaded()
			this.cloudReady = isCloudAvailable()
			// 知序主应用已登录时自动换 Segplus 会话，页面右上角直接显示账号
			await ensureCloudSession()
			this.session = readCloudSession()
		},
		mounted() {
			this._unsubscribeZhixu = subscribeZhixuSession(() => {
				ensureCloudSession().then(() => { this.session = readCloudSession() })
			})
			this._unsubscribeSession = subscribeCloudSession(session => {
				this.session = session
				this.cloudProjects = []
				this.currentCloudProjectId = ''
				this.currentCloudProjectName = ''
				this.cloudError = ''
				this.shareOpen = false
				this.shareUrl = ''
			})
			// #ifdef H5
			this._onDragOver = e => {
				e.preventDefault()
				this.dragging = true
			}
			this._onDragLeave = e => {
				if (!e.relatedTarget) this.dragging = false
			}
			this._onDrop = e => this.handleDrop(e)
			this._onDragEnd = () => { this.dragging = false }
			document.addEventListener('dragover', this._onDragOver)
			document.addEventListener('dragleave', this._onDragLeave)
			document.addEventListener('drop', this._onDrop)
			document.addEventListener('dragend', this._onDragEnd)
			// #endif
		},
		beforeUnmount() {
			this._unsubscribeSession?.()
			this._unsubscribeZhixu?.()
			// #ifdef H5
			if (this._onDragOver) {
				document.removeEventListener('dragover', this._onDragOver)
				document.removeEventListener('dragleave', this._onDragLeave)
				document.removeEventListener('drop', this._onDrop)
				document.removeEventListener('dragend', this._onDragEnd)
			}
			// #endif
		},
		methods: {
			pad(n) {
				return String(n).padStart(2, '0')
			},
			shortTitle(title) {
				return title.replace(/^7\.\d+(\.\d+)?\s*/, '')
			},
			extLetter(row) {
				const ext = String(row.ext || '')
				return ext ? ext.charAt(0).toUpperCase() : '·'
			},
			// 选中深层文件时，只展开它所在的目录链
			expandTo(id) {
				const walk = (nodes, trail) => {
					for (const n of nodes) {
						if (n.id === id) return trail
						if (n.children && n.children.length) {
							const hit = walk(n.children, trail.concat(n.id))
							if (hit) return hit
						}
					}
					return null
				}
				const trail = walk(this.tree, [])
				if (trail) trail.forEach(d => { this.dirOpen[d] = true })
			},
			linesFor(seg) {
				const key = this.lang + ':' + seg.id
				if (!lineCache[key]) lineCache[key] = highlightLines(seg.code, this.lang)
				return lineCache[key]
			},
			changeFont(delta) {
				const next = Math.min(26, Math.max(10, this.codeFontSize + delta))
				if (next !== this.codeFontSize) this.codeFontSize = next
			},
			toggle(id) {
				this.openSet[id] = !this.openSet[id]
			},
			toggleAll(open) {
				const next = {}
				this.segments.forEach(s => { if (open) next[s.id] = true })
				this.openSet = next
			},
			jump(id) {
				this.openSet[id] = true
				const target = 'seg' + id
				if (this.scrollInto === target) {
					this.scrollInto = ''
					this.$nextTick(() => { this.scrollInto = target })
				} else {
					this.scrollInto = target
				}
			},
			copyCode(seg) {
				uni.setClipboardData({
					data: seg.code,
					success: () => { uni.showToast({ title: '已复制', icon: 'none' }) }
				})
			},

			/* ---------------- 文件树 ---------------- */

			makeFileNode(file, path) {
				const id = nextId()
				fileMap.set(id, file)
				return {
					id,
					name: file.name,
					path: path || file.name,
					type: 'file',
					ext: extOf(file.name),
					supported: isSupportedName(file.name)
				}
			},

			addTextNode(name, text) {
				const id = nextId()
				fileMap.set(id, text)
				return {
					id,
					name,
					path: name,
					type: 'file',
					ext: extOf(name),
					supported: true
				}
			},

			async selectNode(node, imported) {
				if (!node) return
				if (node.type === 'dir') {
					this.dirOpen[node.id] = !this.dirOpen[node.id]
					return
				}
				// 重复点击当前文件不再重新读取，避免无谓的滚动重置；
				// 移动端从阅读页返回后再点当前文件，直接回到阅读页
				if (node.id === this.selectedId && !imported) {
					if (this.segments.length) this.mobileView = 'reader'
					return
				}
				this.selectedId = node.id
				this.selectedPath = node.path || node.name
				this.expandTo(node.id)
				const stored = fileMap.get(node.id)
				try {
					let text
					if (stored && stored.cloud) {
						const file = await cloudGetFile({ fileId: stored.cloud.fileId })
						text = file.content || ''
					} else {
						text = typeof stored === 'string' ? stored : await readText(stored)
					}
					// 未知扩展名按纯文本打开；含 NUL 的二进制文件直接拒绝
					if (text.indexOf('\u0000') >= 0) {
						uni.showToast({ title: '该文件不是文本文件', icon: 'none' })
						return
					}
					// 只有导入时提示“已分割”，再次打开文件不再弹提示
					this.applySource(text, node.name, !imported, node.path)
				} catch (e) {
					uni.showToast({ title: (e && e.message) || '读取失败', icon: 'none' })
				}
			},

			applySource(text, name, silent, sourcePath) {
				let segs = []
				try {
					segs = autoSplit(text, name)
				} catch (e) {
					segs = []
				}
				if (!segs.length) {
					if (!silent) uni.showToast({ title: '没有可显示的代码', icon: 'none' })
					return
				}
				clearLineCache()
				this.lang = langFromName(name || '')
				this.segments = segs
				this.totalLines = segs[segs.length - 1].end
				this.openSet = {}
				this.selectedName = name || '导入的源码'
				this.selectedPath = sourcePath || this.selectedName
				this.scrollInto = ''
				this.mobileView = 'reader'
				this.$nextTick(() => { this.scrollInto = 'seg' + segs[0].id })

				if (!silent) {
					uni.showToast({ title: `已分割 ${segs.length} 段`, icon: 'none' })
				}
			},

			/* ---------------- H5 文件选择 ---------------- */

			pickFiles() {
				// #ifdef H5
				const input = document.createElement('input')
				input.type = 'file'
				input.multiple = true
				// 不限制扩展名：所有文件都可选，不支持的会在左侧置灰并提示
				input.accept = ''
				input.onchange = () => {
					const files = Array.from(input.files || [])
					if (!files.length) return
					const nodes = files.map(f => this.makeFileNode(f, f.name))
					this.tree = sortNodes(this.tree.concat(nodes))
					const first = nodes.find(n => n.supported)
					if (first) this.selectNode(first, true)
				}
				input.click()
				return
				// #endif

				// #ifdef MP-WEIXIN
				wx.chooseMessageFile({
					count: 10,
					type: 'file',
					success: res => {
						(res.tempFiles || []).forEach(tf => {
							uni.getFileSystemManager().readFile({
								filePath: tf.path,
								encoding: 'utf-8',
								success: r => {
									const node = this.addTextNode(tf.name, String(r.data || ''))
									this.tree = sortNodes(this.tree.concat([node]))
									if (node.supported) this.selectNode(node, true)
								}
							})
						})
					}
				})
				return
				// #endif

				// #ifndef H5
				// #ifndef MP-WEIXIN
				uni.showToast({ title: '当前平台请用「粘贴」导入', icon: 'none' })
				// #endif
				// #endif
			},

			pickFolder() {
				// #ifdef H5
				const input = document.createElement('input')
				input.type = 'file'
				input.webkitdirectory = true
				input.multiple = true
				input.onchange = () => {
					const files = Array.from(input.files || [])
					if (!files.length) return
					const root = this.buildFolderTree(files)
					this.tree = sortNodes(this.tree.concat([root]))
					const first = firstSupported([root])
					if (first) this.selectNode(first, true)
					else uni.showToast({ title: '文件夹里没有可读取的源码', icon: 'none' })
				}
				input.click()
				return
				// #endif

				// #ifndef H5
				uni.showToast({ title: '当前平台不支持选择文件夹', icon: 'none' })
				// #endif
			},

			buildFolderTree(files) {
				const firstPath = files[0].webkitRelativePath || files[0].name
				const rootName = firstPath.split('/')[0] || '文件夹'
				const root = { id: nextId(), name: rootName, path: rootName, type: 'dir', children: [] }
				this.dirOpen[root.id] = true

				for (const f of files) {
					const rel = f.webkitRelativePath || f.name
					const parts = rel.split('/')
					let cur = root
					for (let i = 1; i < parts.length - 1; i++) {
						let dir = (cur.children || []).find(n => n.type === 'dir' && n.name === parts[i])
						if (!dir) {
							dir = { id: nextId(), name: parts[i], path: parts.slice(0, i + 1).join('/'), type: 'dir', children: [] }
							cur.children.push(dir)
						}
						cur = dir
					}
					cur.children.push(this.makeFileNode(f, rel))
				}
				return sortTree(root)
			},

			/* ---------------- H5 拖拽 ---------------- */

			async handleDrop(e) {
				e.preventDefault()
				this.dragging = false

				const dt = e.dataTransfer
				if (!dt) return

				const entries = []
				if (dt.items && dt.items.length) {
					for (let i = 0; i < dt.items.length; i++) {
						const item = dt.items[i]
						if (item.kind !== 'file') continue
						const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null
						if (entry) entries.push(entry)
					}
				}

				const added = []
				if (entries.length) {
					for (const entry of entries) {
						const node = await this.entryToNode(entry, '')
						if (node) added.push(node)
					}
				} else if (dt.files && dt.files.length) {
					for (let i = 0; i < dt.files.length; i++) {
						added.push(this.makeFileNode(dt.files[i], dt.files[i].name))
					}
				}

				if (!added.length) {
					uni.showToast({ title: '没有可导入的文件', icon: 'none' })
					return
				}
				this.tree = sortNodes(this.tree.concat(added))
				// 只展开拖入的最外层目录，子目录逐级点开
				added.forEach(n => { if (n.type === 'dir') this.dirOpen[n.id] = true })
				const first = firstSupported(added)
				if (first) this.selectNode(first, true)
				else uni.showToast({ title: '未发现 C / 文本源码', icon: 'none' })
			},

			async entryToNode(entry, basePath) {
				const path = basePath ? basePath + '/' + entry.name : entry.name
				if (entry.isFile) {
					const file = await new Promise((resolve, reject) => entry.file(resolve, reject))
					return this.makeFileNode(file, path)
				}
				if (entry.isDirectory) {
					const children = await this.readAllEntries(entry)
					const nodes = []
					for (const child of children) {
						const node = await this.entryToNode(child, path)
						if (node) nodes.push(node)
					}
					return { id: nextId(), name: entry.name, path, type: 'dir', children: sortNodes(nodes) }
				}
				return null
			},

			readAllEntries(dirEntry) {
				return new Promise(resolve => {
					const reader = dirEntry.createReader()
					const all = []
					const next = () => {
						reader.readEntries(batch => {
							if (!batch.length) { resolve(all); return }
							all.push(...batch)
							next()
						}, () => resolve(all))
					}
					next()
				})
			},

			/* ---------------- 粘贴 ---------------- */

			importPaste() {
				if (!this.pasteText || !this.pasteText.trim()) {
					uni.showToast({ title: '内容为空', icon: 'none' })
					return
				}
				const name = '粘贴内容.txt'
				let node = this.tree.find(n => n.id === 'paste')
				if (!node) {
					node = { id: 'paste', name, path: name, type: 'file', ext: 'c', supported: true }
					this.tree = sortNodes(this.tree.concat([node]))
				}
				fileMap.set('paste', this.pasteText)
				this.selectedId = 'paste'
				this.pasteOpen = false
				this.applySource(this.pasteText, name, false, name)
			},

			/* ---------------- 云端 ---------------- */

			goLogin() {
				this.cloudOpen = false
				// navigateTo 失败（例如运行缓存里还没有登录页）时退回 reLaunch，并给出可见提示
				uni.navigateTo({
					url: '/segplus-app/pages/login/login',
					fail: () => {
						uni.reLaunch({
							url: '/segplus-app/pages/login/login',
							fail: err => {
								console.error('[segplus] 打开登录页失败', err)
								uni.showToast({ title: '打不开登录页，请重新运行项目', icon: 'none' })
							}
						})
					}
				})
			},
			manageAccount() {
				this.cloudOpen = false
				uni.navigateTo({ url: '/pages/login/login?mode=cloud' })
			},

			openAccount() {
				if (this.session) this.openCloud()
				else this.goLogin()
			},

			async openCloud() {
				this.cloudReady = isCloudAvailable()
				await ensureCloudSession()
				this.session = readCloudSession()
				this.cloudOpen = true
				this.cloudError = ''
				if (this.session) this.loadProjects()
			},

			async logout() {
				await cloudLogout()
				this.session = null
				this.cloudProjects = []
				this.currentCloudProjectId = ''
				this.currentCloudProjectName = ''
				uni.showToast({ title: '已退出登录', icon: 'none' })
			},

			async loadProjects() {
				if (!this.session) return
				this.cloudError = ''
				try {
					const result = await cloudListProjects()
					this.cloudProjects = result.projects
				} catch (err) {
					this.cloudError = err instanceof CloudError ? err.message : '加载云端项目失败'
				}
			},

			byteLength(text) {
				const value = String(text == null ? '' : text)
				try {
					return new TextEncoder().encode(value).length
				} catch (error) {
					return encodeURIComponent(value).replace(/%[0-9A-F]{2}/g, 'x').length
				}
			},

			/** 把当前资源管理器里的所有文件读成 { path, lang, content } */
			async collectLocalFiles() {
				const out = []
				const walk = async nodes => {
					for (const node of nodes || []) {
						if (node.type === 'dir') {
							await walk(node.children || [])
							continue
						}
						// 本地未识别为源码的文件（二进制 / 不支持的扩展名）不上传
						if (node.supported === false) continue
						const stored = fileMap.get(node.id)
						let text
						if (typeof stored === 'string') {
							text = stored
						} else if (stored && stored.cloud) {
							const file = await cloudGetFile({ fileId: stored.cloud.fileId })
							text = file.content || ''
						} else if (stored) {
							text = await readText(stored)
						} else {
							continue
						}
						out.push({
							path: node.path || node.name,
							lang: langFromName(node.name || node.path || ''),
							content: text
						})
					}
				}
				await walk(this.tree)
				return out
			},

			/** 云对象单次上限：40 个文件 / 384KB，按字节拆批 */
			makeBatches(files) {
				const MAX_FILES = 40
				const MAX_BYTES = 384 * 1024
				const batches = []
				let current = []
				let bytes = 0

				for (const file of files) {
					const size = this.byteLength(file.content)
					if (size > 384 * 1024) {
						throw new CloudError(
							'FILE_TOO_LARGE',
							`${file.path} 超过单文件 384KB 上限，未保存`
						)
					}
					if (current.length >= MAX_FILES || bytes + size > MAX_BYTES) {
						if (current.length) batches.push(current)
						current = []
						bytes = 0
					}
					current.push(file)
					bytes += size
				}
				if (current.length) batches.push(current)
				return batches
			},

			async saveToCloud() {
				if (this.busy) return
				this.cloudError = ''
				if (!this.session) {
					this.goLogin()
					return
				}

				let files
				try {
					files = await this.collectLocalFiles()
				} catch (err) {
					this.cloudError = err.message || '读取本地文件失败'
					return
				}
				if (!files.length) {
					uni.showToast({ title: '先导入文件再保存', icon: 'none' })
					return
				}

				let batches
				try {
					batches = this.makeBatches(files)
				} catch (err) {
					this.cloudError = err.message
					return
				}

				this.busy = true
				try {
					let projectId = this.currentCloudProjectId
					let projectName = this.currentCloudProjectName
					const typedName = String(this.projectNameInput || '').trim()

					if (typedName) {
						const existing = this.cloudProjects.find(p => p.name === typedName)
						if (existing) {
							projectId = existing.projectId
							projectName = existing.name
						} else {
							const project = await cloudCreateProject({ name: typedName })
							projectId = project.projectId
							projectName = project.name
						}
					} else if (!projectId) {
						this.cloudError = '请输入项目名称'
						return
					}

					this.currentCloudProjectId = projectId
					this.currentCloudProjectName = projectName
					this.projectNameInput = ''

					let saved = 0
					let conflicts = []
					for (const batch of batches) {
						const result = await cloudSaveFiles({ projectId, files: batch })
						saved += (result.saved || []).length
						conflicts = conflicts.concat(result.conflicts || [])
					}

					await this.loadProjects()
					if (conflicts.length) {
						this.cloudError = `有 ${conflicts.length} 个文件版本冲突，未覆盖`
					} else {
						uni.showToast({ title: `已保存 ${saved} 个文件`, icon: 'none' })
					}
				} catch (err) {
					this.cloudError = err instanceof CloudError ? err.message : '保存失败，请稍后再试'
				} finally {
					this.busy = false
				}
			},

			openCloudProject(project) {
				if (!project || this.busy) return
				const open = () => this.doOpenCloudProject(project)
				if (this.tree.length) {
					uni.showModal({
						title: '打开云端项目',
						content: '将替换资源管理器里当前的文件（未保存的本地导入会丢失）',
						success: res => {
							if (res.confirm) open()
						}
					})
				} else {
					open()
				}
			},

			async doOpenCloudProject(project) {
				this.busy = true
				this.cloudError = ''
				try {
					const { files } = await cloudListFiles({ projectId: project.projectId })
					clearLineCache()
					this.tree = this.buildCloudTree(files)
					this.dirOpen = {}
					this.tree.forEach(n => {
						if (n.type === 'dir') this.dirOpen[n.id] = true
					})
					this.selectedId = ''
					this.selectedName = ''
					this.selectedPath = ''
					this.segments = []
					this.openSet = {}
					this.currentCloudProjectId = project.projectId
					this.currentCloudProjectName = project.name
					const first = firstSupported(this.tree)
					if (first) this.selectNode(first, true)
					else uni.showToast({ title: '项目里没有可读取的文件', icon: 'none' })
				} catch (err) {
					this.cloudError = err instanceof CloudError ? err.message : '打开项目失败'
				} finally {
					this.busy = false
				}
			},

			/** 把云端文件元数据还原成和本地导入一致的目录树 */
			buildCloudTree(files) {
				const roots = []
				const dirMap = new Map()

				for (const meta of files) {
					const parts = String(meta.path || meta.name || '').split('/').filter(Boolean)
					if (!parts.length) continue

					let list = roots
					let prefix = ''
					for (let i = 0; i < parts.length - 1; i++) {
						prefix = prefix ? prefix + '/' + parts[i] : parts[i]
						let dir = dirMap.get(prefix)
						if (!dir) {
							dir = { id: nextId(), name: parts[i], path: prefix, type: 'dir', children: [] }
							dirMap.set(prefix, dir)
							list.push(dir)
						}
						list = dir.children
					}

					const name = parts[parts.length - 1]
					const node = {
						id: nextId(),
						name,
						path: meta.path || name,
						type: 'file',
						ext: extOf(name),
						supported: true
					}
					fileMap.set(node.id, { cloud: { fileId: meta.fileId } })
					list.push(node)
				}

				const sortDeep = nodes => {
					sortNodes(nodes)
					nodes.forEach(n => {
						if (n.children) sortDeep(n.children)
					})
					return nodes
				}
				return sortDeep(roots)
			},

			async shareProject(project) {
				if (!project || this.busy) return
				this.busy = true
				this.cloudError = ''
				try {
					const share = await cloudCreateShare({
						projectId: project.projectId,
						expiresInDays: 7
					})
					this.shareUrl = this.buildShareUrl(share.shareId)
					this.shareName = project.name
					this.shareOpen = true
					this.copyShareUrl(true)
				} catch (err) {
					this.cloudError = err instanceof CloudError ? err.message : '创建分享失败'
				} finally {
					this.busy = false
				}
			},

			buildShareUrl(shareId) {
				const page = 'segplus-app/pages/share/share?shareId=' + encodeURIComponent(shareId)
				// #ifdef H5
				const loc = window.location
				const base = (loc.origin + loc.pathname).replace(/index\.html$/, '')
				return base + '#/' + page
				// #endif
				// #ifndef H5
				return '#/' + page
				// #endif
			},

			copyShareUrl(silent) {
				if (!this.shareUrl) return
				uni.setClipboardData({
					data: this.shareUrl,
					success: () => {
						uni.showToast({ title: '分享链接已复制', icon: 'none' })
					},
					fail: () => {
						if (!silent) {
							uni.showToast({ title: '复制失败，请手动选择链接', icon: 'none' })
						}
					}
				})
			},

			removeCloudProject(project) {
				if (!project || this.busy) return
				uni.showModal({
					title: '删除云端项目',
					content: `确定删除「${project.name}」及其全部文件和分享吗？`,
					success: async res => {
						if (!res.confirm) return
						this.busy = true
						this.cloudError = ''
						try {
							await cloudDeleteProject({ projectId: project.projectId })
							if (project.projectId === this.currentCloudProjectId) {
								this.currentCloudProjectId = ''
								this.currentCloudProjectName = ''
							}
							await this.loadProjects()
							uni.showToast({ title: '已删除', icon: 'none' })
						} catch (err) {
							this.cloudError = err instanceof CloudError ? err.message : '删除失败'
						} finally {
							this.busy = false
						}
					}
				})
			},

			formatBytes(n) {
				const size = Number(n) || 0
				if (size < 1024) return size + ' B'
				if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB'
				return (size / 1024 / 1024).toFixed(1) + ' MB'
			}
		}
	}
</script>

<style scoped>
	/* 背景跟随黑白模式；强调色跟随皮肤，语法配色独立。 */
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
		--sp-accent-bright: var(--blue-bright);
		--sp-accent-wash: var(--blue-wash);
		--sp-accent-wash-soft: var(--blue-wash);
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

	/* app-header / app-footer 之间的可用高度，交给 segplus 内部 flex 分配 */
	.segplus-stage {
		flex: 1;
		min-height: 0;
		width: 100%;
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

	.app {
		display: flex;
		flex-direction: row;
		height: 100%;
		background-color: var(--sp-bg);
	}

	/* #ifdef H5 */
	.nav ::-webkit-scrollbar,
	.code-scroll ::-webkit-scrollbar,
	.tree ::-webkit-scrollbar {
		width: 0;
		height: 0;
		display: none;
	}

	.nav,
	.nav *,
	.code-scroll,
	.code-scroll *,
	.tree,
	.tree * {
		scrollbar-width: none;
	}

	.body ::-webkit-scrollbar {
		width: 6px;
		height: 6px;
	}

	.body ::-webkit-scrollbar-thumb {
		background-color: var(--sp-line-strong);
		border-radius: 3px;
	}

	.body ::-webkit-scrollbar-track {
		background-color: transparent;
	}
	/* #endif */

	/* ---------- 左侧资源管理器 ---------- */

	.sidebar {
		width: 240px;
		flex: 0 0 240px;
		display: flex;
		flex-direction: column;
		background-color: var(--sp-panel);
		border-right: 1px solid var(--sp-line-strong);
	}

	.side-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 10px 12px;
		border-bottom: 1px solid var(--sp-line);
	}

	.side-title {
		font-size: var(--type-h5-size);
		font-weight: var(--type-h5-weight);
		letter-spacing: var(--type-h5-track);
		color: var(--sp-muted);
		line-height: var(--type-h5-line);
	}

	.side-actions {
		display: flex;
		flex-wrap: wrap;
		padding: 0 10px 8px;
	}

	.sbtn {
		margin: 0 6px 6px 0;
		padding: 4px 10px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 6px;
	}

	.sbtn-text {
		font-size: var(--type-cta-size);
		color: var(--sp-ink-2);
		line-height: var(--type-cta-line);
		letter-spacing: var(--type-cta-track);
		font-weight: var(--type-cta-weight);
	}

	.tree {
		flex: 1;
		height: 0;
		padding: 2px 0;
	}

	.tree-row {
		display: flex;
		align-items: center;
		padding: 4px 10px;
		line-height: 1.4;
	}

	.tree-row.active {
		background-color: var(--sp-accent-wash);
		box-shadow: inset 2px 0 0 var(--sp-accent);
	}

	.tree-row.active .tree-name {
		color: var(--sp-ink);
	}

	/* 逐级缩进的层级引导线 */
	.guide {
		flex: 0 0 14px;
		width: 14px;
		align-self: stretch;
		border-left: 1px solid var(--sp-line);
	}

	.chevron {
		flex: 0 0 20px;
		width: 20px;
		font-size: 20px;
		line-height: 1;
		color: var(--sp-muted);
		text-align: center;
	}

	.ico {
		flex: 0 0 15px;
		width: 15px;
		height: 15px;
		margin-right: 6px;
	}

	/* 纯 CSS 文件夹图标 */
	.ico-dir {
		position: relative;
	}

	.ico-dir::before {
		content: '';
		position: absolute;
		left: 0;
		top: 4px;
		width: 15px;
		height: 10px;
		box-sizing: border-box;
		background-color: var(--hover);
		border: 1px solid var(--sp-faint);
		border-radius: 2px;
	}

	.ico-dir::after {
		content: '';
		position: absolute;
		left: 1px;
		top: 2px;
		width: 7px;
		height: 4px;
		background-color: var(--sp-faint);
		border-radius: 2px 2px 0 0;
	}

	.ico-dir.open::before {
		background-color: var(--sp-accent-wash);
		border-color: var(--sp-accent);
	}

	.ico-dir.open::after {
		background-color: var(--sp-accent);
	}

	/* 文件类型小图标 */
	.ico-file {
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--sp-line-strong);
		border-radius: 3px;
	}

	.ico-letter {
		font-size: 9px;
		font-weight: 500;
		line-height: 1;
		color: inherit;
	}

	.ext-c {
		background-color: var(--sp-accent-wash);
		color: var(--sp-accent);
	}

	.ext-h {
		background-color: var(--blue-wash);
		color: var(--sp-accent);
	}

	.ext-cpp,
	.ext-cc,
	.ext-cxx,
	.ext-hpp,
	.ext-hxx {
		background-color: var(--sp-accent-wash);
		color: var(--sp-accent-bright);
	}

	.ext-md,
	.ext-txt,
	.ext-inc {
		background-color: var(--hover-strong);
		color: var(--sp-muted);
	}

	.tree-row.dim .tree-name {
		color: var(--sp-faint);
	}

	.tree-row.dim .ico-file {
		opacity: 0.55;
	}

	.tree-name {
		flex: 1;
		min-width: 0;
		margin-left: 2px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-p2-size);
		color: var(--sp-ink-2);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	/* #ifdef H5 */
	.tree-row:hover {
		background-color: var(--sp-card);
	}
	/* #endif */

	.tree-empty {
		padding: 12px;
	}

	.tree-empty-text {
		font-size: var(--type-p2-size);
		color: var(--sp-faint);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.side-hint {
		padding: 8px 12px;
		border-top: 1px solid var(--sp-line);
	}

	.side-hint-text {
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

	.path {
		display: block;
		margin-top: 2px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-meta-size);
		color: var(--sp-faint);
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.sub {
		display: block;
		margin-top: 2px;
		font-size: var(--type-caption-size);
		color: var(--sp-muted);
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	.nav {
		width: 100%;
		white-space: nowrap;
		padding: 8px 14px;
		background-color: var(--sp-card);
		border-bottom: 1px solid var(--sp-line-strong);
		box-sizing: border-box;
	}

	.chip {
		display: inline-block;
		margin-right: 8px;
		padding: 4px 10px;
		border: 1px solid var(--sp-line-strong);
		border-radius: 14px;
	}

	.chip.active {
		border-color: var(--sp-accent);
	}

	.chip-text {
		font-size: var(--type-meta-size);
		color: var(--sp-muted);
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.chip.active .chip-text {
		color: var(--sp-accent);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		padding: 8px 14px 0;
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

	.counter {
		margin-left: auto;
		font-size: var(--type-meta-size);
		color: var(--sp-muted);
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.body {
		flex: 1;
		height: 0;
	}

	.list {
		padding: 12px 10px 60px;
	}

	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 80px 20px;
	}

	.empty-title {
		font-size: var(--type-h4-size);
		color: var(--sp-muted);
		line-height: var(--type-h4-line);
		letter-spacing: var(--type-h4-track);
		font-weight: var(--type-h4-weight);
	}

	.empty-sub {
		margin-top: 6px;
		font-size: var(--type-p2-size);
		color: var(--sp-faint);
		text-align: center;
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.seg {
		margin-bottom: 12px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 10px;
		overflow: hidden;
	}

	.seg-head {
		display: flex;
		align-items: center;
		padding: 11px 12px;
	}

	.num {
		flex: 0 0 auto;
		margin-right: 8px;
		padding: 0 5px;
		font-size: var(--type-meta-size);
		color: var(--sp-accent);
		border: 1px solid var(--sp-accent);
		border-radius: 4px;
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.t {
		flex: 1;
		font-size: var(--type-h5-size);
		font-weight: var(--type-h5-weight);
		color: var(--sp-ink);
		line-height: var(--type-h5-line);
		letter-spacing: var(--type-h5-track);
	}

	.meta {
		margin-left: 8px;
		font-size: var(--type-meta-size);
		color: var(--sp-muted);
		white-space: nowrap;
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.arrow {
		margin-left: 8px;
		width: 14px;
		font-size: 10px;
		color: var(--sp-muted);
		text-align: center;
	}

	.arrow.rot {
		color: var(--sp-accent);
	}

	.note {
		padding: 9px 12px;
		background-color: var(--sp-paper);
		border-top: 1px solid var(--sp-line-strong);
	}

	.note-text {
		font-size: var(--type-p2-size);
		line-height: var(--type-p2-line);
		color: var(--sp-ink-2);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.code-wrap {
		position: relative;
		background-color: var(--sp-code-bg);
		border-top: 1px solid var(--sp-line-strong);
	}

	.copy-btn {
		position: absolute;
		top: 6px;
		right: 6px;
		z-index: 2;
		padding: 3px 9px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 6px;
	}

	.copy-text {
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
		padding: 10px 12px 10px 0;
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
		width: 3.2em;
		padding-right: 1em;
		font-family: var(--font-code);
		font-size: inherit;
		line-height: 1.55;
		color: var(--sp-faint);
		text-align: right;
	}

	.footer {
		padding: 20px 0;
		text-align: center;
	}

	.footer-text {
		font-size: var(--type-caption-size);
		color: var(--sp-muted);
		line-height: var(--type-caption-line);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	/* ---------- 拖拽 / 粘贴 ---------- */

	.drop-mask {
		position: fixed;
		left: 0;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 99;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--glass-bg);
		border: 2px dashed var(--sp-accent);
	}

	.drop-text {
		font-size: var(--type-p1-size);
		color: var(--sp-accent);
		line-height: var(--type-p1-line);
		letter-spacing: var(--type-p1-track);
		font-weight: var(--type-p1-weight);
	}

	.mask {
		position: fixed;
		left: 0;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 100;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--overlay);
	}

	.paste-box {
		width: 80%;
		max-width: 640px;
		padding: 14px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 10px;
	}

	.paste-title {
		display: block;
		margin-bottom: 8px;
		font-size: var(--type-h4-size);
		font-weight: var(--type-h4-weight);
		color: var(--sp-ink);
		line-height: var(--type-h4-line);
		letter-spacing: var(--type-h4-track);
	}

	.paste-area {
		width: 100%;
		height: 260px;
		padding: 8px;
		box-sizing: border-box;
		background-color: var(--sp-bg);
		border: 1px solid var(--sp-line-strong);
		border-radius: 6px;
		font-size: var(--type-code-snippet-size);
		color: var(--sp-ink);
		line-height: var(--type-code-snippet-line);
		letter-spacing: var(--type-code-snippet-track);
		font-weight: var(--type-code-snippet-weight);
	}

	.paste-actions {
		display: flex;
		justify-content: flex-end;
		margin-top: 10px;
	}

	/* ---------- 账号 / 云端 ---------- */

	.user-chip {
		max-width: 110px;
		padding: 2px 8px;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 10px;
	}

	.user-chip-text {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-meta-size);
		color: var(--sp-ink-2);
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.cloud-box {
		width: 88%;
		max-width: 520px;
		max-height: 84vh;
		display: flex;
		flex-direction: column;
		padding: 14px;
		box-sizing: border-box;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 10px;
	}

	.cloud-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 10px;
	}

	.cloud-title {
		font-size: var(--type-h4-size);
		font-weight: var(--type-h4-weight);
		color: var(--sp-ink);
		line-height: var(--type-h4-line);
		letter-spacing: var(--type-h4-track);
	}

	.cloud-close {
		padding: 0 6px;
		font-size: 20px;
		line-height: 1;
		color: var(--sp-muted);
	}

	.cloud-user {
		display: flex;
		align-items: baseline;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--sp-line);
	}

	.cloud-user-name {
		font-size: var(--type-h5-size);
		font-weight: var(--type-h5-weight);
		color: var(--sp-ink);
		line-height: var(--type-h5-line);
		letter-spacing: var(--type-h5-track);
	}

	.cloud-user-meta {
		flex: 1;
		margin-left: 6px;
		font-size: var(--type-meta-size);
		color: var(--sp-muted);
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.cloud-save {
		display: flex;
		align-items: center;
		margin-top: 10px;
	}

	.cloud-input {
		flex: 1;
		min-width: 0;
		height: 34px;
		margin-right: 8px;
		padding: 0 10px;
		box-sizing: border-box;
		background-color: var(--sp-bg);
		border: 1px solid var(--sp-line-strong);
		border-radius: 6px;
		font-size: var(--type-p1-size);
		color: var(--sp-ink);
		line-height: var(--type-p1-line);
		letter-spacing: var(--type-p1-track);
		font-weight: var(--type-p1-weight);
	}

	.cloud-input-ph {
		color: var(--sp-faint);
	}

	.cloud-toolbar {
		display: flex;
		align-items: center;
		margin-top: 10px;
	}

	.cloud-error {
		flex: 1;
		margin-left: 8px;
		font-size: var(--type-caption-size);
		line-height: var(--type-caption-line);
		color: var(--sp-danger);
		letter-spacing: var(--type-caption-track);
		font-weight: var(--type-caption-weight);
	}

	.cloud-list {
		height: 44vh;
		margin-top: 8px;
	}

	.cloud-item {
		display: flex;
		align-items: center;
		padding: 8px;
		border-bottom: 1px solid var(--sp-line);
	}

	.cloud-item.current {
		background-color: var(--sp-accent-wash-soft);
	}

	.cloud-item-main {
		flex: 1;
		min-width: 0;
	}

	.cloud-item-name {
		display: block;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: var(--type-h5-size);
		color: var(--sp-ink);
		line-height: var(--type-h5-line);
		letter-spacing: var(--type-h5-track);
		font-weight: var(--type-h5-weight);
	}

	.cloud-item-meta {
		display: block;
		margin-top: 2px;
		font-size: var(--type-meta-size);
		color: var(--sp-muted);
		line-height: var(--type-meta-line);
		letter-spacing: var(--type-meta-track);
		font-weight: var(--type-meta-weight);
	}

	.cloud-item-actions {
		display: flex;
		flex: 0 0 auto;
		margin-left: 8px;
	}

	.cloud-item-actions .btn {
		margin-right: 6px;
		margin-bottom: 0;
	}

	.btn.small {
		padding: 3px 9px;
	}

	.btn.primary {
		background-color: var(--sp-accent);
		border-color: var(--sp-accent-strong);
	}

	.btn.primary .primary-text {
		color: var(--sp-on-accent);
		font-weight: 500;
	}

	.btn.disabled {
		opacity: 0.6;
	}

	.cloud-empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		padding: 8px 2px;
	}

	.cloud-empty-text {
		font-size: var(--type-p2-size);
		line-height: var(--type-p2-line);
		color: var(--sp-muted);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.cloud-login-btn {
		margin-top: 10px;
	}

	.share-box {
		width: 86%;
		max-width: 520px;
		padding: 16px;
		box-sizing: border-box;
		background-color: var(--sp-card);
		border: 1px solid var(--sp-line-strong);
		border-radius: 10px;
	}

	.share-title {
		display: block;
		font-size: var(--type-h4-size);
		font-weight: var(--type-h4-weight);
		color: var(--sp-ink);
		line-height: var(--type-h4-line);
		letter-spacing: var(--type-h4-track);
	}

	.share-sub {
		display: block;
		margin-top: 4px;
		font-size: var(--type-p2-size);
		color: var(--sp-muted);
		line-height: var(--type-p2-line);
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.share-link {
		display: block;
		margin-top: 12px;
		padding: 8px 10px;
		background-color: var(--sp-bg);
		border: 1px solid var(--sp-line-strong);
		border-radius: 6px;
		font-size: var(--type-p2-size);
		line-height: var(--type-p2-line);
		color: var(--sp-accent);
		word-break: break-all;
		letter-spacing: var(--type-p2-track);
		font-weight: var(--type-p2-weight);
	}

	.share-actions {
		display: flex;
		justify-content: flex-end;
		margin-top: 12px;
	}

	/* ---------- 移动端：资源管理器 / 阅读页 两页切换 ---------- */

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

		/* ---------- 第一页：资源管理器 ---------- */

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

		.user-chip {
			max-width: 130px;
			padding: 6px 10px;
			border-radius: 14px;
		}

		.user-chip-text {
			font-size: var(--type-meta-size);
			line-height: var(--type-meta-line);
			letter-spacing: var(--type-meta-track);
			font-weight: var(--type-meta-weight);
		}

		.side-actions {
			padding: 0 12px 6px;
		}

		.sbtn {
			margin: 0 8px 8px 0;
			padding: 8px 14px;
			border-radius: 8px;
		}

		.sbtn-text {
			font-size: var(--type-cta-size);
			line-height: var(--type-cta-line);
			letter-spacing: var(--type-cta-track);
			font-weight: var(--type-cta-weight);
		}

		.tree-row {
			padding: 10px 12px;
		}

		.tree-name {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		.chevron {
			flex-basis: 18px;
			width: 18px;
			font-size: 18px;
		}

		.tree-empty {
			padding: 16px;
		}

		.tree-empty-text {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		/* 拖拽提示对手机无意义 */
		.side-hint {
			display: none;
		}

		/* ---------- 第二页：分段阅读 ---------- */

		.main {
			width: 100%;
			flex: 1 1 auto;
			min-height: 0;
		}

		.header {
			padding: 6px 12px;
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

		.nav {
			padding: 10px 12px;
		}

		.chip {
			padding: 7px 12px;
			border-radius: 16px;
		}

		.chip-text {
			font-size: var(--type-meta-size);
			line-height: var(--type-meta-line);
			letter-spacing: var(--type-meta-track);
			font-weight: var(--type-meta-weight);
		}

		.toolbar {
			flex-wrap: nowrap;
			overflow-x: auto;
			padding: 10px 12px 0;
		}

		.toolbar .btn {
			flex: 0 0 auto;
			padding: 8px 12px;
		}

		.toolbar .btn-text {
			font-size: var(--type-cta-size);
			line-height: var(--type-cta-line);
			letter-spacing: var(--type-cta-track);
			font-weight: var(--type-cta-weight);
		}

		.counter {
			flex: 0 0 auto;
			margin-left: 4px;
			padding: 0 4px;
		}

		.list {
			padding: 10px 10px calc(64px + env(safe-area-inset-bottom));
		}

		.seg {
			margin-bottom: 10px;
			border-radius: 12px;
		}

		/* 标题占一行、行号信息移到第二行，避免窄屏把标题挤成三行 */
		.seg-head {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			grid-template-rows: auto auto;
			column-gap: 10px;
			row-gap: 3px;
			align-items: center;
			padding: 12px;
		}

		.num {
			grid-column: 1;
			grid-row: 1 / span 2;
			margin-right: 0;
			padding: 2px 6px;
		}

		.t {
			grid-column: 2;
			grid-row: 1;
			font-size: var(--type-h5-size);
			line-height: var(--type-h5-line);
			letter-spacing: var(--type-h5-track);
			font-weight: var(--type-h5-weight);
		}

		.meta {
			grid-column: 2;
			grid-row: 2;
			margin-left: 0;
			font-size: var(--type-meta-size);
			color: var(--sp-faint);
			line-height: var(--type-meta-line);
			letter-spacing: var(--type-meta-track);
			font-weight: var(--type-meta-weight);
		}

		.arrow {
			grid-column: 3;
			grid-row: 1 / span 2;
			margin-left: 0;
			font-size: 12px;
		}

		.note {
			padding: 10px 12px;
		}

		.note-text {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		.copy-btn {
			top: 8px;
			right: 8px;
			padding: 6px 12px;
		}

		.copy-text {
			font-size: var(--type-p2-size);
			line-height: var(--type-p2-line);
			letter-spacing: var(--type-p2-track);
			font-weight: var(--type-p2-weight);
		}

		.code {
			padding: 12px 14px 12px 0;
		}

		.empty {
			padding: 56px 20px;
		}

		/* 弹层：窄屏留出边距，输入框用 16px 避免 iOS 聚焦时放大页面 */
		.paste-box {
			width: 92%;
		}

		.paste-area {
			height: 40vh;
			font-size: var(--type-code-snippet-size);
			line-height: var(--type-code-snippet-line);
			letter-spacing: var(--type-code-snippet-track);
			font-weight: var(--type-code-snippet-weight);
		}

		.cloud-box {
			width: 94%;
			max-height: 86vh;
		}

		.cloud-input {
			height: 40px;
			font-size: var(--type-p1-size);
			line-height: var(--type-p1-line);
			letter-spacing: var(--type-p1-track);
			font-weight: var(--type-p1-weight);
		}

		.share-box {
			width: 94%;
		}
	}
</style>
