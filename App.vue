<script>
import { initTheme } from './src/theme.js'
import { ensureNotesLoaded } from './src/core/notesStore.js'

export default {
	onLaunch() {
		initTheme()
		// 提前预热 IndexedDB → 内存副本，页面首屏就不用各自等数据
		ensureNotesLoaded().catch(error => {
			console.warn('[app] 笔记初始化失败', error)
		})
		console.log('知序 · 笔记管理系统启动')
	}
}
</script>

<style>
/* JetBrains Mono（SIL OFL 1.1，见 static/fonts/OFL.txt） */
@font-face {
	font-family: "JetBrains Mono";
	src: url("/static/fonts/JetBrainsMono-Regular.woff2") format("woff2");
	font-weight: 400;
	font-style: normal;
	font-display: swap;
}

@font-face {
	font-family: "JetBrains Mono";
	src: url("/static/fonts/JetBrainsMono-Medium.woff2") format("woff2");
	font-weight: 500;
	font-style: normal;
	font-display: swap;
}

@font-face {
	font-family: "JetBrains Mono";
	src: url("/static/fonts/JetBrainsMono-Bold.woff2") format("woff2");
	font-weight: 700;
	font-style: normal;
	font-display: swap;
}

/*
 * 知序 · 全局设计系统
 *
 * 视觉基调参考 ThreeUI：纸感底色、发丝线、小圆角、等宽小字与留白。
 * 在纸感黑白基底上，强调色向 JetBrains 对齐：
 *   - 浅色主强调 #6B57FF（官网浅色主色），辅助蓝 #007DFE；
 *   - 深色主强调 #8473FF（官网深色主色），辅助蓝 #007DFE；
 *   - 品牌渐变 #FF9419 → #FF021D → #E600FF 只做细线点缀。
 */

