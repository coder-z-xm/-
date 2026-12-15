<template><view ref="host" class="todo-date-host"><!-- #ifndef H5 --><input :value="modelValue" placeholder="YYYY-MM-DD HH:mm:ss（选填）" @input="$emit('update:modelValue', $event.detail.value)" /><!-- #endif --></view></template>
<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { isDark } from '../../src/theme.js'
const props=defineProps({modelValue:{type:String,default:''},label:{type:String,default:'任务时间'}}),emit=defineEmits(['update:modelValue'])
const host=ref(null);let input,listener
onMounted(()=>{
 // #ifdef H5
 const node=host.value?.$el||host.value;input=node.ownerDocument.createElement('input');input.type='datetime-local';input.step='1';input.value=props.modelValue;input.style.colorScheme=isDark.value?'dark':'light';input.setAttribute('aria-label',props.label);listener=()=>emit('update:modelValue',input.value);input.addEventListener('input',listener);node.appendChild(input)
 // #endif
})
watch(()=>props.modelValue,value=>{if(input&&input.value!==value)input.value=value})
watch(isDark,value=>{if(input)input.style.colorScheme=value?'dark':'light'})
onBeforeUnmount(()=>{input?.removeEventListener('input',listener);input?.remove()})
</script>
<style scoped>.todo-date-host { min-width: 0; width: 100%; }.todo-date-host :deep(input) { box-sizing: border-box; width: 100%; min-height: 36px; padding: 6px 8px; color: var(--ink); background: var(--paper); border: 1px solid var(--line); border-radius: 7px; font: 13px/22px var(--font-body); color-scheme: light dark; }</style>
