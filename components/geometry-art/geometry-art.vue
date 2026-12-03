<template>
	<view class="geometry-art" :class="'geometry-' + kind" aria-hidden="true">
		<view v-for="index in 3" :key="index" class="geometry-piece" :style="{ '--piece': index - 1 }" />
	</view>
</template>

<script setup>
defineProps({
	kind: {
		type: String,
		default: 'ribbon',
		validator: value => [
			'arcs', 'ribbon', 'folds', 'loops', 'prism', 'sweep',
			'lens', 'petals', 'cone', 'portal', 'knot', 'steps', 'facets', 'sine', 'helix', 'tiles', 'crest'
		].includes(value)
	}
})
</script>

<style scoped>
.geometry-art {
	position: absolute;
	overflow: hidden;
	pointer-events: none;
	user-select: none;
}

.geometry-piece {
	position: absolute;
	box-sizing: border-box;
	--piece-a: var(--hero-bands-a);
	--piece-b: var(--hero-bands-b);
	animation: geometry-piece-float calc(10s + var(--piece) * 3s) ease-in-out calc(var(--piece) * -4s) infinite alternate;
}

/* 独立变换与原有 transform 叠加，保留每个图形自己的造型。 */
@keyframes geometry-piece-float {
	0% { translate: -14px 12px; rotate: -8deg; scale: 0.94; }
	50% { translate: 20px -8px; rotate: 4deg; scale: 1.05; }
	100% { translate: -8px -22px; rotate: 12deg; scale: 1.12; }
}

@media (prefers-reduced-motion: reduce) {
	.geometry-piece { animation: none; }
}

.geometry-piece:nth-child(2) {
	--piece-a: var(--hero-bands-b);
	--piece-b: var(--hero-bands-c);
}

.geometry-piece:nth-child(3) {
	--piece-a: var(--hero-bands-c);
	--piece-b: var(--hero-bands-a);
}

/* 厚圆弧：呼应已有色带，裁出画面边缘而不占用内容位置。 */
.geometry-arcs .geometry-piece {
	left: calc(-84px + var(--piece) * 53px);
	top: calc(34px + var(--piece) * 53px);
	width: calc(430px - var(--piece) * 106px);
	height: calc(430px - var(--piece) * 106px);
	border: 29px solid var(--hero-bands-c);
	border-radius: 50%;
	transform: rotate(-24deg) scaleY(0.86);
}

.geometry-arcs .geometry-piece:nth-child(2) {
	border-color: var(--hero-bands-b);
}

.geometry-arcs .geometry-piece:nth-child(3) {
	border-color: var(--hero-bands-a);
}

/* 圆角折带：采用参考图的大块填色与转折，不额外引入线框风格。 */
.geometry-ribbon .geometry-piece {
	right: calc(-82px + var(--piece) * 27px);
	top: calc(15px + var(--piece) * 37px);
	width: 330px;
	height: 90px;
	border-radius: 58px 16px 58px 58px;
	background: linear-gradient(125deg, var(--hero-bands-a), var(--hero-bands-b) 55%, var(--hero-bands-c));
	transform: rotate(-23deg);
	transform-origin: 75% 50%;
	box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 14px 24px -20px var(--hero-bands-a);
}

.geometry-ribbon .geometry-piece:nth-child(2) {
	background: linear-gradient(125deg, var(--hero-bands-b), var(--hero-bands-c));
	transform: rotate(-13deg);
}

.geometry-ribbon .geometry-piece:nth-child(3) {
	background: linear-gradient(125deg, var(--hero-bands-a), var(--hero-bands-b));
	transform: rotate(-3deg);
}

/* 叠页：保留书页的圆角和扇形展开，以明暗折面补充下半页层次。 */
.geometry-folds .geometry-piece {
	right: calc(22px + var(--piece) * 28px);
	bottom: calc(-50px + var(--piece) * 23px);
	width: 165px;
	height: 230px;
	border-radius: 20px 20px 48px 20px;
	background: linear-gradient(135deg,
		var(--hero-bands-a) 0%, var(--hero-bands-b) 49.5%,
		var(--hero-bands-c) 50%, var(--hero-bands-b) 100%);
	transform: rotate(calc(16deg + var(--piece) * -18deg));
	transform-origin: 50% 100%;
	box-shadow: -10px 8px 28px -18px var(--hero-bands-a);
}

/* 可缩放的回环笔触，用厚度与交错关系呼应 mini 的流动曲线。 */
.geometry-loops .geometry-piece {
	left: calc(-10% + var(--piece) * 23%);
	top: calc(-5% + var(--piece) * 22%);
	width: 76%;
	height: 63%;
	border: var(--geometry-stroke, 14px) solid var(--hero-bands-a);
	border-radius: 48% 52% 45% 55%;
	transform: rotate(-34deg);
	box-shadow: inset 0 2px 7px rgba(255, 255, 255, 0.12);
}

.geometry-loops .geometry-piece:nth-child(2) {
	border-color: var(--hero-bands-b);
}

.geometry-loops .geometry-piece:nth-child(3) {
	border-color: var(--hero-bands-c);
}

/* 斜切棱面：保持 JetBrains 广告式的大块渐变与错位切片。 */
.geometry-prism .geometry-piece {
	left: calc(-4% + var(--piece) * 25%);
	top: calc(8% + var(--piece) * 5%);
	width: 62%;
	height: 82%;
	clip-path: polygon(28% 0, 100% 0, 72% 100%, 0 100%);
	background: linear-gradient(145deg, var(--hero-bands-a), var(--hero-bands-b));
	transform: rotate(-12deg);
}

