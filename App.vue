<script>
import { evaluateAutoTheme, initTheme } from './src/theme.js'
import { initPalette } from './src/core/palette.js'
import { ensureNotesLoaded } from './src/core/notesStore.js'
import { initPointerEffects, pausePointerEffects, resumePointerEffects } from './src/core/pointerEffects.js'

export default {
	onLaunch() {
		// 先恢复换肤配色，再应用深浅主题，tabBar 强调色才会跟着当前配色
		initPalette()
		initTheme()
		initPointerEffects()

		// 二维码分享页只读 URL 里的内容，不预热本地库，避免在 B 的设备上写入示例笔记
		const isShareView =
			typeof window !== 'undefined' &&
			window.location &&
			String(window.location.hash || '').includes('/pages/share-view/share-view')

		if (!isShareView) {
			// 提前预热 IndexedDB → 内存副本，页面首屏就不用各自等数据
			ensureNotesLoaded().catch(error => {
				console.warn('[app] 笔记初始化失败', error)
			})
		}

		console.log('知序 · 笔记管理系统启动')
	},

	onShow() {
		// 回到前台时重新评估夜间 / 低电量规则，覆盖后台过夜的情况
		evaluateAutoTheme()
		resumePointerEffects()
	},

	onHide() {
		pausePointerEffects()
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

/*
 * 换肤过渡：把颜色变量注册成可插值的 <color>，
 * 自动轮播时由 CSS 在 20 秒内连续插值，页面始终处于缓慢渐变中。
 */
@property --page { syntax: "<color>"; inherits: true; initial-value: #ececea; }
@property --paper { syntax: "<color>"; inherits: true; initial-value: #f7f7f5; }
@property --card { syntax: "<color>"; inherits: true; initial-value: #fdfdfc; }
@property --ink { syntax: "<color>"; inherits: true; initial-value: #19191c; }
@property --ink-2 { syntax: "<color>"; inherits: true; initial-value: #3a3a40; }
@property --muted { syntax: "<color>"; inherits: true; initial-value: #6e6e75; }
@property --faint { syntax: "<color>"; inherits: true; initial-value: #8c8c93; }
@property --line { syntax: "<color>"; inherits: true; initial-value: rgba(25, 25, 28, 0.08); }
@property --line-strong { syntax: "<color>"; inherits: true; initial-value: rgba(25, 25, 28, 0.18); }
@property --fill { syntax: "<color>"; inherits: true; initial-value: #121211; }
@property --onfill { syntax: "<color>"; inherits: true; initial-value: #f7f7f5; }
@property --shadow-color { syntax: "<color>"; inherits: true; initial-value: rgba(25, 25, 28, 0.55); }
@property --surface-top { syntax: "<color>"; inherits: true; initial-value: rgba(255, 255, 255, 0.98); }
@property --surface-bottom { syntax: "<color>"; inherits: true; initial-value: rgba(250, 250, 248, 0.96); }
@property --panel-top { syntax: "<color>"; inherits: true; initial-value: rgba(255, 255, 255, 0.96); }
@property --panel-bottom { syntax: "<color>"; inherits: true; initial-value: rgba(250, 250, 248, 0.98); }
@property --stack-top { syntax: "<color>"; inherits: true; initial-value: rgba(255, 255, 255, 0.72); }
@property --stack-bottom { syntax: "<color>"; inherits: true; initial-value: rgba(236, 238, 242, 0.55); }
@property --blue { syntax: "<color>"; inherits: true; initial-value: #6b57ff; }
@property --blue-bright { syntax: "<color>"; inherits: true; initial-value: #007dfe; }
@property --blue-wash { syntax: "<color>"; inherits: true; initial-value: #efecff; }
@property --frame { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.14); }
@property --frame-strong { syntax: "<color>"; inherits: true; initial-value: rgba(0, 125, 254, 0.22); }
@property --tint-top { syntax: "<color>"; inherits: true; initial-value: #efecff; }
@property --tint-bottom { syntax: "<color>"; inherits: true; initial-value: #e6f2ff; }
@property --tint-soft-top { syntax: "<color>"; inherits: true; initial-value: #f3f0ff; }
@property --tint-soft-bottom { syntax: "<color>"; inherits: true; initial-value: #eaf4ff; }
@property --chip-top { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.1); }
@property --chip-bottom { syntax: "<color>"; inherits: true; initial-value: rgba(0, 125, 254, 0.06); }
@property --seal-top { syntax: "<color>"; inherits: true; initial-value: #6b57ff; }
@property --seal-mid { syntax: "<color>"; inherits: true; initial-value: #4c3ad6; }
@property --seal-bottom { syntax: "<color>"; inherits: true; initial-value: #007dfe; }
@property --nav-active-top { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.14); }
@property --nav-active-bottom { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.07); }
@property --orb { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.14); }
@property --blue-line { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.26); }
@property --blue-glow { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.32); }
@property --feature-glow { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.45); }
@property --banner-glow { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.35); }
@property --glass-bg { syntax: "<color>"; inherits: true; initial-value: rgba(247, 247, 245, 0.78); }
@property --glass-border { syntax: "<color>"; inherits: true; initial-value: rgba(255, 255, 255, 0.7); }
@property --hero-a { syntax: "<color>"; inherits: true; initial-value: #0b1530; }
@property --hero-b { syntax: "<color>"; inherits: true; initial-value: #1e3a8a; }
@property --hero-c { syntax: "<color>"; inherits: true; initial-value: #6b57ff; }
@property --hero-bands-a { syntax: "<color>"; inherits: true; initial-value: #6b57ff; }
@property --hero-bands-b { syntax: "<color>"; inherits: true; initial-value: #007dfe; }
@property --hero-bands-c { syntax: "<color>"; inherits: true; initial-value: #8be9fd; }
@property --hero-bands-d { syntax: "<color>"; inherits: true; initial-value: #e0f7ff; }
@property --card1-a { syntax: "<color>"; inherits: true; initial-value: #121211; }
@property --card1-b { syntax: "<color>"; inherits: true; initial-value: #1e3a8a; }
@property --card2-a { syntax: "<color>"; inherits: true; initial-value: #121211; }
@property --card2-b { syntax: "<color>"; inherits: true; initial-value: #6b57ff; }
@property --card3-a { syntax: "<color>"; inherits: true; initial-value: #0f1f4d; }
@property --card3-b { syntax: "<color>"; inherits: true; initial-value: #007dfe; }
@property --geo-a { syntax: "<color>"; inherits: true; initial-value: rgba(107, 87, 255, 0.55); }
@property --geo-b { syntax: "<color>"; inherits: true; initial-value: rgba(0, 125, 254, 0.35); }
@property --geo-c { syntax: "<color>"; inherits: true; initial-value: rgba(203, 0, 243, 0.25); }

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

	/* 页面背景色带 / 首页大色块 / 3D 卡片：拆成颜色变量，换肤时可插值 */
	--geo-a: rgba(107, 87, 255, 0.55);
	--geo-b: rgba(0, 125, 254, 0.35);
	--geo-c: rgba(203, 0, 243, 0.25);
	--hero-a: #0b1530;
	--hero-b: #1e3a8a;
	--hero-c: #6b57ff;
	--hero-bands-a: #6b57ff;
	--hero-bands-b: #007dfe;
	--hero-bands-c: #8be9fd;
	--hero-bands-d: #e0f7ff;
	--card1-a: #121211;
	--card1-b: #1e3a8a;
	--card2-a: #121211;
	--card2-b: #6b57ff;
	--card3-a: #0f1f4d;
	--card3-b: #007dfe;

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
		radial-gradient(900px 600px at 100% 0%, var(--chip-top), rgba(0, 0, 0, 0) 55%),
		radial-gradient(800px 500px at 50% 108%, var(--chip-bottom), rgba(0, 0, 0, 0) 60%);

	/* 手动切色用 1.2s；自动轮播时由 html.zhixu-auto-palette 拉到 20s */
	--palette-fade: 1.2s;
	transition-property: --page, --paper, --card, --ink, --ink-2, --muted, --faint,
		--line, --line-strong, --fill, --onfill, --shadow-color,
		--surface-top, --surface-bottom, --panel-top, --panel-bottom, --stack-top, --stack-bottom,
		--blue, --blue-bright, --blue-wash, --frame, --frame-strong,
		--tint-top, --tint-bottom, --tint-soft-top, --tint-soft-bottom,
		--chip-top, --chip-bottom, --seal-top, --seal-mid, --seal-bottom,
		--nav-active-top, --nav-active-bottom, --orb, --blue-line, --blue-glow,
		--feature-glow, --banner-glow, --glass-bg, --glass-border,
		--hero-a, --hero-b, --hero-c,
		--hero-bands-a, --hero-bands-b, --hero-bands-c, --hero-bands-d,
		--card1-a, --card1-b, --card2-a, --card2-b, --card3-a, --card3-b,
		--geo-a, --geo-b, --geo-c;
	transition-duration: var(--palette-fade, 1.2s);
	transition-timing-function: linear;
}

/* 自动轮播：每次换色用 20 秒缓慢插值，与轮播间隔一致 */
html.zhixu-auto-palette .page {
	--palette-fade: 20s;
}

/* 手动切换深浅主题时临时改用短过渡，避免深色切换也等 20 秒 */
html.zhixu-theme-switching .page {
	--palette-fade: 0.6s;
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
	background: linear-gradient(135deg, var(--geo-a) 0%, var(--geo-b) 55%, var(--geo-c) 100%);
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
	transform-origin: 80% 20%;
	animation: page-geometry-tide 18s ease-in-out infinite alternate;
}

@keyframes page-geometry-tide {
	from { translate: 10px -18px; rotate: -7deg; scale: 1; }
	to { translate: -50px 42px; rotate: 9deg; scale: 1.17; }
}

html.zhixu-motion-paused .page::before,
html.zhixu-motion-paused .geometry-piece,
html.zhixu-motion-paused .home-geometry-rail,
html.zhixu-motion-paused .home-left-fold,
html.zhixu-motion-paused .hero-bands,
html.zhixu-motion-paused .geometry-crossflow,
html.zhixu-motion-paused .geometry-afterword {
	animation-play-state: paused !important;
}

@media (prefers-reduced-motion: reduce) {
	.page::before { animation: none; }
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
	--geo-a: rgba(203, 0, 243, 0.62);
	--geo-b: rgba(163, 27, 82, 0.55);
	--geo-c: rgba(255, 49, 140, 0.38);
	--hero-a: #0b0910;
	--hero-b: #1a0b2e;
	--hero-c: #3b0a2a;
	--hero-bands-a: #47009e;
	--hero-bands-b: #a31b52;
	--hero-bands-c: #e8452c;
	--hero-bands-d: #f89e07;
	--card1-a: #1a0b2e;
	--card1-b: #3b0a2a;
	--card2-a: #2a0f3b;
	--card2-b: #a31b52;
	--card3-a: #1a0b2e;
	--card3-b: #47009e;
	background-color: var(--page);
	background-image:
		radial-gradient(1200px 700px at 12% -10%, var(--orb), rgba(0, 0, 0, 0) 60%),
		radial-gradient(900px 600px at 100% 0%, var(--blue-wash), rgba(0, 0, 0, 0) 55%),
		linear-gradient(160deg, var(--page) 0%, var(--paper) 40%, var(--card) 70%, var(--page) 100%);
}

/*
 * 知识换肤 · 四套配色
 * 由 src/core/palette.js 按笔记关键词自动选择，也可在「我的 → 知识换肤」手动指定。
 * palette-indigo 沿用上面的默认蓝紫，不单独覆盖；
 * 其余三套只覆盖强调色、浅底、框线、光晕与首页大色块，纸感 / 圆角 / 阴影结构不变。
 */

.page.palette-moss {
	--blue: #198754;
	--blue-bright: #0d7a68;
	--blue-wash: #e8f5ee;
	--frame: rgba(25, 135, 84, 0.16);
	--frame-strong: rgba(13, 122, 104, 0.26);
	--tint-top: #e9f6ee;
	--tint-bottom: #e2f3f1;
	--tint-soft-top: #eef8f1;
	--tint-soft-bottom: #e6f4f2;
	--chip-top: rgba(25, 135, 84, 0.1);
	--chip-bottom: rgba(13, 122, 104, 0.06);
	--seal-top: #2f9e6b;
	--seal-mid: #198754;
	--seal-bottom: #0d7a68;
	--nav-active-top: rgba(25, 135, 84, 0.14);
	--nav-active-bottom: rgba(25, 135, 84, 0.07);
	--orb: rgba(25, 135, 84, 0.14);
	--blue-line: rgba(25, 135, 84, 0.26);
	--blue-glow: rgba(25, 135, 84, 0.3);
	--geo-a: rgba(25, 135, 84, 0.5);
	--geo-b: rgba(19, 166, 130, 0.35);
	--geo-c: rgba(240, 235, 25, 0.2);
	--feature-glow: rgba(25, 135, 84, 0.42);
	--banner-bg: linear-gradient(180deg, #0f3d2e 0%, #082a20 100%);
	--banner-glow: rgba(25, 135, 84, 0.35);
	--shadow-md: 0 1px 2px rgba(25, 25, 28, 0.05), 0 18px 36px -20px rgba(25, 25, 28, 0.28), 0 36px 72px -48px rgba(25, 135, 84, 0.24);
	--shadow-lg: 0 2px 4px rgba(25, 25, 28, 0.05), 0 28px 56px -26px rgba(25, 25, 28, 0.32), 0 56px 112px -64px rgba(25, 135, 84, 0.28);
	--hero-a: #06251b;
	--hero-b: #0f4a37;
	--hero-c: #198754;
	--hero-bands-a: #198754;
	--hero-bands-b: #0d9488;
	--hero-bands-c: #86efac;
	--hero-bands-d: #e8fff4;
	--card1-a: #0b1f16;
	--card1-b: #198754;
	--card2-a: #0d2b22;
	--card2-b: #0d9488;
	--card3-a: #14351f;
	--card3-b: #4d7c0f;
}

.page.theme-dark.palette-moss {
	--page: #0a100c;
	--paper: #0d1511;
	--card: #16211b;
	--ink-2: #d3e3d8;
	--muted: #a3b8ab;
	--faint: #8fa597;
	--surface-top: #1a2a21;
	--surface-bottom: #15221b;
	--panel-top: #1c2d24;
	--panel-bottom: #15221b;
	--stack-top: #21352a;
	--stack-bottom: #18281f;
	--glass-bg: rgba(10, 16, 12, 0.85);
	--blue: #66d9a5;
	--blue-bright: #2dd4bf;
	--blue-wash: rgba(25, 135, 84, 0.18);
	--frame: rgba(56, 180, 125, 0.3);
	--frame-strong: rgba(45, 212, 191, 0.34);
	--tint-top: #12291f;
	--tint-bottom: #102620;
	--tint-soft-top: #122220;
	--tint-soft-bottom: #0f2724;
	--chip-top: rgba(25, 135, 84, 0.22);
	--chip-bottom: rgba(45, 212, 191, 0.12);
	--glass-border: rgba(56, 180, 125, 0.22);
	--seal-top: #0f3d2e;
	--seal-mid: #198754;
	--seal-bottom: #2dd4bf;
	--nav-active-top: rgba(25, 135, 84, 0.24);
	--nav-active-bottom: rgba(25, 135, 84, 0.1);
	--orb: rgba(25, 135, 84, 0.2);
	--blue-line: rgba(56, 180, 125, 0.35);
	--blue-glow: rgba(25, 135, 84, 0.38);
	--feature-glow: rgba(25, 135, 84, 0.4);
	--feature-bg: linear-gradient(135deg, #0a1f18 0%, #0f2d22 55%, #103a2a 100%);
	--banner-bg: linear-gradient(135deg, #0a1f18 0%, #0f2d22 55%, #103a2a 100%);
	--banner-glow: rgba(25, 135, 84, 0.35);
	--geo-a: rgba(45, 212, 191, 0.55);
	--geo-b: rgba(25, 135, 84, 0.5);
	--geo-c: rgba(163, 230, 53, 0.28);
	--shadow-md: 0 1px 2px rgba(0, 0, 0, 0.6), 0 18px 36px -20px rgba(0, 0, 0, 0.85), 0 36px 72px -48px rgba(0, 0, 0, 0.95), 0 0 42px rgba(25, 135, 84, 0.12);
	--shadow-lg: 0 2px 4px rgba(0, 0, 0, 0.6), 0 28px 56px -26px rgba(0, 0, 0, 0.9), 0 56px 112px -64px rgba(0, 0, 0, 0.95), 0 0 56px rgba(25, 135, 84, 0.16);
	--hero-a: #050c09;
	--hero-b: #0a1f18;
	--hero-c: #0f3d2e;
	--hero-bands-a: #0f3d2e;
	--hero-bands-b: #198754;
	--hero-bands-c: #2dd4bf;
	--hero-bands-d: #a3e635;
	--card1-a: #0a1f18;
	--card1-b: #0f3d2e;
	--card2-a: #0b231a;
	--card2-b: #198754;
	--card3-a: #0a1f18;
	--card3-b: #0d9488;
}

.page.palette-coral {
	--blue: #c2185b;
	--blue-bright: #e0457b;
	--blue-wash: #fcebf1;
	--frame: rgba(194, 24, 91, 0.14);
	--frame-strong: rgba(224, 69, 123, 0.24);
	--tint-top: #fdeef4;
	--tint-bottom: #fceaf2;
	--tint-soft-top: #fdf1f6;
	--tint-soft-bottom: #fbe9f0;
	--chip-top: rgba(194, 24, 91, 0.1);
	--chip-bottom: rgba(224, 69, 123, 0.06);
	--seal-top: #e0457b;
	--seal-mid: #c2185b;
	--seal-bottom: #8e0e3f;
	--nav-active-top: rgba(194, 24, 91, 0.14);
	--nav-active-bottom: rgba(194, 24, 91, 0.07);
	--orb: rgba(194, 24, 91, 0.14);
	--blue-line: rgba(194, 24, 91, 0.26);
	--blue-glow: rgba(194, 24, 91, 0.3);
	--geo-a: rgba(224, 69, 123, 0.55);
	--geo-b: rgba(194, 24, 91, 0.4);
	--geo-c: rgba(255, 148, 25, 0.25);
	--feature-glow: rgba(194, 24, 91, 0.42);
	--banner-bg: linear-gradient(180deg, #4a1030 0%, #2b0919 100%);
	--banner-glow: rgba(194, 24, 91, 0.35);
	--shadow-md: 0 1px 2px rgba(25, 25, 28, 0.05), 0 18px 36px -20px rgba(25, 25, 28, 0.28), 0 36px 72px -48px rgba(194, 24, 91, 0.22);
	--shadow-lg: 0 2px 4px rgba(25, 25, 28, 0.05), 0 28px 56px -26px rgba(25, 25, 28, 0.32), 0 56px 112px -64px rgba(194, 24, 91, 0.26);
	--hero-a: #2b0919;
	--hero-b: #7a1038;
	--hero-c: #c2185b;
	--hero-bands-a: #c2185b;
	--hero-bands-b: #e0457b;
	--hero-bands-c: #fbbf24;
	--hero-bands-d: #fff1f5;
	--card1-a: #1f0a14;
	--card1-b: #c2185b;
	--card2-a: #33101f;
	--card2-b: #e0457b;
	--card3-a: #2b0a1a;
	--card3-b: #f59e0b;
}

.page.theme-dark.palette-coral {
	--page: #0f0910;
	--paper: #140c13;
	--card: #1f131d;
	--ink-2: #e3cfd9;
	--muted: #bfa2b0;
	--faint: #a78b99;
	--surface-top: #291824;
	--surface-bottom: #1f131d;
	--panel-top: #2c1a27;
	--panel-bottom: #1f131d;
	--stack-top: #32202c;
	--stack-bottom: #241520;
	--glass-bg: rgba(15, 9, 16, 0.85);
	--blue: #f27aa8;
	--blue-bright: #ff4d8d;
	--blue-wash: rgba(194, 24, 91, 0.18);
	--frame: rgba(242, 122, 168, 0.3);
	--frame-strong: rgba(255, 77, 141, 0.34);
	--tint-top: #2a1220;
	--tint-bottom: #33131f;
	--tint-soft-top: #25131c;
	--tint-soft-bottom: #2c1420;
	--chip-top: rgba(194, 24, 91, 0.22);
	--chip-bottom: rgba(255, 77, 141, 0.12);
	--glass-border: rgba(242, 122, 168, 0.22);
	--seal-top: #4a1030;
	--seal-mid: #c2185b;
	--seal-bottom: #ff4d8d;
	--nav-active-top: rgba(194, 24, 91, 0.24);
	--nav-active-bottom: rgba(194, 24, 91, 0.1);
	--orb: rgba(194, 24, 91, 0.2);
	--blue-line: rgba(242, 122, 168, 0.35);
	--blue-glow: rgba(194, 24, 91, 0.38);
	--feature-glow: rgba(194, 24, 91, 0.4);
	--feature-bg: linear-gradient(135deg, #1f0a14 0%, #33101f 55%, #3b0a1e 100%);
	--banner-bg: linear-gradient(135deg, #1f0a14 0%, #33101f 55%, #3b0a1e 100%);
	--banner-glow: rgba(194, 24, 91, 0.35);
	--geo-a: rgba(255, 77, 141, 0.55);
	--geo-b: rgba(194, 24, 91, 0.5);
	--geo-c: rgba(255, 148, 25, 0.28);
	--shadow-md: 0 1px 2px rgba(0, 0, 0, 0.6), 0 18px 36px -20px rgba(0, 0, 0, 0.85), 0 36px 72px -48px rgba(0, 0, 0, 0.95), 0 0 42px rgba(194, 24, 91, 0.12);
	--shadow-lg: 0 2px 4px rgba(0, 0, 0, 0.6), 0 28px 56px -26px rgba(0, 0, 0, 0.9), 0 56px 112px -64px rgba(0, 0, 0, 0.95), 0 0 56px rgba(194, 24, 91, 0.16);
	--hero-a: #0e0710;
	--hero-b: #1f0a14;
	--hero-c: #4a1030;
	--hero-bands-a: #4a1030;
	--hero-bands-b: #c2185b;
	--hero-bands-c: #ff4d8d;
	--hero-bands-d: #ffb703;
	--card1-a: #1f0a14;
	--card1-b: #4a1030;
	--card2-a: #2a1220;
	--card2-b: #c2185b;
	--card3-a: #1f0a14;
	--card3-b: #ff4d8d;
}

.page.palette-amber {
	--blue: #b45309;
	--blue-bright: #d97706;
	--blue-wash: #fdf3e2;
	--frame: rgba(180, 83, 9, 0.16);
	--frame-strong: rgba(217, 119, 6, 0.24);
	--tint-top: #fdf4e3;
	--tint-bottom: #fcefd9;
	--tint-soft-top: #fdf6e8;
	--tint-soft-bottom: #fbf0dd;
	--chip-top: rgba(180, 83, 9, 0.1);
	--chip-bottom: rgba(217, 119, 6, 0.06);
	--seal-top: #f59e0b;
	--seal-mid: #b45309;
	--seal-bottom: #78350f;
	--nav-active-top: rgba(180, 83, 9, 0.14);
	--nav-active-bottom: rgba(180, 83, 9, 0.07);
	--orb: rgba(180, 83, 9, 0.14);
	--blue-line: rgba(180, 83, 9, 0.28);
	--blue-glow: rgba(180, 83, 9, 0.3);
	--geo-a: rgba(245, 158, 11, 0.5);
	--geo-b: rgba(217, 119, 6, 0.38);
	--geo-c: rgba(120, 53, 15, 0.28);
	--feature-glow: rgba(180, 83, 9, 0.42);
	--banner-bg: linear-gradient(180deg, #4a2a08 0%, #2a1804 100%);
	--banner-glow: rgba(180, 83, 9, 0.35);
	--shadow-md: 0 1px 2px rgba(25, 25, 28, 0.05), 0 18px 36px -20px rgba(25, 25, 28, 0.28), 0 36px 72px -48px rgba(180, 83, 9, 0.2);
	--shadow-lg: 0 2px 4px rgba(25, 25, 28, 0.05), 0 28px 56px -26px rgba(25, 25, 28, 0.32), 0 56px 112px -64px rgba(180, 83, 9, 0.24);
	--hero-a: #1f1305;
	--hero-b: #4a2a08;
	--hero-c: #b45309;
	--hero-bands-a: #b45309;
	--hero-bands-b: #d97706;
	--hero-bands-c: #fbbf24;
	--hero-bands-d: #fff8e6;
	--card1-a: #1f1608;
	--card1-b: #b45309;
	--card2-a: #2b1e0d;
	--card2-b: #d97706;
	--card3-a: #33230b;
	--card3-b: #78350f;
}

.page.theme-dark.palette-amber {
	--page: #0f0b06;
	--paper: #130e08;
	--card: #1e1710;
	--ink-2: #e4d6bf;
	--muted: #c0ac8b;
	--faint: #a69170;
	--surface-top: #281f14;
	--surface-bottom: #1e1710;
	--panel-top: #2b2115;
	--panel-bottom: #1e1710;
	--stack-top: #312519;
	--stack-bottom: #241b10;
	--glass-bg: rgba(15, 11, 6, 0.85);
	--blue: #f6b45c;
	--blue-bright: #fbbf24;
	--blue-wash: rgba(180, 83, 9, 0.18);
	--frame: rgba(246, 180, 92, 0.28);
	--frame-strong: rgba(251, 191, 36, 0.32);
	--tint-top: #2b1e0d;
	--tint-bottom: #2f220f;
	--tint-soft-top: #251b0e;
	--tint-soft-bottom: #2a2010;
	--chip-top: rgba(180, 83, 9, 0.22);
	--chip-bottom: rgba(251, 191, 36, 0.12);
	--glass-border: rgba(246, 180, 92, 0.2);
	--seal-top: #4a2a08;
	--seal-mid: #b45309;
	--seal-bottom: #fbbf24;
	--nav-active-top: rgba(180, 83, 9, 0.24);
	--nav-active-bottom: rgba(180, 83, 9, 0.1);
	--orb: rgba(180, 83, 9, 0.18);
	--blue-line: rgba(246, 180, 92, 0.34);
	--blue-glow: rgba(180, 83, 9, 0.36);
	--feature-glow: rgba(180, 83, 9, 0.4);
	--feature-bg: linear-gradient(135deg, #1f1608 0%, #2b1e0d 55%, #33230b 100%);
	--banner-bg: linear-gradient(135deg, #1f1608 0%, #2b1e0d 55%, #33230b 100%);
	--banner-glow: rgba(180, 83, 9, 0.35);
	--geo-a: rgba(251, 191, 36, 0.55);
	--geo-b: rgba(180, 83, 9, 0.5);
	--geo-c: rgba(120, 53, 15, 0.3);
	--shadow-md: 0 1px 2px rgba(0, 0, 0, 0.6), 0 18px 36px -20px rgba(0, 0, 0, 0.85), 0 36px 72px -48px rgba(0, 0, 0, 0.95), 0 0 42px rgba(180, 83, 9, 0.12);
	--shadow-lg: 0 2px 4px rgba(0, 0, 0, 0.6), 0 28px 56px -26px rgba(0, 0, 0, 0.9), 0 56px 112px -64px rgba(0, 0, 0, 0.95), 0 0 56px rgba(180, 83, 9, 0.16);
	--hero-a: #100b04;
	--hero-b: #1f1608;
	--hero-c: #4a2a08;
	--hero-bands-a: #4a2a08;
	--hero-bands-b: #b45309;
	--hero-bands-c: #f59e0b;
	--hero-bands-d: #fde68a;
	--card1-a: #1f1608;
	--card1-b: #4a2a08;
	--card2-a: #2b1e0d;
	--card2-b: #b45309;
	--card3-a: #1f1608;
	--card3-b: #f59e0b;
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

/*
 * uni-app H5 picker / 下拉选项：统一到知序的纸感底色、发丝线、靛蓝强调色，
 * 覆盖 uni-app 默认的 #fff / #007aff / #555 样式。选择器弹层和滚轮弹层都覆盖。
 */
body .uni-picker-container .uni-picker-custom {
	background: var(--card, #fdfdfc) !important;
	border: 1px solid var(--line, rgba(25, 25, 28, 0.08));
	border-radius: var(--r-md, 14px);
	box-shadow: var(--shadow-lg, 0 18px 36px rgba(0, 0, 0, 0.16));
	color: var(--ink, #19191c);
}

@media (hover: hover) {
	body .uni-picker-container .uni-picker-custom {
		width: min(320px, calc(100vw - 32px)) !important;
	}
}

body .uni-picker-container .uni-picker-content {
	background: var(--card, #fdfdfc) !important;
	color: var(--ink, #19191c);
}

body .uni-picker-container .uni-picker-header:after {
	border-bottom-color: var(--line, rgba(25, 25, 28, 0.08));
}

body .uni-picker-container .uni-picker-action {
	font-family: inherit;
	font-size: 14px;
}

body .uni-picker-container .uni-picker-action.uni-picker-action-cancel {
	color: var(--muted, #6b6b73);
}

body .uni-picker-container .uni-picker-action.uni-picker-action-confirm {
	color: var(--blue, #6b57ff);
	font-weight: 600;
}

body .uni-picker-container .uni-picker-item {
	color: var(--ink, #19191c);
	font-family: inherit;
}

body .uni-selector-select .uni-picker-select {
	background: var(--card, #fdfdfc) !important;
	border: 1px solid var(--line, rgba(25, 25, 28, 0.08));
	border-radius: var(--r-md, 14px);
	box-shadow: var(--shadow-lg, 0 18px 36px rgba(0, 0, 0, 0.16));
	padding: 6px;
}

body .uni-selector-select .uni-picker-item {
	height: 36px;
	line-height: 36px;
	padding: 0 12px;
	border-radius: var(--r-sm, 8px);
	color: var(--ink-2, #3a3a40);
	font-size: 13px;
}

body .uni-selector-select .uni-picker-item:hover {
	background: var(--blue-wash, #efecff);
	color: var(--blue, #6b57ff);
}

body .uni-selector-select .uni-picker-item.selected {
	background: var(--blue-wash, #efecff);
	color: var(--blue, #6b57ff);
	font-weight: 600;
}

body .uni-picker-view-mask {
	background-image:
		linear-gradient(180deg, var(--card, #fdfdfc) 0%, transparent 100%),
		linear-gradient(0deg, var(--card, #fdfdfc) 0%, transparent 100%);
}

body .uni-picker-view-indicator:before,
body .uni-picker-view-indicator:after {
	border-color: var(--line, rgba(25, 25, 28, 0.08));
}
</style>
