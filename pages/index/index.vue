<template>
	<view ref="homePage" class="page page-home" :class="[{ 'theme-dark': isDark }, paletteClass]">
		<view class="home-geometry-rail" aria-hidden="true"></view>
		<app-header active="home" action="新建笔记" @action="create" />

		<view class="hero-band">

			<view class="shell">
				<!-- 首屏 -->
				<view class="hero">
					<view class="hero-copy">
						<view class="hero-title">
							<intro-chevron-mark class="hero-ring" :class="{'is-awaiting-opening':!openingState.entered}" />
							<hero-wordmark />
						</view>
						<view class="hero-lower-scene">
						<view class="hero-intro-copy">
						<text class="title-english" lang="en">Let <text class="intro-pink">every idea</text> find its <text class="intro-amber">place</text>.</text>
						<handwritten-intro />
						</view>
						<view class="hero-action-scene">
						<view class="hero-actions">
							<view class="btn btn-primary" @click="create">开始书写</view>
							<view class="btn btn-ghost" @click="goNotes">浏览笔记仓库</view>
						</view>
						<view class="hero-bands-anchor" aria-hidden="true"><view class="hero-bands-soft"><view class="hero-bands"></view></view></view>
						</view>
						</view>
					</view>

					<view class="hero-side" role="region" aria-label="笔记搜索与分类索引">
						<fog-window-effect v-if="homeActive" :key="fogVisit" />
						<view class="search-card" @click="goNotesSearch">
							<geometry-art kind="lens" class="search-art" />
							<text class="eyebrow">Search</text>
							<view class="search-line">
								<text class="search-icon">⌕</text>
								<text class="search-placeholder">搜索笔记、分类或关键词</text>
								<text class="search-arrow">→</text>
							</view>
						</view>

						<view class="index-card">
							<view class="index-head">
								<text class="eyebrow">Index</text>
								<text class="index-total">{{ pad(notes.length) }} 条收录</text>
							</view>

							<view
								class="index-row"
								v-for="(item, index) in categoryIndex"
								:key="item.name"
							>
								<text class="index-no">{{ pad(index + 1) }}</text>
								<text class="index-name">{{ item.name }}</text>
								<view class="index-dots"></view>
								<text class="index-count">{{ pad(item.count) }}</text>
							</view>
						</view>
					</view>
				</view>
			</view>
		</view>

		<view class="shell">
			<view class="rule"></view>

			<!-- 中部背景：动态书页螺旋 + 知识树功能叙述 -->
			<view ref="knowledgeWindow" class="knowledge-book" role="region" aria-label="知识树与功能浏览" tabindex="0">
			<view class="knowledge-rail" aria-label="滚动选择功能">
				<view class="knowledge-track"><view class="knowledge-progress" aria-hidden="true"><view :style="{ top: knowledgeIndex / knowledgeTitles.length * 100 + '%', height: 100 / knowledgeTitles.length + '%' }"></view></view></view>
				<view v-for="(name, index) in knowledgeTitles" :key="name" data-knowledge-stop class="knowledge-stop" :class="{ 'is-current': knowledgeIndex === index }"><button :aria-pressed="String(knowledgeIndex === index)" @click="selectKnowledge(index)"><text>{{ pad(index + 1) }}</text><text>{{ name }}</text></button></view>
			</view>
			<view class="knowledge-preview">
			<view class="knowledge-stack">
			<view class="spiral-section book-page" :class="bookPosition(0)" :inert="knowledgeIndex !== 0 ? '' : null" :aria-hidden="String(knowledgeIndex !== 0)">
				<view class="spiral-art" aria-hidden="true">
					<view class="page-spiral">
						<view
							v-for="index in 9"
							:key="index"
							class="spiral-page"
							:style="{ '--i': index - 1 }"
						/>
					</view>
				</view>

				<view class="spiral-content">
					<view class="section-title-wrap">
						<text class="eyebrow" lang="en">Knowledge Tree</text>
						<text class="section-title">把散落的想法，拖成一棵会生长的树。</text>
						<text class="heading-english" lang="en">One thought leads onward.</text>
					</view>

					<text class="hero-desc">
						像用思维导图整理思路一样，在知序里每篇笔记都是一根一级枝，从同一个根节点长出来，枝上标着它的分类。你可以拖动枝条调整位置、拖动空白处平移画布、缩放或让它适应屏幕，也能撤销和重做刚才的整理；松手时这一枝会吸附到网格，并避开相邻的枝。笔记不再只是按时间排队的列表，而是一张可以随时重排的知识地图——布局保存在这台设备上，这棵树长成什么样，由你每一次拖动决定。
					</text>
				</view>
			</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(1)" :inert="knowledgeIndex !== 1 ? '' : null" :aria-hidden="String(knowledgeIndex !== 1)">
						<geometry-art kind="loops" class="lab-art" />
						<text class="eyebrow" lang="en">KNOWLEDGE HEATMAP</text>
						<text class="lab-title">让反复出现的知识，慢慢显出温度。</text>
						<text class="heading-english" lang="en">Return. Discover more.</text>
						<text class="lab-desc">把笔记里反复出现的知识点聚在一起，让关联笔记和最近记录留下深浅不同的痕迹。你可以顺着热度回看内容，找到经常思考的主题，也看见那些值得再次拾起的角落。</text>
						<button class="lab-link book-link" @click="goHeatmap">打开热力图 →</button>
					</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(2)" :inert="knowledgeIndex !== 2 ? '' : null" :aria-hidden="String(knowledgeIndex !== 2)">
						<geometry-art kind="sweep" class="lab-art" />
						<text class="eyebrow" lang="en">FORMULAB</text>
						<text class="lab-title">把抽象的公式，变成可以观察的变化。</text>
						<text class="heading-english" lang="en">Change. Observe. Learn.</text>
						<text class="lab-desc">改一改参数，看看公式里的每个数怎样影响曲线。振幅、频率、位置和形状不再只停留在纸上；你可以观察图像、试着比较，再把需要的公式放回笔记，让推导和直觉一起留下来。</text>
						<button class="lab-link book-link" @click="goLab">打开公式实验室 →</button>
					</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(3)" :inert="knowledgeIndex !== 3 ? '' : null" :aria-hidden="String(knowledgeIndex !== 3)">
						<geometry-art kind="prism" class="lab-art" />
						<text class="eyebrow" lang="en">KNOWLEDGE MAP</text>
						<text class="lab-title">顺着知识的枝条，找到想法之间的联系。</text>
						<text class="heading-english" lang="en">Connect what you know.</text>
						<text class="lab-desc">从同一个根节点出发，把每篇笔记放到适合它的位置。拖动枝条整理思路，平移、缩放查看整张地图；需要时撤销刚才的调整。分类写在枝上，布局留在这台设备上，下次回来还能接着整理。</text>
						<button class="lab-link book-link" @click="goTree">打开知识树 →</button>
					</view>

					<view class="lab-card lab-card-palette book-page book-feature-page" :class="bookPosition(4)" :inert="knowledgeIndex !== 4 ? '' : null" :aria-hidden="String(knowledgeIndex !== 4)">
						<geometry-art kind="petals" class="lab-art" />
						<text class="eyebrow" lang="en">APPEARANCE</text>
						<text class="lab-title">为此刻的思考，换一种合适的底色。</text>
						<text class="heading-english" lang="en">A new shade. A new thought.</text>
						<text class="lab-desc">在靛蓝、苔绿、珊瑚和琥珀之间，选一种适合此刻的颜色。白天与夜晚各有深浅，也可以交给自动轮播，每二十秒换一套。页面、按钮和选项一起跟随，让阅读与书写保持同一种节奏。</text>

						<view class="lab-palettes" role="group" aria-label="皮肤选择">
							<button
								class="lab-palette"
								:aria-pressed="String(paletteMode === 'auto')"
								:class="{ 'is-active': paletteMode === 'auto' }"
								@click.stop="choosePalette('auto')"
							>
								<text class="lab-palette-name">自动</text>
							</button>

							<button
								v-for="item in paletteOptions"
								:key="item.id"
								class="lab-palette"
								:aria-pressed="String(paletteMode === item.id)"
								:class="{
									'is-active': paletteMode === item.id,
									'is-current': paletteMode === 'auto' && paletteInfo.id === item.id
								}"
								@click.stop="choosePalette(item.id)"
							>
								<text class="lab-palette-dot" :style="{ background: item.dot }"></text>
								<text class="lab-palette-name">{{ item.name }}</text>
							</button>
						</view>

						<text class="lab-link">
							{{ paletteMode === 'auto' ? '自动轮播' : '手动' }} · {{ paletteInfo.name }} →
						</text>
					</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(5)" :inert="knowledgeIndex !== 5 ? '' : null" :aria-hidden="String(knowledgeIndex !== 5)">
						<geometry-art kind="cone" class="lab-art" />
						<text class="eyebrow" lang="en">FILE IMPORT</text>
						<text class="lab-title">把散落的文件，收进同一间书房。</text>
						<text class="heading-english" lang="en">Gather what matters.</text>
						<text class="lab-desc">把 Markdown 变成可以继续编辑的正文，把图片和 PDF 留作笔记附件。多篇 Markdown 也能在笔记仓库里按文件夹批量导入，沿用原来的目录分类；整理好的内容先保存在本机，再由你决定如何分享。</text>
						<button class="lab-link book-link" @click="goImport">打开批量导入 →</button>
					</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(6)" :inert="knowledgeIndex !== 6 ? '' : null" :aria-hidden="String(knowledgeIndex !== 6)">
						<geometry-art kind="portal" class="lab-art" />
						<text class="eyebrow" lang="en">IDENTITY</text>
						<text class="lab-title">让自己的笔记，跟着同一个账号走。</text>
						<text class="heading-english" lang="en">Take your thoughts along.</text>
						<text class="lab-desc">用知序账号保存自己的身份，也在 Segplus 里继续使用它。笔记先留在本机，连接云服务后再同步；新笔记默认私有，是否公开由你决定。登录、退出和资料修改共用一个入口，让归属和权限清楚地跟着账号走。</text>
						<button class="lab-link book-link" @click="goLogin">打开登录 →</button>
					</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(7)" :inert="knowledgeIndex !== 7 ? '' : null" :aria-hidden="String(knowledgeIndex !== 7)">
						<geometry-art kind="knot" class="lab-art" />
						<text class="eyebrow" lang="en">SEGPLUS</text>
						<text class="lab-title">把长长的源码，拆成读得懂的段落。</text>
						<text class="heading-english" lang="en">Read one piece at a time.</text>
						<text class="lab-desc">导入一个源码文件，或把整个目录带进来，让函数和类各自成为便于阅读的段落。沿着文件树浏览，用语法高亮辨认结构，再展开需要细看的部分。阅读可以留在本地，登录后也能使用云端代码库与只读分享。</text>
						<button class="lab-link book-link" @click="goSegplus">打开 segplus →</button>
					</view>

					<view class="lab-card book-page book-feature-page" :class="bookPosition(8)" :inert="knowledgeIndex !== 8 ? '' : null" :aria-hidden="String(knowledgeIndex !== 8)">
						<geometry-art kind="steps" class="lab-art" />
						<text class="eyebrow" lang="en">PRDONE FLOW</text>
						<text class="lab-title">把待办清单，整理成可实现的计划。</text>
						<text class="heading-english" lang="en">Small steps make ideas real.</text>
						<text class="lab-desc">管理待办与优先级，生成实施顺序、验收清单和 PRD；支持 Mermaid 高亮、预览与图片导出。</text><button class="lab-link book-link" @click="goPrdone">打开 PRdone Flow →</button>
					</view>
				</view>

			</view>
			</view>

			<!-- 功能一览 -->
			<view class="section feature-index-section">
				<geometry-art kind="ribbon" class="feature-ribbon" />
				<view class="section-head">
					<view class="section-title-wrap">
						<text class="eyebrow" lang="en">Feature Index</text>
						<text class="section-title">功能一览</text>
						<text class="heading-english" lang="en">Every tool opens a door.</text>
					</view>
				</view>

				<view class="lab-grid">
					<view class="lab-card" @click="goHeatmap">
						<geometry-art kind="loops" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 01"><text class="serial-label">NO.</text><view class="serial-value" data-number="01"><text class="serial-digit">01</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="eyebrow" lang="en">Knowledge Heatmap</text>
						<text class="lab-title">热力图</text>
						<text class="lab-desc">按你的真实笔记聚合知识点，结合关联笔记与最近记录显示热度。</text>
						<text class="lab-link">打开热力图 →</text>
					</view>

					<view class="lab-card" @click="goLab">
						<geometry-art kind="sweep" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 02"><text class="serial-label">NO.</text><view class="serial-value" data-number="02"><text class="serial-digit">02</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="eyebrow" lang="en">FormulaLab</text>
						<text class="lab-title">Formulab实验室</text>
						<text class="lab-desc">改一改振幅和频率，公式、曲线和周期会一起变化。</text>
						<text class="lab-link">打开卡片 →</text>
					</view>

					<view class="lab-card" @click="goTree">
						<geometry-art kind="prism" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 03"><text class="serial-label">NO.</text><view class="serial-value" data-number="03"><text class="serial-digit">03</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="eyebrow" lang="en">KMatch Tree</text>
						<text class="lab-title">KMatch树</text>
						<text class="lab-desc">每篇笔记是一根一级枝，可拖动整理、平移缩放，也能撤销重做。</text>
						<text class="lab-link">打开知识树 →</text>
					</view>

					<view class="lab-card lab-card-palette">
						<geometry-art kind="petals" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 04"><text class="serial-label">NO.</text><view class="serial-value" data-number="04"><text class="serial-digit">04</text></view></view>
							<text class="lab-arrow">✦</text>
						</view>
						<text class="eyebrow" lang="en">Appearance</text>
						<text class="lab-title">多种皮肤选择</text>
						<text class="lab-desc">自动每 20 秒轮播四套配色，也可以手动指定一套。</text>

						<view class="lab-palettes" role="group" aria-label="皮肤选择">
							<button
								class="lab-palette"
								:aria-pressed="String(paletteMode === 'auto')"
								:class="{ 'is-active': paletteMode === 'auto' }"
								@click.stop="choosePalette('auto')"
							>
								<text class="lab-palette-name">自动</text>
							</button>

							<button
								v-for="item in paletteOptions"
								:key="item.id"
								class="lab-palette"
								:aria-pressed="String(paletteMode === item.id)"
								:class="{
									'is-active': paletteMode === item.id,
									'is-current': paletteMode === 'auto' && paletteInfo.id === item.id
								}"
								@click.stop="choosePalette(item.id)"
							>
								<text class="lab-palette-dot" :style="{ background: item.dot }"></text>
								<text class="lab-palette-name">{{ item.name }}</text>
							</button>
						</view>

						<text class="lab-link">
							{{ paletteMode === 'auto' ? '自动轮播' : '手动' }} · {{ paletteInfo.name }} →
						</text>
					</view>

					<view class="lab-card" @click="goImport">
						<geometry-art kind="cone" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 05"><text class="serial-label">NO.</text><view class="serial-value" data-number="05"><text class="serial-digit">05</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="eyebrow" lang="en">Local File Import</text>
						<text class="lab-title">本地文件导入</text>
						<text class="lab-desc">批量导入文件、文件夹或预处理包；MD 并入正文，图片与 PDF 存为本机附件。</text>
						<text class="lab-link">打开批量导入 →</text>
					</view>

					<view class="lab-card" @click="goLogin">
						<geometry-art kind="portal" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 06"><text class="serial-label">NO.</text><view class="serial-value" data-number="06"><text class="serial-digit">06</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="eyebrow" lang="en">Cloud Account &amp; Permissions</text>
						<text class="lab-title">云端账号与权限</text>
						<text class="lab-desc">账号与笔记同步已接入，作者权限在服务端校验；能否使用以实际服务状态为准。</text>
						<text class="lab-link">打开登录 →</text>
					</view>

					<view class="lab-card" @click="goSegplus">
						<geometry-art kind="knot" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 07"><text class="serial-label">NO.</text><view class="serial-value" data-number="07"><text class="serial-digit">07</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="lab-title">segplus IDE</text>
						<text class="lab-desc">导入源码后自动按函数 / 类分段，并提供多语言语法高亮。</text>
						<text class="lab-link">打开 segplus →</text>
					</view>

					<view class="lab-card" @click="goPrdone">
						<geometry-art kind="steps" class="lab-art" />
						<view class="lab-card-top">
							<view class="lab-index" aria-label="Feature 08"><text class="serial-label">NO.</text><view class="serial-value" data-number="08"><text class="serial-digit">08</text></view></view>
							<text class="lab-arrow">↗</text>
						</view>
						<text class="eyebrow" lang="en">Todo to PRD</text>
						<text class="lab-title">PRdone Flow</text>
						<text class="lab-desc">管理待办和优先级，生成 PRD 与实施路线图，支持 Mermaid 预览与导出。</text>
						<text class="lab-link">打开 PRdone Flow →</text>
					</view>
				</view>
			</view>

			<!-- 仅这一处采用横向贯穿内容区的曲线，其他位置保持局部构图。 -->
			<view class="geometry-crossflow" aria-hidden="true"></view>

			<!-- 本周精选 -->
			<view class="section featured-section">
				<geometry-art kind="facets" class="featured-prism" />
				<view class="section-head">
					<view class="section-title-wrap">
						<text class="eyebrow" lang="en">Featured</text>
						<text class="section-title">本周精选</text>
						<text class="heading-english" lang="en">Good ideas deserve time.</text>
					</view>
					<text class="text-link" @click="goShare">发现更多 →</text>
				</view>

				<view ref="featureStage" class="feature-stage" tabindex="0" role="region" aria-label="本周精选，左右拖动或使用方向键" @touchstart.passive="onTouchStart" @touchend.passive="onTouchEnd">
					<view class="feature-deck">
						<view
							v-for="(note, index) in featuredNotes"
							:key="note.id"
							class="feature-card"
							:class="[cardPosition(index), 'feature-tone-' + index % 3]"
							@click="openCard(note.id)"
							@contextmenu.prevent="requestNoteDelete(note)"
						>
							<text class="feature-index">{{ pad(index + 1) }}</text>

							<view class="feature-body">
								<view class="feature-top">
									<text class="pill pill-light">{{ note.category }}</text>
									<geometry-art v-if="index < 3" :kind="['sine', 'helix', 'tiles'][index]" class="feature-card-art" />
									<text class="feature-dots">•••</text>
								</view>

								<text class="feature-title">{{ note.title }}</text>
								<text class="feature-desc">{{ notePreviewText(note) }}</text>
							</view>

							<view class="feature-foot">
								<text>{{ note.author }} · {{ note.category }}</text>
								<text
								class="feature-heart"
								:class="{ 'is-liked': isLiked(note.id) }"
								@click.stop="toggleLike(note.id, note.title)"
							>{{ isLiked(note.id) ? '♥' : '♡' }} {{ noteLikes(note) }}</text>
								<note-actions :note="note" compact />
							</view>
						</view>
					</view>

					<view class="deck-dots">
						<view
							v-for="(note, index) in featuredNotes"
							:key="note.id"
							class="deck-dot"
							:class="{ 'is-active': index === activeIndex }"
							@click.stop="goCard(index)"
						></view>
					</view>

					<text class="deck-hint">左右滑动翻牌 · 点击卡片查看</text>
				</view>
			</view>

			<!-- 最近更新 -->
			<view class="section recent-section">
				<geometry-art kind="folds" class="recent-folds" />
				<view class="section-head">
					<view class="section-title-wrap">
						<text class="eyebrow" lang="en">Recent</text>
						<text class="section-title">最近更新</text>
						<text class="heading-english" lang="en">Let a thought keep growing.</text>
					</view>
					<text class="text-link" @click="goNotes">全部笔记 →</text>
				</view>

				<note-card-stack ref="recentStack" v-model="selectedRecentId" :notes="notes" :active="homeActive" @locate="locateRecentNote" @open="detail"><spaced-review :notes="notes" :active="homeActive" /></note-card-stack>
				<view class="note-list">
					<view
						class="note"
						:class="{ 'is-stack-selected': selectedRecentId === note.id }"
						:id="'recent-note-' + index" :data-note-row="note.id"
						v-for="(note, index) in notes"
						:key="note.id"
						@click="detail(note.id)"
						@contextmenu.prevent="requestNoteDelete(note)"
					>
						<view class="note-index" :aria-label="'第 '+(index+1)+' 条笔记'"><text class="note-index-label">NO.</text><text class="note-index-value">{{ pad(index + 1) }}</text></view>

						<view class="note-mark" :class="'note-mark-' + index % 3" aria-hidden="true"><view class="mark-tile"></view><view class="mark-tile"></view><view class="mark-tile"></view></view>

						<view class="note-main">
							<text class="note-title">{{ note.title }}</text>
							<text class="note-desc">{{ notePreviewText(note) }}</text>
							<text class="note-meta"
								>{{ note.category }}　·　{{ formatUpdatedAt(note.updatedAt) }}</text
							>
						</view>

						<view class="note-actions-slot"><button class="note-card-preview" :aria-label="'在卡片中预览：' + note.title" @click.stop="previewRecentNote(note.id)">卡片 ↗</button><note-actions :note="note" compact /></view>
						<text class="note-arrow">→</text>
					</view>
				</view>
			</view>
			<history-timeline :notes="notes" />
			<view class="geometry-afterword" aria-hidden="true"><view v-for="layer in 3" :key="layer" class="afterword-layer" :style="{ '--layer': layer - 1 }"></view></view>
		</view>
		<app-footer />
	</view>