page {
	/* 纸张与文字：白天保持蓝 / 黑 / 白 */
	--page: #ececea;
	--paper: #f7f7f5;
	--card: #fdfdfc;
	--ink: #19191c;
	--ink-2: #3a3a40;
	--muted: #6e6e75;
	--faint: #8c8c93;

	/* 发丝线 */
	--line: rgba(25, 25, 28, 0.08);
	--line-strong: rgba(25, 25, 28, 0.18);

	/* 主色：JetBrains 蓝紫 + 产品蓝 */
	--blue: #6b57ff;
	--blue-bright: #007dfe;
	--blue-wash: #efecff;

	/* 状态与点缀 */
	--moss: #00d886;
	--clay: #fe2857;
	--coral: #fe2857;
	--gold: #f89e07;

	/* 反色填充：纸感黑白按钮 */
	--fill: #121211;
	--onfill: #f7f7f5;
	--on-dark: #f7f7f5;

	/* ThreeUI 尺度的小圆角 */
	--r-sm: 4px;
	--r-md: 8px;
	--r-lg: 14px;

	/* 双层框轮廓：外框蓝紫，内框白色高光 */
	--frame: rgba(107, 87, 255, 0.14);
	--frame-strong: rgba(0, 125, 254, 0.22);
	--frame-inner: rgba(255, 255, 255, 0.85);

	/* 分层阴影：环境光 + 接触阴影 + 顶部高光 + 底部暗边 */
	--shadow-xs: 0 1px 2px rgba(25, 25, 28, 0.05), 0 6px 16px -10px rgba(25, 25, 28, 0.2);
	--shadow-sm: 0 1px 2px rgba(25, 25, 28, 0.05), 0 10px 24px -16px rgba(25, 25, 28, 0.26);
	--shadow-md: 0 1px 2px rgba(25, 25, 28, 0.05), 0 18px 36px -20px rgba(25, 25, 28, 0.28), 0 36px 72px -48px rgba(107, 87, 255, 0.25);
	--shadow-lg: 0 2px 4px rgba(25, 25, 28, 0.05), 0 28px 56px -26px rgba(25, 25, 28, 0.32), 0 56px 112px -64px rgba(107, 87, 255, 0.3);
	--edge-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.95), inset 0 0 0 1px var(--frame-inner), inset 0 -1px 0 rgba(25, 25, 28, 0.04);
	--shadow-color: rgba(25, 25, 28, 0.55);
	--blue-glow: rgba(107, 87, 255, 0.32);

	/* 表面材质：浅色纸张 / 深色夜纸共用一套变量 */
	--surface-top: rgba(255, 255, 255, 0.98);
	--surface-bottom: rgba(250, 250, 248, 0.96);
	--surface-border: var(--frame);
	--surface-highlight: rgba(255, 255, 255, 0.95);
	--panel-top: rgba(255, 255, 255, 0.96);
	--panel-bottom: rgba(250, 250, 248, 0.98);
	--stack-top: rgba(255, 255, 255, 0.72);
	--stack-bottom: rgba(236, 238, 242, 0.55);
	--tint-top: #efecff;
	--tint-bottom: #e6f2ff;
	--tint-soft-top: #f3f0ff;
	--tint-soft-bottom: #eaf4ff;
	--chip-top: rgba(107, 87, 255, 0.1);
	--chip-bottom: rgba(0, 125, 254, 0.06);
	--glass-bg: rgba(247, 247, 245, 0.78);
	--glass-border: rgba(255, 255, 255, 0.7);
	--hover: rgba(25, 25, 28, 0.03);
	--hover-strong: rgba(25, 25, 28, 0.045);

	/* 黑白主按钮 + 蓝紫强调 */
	--fill-top: #2a2a27;
	--fill-bottom: #121211;
	--fill-top-hover: #1c1c1a;
	--fill-bottom-hover: #060606;
	--btn-edge: rgba(255, 255, 255, 0.16);
	--btn-edge-hover: rgba(255, 255, 255, 0.18);
	--seal-top: #6b57ff;
	--seal-mid: #4c3ad6;
	--seal-bottom: #007dfe;
	--nav-active-top: rgba(107, 87, 255, 0.14);
	--nav-active-bottom: rgba(107, 87, 255, 0.07);
	--orb: rgba(107, 87, 255, 0.14);

	/* 黑卡 + 深蓝横幅，蓝紫光晕 */
	--feature-bg: linear-gradient(180deg, #121211 0%, #0b0b0e 100%);
	--feature-glow: rgba(107, 87, 255, 0.45);
	--feature-border: rgba(255, 255, 255, 0.12);
	--banner-bg: linear-gradient(180deg, #1e3a8a 0%, #0f1f4d 100%);
	--banner-glow: rgba(107, 87, 255, 0.35);
	--blue-line: rgba(107, 87, 255, 0.26);
	--jet-brand: linear-gradient(90deg, #ff9419 0%, #ff021d 48%, #e600ff 100%);

	/* 页面背景填充色带 + 螺旋书页花瓣块 */
	--geo-grad: linear-gradient(135deg, rgba(107, 87, 255, 0.55), rgba(0, 125, 254, 0.35) 55%, rgba(203, 0, 243, 0.25));

	/* 字体：JetBrains Sans / Inter，数字与标签用 JetBrains Mono */
	--font-display: "JetBrains Sans", "Inter", "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif;
	--font-sans: "JetBrains Sans", "Inter", "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
	--font-mono: "JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace;

	background-color: var(--page);
	color: var(--ink);
	font-family: var(--font-sans);
	font-size: 15px;
	line-height: 1.6;
	font-feature-settings: "kern" 1, "liga" 1, "calt" 1;
	-webkit-font-smoothing: antialiased;
	text-rendering: optimizeLegibility;
}

view,
text,
scroll-view,
input,
textarea,
button {
	box-sizing: border-box;
}

text {
	font-family: inherit;
}

/* 清掉 uni-app 默认按钮外观，按钮样式统一由 .btn 接管 */
button {
	margin: 0;
	padding: 0;
	background: transparent;
	border: 0;
	border-radius: 0;
	font-family: inherit;
	line-height: inherit;
}

button::after {
	border: 0;
}

/* 页面容器：用大半径柔光做环境光，让纸面有前后层次 */
.page {
	position: relative;
	isolation: isolate;
	min-height: 100vh;
	padding-bottom: 96px;
	color: var(--ink);
	background-color: var(--page);
	background-image:
		radial-gradient(1200px 700px at 12% -10%, rgba(255, 255, 255, 0.95), rgba(255, 255, 255, 0) 60%),
		radial-gradient(900px 600px at 100% 0%, rgba(107, 87, 255, 0.06), rgba(107, 87, 255, 0) 55%),
		radial-gradient(800px 500px at 50% 108%, rgba(0, 125, 254, 0.05), rgba(0, 125, 254, 0) 60%);
}

/* 每个页面右上角的大色块：与首页同一套填充色带，不用细线稿 */
.page::before {
	content: "";
	position: fixed;
	top: 80px;
	right: 0;
	z-index: -1;
	width: min(680px, 58vw);
	height: min(560px, 48vw);
	background: var(--geo-grad);
	-webkit-mask-image: url("/static/hero-bands.svg");
	-webkit-mask-repeat: no-repeat;
	-webkit-mask-position: right top;
	-webkit-mask-size: cover;
	mask-image: url("/static/hero-bands.svg");
	mask-repeat: no-repeat;
	mask-position: right top;
	mask-size: cover;
	opacity: 0.36;
	pointer-events: none;
}

.page-home::before {
	display: none;
}

.page.theme-dark::before {
	opacity: 0.44;
}

@media (max-width: 899px) {
	.page::before {
		top: 60px;
		width: 300px;
		height: 240px;
		opacity: 0.24;
	}

	.page.theme-dark::before {
		opacity: 0.34;
	}
}

/* 纸面颗粒：给大面积渐变、阴影和框线增加纸 / 墨的细纹 */
.page::after {
	content: "";
	position: fixed;
	inset: 0;
	z-index: 5;
	pointer-events: none;
	opacity: 0.045;
	mix-blend-mode: multiply;
	background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
	background-size: 120px 120px;
}

.page.theme-dark::after {
	opacity: 0.06;
	mix-blend-mode: screen;
}

/* 双层框轮廓：外框 + 内缩 3px 的第二道紫线 */
.note-card,
.post,
.profile,
.article,
.sheet,
.search-card,
.index-card,
.ai-strip,
.group-card,
.btn-ghost {
	outline: 1px solid var(--frame);
	outline-offset: -3px;
}

/* 不支持 mask-image 的旧 WebView 直接隐藏几何层，避免变成色块 */
@supports not ((mask-image: url("/static/hero-bands.svg")) or (-webkit-mask-image: url("/static/hero-bands.svg"))) {
	.page::before,
	.hero-bands {
		display: none;
	}
}

/*
 * 黑紫梅红：底色压到近黑，卡片紫黑，强调用梅红 / 品红。
 * 页面不再整体亮紫，只保留小面积紫黑与梅红光。
 */
.page.theme-dark {
	--page: #0b0910;
	--paper: #120e18;
	--card: #1a1322;
	--ink: #f5f1f8;
	--ink-2: #d8cce3;
	--muted: #a994b8;
	--faint: #9a85a8;
	--line: rgba(255, 255, 255, 0.08);
	--line-strong: rgba(255, 255, 255, 0.18);
	--blue: #e0709f;
	--blue-bright: #cb00f3;
	--blue-wash: rgba(163, 27, 82, 0.16);
	--moss: #00d886;
	--clay: #e0709f;
	--coral: #e0709f;
	--fill: #f3f3f1;
	--onfill: #0b0910;
	--shadow-color: rgba(0, 0, 0, 0.9);
	--blue-glow: rgba(163, 27, 82, 0.35);
	--frame: rgba(163, 27, 82, 0.34);
	--frame-strong: rgba(203, 0, 243, 0.36);
	--frame-inner: rgba(255, 255, 255, 0.06);
	--shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.5), 0 6px 16px -10px rgba(0, 0, 0, 0.8);
	--shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.55), 0 10px 24px -16px rgba(0, 0, 0, 0.85);
	--shadow-md: 0 1px 2px rgba(0, 0, 0, 0.6), 0 18px 36px -20px rgba(0, 0, 0, 0.85), 0 36px 72px -48px rgba(0, 0, 0, 0.95), 0 0 42px rgba(163, 27, 82, 0.12);
	--shadow-lg: 0 2px 4px rgba(0, 0, 0, 0.6), 0 28px 56px -26px rgba(0, 0, 0, 0.9), 0 56px 112px -64px rgba(0, 0, 0, 0.95), 0 0 56px rgba(163, 27, 82, 0.16);
	--edge-highlight: inset 0 1px 0 rgba(255, 255, 255, 0.07), inset 0 0 0 1px var(--frame-inner), inset 0 -1px 0 rgba(0, 0, 0, 0.5);
	--surface-top: #22182e;
	--surface-bottom: #1a1322;
	--surface-border: var(--frame);
	--surface-highlight: rgba(255, 255, 255, 0.06);
	--panel-top: #241a30;
	--panel-bottom: #1a1322;
	--stack-top: #2a1f38;
	--stack-bottom: #1f1728;
	--tint-top: #321a3e;
	--tint-bottom: #3b0a2a;
	--tint-soft-top: #261a30;
	--tint-soft-bottom: #2a1a34;
	--chip-top: rgba(163, 27, 82, 0.22);
	--chip-bottom: rgba(203, 0, 243, 0.12);
	--glass-bg: rgba(11, 9, 16, 0.85);
	--glass-border: rgba(163, 27, 82, 0.22);
	--hover: rgba(255, 255, 255, 0.04);
	--hover-strong: rgba(255, 255, 255, 0.07);
	--fill-top: #f4f4f2;
	--fill-bottom: #d9d9d6;
	--fill-top-hover: #ffffff;
	--fill-bottom-hover: #e8e8e6;
	--btn-edge: rgba(255, 255, 255, 0.8);
	--btn-edge-hover: rgba(255, 255, 255, 0.95);
	--seal-top: #5b0f3a;
	--seal-mid: #a31b52;
	--seal-bottom: #cb00f3;
	--nav-active-top: rgba(163, 27, 82, 0.22);
	--nav-active-bottom: rgba(163, 27, 82, 0.1);
	--orb: rgba(163, 27, 82, 0.18);
	--feature-bg: linear-gradient(135deg, #1a0b2e 0%, #2a0f3b 55%, #3b0a2a 100%);
	--feature-glow: rgba(163, 27, 82, 0.4);
	--feature-border: rgba(255, 255, 255, 0.12);
	--banner-bg: linear-gradient(135deg, #1a0b2e 0%, #2a0f3b 55%, #3b0a2a 100%);
	--banner-glow: rgba(163, 27, 82, 0.35);
	--blue-line: rgba(163, 27, 82, 0.35);
	--geo-grad: linear-gradient(135deg, rgba(203, 0, 243, 0.62), rgba(163, 27, 82, 0.55) 55%, rgba(255, 49, 140, 0.38));
	background-color: var(--page);
	background-image:
		radial-gradient(1200px 700px at 12% -10%, rgba(163, 27, 82, 0.12), rgba(163, 27, 82, 0) 60%),
		radial-gradient(900px 600px at 100% 0%, rgba(71, 0, 158, 0.22), rgba(71, 0, 158, 0) 55%),
		linear-gradient(160deg, #0b0910 0%, #120e18 40%, #1a0b2e 70%, #0a0710 100%);
}

::selection {
	background: rgba(107, 87, 255, 0.18);
	color: var(--ink);
}

.page.theme-dark ::selection {
	background: rgba(163, 27, 82, 0.3);
	color: var(--ink);
}

.shell {
	width: 100%;
	max-width: 1120px;
	margin: 0 auto;
	padding: 0 28px;
}

/* 章节眉题、序号、元信息统一使用等宽小字 */
.eyebrow {
	display: block;
	font-family: var(--font-mono);
	font-size: 10px;
	line-height: 1.4;
	letter-spacing: 0.18em;
	text-transform: uppercase;
	font-variant-numeric: tabular-nums;
	color: var(--faint);
}

/* 通用按钮 */
.btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 46px;
	padding: 0 20px;
	border: 1px solid transparent;
	border-radius: var(--r-md);
	font-size: 13px;
	font-weight: 500;
	letter-spacing: 0.02em;
	cursor: pointer;
	transition: background 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease, transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
}

.btn-primary {
	background: linear-gradient(180deg, var(--fill-top) 0%, var(--fill-bottom) 100%);
	color: var(--onfill);
	box-shadow:
		inset 0 1px 0 var(--btn-edge),
		0 0 0 1px var(--frame-strong),
		0 1px 2px var(--shadow-color),
		0 10px 24px -12px var(--shadow-color);
}

.btn-ghost {
	background: linear-gradient(180deg, var(--surface-top) 0%, var(--surface-bottom) 100%);
	border-color: var(--line-strong);
	color: var(--ink);
	box-shadow: var(--shadow-xs), var(--edge-highlight);
}

.btn-block {
	width: 100%;
}

@media (hover: hover) {
	.btn-primary:hover {
		background: linear-gradient(180deg, var(--fill-top-hover) 0%, var(--fill-bottom-hover) 100%);
		transform: translateY(-1px);
		box-shadow:
			inset 0 1px 0 var(--btn-edge-hover),
			0 0 0 1px var(--frame-strong),
			0 2px 4px var(--shadow-color),
			0 16px 32px -14px var(--shadow-color);
	}

	.btn-ghost:hover {
		background: var(--card);
		transform: translateY(-1px);
		box-shadow: var(--shadow-sm), var(--edge-highlight);
	}
}

@media (prefers-reduced-motion: reduce) {
	.btn,
	.feature,
	.note-card,
	.post,
	.search-card,
	.profile,
	.sheet,
	.article,
	.note,
	.row {
		transition: none !important;
	}

	.feature:hover,
	.note-card:hover,
	.post:hover,
	.search-card:hover {
		transform: none !important;
	}
}

@media (max-width: 899px) {
	.shell {
		padding: 0 20px;
	}
}

/*
 * 桌面端隐藏原生 tabBar，改用页头导航；
 * 移动端保留 tabBar，保证单手可达。
 */
@media (min-width: 900px) {
	uni-tabbar.uni-tabbar-bottom {
		display: none !important;
	}
}
</style>
