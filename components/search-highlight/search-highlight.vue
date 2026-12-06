<template>
	<text><text v-for="(part, index) in parts" :key="index" :class="{ 'search-match': part.match }">{{ part.text }}</text></text>
</template>

<script setup>
defineProps({ parts: { type: Array, default: () => [] } })
</script>

<style scoped>
.search-match {
	font-weight: 700;
	text-decoration: underline;
	text-underline-offset: 2px;
}
</style>