</template>

<script setup>
import AppFooter from '../../components/app-footer/app-footer.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { ensureNotesLoaded, openNewNote, visibleNotes as notes } from '../../src/core/notesStore.js'
import { requestNoteDelete } from '../../src/core/noteActions.js'
import { ensureSocialLoaded, isLiked, likeCount, toggleLike } from '../../src/core/socialStore.js'
import { formatUpdatedAt } from '../../src/core/format.js'
import { requestSearchFocus } from '../../src/core/search.js'
import { requestBatchImport } from '../../src/core/importNavigation.js'
import { isDark } from '../../src/theme.js'
import {
	PALETTES,
	paletteClass,
	paletteInfo,
	paletteMode,
	setPaletteMode
} from '../../src/core/palette.js'
import AppHeader from '../../components/app-header/app-header.vue'
import GeometryArt from '../../components/geometry-art/geometry-art.vue'
import HeroWordmark from '../../components/hero-wordmark/hero-wordmark.vue'
import FogWindowEffect from '../../components/fog-window-effect/fog-window-effect.vue'
import NoteCardStack from '../../components/note-card-stack/note-card-stack.vue'
import NoteActions from '../../components/note-actions/note-actions.vue'
import { notePreviewText } from '../../src/core/noteDocument.js'
import { featuredCommunityNotes } from '../../src/data/sharedSamples.js'
import { user, ensureUserLoaded } from '../../src/core/userStore.js'
import { createHorizontalPager } from '../../src/core/horizontalPager.js'
import { createCoverflow } from '../../src/core/coverflow.js'
import { bindScrollFeatureWindow } from '../../src/core/scrollFeatureWindow.js'
import HistoryTimeline from '../../components/history-timeline/history-timeline.vue'
import SpacedReview from '../../components/spaced-review/spaced-review.vue'
import HandwrittenIntro from '../../components/handwritten-intro/handwritten-intro.vue'
import IntroChevronMark from '../../components/intro-chevron-mark/intro-chevron-mark.vue'
import { openingState } from '../../src/core/siteOpening.js'
import { reviewState } from '../../src/core/reviewStore.js'
import { isCurrentPage } from '../../src/core/navigation.js'
const featuredNotes = computed(() => featuredCommunityNotes(notes, user.id))
const recentStack = ref(null), selectedRecentId = ref('')
function previewRecentNote(id) {
	selectedRecentId.value = id; recentStack.value?.select(id)
	// #ifdef H5
	const element = recentStack.value?.$el
	element?.scrollIntoView?.({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
	// #endif
}
function locateRecentNote(id) {
	const index = notes.findIndex(note => note.id === id); if (index < 0) return
	selectedRecentId.value = id
	// #ifdef H5
	const target = (homePage.value?.$el || homePage.value)?.querySelectorAll('[data-note-row]')
	const row = Array.from(target || []).find(node => node.getAttribute('data-note-row') === id)
	row?.scrollIntoView?.({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
	return
	// #endif
	// #ifndef H5
	uni.pageScrollTo({ selector: '#recent-note-' + index, duration: 250 })
	// #endif
}
const homePage = ref(null)
const homeActive = ref(true)
async function revealRequestedReview() {
	if (!reviewState.focusRequested || !isCurrentPage('/pages/index/index') || !openingState.entered) return
	homeActive.value = true
	await nextTick()
	if (reviewState.focusRequested && isCurrentPage('/pages/index/index')) recentStack.value?.expand()
}
watch(() => [reviewState.focusRequested, reviewState.focusRequest, homeActive.value, openingState.entered], revealRequestedReview, { immediate: true, flush: 'post' })
const fogVisit = ref(0)
let carousel, scrollFeatures
const knowledgeWindow = ref(null)
function selectKnowledge(index) { if (typeof window !== 'undefined' && window.innerWidth > 760) scrollFeatures?.select(index); knowledgeIndex.value = index }

const knowledgeIndex = ref(0)
const knowledgeTitles = ['知识树', '热力图', 'Formulab 实验室', 'KMatch 树', '多种皮肤选择', '本地文件导入', '云端账号与权限', 'segplus IDE', 'PRdone Flow']
function bookPosition(index) { return index === knowledgeIndex.value ? 'book-current' : 'book-hidden' }
onShow(() => {
	homeActive.value = true
	fogVisit.value++
	ensureUserLoaded()
	ensureNotesLoaded()
	ensureSocialLoaded()
})
onHide(() => { homeActive.value = false })

// 3D 卡片堆：0 是当前正面，1 是右侧下一张，2 是左侧上一张
const activeIndex = ref(0)
watch(() => featuredNotes.value.map(note => note.id).join(','), () => { activeIndex.value = 0 })

function cardPosition(index) {
	if (!featuredNotes.value.length) return 'is-hidden'

	const diff = (index - activeIndex.value + featuredNotes.value.length) % featuredNotes.value.length

	if (diff === 0) return 'is-active'
	if (diff === 1) return 'is-next'
	if (diff === featuredNotes.value.length - 1) return 'is-prev'

	return 'is-hidden'
}

function shuffle(step) {
	if (carousel) { carousel.step(step); return }
	if (!featuredNotes.value.length) return
	activeIndex.value = (activeIndex.value + step + featuredNotes.value.length) % featuredNotes.value.length
}

function goCard(index) {
	if (carousel) { carousel.select(index); return }
	activeIndex.value = index
}

const onWheel = createHorizontalPager(shuffle)

// 手机触摸横滑
let touchStartX = 0
let touchStartY = 0
let touchLocked = false
let suppressClick = false

function onTouchStart(event) {
	if (carousel) return
	if (event.target?.closest?.('.note-actions, button, [role="button"]')) { touchStartX = null; return }
	const touch = event.touches && event.touches[0]

	if (!touch) return

	touchStartX = touch.clientX
	touchStartY = touch.clientY
}

function onTouchEnd(event) {
	if (carousel) return
	if (touchLocked || touchStartX === null || event.target?.closest?.('.note-actions, button, [role="button"]')) return

	const touch = event.changedTouches && event.changedTouches[0]

	if (!touch) return

	const dx = touch.clientX - touchStartX
	const dy = touch.clientY - touchStartY

	if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.3) return

	shuffle(dx < 0 ? 1 : -1)
	touchLocked = true
	suppressClick = true
	setTimeout(() => {
		touchLocked = false
	}, 500)
	setTimeout(() => {
		suppressClick = false
	}, 360)
}

function openCard(id) {
	if (suppressClick) return
	detail(id)
}

// uni-app 的 @wheel 在 H5 视图上不一定绑定成功，直接挂原生监听
const featureStage = ref(null)
let wheelTarget = null
onMounted(() => {
	revealRequestedReview()
	// #ifdef H5
	const instance = featureStage.value
	const target = instance && (instance.$el || instance)
	scrollFeatures = bindScrollFeatureWindow(knowledgeWindow.value?.$el || knowledgeWindow.value, index => { knowledgeIndex.value = index }, { active: () => homeActive.value })

	if (target && target.addEventListener) {
		wheelTarget = target
		carousel = createCoverflow(target, { initial: activeIndex.value, onChange: index => { activeIndex.value = index } })
	}
	// #endif
})

onBeforeUnmount(() => {
	carousel?.destroy(); scrollFeatures?.destroy()
	if (wheelTarget) {
		wheelTarget.removeEventListener('wheel', onWheel)
		wheelTarget.removeEventListener('touchstart', onTouchStart)
		wheelTarget.removeEventListener('touchend', onTouchEnd)
		wheelTarget = null
	}
})

watch(homeActive, value => { carousel?.setActive(value); if (value) scrollFeatures?.refresh() })
watch(() => featuredNotes.value.map(note => note.id).join(','), () => { carousel?.select(0); carousel?.refresh() }, { flush: 'post' })

function noteLikes(note) {
	return likeCount(note.id)
}

// 首页右侧索引：各分类的笔记数量。分类由用户自由填写，这里动态合并。
const DEFAULT_CATEGORIES = ['学习方法', '读书摘录', '灵感', '工作记录']

const categoryList = computed(() => {
	const names = [...DEFAULT_CATEGORIES]

	notes.forEach((note) => {
		const name = String(note.category || '').trim()
		if (name && !names.includes(name)) names.push(name)
	})

	return names
})

const categoryIndex = computed(() =>
	categoryList.value.map((name) => ({
		name,
		count: notes.filter((note) => note.category === name).length,
	})),
)

function pad(value) {
	return value < 10 ? '0' + value : String(value)
}

function goNotes() {
	uni.switchTab({ url: '/pages/notes/notes' })
}

function goImport() {
	requestBatchImport()
	goNotes()
}

/** 首页搜索卡：切到笔记页并自动聚焦搜索框（tab 页不能带 query） */
function goNotesSearch() {
	requestSearchFocus()
	uni.switchTab({ url: '/pages/notes/notes' })
}

function goShare() {
	uni.switchTab({ url: '/pages/share/share' })
}

function goHeatmap() {
	uni.navigateTo({ url: '/pages/heatmap/heatmap' })
}

function goLab() {
	uni.navigateTo({ url: '/pages/lab/lab' })
}

function goTree() {
	uni.navigateTo({ url: '/pages/tree/tree' })
}

// 首页换肤卡：点色点立即切换；「自动」回到靛蓝并每 20 秒轮播
const paletteOptions = PALETTES.map(item => ({ id: item.id, name: item.name, dot: item.accent }))

function choosePalette(id) {
	setPaletteMode(id)
}

function goMine() {
	uni.switchTab({ url: '/pages/mine/mine' })
}

function goLogin() {
	uni.navigateTo({ url: '/pages/login/login' })
}

function goPrdone() { uni.navigateTo({ url: '/prdone-app/pages/index/index' }) }

function goSegplus() {
	uni.navigateTo({ url: '/segplus-app/pages/index/index' })
}

function detail(id) {
	uni.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(id) })
}

function create() {
	openNewNote()
}
</script>

<style scoped>
.page-home {
	overflow: clip;
	overflow-anchor: none;
	--home-canvas: #ffffff;
	--home-frame-bg: #ffffff;
	--home-frame-line: rgba(25, 25, 28, .2);
	--home-frame-line-hover: #19191c;
	--home-frame-radius: 8px;
	padding-bottom: 110px;
}

.page-home.theme-dark {
	--home-canvas: #000000;
	--home-frame-bg: #000000;
	--home-frame-line: rgba(255, 255, 255, .4);
	--home-frame-line-hover: #ffffff;
}

.page-home .home-reveal {
	opacity: 0;
	filter: blur(1px);
	transition:
		opacity 1.8s cubic-bezier(.16, 1, .3, 1) var(--reveal-delay, 0ms),
		filter .8s ease-out var(--reveal-delay, 0ms),
		transform .25s cubic-bezier(.22, 1, .36, 1),
		box-shadow .25s ease,
		background-color .2s ease;
}
.page-home .home-reveal.home-revealed { opacity: 1; filter: none; }
.page-home .home-reveal:not(.home-revealed) { transition: none; }
@media (prefers-reduced-motion: reduce) {
	.page-home .home-reveal { opacity: 1; filter: none; transition: none; }
}

/* 标题及内容在前景，独立背景图形位于它们的下层。 */
.page-home > .shell {
	position: relative;
	z-index: 1;
}

.hero-title,
.section-title-wrap {
	position: relative;
	z-index: 2;
}

.geometry-afterword {
	position: relative;
	height: 120px;
	margin-top: 36px;
	overflow: hidden;
	pointer-events: none;
	-webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
	mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
}

.afterword-layer {
	position: absolute;
	inset: 4px -6% 8px;
	background: linear-gradient(90deg, var(--hero-bands-a), var(--hero-bands-b) 54%, var(--hero-bands-c));
	-webkit-mask: url('/static/geometry-drape.svg') center / 100% 100% no-repeat;
	mask: url('/static/geometry-drape.svg') center / 100% 100% no-repeat;
	opacity: 0.25;
	transform-origin: center;
	animation: afterword-current 18s cubic-bezier(0.45, 0, 0.55, 1) infinite;
	animation-delay: calc(var(--layer) * -6s);
}

.afterword-layer:nth-child(2) {
	background: linear-gradient(90deg, var(--hero-bands-b), var(--hero-bands-c));
	opacity: 0.18;
	animation-direction: reverse;
}

.afterword-layer:nth-child(3) {
	background: linear-gradient(90deg, var(--hero-bands-c), var(--hero-bands-a));
	opacity: 0.13;
}

@keyframes afterword-current {
	0%, 100% { transform: translate3d(-2%, 3px, 0) scale(1.02, 0.88); }
	25% { transform: translate3d(0, -3px, 0) scale(1.04, 0.96); }
	50% { transform: translate3d(2%, 1px, 0) scale(1.02, 1); }
	75% { transform: translate3d(0, 5px, 0) scale(1, 0.94); }
}

/* 单幅纵向波浪贯穿整页，不使用周期平铺。 */
.home-geometry-rail {
	position: absolute;
	inset: 100px 0 0;
	z-index: 0;
	pointer-events: none;
	background: linear-gradient(135deg, var(--geo-a), var(--geo-b) 48%, var(--geo-c));
	-webkit-mask: url('/static/geometry-rhythm.svg') center top / 100% 100% no-repeat;
	mask: url('/static/geometry-rhythm.svg') center top / 100% 100% no-repeat;
	opacity: 0.3;
	animation: home-background-drift 22s ease-in-out infinite alternate;
}

.theme-dark .home-geometry-rail {
	opacity: 0.4;
}

.geometry-crossflow {
	height: 96px;
	margin-top: 34px;
	pointer-events: none;
	background: linear-gradient(100deg, var(--hero-bands-a), var(--hero-bands-b) 58%, var(--hero-bands-c));
	-webkit-mask: url('/static/geometry-crossflow-thin.svg') center / 100% 100% no-repeat;
	mask: url('/static/geometry-crossflow-thin.svg') center / 100% 100% no-repeat;
	opacity: 0.46;
	animation: home-crossflow-tide 9s ease-in-out infinite alternate;
}

@supports not ((mask-image: url('/static/geometry-rhythm.svg')) or (-webkit-mask-image: url('/static/geometry-rhythm.svg'))) {
	.home-geometry-rail,
	.geometry-crossflow,
	.geometry-afterword {
		display: none;
	}
}

/* 首屏：柔光球 + 纸张叠层，制造前后关系 */
.hero {
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 40px;
	padding: 46px 0 52px;
}

/* 连续的白 / 黑底色，几何图层保持独立。 */
.hero-band {
	position: relative;
	z-index: 1;
	overflow: hidden;
	color: var(--ink);
	background: #ffffff;
}

.theme-dark .hero-band { background: #000000; }

.hero-bands {
	position: absolute;
	inset: 0;
	background: linear-gradient(
		115deg,
		var(--hero-bands-a, #6b57ff) 0%,
		var(--hero-bands-b, #007dfe) 45%,
		var(--hero-bands-c, #8be9fd) 80%,
		var(--hero-bands-d, #e0f7ff) 100%
	);
	-webkit-mask-image: url('/static/hero-bands.svg');
	-webkit-mask-size: cover;
	-webkit-mask-position: right center;
	-webkit-mask-repeat: no-repeat;
	mask-image: url('/static/hero-bands.svg');
	mask-size: cover;
	mask-position: right center;
	mask-repeat: no-repeat;
	opacity: 0.62;
	mix-blend-mode: normal;
	pointer-events: none;
	animation: home-hero-current 17s ease-in-out -4s infinite alternate;
}

@keyframes home-background-drift {
	from { translate: -18px -26px; scale: 1.02; }
	to { translate: 28px 36px; scale: 1.07; }
}

@keyframes home-crossflow-tide {
	from { translate: -20px 10px; scale: 1 0.86; }
	to { translate: 24px -12px; scale: 1 1.14; }
}

@keyframes home-hero-current {
	from { translate: -36px 20px; rotate: -4deg; scale: 1.06; }
	to { translate: 38px -28px; rotate: 6deg; scale: 1.16; }
}

@media (prefers-reduced-motion: reduce) {
	.geometry-afterword, .afterword-layer, .home-geometry-rail, .geometry-crossflow, .hero-bands { animation: none; }
}

.theme-dark .hero-bands {
	opacity: 0.7;
}

.hero-corner {
	left: 0;
	bottom: 0;
	width: 350px;
	height: 230px;
	opacity: 0.13;
}

.feature-index-section,
.featured-section,
.recent-section {
	position: relative;
	isolation: isolate;
}

.feature-index-section > .section-head,
.feature-index-section > .lab-grid,
.featured-section > .section-head,
.featured-section > .feature-stage,
.recent-section > .section-head,
.recent-section > .recent-card-view,
.recent-section > .note-list {
	position: relative;
	z-index: 1;
}

.feature-ribbon {
	top: 8px;
	right: 0;
	width: 350px;
	height: 245px;
	opacity: 0.38;
}

.recent-folds {
	right: 0;
	top: -12px;
	width: 330px;
	height: 190px;
	opacity: 0.18;
}

.theme-dark .feature-ribbon {
	opacity: 0.48;
}

.theme-dark .recent-folds {
	opacity: 0.22;
}

.featured-prism {
	top: 8px;
	right: 0;
	width: 330px;
	height: 170px;
	opacity: 0.24;
}

.hero-band .shell {
	position: relative;
	z-index: 1;
}

.hero-band .hero {
	padding: 64px 0 clamp(140px,18vw,240px);
	color: var(--ink);
}

.hero-band .eyebrow {
	color: var(--muted);
}

.hero-band .hero-title {
	color: var(--ink);
}

.hero-band .hero-desc {
	color: var(--muted);
}

.hero-band .btn-primary {
	background: var(--fill);
	color: var(--onfill);
	box-shadow:
		inset 0 1px 0 #ffffff,
		0 10px 24px -12px rgba(0, 0, 0, 0.45);
}

.hero-band .btn-primary:hover {
	background: var(--fill-top-hover);
}

.hero-band .btn-ghost {
	background: transparent;
	border-color: var(--line-strong);
	color: var(--ink);
	box-shadow: none;
}

.hero-band .btn-ghost:hover {
	background: var(--hover);
	border-color: var(--line-strong);
}

/* 搜索与分类索引共用父容器的唯一外框。 */
.hero-band .search-card,
.hero-band .index-card {
	background: transparent;
	border: 0;
	border-radius: 0;
	outline: 0;
	box-shadow: none;
}

.hero-band .search-card { padding: 0 0 24px; }
.hero-band .index-card { padding: 24px 0 0; border-top: 1px solid var(--line); }
.hero-band .search-card:hover { transform: none; box-shadow: none; }

.hero-band .hero-side::before {
	background: transparent;
	border: 0;
	box-shadow: none;
}

.hero-band .search-placeholder {
	color: var(--muted);
}

.hero-band .search-icon {
	color: var(--blue);
}

.hero-band .search-arrow {
	color: var(--ink);
}

.hero-band .index-head .eyebrow,
.hero-band .index-total,
.hero-band .index-no,
.hero-band .index-count {
	color: var(--blue);
}

.hero-band .index-name {
	color: var(--ink);
}

.hero-band .index-row {
	border-bottom-color: var(--line);
}

.hero-band .index-dots {
	border-bottom-color: var(--line-strong);
}

.hero::before {
	content: '';
	position: absolute;
	top: -60px;
	right: 0;
	width: min(52vw, 440px);
	height: min(52vw, 440px);
	border-radius: 50%;
	background: none;
	filter: blur(18px);
	pointer-events: none;
}

.hero-copy {
	position: relative;
	z-index: 1;
	width: 100%;
	max-width: none;
	text-align: center;
}

.hero-copy > .eyebrow { display: block; text-align: left; }
.hero-copy > .hero-desc {
	max-width: 620px;
	margin: clamp(40px, 6.5vw, 80px) auto 0;
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	text-align: center;
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.hero-title {
	margin-top: 22px;
}

.hero-desc {
	display: block;
	max-width: 430px;
	margin-top: 22px;
	color: var(--muted);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.hero-actions {
	display: flex;
	justify-content: center;
	flex-wrap: wrap;
	gap: 10px;
	margin-top: 30px;
}

/* 右侧：搜索与索引 */
.hero-side {
	position: relative;
	z-index: 1;
	display: flex;
	flex-direction: column;
	gap: 0;
	box-sizing: border-box;
	padding: 24px;
	background: var(--home-frame-bg);
	border: 0;
	border-radius: var(--home-frame-radius);
	isolation: isolate;
}

/* 叠在卡片后面的第二张“纸”，让卡片组有厚度 */
.hero-side::before {
	content: '';
	position: absolute;
	inset: 12px -7px -9px 11px;
	z-index: -1;
	background: linear-gradient(180deg, var(--stack-top) 0%, var(--stack-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm);
	transform: rotate(1.4deg);
}

.search-card {
	position: relative;
	overflow: hidden;
	padding: 20px 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	cursor: pointer;
	transition:
		border-color 0.2s ease,
		transform 0.25s cubic-bezier(0.22, 1, 0.36, 1),
		box-shadow 0.25s ease;
}

.search-art {
	top: 14px;
	right: 22px;
	width: 74px;
	height: 28px;
	opacity: 0.65;
}

.search-line {
	display: flex;
	align-items: center;
	gap: 10px;
	margin-top: 12px;
}

.search-icon {
	color: var(--blue);
	font-size: 18px;
	line-height: 1;
}

.search-placeholder {
	flex: 1;
	min-width: 0;
	color: var(--faint);
	font-size: var(--type-p1-size);
	line-height: var(--type-p1-line);
	letter-spacing: var(--type-p1-track);
	font-weight: var(--type-p1-weight);
}

.search-arrow {
	color: var(--ink);
	font-family: var(--font-mono);
	font-size: 13px;
}

.index-card {
	padding: 22px;
	background-color: var(--blue-wash);
	background-image:
		radial-gradient(120% 100% at 100% 0%, var(--surface-highlight), rgba(255, 255, 255, 0) 55%),
		linear-gradient(160deg, var(--tint-soft-top) 0%, var(--tint-soft-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-md), var(--edge-highlight);
}

.index-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 12px;
}

.index-total {
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	color: var(--blue);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.index-row {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 10px 0;
	border-bottom: 1px solid var(--blue-line);
}

.index-row:last-child {
	padding-bottom: 0;
	border-bottom: 0;
}

.index-no {
	width: 20px;
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	color: var(--blue);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

.index-name {
	color: var(--ink-2);
	font-size: var(--type-h5-size);
	line-height: var(--type-h5-line);
	letter-spacing: var(--type-h5-track);
	font-weight: var(--type-h5-weight);
}

.index-dots {
	flex: 1;
	margin: 0 4px;
	border-bottom: 1px dotted var(--blue-line);
	transform: translateY(-3px);
}

.index-count {
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	color: var(--blue);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}

/* 分隔线 */
.rule {
	height: 1px;
	background: var(--line);
}

/* 中部：动态书页螺旋背景 + 知识树叙述 */
.spiral-section {
	position: relative;
	min-height: 520px;
	margin-top: 56px;
	overflow: hidden;
	background: linear-gradient(150deg, var(--paper) 0%, var(--tint-soft-top) 52%, var(--tint-soft-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: 28px;
	box-shadow: var(--shadow-lg), var(--edge-highlight);
}

.spiral-section::before {
	content: '';
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	height: 2px;
	background: var(--jet-brand);
	opacity: 0.9;
	z-index: 6;
	pointer-events: none;
}

/* 左侧留白：将来放内容时保证可读 */
.spiral-section::after {
	content: '';
	position: absolute;
	inset: 0;
	background: linear-gradient(
		90deg,
		color-mix(in srgb, var(--paper) 92%, transparent) 0%,
		color-mix(in srgb, var(--paper) 52%, transparent) 32%,
		transparent 64%
	);
	pointer-events: none;
	z-index: 2;
}

.theme-dark .spiral-section {
	background: linear-gradient(150deg, var(--page) 0%, var(--tint-top) 55%, var(--tint-bottom) 100%);
	border-color: var(--frame);
}

.theme-dark .spiral-section::after {
	background: linear-gradient(
		90deg,
		color-mix(in srgb, var(--page) 92%, transparent) 0%,
		color-mix(in srgb, var(--page) 56%, transparent) 32%,
		transparent 66%
	);
}

.spiral-art {
	position: absolute;
	inset: 0;
	z-index: 1;
	opacity: 0.7;
}

.theme-dark .spiral-art {
	opacity: 0.8;
}

.spiral-art::before {
	content: '';
	position: absolute;
	left: 86%;
	top: 76%;
	width: min(620px, 62%);
	height: min(440px, 70%);
	background: radial-gradient(circle, var(--orb), rgba(0, 0, 0, 0) 68%);
	filter: blur(30px);
	transform: translate(-50%, -50%);
	animation: orb-drift 15s ease-in-out infinite alternate;
	pointer-events: none;
}

@keyframes orb-drift {
	from {
		opacity: 0.8;
		transform: translate(-50%, -50%) scale(1);
	}

	to {
		opacity: 1;
		transform: translate(-46%, -54%) scale(1.14);
	}
}

.page-spiral {
	position: absolute;
	right: -22%;
	bottom: -34%;
	width: 76%;
	height: 104%;
	animation: spiral-drift 17s ease-in-out infinite;
}

@keyframes spiral-drift {
	0%,
	100% {
		transform: translateY(4px) rotate(-0.7deg);
	}

	50% {
		transform: translateY(-8px) rotate(0.7deg);
	}
}

/* 内容区：知识树功能叙述 */
.spiral-content {
	position: relative;
	z-index: 3;
	display: flex;
	flex-direction: column;
	justify-content: center;
	max-width: 540px;
	min-height: 520px;
	padding: 56px 48px;
}

.spiral-page {
	position: absolute;
	left: 50%;
	top: 50%;
	width: 200px;
	height: 280px;
	margin: -150px 0 0 -100px;
	border-radius: 26px;
	box-shadow: 0 26px 52px -30px rgba(0, 0, 0, 0.42);
	transform-origin: 50% 100%;
	transform: rotate(calc((var(--i) - 4) * 14deg))
		translate(calc((var(--i) - 4) * 3px), calc((var(--i) - 4) * -6px))
		scale(calc(0.9 + var(--i) * 0.0125));
	animation: page-breathe 11s cubic-bezier(0.45, 0, 0.55, 1) infinite;
	animation-delay: calc(var(--i) * -0.62s);
	will-change: transform;
	z-index: calc(var(--i) + 1);
}

@keyframes page-breathe {
	0%,
	100% {
		transform: rotate(calc((var(--i) - 4) * 14deg))
			translate(calc((var(--i) - 4) * 3px), calc((var(--i) - 4) * -6px))
			scale(calc(0.9 + var(--i) * 0.0125));
	}

	50% {
		transform: rotate(calc((var(--i) - 4) * 17.5deg))
			translate(calc((var(--i) - 4) * 4px), calc((var(--i) - 4) * -9px))
			scale(calc(0.905 + var(--i) * 0.0125));
	}
}

.spiral-page:nth-child(1) {
	background: linear-gradient(145deg, var(--hero-bands-a), var(--hero-bands-b));
}

.spiral-page:nth-child(2) {
	background: linear-gradient(145deg, var(--hero-bands-a), var(--hero-bands-b));
}

.spiral-page:nth-child(3) {
	background: linear-gradient(145deg, var(--hero-bands-b), var(--hero-bands-a));
}

.spiral-page:nth-child(4) {
	background: linear-gradient(145deg, var(--hero-bands-b), var(--hero-bands-c));
}

.spiral-page:nth-child(5) {
	background: linear-gradient(145deg, var(--hero-bands-b), var(--hero-bands-c));
}

.spiral-page:nth-child(6) {
	background: linear-gradient(145deg, var(--hero-bands-c), var(--hero-bands-b));
}

.spiral-page:nth-child(7) {
	background: linear-gradient(145deg, var(--hero-bands-c), var(--hero-bands-d));
}

.spiral-page:nth-child(8) {
	background: linear-gradient(145deg, var(--hero-bands-c), var(--hero-bands-d));
}

.spiral-page:nth-child(9) {
	background: linear-gradient(145deg, var(--hero-bands-d), var(--hero-bands-c));
}

@media (prefers-reduced-motion: reduce) {
	.spiral-page,
	.page-spiral,
	.spiral-art::before {
		animation: none;
	}
}

.section {
	padding-top: 48px;
}

.section-head {
	display: flex;
	align-items: flex-end;
	justify-content: space-between;
	gap: 20px;
	margin-bottom: 20px;
}

.section-title-wrap {
	display: flex;
	flex-direction: column;
	gap: 8px;
}

.section-title {
	font-family: var(--font-display);
	font-size: var(--type-h3-size);
	font-weight: var(--type-h3-weight);
	line-height: var(--type-h3-line);
	letter-spacing: var(--type-h3-track);
}

.text-link {
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: var(--type-cta-size);
	letter-spacing: var(--type-cta-track);
	color: var(--muted);
	cursor: pointer;
	transition: color 0.2s ease;
	line-height: var(--type-cta-line);
	font-weight: var(--type-cta-weight);
}

/* 功能一览 */
.lab-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
	gap: 18px;
}

.lab-card {
	position: relative;
	overflow: hidden;
	isolation: isolate;
	display: flex;
	flex-direction: column;
	min-height: 176px;
	padding: 22px;
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-md);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
	cursor: pointer;
	transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.25s ease;
}

.lab-art {
	top: 18px;
	right: 38px;
	width: 118px;
	height: 66px;
	opacity: 0.82;
	--geometry-stroke: 10px;
}

/* 图形独占卡片上方留白；标题、描述和入口从该区域下方开始。 */
.lab-card > :not(.geometry-art) {
	position: relative;
	z-index: 1;
}

.lab-card-top {
	min-height: 66px;
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.lab-index {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.lab-arrow {
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 13px;
	transition: color 0.2s ease, transform 0.2s ease;
}

.lab-title {
	display: block;
	margin-top: 28px;
	font-family: var(--font-display);
	font-size: var(--type-h4-size);
	font-weight: var(--type-h4-weight);
	line-height: var(--type-h4-line);
	letter-spacing: var(--type-h4-track);
}

.lab-desc {
	display: block;
	margin-top: 8px;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.lab-link {
	display: block;
	margin-top: auto;
	padding-top: 18px;
	color: var(--blue);
	font-family: var(--font-mono);
	font-size: var(--type-cta-size);
	letter-spacing: var(--type-cta-track);
	line-height: var(--type-cta-line);
	font-weight: var(--type-cta-weight);
}

/* 换肤胶囊栏 */
.lab-palettes {
	display: inline-flex;
	align-items: center;
	align-self: flex-start;
	box-sizing: border-box;
	width: max-content;
	max-width: 100%;
	gap: 4px;
	padding: 6px;
	margin-top: 20px;
	border: 1px solid var(--line-strong);
	border-radius: 999px;
	background: var(--home-canvas);
	overflow-x: auto;
	scrollbar-width: none;
}
.lab-palettes::-webkit-scrollbar { display: none; }

.lab-palette {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: 0 0 auto;
	box-sizing: border-box;
	gap: 9px;
	min-height: 46px;
	padding: 11px 18px;
	margin: 0;
	border: 0;
	border-radius: 999px;
	background: transparent;
	color: var(--muted);
	font-family: inherit;
	font-size: 16px;
	cursor: pointer;
	transition: border-color 0.2s ease, color 0.2s ease, background 0.2s ease;
	line-height: 24px;
	letter-spacing: 0;
	font-weight: 500;
	white-space: nowrap;
}
.lab-palette::after { border: 0; }

.lab-palette.is-active {
	background: var(--blue-wash);
	border-color: var(--blue-line);
	color: var(--ink);
}

.lab-palette.is-current:not(.is-active) {
	background: color-mix(in srgb, var(--blue-wash) 45%, transparent);
	color: var(--ink);
}

.lab-palette-dot {
	flex: 0 0 12px;
	width: 12px;
	height: 12px;
	border-radius: 50%;
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35);
}

.lab-palette-name {
	letter-spacing: 0.02em;
}

/* 功能一览的小卡片使用紧凑尺寸；上方功能预览的胶囊栏保留大号。 */
.lab-grid .lab-card-palette .lab-palettes {
	display: grid;
	grid-template-columns: repeat(5, minmax(0, 1fr));
	width: 100%;
	max-width: 280px;
	gap: 2px;
	padding: 3px;
	margin-top: 12px;
	overflow: visible;
}
.lab-grid .lab-card-palette .lab-palette {
	min-width: 0;
	min-height: 28px;
	gap: 3px;
	padding: 5px 2px;
	font-size: 11px;
	line-height: 16px;
}
.lab-grid .lab-card-palette .lab-palette-dot {
	flex-basis: 6px;
	width: 6px;
	height: 6px;
}

@media (hover: hover) {
	.lab-card:hover {
		transform: translateY(-3px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}

	.lab-card:hover .lab-arrow {
		color: var(--blue);
		transform: translate(2px, -2px);
	}
}

@media (max-width: 700px) {
	.lab-grid {
		grid-template-columns: 1fr;
	}
}

/* 知识树封面与八张功能页共用一个卡组，背页不可获得焦点。 */
.knowledge-book { margin: 24px 0 12px; position: relative; }
.knowledge-stack { position: relative; height: 570px; margin: 0 12px 30px; isolation: isolate; perspective: 1600px; }
.knowledge-book .book-page { position: absolute; inset: 0; box-sizing: border-box; margin: 0; min-height: 0; width: 100%; border-radius: 28px; transform-origin: 50% 100%; transition: transform .6s cubic-bezier(.22,1,.36,1), opacity .4s ease; }
.knowledge-book .book-current { z-index: 4; transform: translateY(0) scale(1); opacity: 1; }
.knowledge-book .book-next { z-index: 3; transform: translateY(13px) scale(.975); opacity: .95; pointer-events: none; }
.knowledge-book .book-third { z-index: 2; transform: translateY(26px) scale(.95); opacity: .8; pointer-events: none; }
.knowledge-book .book-hidden { z-index: 0; transform: translateY(40px) scale(.92); opacity: 0; pointer-events: none; }
.knowledge-book .spiral-content { box-sizing: border-box; min-height: 100%; max-width: 62%; padding: 28px 40px; justify-content: flex-start; }
.knowledge-book .book-feature-page { justify-content: center; gap: 14px; padding: 48px; cursor: default; background: linear-gradient(145deg, var(--surface-top), var(--tint-soft-bottom)); border-color: var(--frame-strong); box-shadow: var(--shadow-lg), var(--edge-highlight); }
.knowledge-book .lab-card-top { min-height: 0; margin-bottom: 0; }
.knowledge-book .lab-title { font-family: var(--font-display); font-size: var(--type-h3-size); font-weight: var(--type-h3-weight); line-height: var(--type-h3-line); letter-spacing: var(--type-h3-track); max-width: 62%; }
.knowledge-book .lab-desc { max-width: 56%; font-size: var(--type-p1-size); line-height: var(--type-p1-line); color: var(--muted); margin-top: 14px; letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
.knowledge-book .lab-art { width: 44%; height: 65%; top: 23%; right: 0; opacity: .75; }
.knowledge-book .lab-palettes { position: relative; z-index: 2; max-width: 100%; }
.book-link { align-self: flex-start; margin: 10px 0 0; padding: 10px 16px; min-height: 44px; line-height: var(--type-cta-line); font-size: var(--type-cta-size); background: var(--blue-wash); color: var(--blue); border: 1px solid var(--blue-line); border-radius: var(--r-sm); letter-spacing: var(--type-cta-track); font-weight: var(--type-cta-weight); }
.book-link::after { border: 0; }
@media (max-width: 700px) {
	.knowledge-stack { height: 600px; margin-left: 4px; margin-right: 4px; }
	.knowledge-book .spiral-content { padding: 30px 25px; max-width: 100%; justify-content: flex-start; }
	.knowledge-book .spiral-content .hero-desc { font-size: var(--type-p1-size); line-height: var(--type-p1-line); letter-spacing: var(--type-p1-track); font-weight: var(--type-p1-weight); }
	.knowledge-book .spiral-art { opacity: .28; }
	.knowledge-book .book-feature-page { padding: 30px 25px; justify-content: flex-start; }
	.knowledge-book .lab-title, .knowledge-book .lab-desc, .knowledge-book .lab-palettes { max-width: 100%; }
	.knowledge-book .lab-art { top: auto; bottom: 10px; width: 65%; height: 40%; opacity: .5; }
}
@media (prefers-reduced-motion: reduce) { .knowledge-book .book-page { transition: none; } }

/* 3D 卡片堆：像洗牌一样左右翻 */
.feature-stage {
	position: relative;
	padding-top: 6px;
	perspective: 1500px;
	touch-action: pan-y;
}

.feature-deck {
	position: relative;
	width: 84%;
	height: 390px;
	margin: 0 auto;
	/* 平面叠层配合 z-index，避免 3D 旋转时侧面卡片穿到正面 */
	transform-style: flat;
}

/* 牌堆底边：三层错开的纸边，让层叠关系一眼可见 */
.feature-deck::before {
	content: '';
	position: absolute;
	inset: 14px -10px -12px 10px;
	z-index: 0;
	background: var(--surface-top);
	border: 1px solid var(--frame-strong);
	border-radius: var(--r-lg);
	box-shadow:
		0 0 0 1px var(--frame),
		14px 14px 0 -1px var(--surface-top),
		14px 14px 0 0 var(--frame-strong),
		-14px 16px 0 -1px var(--surface-top),
		-14px 16px 0 0 var(--frame);
	transform: translateZ(-80px) rotate(1.4deg);
	opacity: 0.95;
}

.feature-card {
	position: absolute;
	inset: 0;
	display: flex;
	flex-direction: column;
	padding: 32px;
	overflow: hidden;
	color: var(--on-dark);
	background-color: var(--hero-a);
	background-image:
		linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px),
		linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px),
		radial-gradient(120% 140% at 100% 0%, var(--feature-glow) 0%, rgba(25, 13, 51, 0) 58%),
		linear-gradient(180deg, rgba(0, 0, 0, 0.02) 0%, rgba(0, 0, 0, 0.42) 100%),
		var(--card-bg, var(--feature-bg));
	background-size:
		30px 30px,
		30px 30px,
		100% 100%,
		100% 100%,
		100% 100%;
	border: 1px solid rgba(255, 255, 255, 0.38);
	border-radius: var(--r-lg);
	box-shadow:
		0 0 0 1px var(--frame-strong),
		0 7px 0 -2px rgba(255, 255, 255, 0.22),
		0 34px 64px -30px var(--blue-glow),
		inset 0 1px 0 rgba(255, 255, 255, 0.3);
	transform-style: flat;
	backface-visibility: hidden;
	cursor: pointer;
	transition:
		transform 0.62s cubic-bezier(0.2, 0.8, 0.2, 1),
		opacity 0.45s ease,
		filter 0.45s ease,
		box-shadow 0.45s ease;
	will-change: transform, opacity;
}

.feature-tone-0 {
	--card-bg: linear-gradient(135deg, var(--card1-a, #121211) 0%, var(--card1-b, #1e3a8a) 100%);
}

.feature-tone-1 {
	--card-bg: linear-gradient(135deg, var(--card2-a, #121211) 0%, var(--card2-b, #6b57ff) 100%);
}

.feature-tone-2 {
	--card-bg: linear-gradient(135deg, var(--card3-a, #0f1f4d) 0%, var(--card3-b, #007dfe) 100%);
}

.feature-card.is-active {
	z-index: 4;
	transform: translate3d(0, 0, 0) rotateY(0deg) scale(1);
	opacity: 1;
}

.feature-card.is-next {
	z-index: 3;
	transform: translate3d(13%, 12px, -100px) rotateY(-20deg) scale(0.93);
	opacity: 0.99;
	filter: brightness(0.96) saturate(0.95);
}

.feature-card.is-prev {
	z-index: 2;
	transform: translate3d(-13%, 18px, -170px) rotateY(20deg) scale(0.92);
	opacity: 0.92;
	filter: brightness(0.88) saturate(0.9);
}

.feature-card.is-hidden {
	z-index: 1;
	transform: translate3d(0, 48px, -240px) scale(0.84);
	opacity: 0;
	pointer-events: none;
}

/* 侧面只露出卡边与纹理，不重复正文 */
.feature-card:not(.is-active) .feature-body,
.feature-card:not(.is-active) .feature-foot,
.feature-card:not(.is-active) .feature-index {
	opacity: 0;
}

.feature-body,
.feature-foot,
.feature-index {
	transition: opacity 0.35s ease;
}

/* JetBrains 品牌渐变细线，只做顶部点缀 */
.feature-card::before {
	content: '';
	position: absolute;
	top: 0;
	left: 0;
	right: 0;
	height: 2px;
	background: var(--jet-brand);
	opacity: 0.9;
	z-index: 2;
	pointer-events: none;
}

.feature-index {
	position: absolute;
	right: 22px;
	bottom: -34px;
	font-family: var(--font-display);
	font-size: 180px;
	line-height: 1;
	letter-spacing: -0.06em;
	color: rgba(255, 255, 255, 0.055);
	z-index: 0;
	pointer-events: none;
}

.feature-body {
	position: relative;
	z-index: 2;
	max-width: 620px;
}

.feature-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
}

.feature-top .pill {
	max-width: 45%;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
}

.feature-card-art {
	position: relative;
	flex: 1 1 118px;
	min-width: 48px;
	max-width: 130px;
	height: 62px;
	margin: 0 16px 0 auto;
	opacity: 0.7;
}

.pill {
	display: inline-block;
	padding: 5px 9px;
	border-radius: var(--r-sm);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.pill-light {
	color: var(--on-dark);
	background: rgba(255, 255, 255, 0.1);
	border: 1px solid rgba(255, 255, 255, 0.18);
}

.feature-dots {
	color: rgba(255, 255, 255, 0.4);
	letter-spacing: 4px;
}

.feature-title {
	display: block;
	margin-top: 26px;
	font-family: var(--font-display);
	font-size: var(--type-h3-size);
	font-weight: var(--type-h3-weight);
	line-height: var(--type-h3-line);
	letter-spacing: var(--type-h3-track);
}

.feature-desc {
	display: -webkit-box;
	-webkit-line-clamp: 2;
	-webkit-box-orient: vertical;
	overflow: hidden;
	margin-top: 12px;
	color: rgba(247, 247, 245, 0.72);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.feature-foot {
	position: relative;
	z-index: 2;
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	margin-top: auto;
	padding-top: 24px;
	border-top: 1px solid rgba(255, 255, 255, 0.14);
	font-family: var(--font-mono);
	font-size: var(--type-caption-size);
	letter-spacing: var(--type-caption-track);
	color: rgba(247, 247, 245, 0.75);
	line-height: var(--type-caption-line);
	font-weight: var(--type-caption-weight);
}

.feature-heart {
	color: var(--gold);
	cursor: pointer;
}

.feature-heart.is-liked {
	color: var(--clay);
}

/* 左右翻牌控制 */
.deck-dots {
	position: relative;
	z-index: 10;
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 12px;
	margin-top: 44px;
}

.deck-dot {
	width: 10px;
	height: 10px;
	border: 1px solid transparent;
	border-radius: 999px;
	background: var(--faint);
	opacity: 0.4;
	cursor: pointer;
	transition:
		width 0.25s ease,
		background 0.25s ease,
		opacity 0.25s ease,
		box-shadow 0.25s ease;
}

.deck-dot.is-active {
	width: 30px;
	opacity: 1;
	background: var(--blue);
	box-shadow: 0 0 0 1px var(--frame-strong);
}

.deck-hint {
	position: relative;
	z-index: 10;
	display: block;
	margin-top: 10px;
	text-align: center;
	font-family: var(--font-mono);
	font-size: var(--type-caption-size);
	letter-spacing: var(--type-caption-track);
	color: var(--faint);
	line-height: var(--type-caption-line);
	font-weight: var(--type-caption-weight);
}

/* 最近更新列表：整块纸面托起，行与行之间保留发丝线 */
.note-list {
	overflow: hidden;
	padding: 0 20px;
	background: linear-gradient(180deg, var(--panel-top) 0%, var(--panel-bottom) 100%);
	border: 1px solid var(--surface-border);
	border-radius: var(--r-lg);
	box-shadow: var(--shadow-sm), var(--edge-highlight);
}

.note {
	display: flex;
	align-items: center;
	gap: 20px;
	min-height:120px;
	box-sizing:border-box;
	padding: 26px 6px;
	border-bottom: 1px solid var(--line);
	cursor: pointer;
	transition: background-color 0.2s ease;
}

.note:last-child {
	border-bottom: 0;
}

.note-index {
	width: 34px;
	flex-shrink: 0;
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	color: var(--faint);
	line-height: var(--type-meta-line);
	letter-spacing: var(--type-meta-track);
	font-weight: var(--type-meta-weight);
}
.note-index-label{display:block;font:500 8px/12px var(--font-latin);letter-spacing:.16em;color:var(--faint);margin-bottom:3px}
.note-index-value{display:block;font:500 25px/1 var(--font-display);letter-spacing:-.07em;font-variant-numeric:tabular-nums;color:transparent;-webkit-text-stroke:.7px var(--muted)}
.note.is-stack-selected .note-index-value,.note:hover .note-index-value{color:var(--blue);-webkit-text-stroke:0}

.note-mark {
	background: linear-gradient(135deg, var(--tint-top), var(--tint-bottom));
	display: flex;
	align-items: center;
	justify-content: center;
	width: 42px;
	height: 42px;
	flex-shrink: 0;
	border: 1px solid var(--line);
	border-radius: var(--r-sm);
	box-shadow:
		inset 0 1px 0 var(--surface-highlight),
		0 5px 12px -7px var(--blue-glow);
	color: var(--blue);
	font-size: 16px;
}

.note-mark { position: relative; overflow: hidden; background: transparent; border: 0; box-shadow: none; }
.theme-dark .note-mark { background: transparent; box-shadow: none; }
.mark-tile { position: absolute; width: 27px; height: 27px; border-radius: 7px; background: var(--hero-bands-a); left: 2px; top: 2px; }
.mark-tile:nth-child(2) { left: 12px; top: 8px; background: var(--hero-bands-b); }
.mark-tile:nth-child(3) { width: 18px; height: 18px; left: 20px; top: 22px; background: var(--hero-bands-c); }
.note-mark-1 .mark-tile { border-radius: 50%; }
.note-mark-2 .mark-tile { border-radius: 3px 12px 3px 12px; }

/* 深色下压暗演示数据里的浅色便签块（内阴影覆盖内联背景色） */
.theme-dark .note-mark { background: transparent; box-shadow: none; }

.note-main {
	flex: 1;
	min-width: 0;
}
.note-actions-slot { display: flex; flex-shrink: 0; }

.note-title {
	display: block;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
	font-size: clamp(16px, 1.6vw, 18px);
	font-weight: var(--type-h4-weight);
	letter-spacing: var(--type-h4-track);
	line-height: 1.4;
}

.note-desc {
	display: block;
	margin-top: 5px;
	overflow: hidden;
	white-space: nowrap;
	text-overflow: ellipsis;
	color: var(--muted);
	font-size: var(--type-p2-size);
	line-height: var(--type-p2-line);
	letter-spacing: var(--type-p2-track);
	font-weight: var(--type-p2-weight);
}

.note-meta {
	display: block;
	margin-top: 8px;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: var(--type-meta-size);
	letter-spacing: var(--type-meta-track);
	text-transform: uppercase;
	line-height: var(--type-meta-line);
	font-weight: var(--type-meta-weight);
}

.note-arrow {
	flex-shrink: 0;
	color: var(--faint);
	font-family: var(--font-mono);
	font-size: 13px;
	transition:
		color 0.2s ease,
		transform 0.2s ease;
}

@media (hover: hover) {
	.search-card:hover {
		border-color: var(--line-strong);
		transform: translateY(-2px);
		box-shadow: var(--shadow-md), var(--edge-highlight);
	}

	.note:hover {
		background: var(--hover);
	}

	.note:hover .note-arrow {
		color: var(--blue);
		transform: translateX(3px);
	}

	.text-link:hover {
		color: var(--blue);
	}

	.deck-dot:not(.is-active):hover {
		width: 14px;
		opacity: 0.65;
		background: var(--blue);
	}
}

@media (max-width: 899px) {
	.geometry-afterword {
		height: 82px;
		margin-top: 24px;
	}

	.home-geometry-rail {
		opacity: 0.22;
	}

	.geometry-crossflow {
		height: 68px;
		margin-top: 24px;
	}

	.theme-dark .home-geometry-rail {
		opacity: 0.3;
	}

	.featured-prism {
		top: 20px;
		width: 140px;
		height: 130px;
		opacity: 0.18;
	}

	.lab-art {
		width: 104px;
		height: 58px;
	}

	.lab-card-top {
		min-height: 58px;
	}

	.feature-card-art {
		max-width: 90px;
		height: 48px;
	}

	.hero-corner {
		width: 200px;
		height: 160px;
		opacity: 0.09;
	}

	.feature-ribbon {
		top: 16px;
		width: 140px;
		height: 170px;
		opacity: 0.24;
	}

	.theme-dark .feature-ribbon {
		opacity: 0.3;
	}

	.recent-folds {
		top: 4px;
		width: 175px;
		height: 150px;
		opacity: 0.09;
	}

	.theme-dark .recent-folds {
		opacity: 0.13;
	}

	.hero-band .hero {
		padding: 46px 0 24px;
	}

	.spiral-section {
		min-height: 400px;
		margin-top: 40px;
		border-radius: 22px;
	}

	.page-spiral {
		right: -24%;
		bottom: -26%;
		width: 96%;
		height: 100%;
	}

	.spiral-content {
		min-height: 400px;
		padding: 36px 22px;
	}

	.spiral-page {
		width: 104px;
		height: 148px;
		margin: -82px 0 0 -52px;
		border-radius: 15px;
	}

	.feature-deck {
		height: 340px;
	}

	.feature-card {
		padding: 24px;
	}

	.feature-index {
		font-size: 140px;
	}

	.feature-title {
		margin-top: 20px;
		font-size: var(--type-h3-size);
		line-height: var(--type-h3-line);
		letter-spacing: var(--type-h3-track);
		font-weight: var(--type-h3-weight);
	}
}

@media (min-width: 900px) {
	.hero-band .hero {
		flex-direction: column;
		align-items: stretch;
		gap: 64px;
		padding: 64px 0 24px;
	}

	.hero-copy {
		flex: none;
		min-width: 0;
	}

	.hero-side {
		display: flex;
		align-items: stretch;
		width: 100%;
		max-width: 900px;
		flex: none;
		margin: 0 auto;
	}

	.section {
		padding-top: 56px;
	}

	.feature-deck {
		height: 410px;
	}

	.feature-card {
		padding: 38px;
	}

	.note {
		padding: 22px 8px;
	}
}
/* 仅框体对标 JetBrains 产品卡：8px 圆角、中性卡面和单层内描边。 */
.page-home .spiral-section,
.page-home .lab-card,
.page-home .feature-card,
.page-home .note-list {
	background: var(--home-frame-bg);
	border: 0;
	border-radius: var(--home-frame-radius);
	outline: 0;
	box-shadow: inset 0 0 0 1px var(--home-frame-line);
}
@media (hover: hover) {
	.page-home .spiral-section:hover,
	.page-home .lab-card:not(.lab-card-reserved):hover,
	.page-home .note-list:hover,
	.page-home .feature-card.is-active:hover { box-shadow: inset 0 0 0 2px var(--home-frame-line-hover); }
}
.page-home .spiral-section::after { background: linear-gradient(90deg, var(--home-frame-bg), transparent 74%); }
.page-home .feature-deck::before,
.page-home .feature-card::before,
.page-home .spiral-section::before,
.page-home .hero-side::before { display: none; }
.page-home .feature-card { color: var(--ink); }
.page-home .feature-desc,
.page-home .feature-foot,
.page-home .feature-dots { color: var(--muted); }
.page-home .feature-index { color: transparent; opacity: 1; -webkit-text-stroke: 1px var(--ink); --index-fill: 0%; }
.page-home .feature-card.is-active .feature-index { --index-fill: 100%; }
.page-home .feature-card .feature-index { color: color-mix(in srgb, var(--ink) var(--flow-focus, var(--index-fill)), transparent); }
.page-home .feature-foot { border-top-color: var(--line); }
.page-home .pill-light { background: transparent; color: var(--ink); }
.page-home .btn,
.page-home .lab-palette,
.page-home .book-link,
.page-home .pill-light { border: 0; outline: 0; box-shadow: none; }
.page-home :is(button, [role="button"]):focus-visible { outline: 2px solid var(--blue); outline-offset: 4px; }

/* 搜索与索引独立使用雾窗，其余首页卡片继续沿用原来的框体。 */
.page-home .hero-side {
	--fog-blend: multiply;
	overflow: hidden;
	background: var(--home-canvas);
	border: 0;
	border-radius: clamp(22px, 3.6vw, 56px);
	outline: 0;
	box-shadow: 0 30px 90px #00000033, 0 2px 10px #0000001a;
}
.page-home.theme-dark .hero-side { --fog-blend: screen; }
.page-home .hero-side::after {
	content: '';
	position: absolute;
	inset: 0;
	z-index: 2;
	border-radius: inherit;
	box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--blue) 40%, transparent);
	pointer-events: none;
	transition: box-shadow .25s ease;
}
.page-home .hero-side > .search-card,
.page-home .hero-side > .index-card { position: relative; z-index: 1; }
@media (hover: hover) {
	.page-home .hero-side:hover::after { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--blue) 80%, transparent); }
}
@media (prefers-reduced-motion: reduce) {
	.page-home .hero-side::after { transition: none; }
}
/* Scroll-driven feature window: original cards remain the preview content. */
.knowledge-book { isolation: isolate; overflow: clip; display: grid; grid-template-columns: minmax(210px, .32fr) minmax(0,1fr); gap: 36px; align-items: start; }
.knowledge-rail { position: relative; padding-left: 24px; }
.knowledge-track { position: absolute; inset: 0 auto 0 0; width: 4px; pointer-events: none; }
.knowledge-progress { position: sticky; top: 130px; height: min(430px, calc(100vh - 180px)); width: 4px; background: var(--line-strong); margin: 0; }
.knowledge-progress > view { position: absolute; width: 100%; background: var(--blue); transition: top .25s ease; }
.knowledge-stop { min-height: 220px; display: flex; align-items: center; opacity: .35; transition: opacity .4s ease; }
.knowledge-stop.is-current { opacity: 1; }
.knowledge-stop button { display: flex; flex-direction: column; align-items: flex-start; box-sizing: border-box; width: 100%; text-align: left; gap: 14px; padding: 18px 8px; margin: 0; color: var(--ink); background: transparent; font: inherit; font-size: clamp(19px, 1.7vw, 24px); line-height: 1.4; font-weight: 500; }
.knowledge-stop button::after { border: 0; }
.knowledge-stop button > text:first-child { font-size: clamp(15px, 1.2vw, 17px); line-height: 1.2; font-weight: 600; color: var(--blue); }
.knowledge-preview { position: sticky; top: 125px; min-width: 0; }
.knowledge-stack { margin: 0; }
.knowledge-book .book-current { transform: none; }
.knowledge-book .book-next, .knowledge-book .book-third, .knowledge-book .book-hidden { transform: translateY(18px); opacity: 0; visibility: hidden; }
.knowledge-book .book-feature-page { background: var(--home-canvas); }
.feature-stage { overflow: hidden; padding: 20px 0 0; touch-action: pan-y; }
.feature-deck { width: 60%; transform-style: preserve-3d; perspective: 4800px; }
.feature-deck::before { display: none; }
.feature-card { transition: box-shadow .3s ease; background: var(--home-canvas); color: var(--ink); border-color: var(--blue-line); }
.feature-card:not(.is-active) .feature-body, .feature-card:not(.is-active) .feature-foot, .feature-card:not(.is-active) .feature-index { opacity: 1; }
.feature-card.is-next, .feature-card.is-prev { filter: none; }
.feature-card.flow-current { border-color: var(--blue); }
@media (max-width: 760px) {
 .knowledge-book { display: block; }
 .knowledge-preview { position: relative; top: auto; }
 .knowledge-rail { display: flex; overflow-x: auto; padding: 0; gap: 18px; scroll-snap-type: x proximity; }
 .knowledge-progress { display: none; }
 .knowledge-stop { min-height: 82px; flex: 0 0 auto; scroll-snap-align: center; }
 .knowledge-stop button { flex-direction: row; align-items: center; width: auto; gap: 10px; padding: 16px 8px; font-size: 18px; }
 .knowledge-stop button > text:first-child { font-size: 14px; }
 .feature-deck { width: 76%; }
 .recent-section .note { display: grid; grid-template-columns: 22px 32px minmax(0,1fr) 16px; column-gap: 9px; row-gap: 12px; }
 .recent-section .note-mark { width: 32px; height: 40px; }
 .recent-section .note-main { min-width: 0; }
 .recent-section .note .note-actions-slot { grid-column: 3; grid-row: 2; justify-content: flex-end; flex-wrap: wrap; }
 .recent-section .note-arrow { grid-column: 4; grid-row: 1; }
 .note-title { white-space: normal; overflow-wrap: anywhere; }
 .note-meta { overflow-wrap: anywhere; }
 .section-head { gap: 14px; flex-wrap: wrap; }
 .book-dots { max-width: 100%; flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) { .knowledge-progress > view, .knowledge-stop { transition: none; } }
.page-home .feature-title { color: color-mix(in srgb, var(--blue) var(--flow-focus, 100%), var(--ink)); }
.page-home .feature-card { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--blue) var(--flow-focus, 100%), var(--home-frame-line)); }
.page-home .feature-card-art { opacity: calc(.4 + var(--flow-energy, 1) * .3); }
.note-actions-slot { gap: 8px; }
.note-card-preview { display: inline-flex; align-items: center; justify-content: center; margin: 0; padding: 9px 12px; min-height: 40px; background: var(--home-canvas); color: var(--muted); border: 1px solid var(--line-strong); border-radius: 9px; font-family: inherit; font-size: 12px; line-height: 18px; white-space: nowrap; }
.note-card-preview::after { border: 0; }
.recent-section .note.is-stack-selected { position:relative;box-shadow:none; }
.recent-section .note.is-stack-selected::before{content:'';position:absolute;left:0;top:10px;bottom:10px;width:3px;border-radius:3px;background:var(--blue);pointer-events:none}
.note.is-stack-selected .note-card-preview { color: var(--blue); border-color: var(--blue); }
.lab-index{display:flex;flex-direction:column;align-items:flex-start;gap:6px}
.serial-label{font:600 8px/1.2 var(--font-mono);letter-spacing:.12em;color:var(--muted)}
.serial-value{position:relative;display:inline-block;font:500 25px/1 var(--font-display);letter-spacing:-.07em;font-variant-numeric:tabular-nums;color:var(--muted);-webkit-text-stroke:0}
.serial-value::before,.serial-value::after{content:attr(data-number);position:absolute;inset:0;opacity:0;pointer-events:none;background:linear-gradient(110deg,var(--hero-bands-b),var(--blue),var(--hero-bands-c));background-clip:text;-webkit-background-clip:text;color:transparent;transition:transform .24s ease,opacity .18s ease}
.serial-value::before{clip-path:inset(0 0 calc(66.666% + .35px) 0)}
.serial-value::after{clip-path:inset(calc(66.666% + .35px) 0 0 0)}
.serial-digit{display:block;transition:transform .24s ease}
.lab-card:hover .serial-digit,.lab-card:focus-within .serial-digit{clip-path:inset(calc(33.333% + .35px) 0 calc(33.333% + .35px) 0);background:linear-gradient(110deg,var(--hero-bands-b),var(--blue),var(--hero-bands-c));background-clip:text;-webkit-background-clip:text;color:transparent;transform:translateX(1px)}
.lab-card:hover .serial-value::before,.lab-card:focus-within .serial-value::before{opacity:1;transform:translateX(-2px)}
.lab-card:hover .serial-value::after,.lab-card:focus-within .serial-value::after{opacity:1;transform:translateX(-1px)}
@media(prefers-reduced-motion:reduce){.serial-value::before,.serial-value::after,.serial-digit{transition:none}}
.hero-title{display:flex;align-items:flex-start;gap:clamp(10px,1.4vw,18px)}
.hero-title :deep(.hero-wordmark){flex:1;min-width:0;width:auto}
.hero-title .hero-ring{flex:0 0 9%;width:9%;margin:0;align-self:flex-start}
.hero-ring.is-awaiting-opening{opacity:0}
.hero-lower-scene{position:relative;display:flow-root}
.hero-lower-scene :deep(.handwritten-intro){position:relative;z-index:1}
.hero-intro-copy{margin-top:clamp(36px,5vw,64px)}
.hero-intro-copy>.title-english{margin-top:0;font-size:calc(var(--type-h2-size) - 4px)}
.intro-pink{color:#e64d83}.intro-amber{color:#f6a526}
.hero-action-scene{--hero-cta-gap:clamp(32px,4vw,56px);position:relative;margin-top:var(--hero-cta-gap);padding:0 0 64px;clip-path:inset(0 -100vw -1200px -100vw)}
.hero-action-scene .hero-actions{position:relative;z-index:1;margin-top:0}
.hero-bands-anchor{position:relative;height:0;margin-top:var(--hero-cta-gap)}
.hero-bands-soft{position:absolute;top:0;left:50%;width:100vw;height:900px;transform:translateX(-50%);pointer-events:none;-webkit-mask-image:linear-gradient(180deg,transparent,#000 110px,#000 65%,transparent);mask-image:linear-gradient(180deg,transparent,#000 110px,#000 65%,transparent)}
.hero-bands-soft>.hero-bands{inset:-30px;filter:blur(24px);opacity:.6}
@media(max-width:700px){.hero-title .hero-ring{flex-basis:14%;width:14%}}
@media(max-width:600px){.hero-intro-copy>.title-english{font-size:min(calc(var(--type-h2-size) - 4px),5vw)}}
</style>