.geometry-prism .geometry-piece:nth-child(2) {
	background: linear-gradient(145deg, var(--hero-bands-b), var(--hero-bands-c));
}

.geometry-prism .geometry-piece:nth-child(3) {
	background: linear-gradient(145deg, var(--hero-bands-c), var(--hero-bands-a));
}

/* 连续弯折的渐变笔触；百分比构图可用于卡片头部和小型标记。 */
.geometry-sweep .geometry-piece {
	left: calc(-18% + var(--piece) * 9%);
	top: calc(-4% + var(--piece) * 28%);
	width: 122%;
	height: 43%;
	border-radius: 16% 84% 22% 78% / 35% 70% 30% 65%;
	background: linear-gradient(115deg, var(--hero-bands-a), var(--hero-bands-b) 58%, var(--hero-bands-c));
	transform: rotate(-18deg);
}

.geometry-sweep .geometry-piece:nth-child(2) {
	background: linear-gradient(115deg, var(--hero-bands-b), var(--hero-bands-c));
}

.geometry-sweep .geometry-piece:nth-child(3) {
	background: linear-gradient(115deg, var(--hero-bands-c), var(--hero-bands-a));
}

/* 每种新增构图只在首页使用一次，保留图形位置但不轮换复用图案。 */
.geometry-lens .geometry-piece,
.geometry-petals .geometry-piece,
.geometry-cone .geometry-piece,
.geometry-knot .geometry-piece,
.geometry-steps .geometry-piece,
.geometry-facets .geometry-piece,
.geometry-sine .geometry-piece,
.geometry-helix .geometry-piece,
.geometry-tiles .geometry-piece {
	background: linear-gradient(135deg, var(--piece-a), var(--piece-b));
}

.geometry-lens .geometry-piece {
	left: calc(2% + var(--piece) * 23%);
	top: calc(8% + var(--piece) * 10%);
	width: 64%;
	height: 78%;
	border-radius: 50%;
	transform: rotate(-22deg);
}

.geometry-petals .geometry-piece {
	left: calc(12% + var(--piece) * 19%);
	top: 4%;
	width: 51%;
	height: 94%;
	border-radius: 85% 15% 78% 22%;
	transform: rotate(calc(-34deg + var(--piece) * 32deg));
	transform-origin: 50% 85%;
}

.geometry-cone .geometry-piece {
	left: 3%;
	top: calc(3% + var(--piece) * 18%);
	width: 96%;
	height: 56%;
	clip-path: polygon(0 50%, 86% 0, 100% 36%, 96% 80%);
	border-radius: 12px 50% 50% 12px;
	transform: rotate(calc(-15deg + var(--piece) * 13deg));
	transform-origin: 0 50%;
}

.geometry-portal .geometry-piece {
	left: calc(9% + var(--piece) * 14%);
	bottom: 0;
	width: calc(82% - var(--piece) * 28%);
	height: calc(100% - var(--piece) * 23%);
	border: 8px solid var(--piece-a);
	border-bottom: 0;
	border-radius: 50% 50% 0 0;
	transform: skewY(-10deg);
}

.geometry-knot .geometry-piece {
	left: 9%;
	top: 33%;
	width: 84%;
	height: 35%;
	border-radius: 50% 12px 50% 12px;
	transform: rotate(calc(-42deg + var(--piece) * 62deg));
}

.geometry-steps .geometry-piece {
	left: calc(3% + var(--piece) * 30%);
	top: calc(52% - var(--piece) * 23%);
	width: 34%;
	height: 46%;
	border-radius: 6px 6px 18px 6px;
	transform: skewY(-15deg);
}

.geometry-facets .geometry-piece {
	left: calc(4% + var(--piece) * 22%);
	top: calc(10% + var(--piece) * 8%);
	width: 58%;
	height: 76%;
	clip-path: polygon(46% 0, 100% 38%, 65% 100%, 0 60%);
	transform: rotate(calc(-18deg + var(--piece) * 12deg));
}

.geometry-sine .geometry-piece {
	left: -6%;
	top: calc(5% + var(--piece) * 27%);
	width: 112%;
	height: 45%;
	border-radius: 15% 80% 20% 75%;
	transform: rotate(calc(9deg - var(--piece) * 7deg));
}

.geometry-helix .geometry-piece {
	left: calc(12% + var(--piece) * 24%);
	top: 4%;
	width: 30%;
	height: 92%;
	border-radius: 70% 24% 70% 24%;
	transform: skewY(calc(-20deg + var(--piece) * 18deg));
}

.geometry-tiles .geometry-piece {
	left: calc(6% + var(--piece) * 19%);
	top: calc(5% + var(--piece) * 12%);
	width: 54%;
	height: 68%;
	border-radius: 8px;
	transform: rotate(35deg) skewY(-12deg);
}

/* 首屏角落改用独立的实心曲面，不采用同心环。 */
.geometry-crest .geometry-piece {
	left: calc(-24% + var(--piece) * 30%);
	top: calc(22% + var(--piece) * 14%);
	width: 80%;
	height: 94%;
	border-radius: 10% 76% 12% 28%;
	background: linear-gradient(140deg, var(--piece-a), var(--piece-b));
	transform: rotate(calc(-34deg + var(--piece) * 17deg));
	transform-origin: 20% 100%;
}
</style>
