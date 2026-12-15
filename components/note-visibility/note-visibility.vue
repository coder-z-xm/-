<template>
	<view class="visibility-panel">
		<text class="visibility-title">谁可以看</text>
		<view class="visibility-tabs" role="group" aria-label="笔记可见范围"><button v-for="item in modes" :key="item.id" :class="{'is-active':mode===item.id}" :aria-pressed="mode===item.id" @click="mode=item.id">{{item.label}}</button></view>
		<text class="visibility-hint">{{modeInfo.hint}}</text>
		<template v-if="mode==='selected'||mode==='excluded'">
			<view class="visibility-friend-head"><text>选择好友 · {{selected.length}} 人</text><button @click="refreshContacts">刷新好友</button></view>
			<input v-model="query" class="visibility-search" aria-label="查找好友" placeholder="查找好友昵称或账号" maxlength="80" />
			<scroll-view class="visibility-friends" scroll-y><checkbox-group @change="updateSelected($event.detail.value)"><label v-for="person in friends" :key="person.id"><checkbox :value="person.id" :checked="selected.includes(person.id)" :color="accent"/><text>{{person.name}} · @{{person.username}}</text></label></checkbox-group></scroll-view>
			<text v-if="contactsState.ready&&!contactsState.friends.length" class="visibility-hint">还没有好友，到「我的 → 好友与黑名单」发送好友申请。</text>
		</template>
		<text v-if="contactsState.error" class="visibility-error" role="alert">{{contactsState.error}}</text>
		<view class="visibility-save"><button :disabled="busy||contactsState.loading" @click="save">{{busy?'保存中…':'保存可见范围'}}</button><text>{{status}}</text></view>
	</view>
</template>
<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { user } from '../../src/core/userStore.js'
import { isDark } from '../../src/theme.js'
import { currentAccent } from '../../src/core/palette.js'
import { contactsState, refreshContacts } from '../../src/core/contactsStore.js'
import { canEditNote } from '../../src/core/permissions.js'
import { getNoteById, saveNote } from '../../src/core/notesStore.js'
import { syncAdapter } from '../../src/core/sync.js'
import { cloudVisibilityInfo } from '../../src/core/cloud.js'
const props=defineProps({note:{type:Object,required:true}})
const modes=[{id:'public',label:'公开',hint:'所有人可阅读，登录用户可批注。黑名单中的账号无法访问。'},{id:'private',label:'私密',hint:'只有自己可见；选择并保存后会关闭原有的定向授权。'},{id:'selected',label:'部分可见',hint:'仅所选好友可阅读和批注。'},{id:'excluded',label:'部分不可见',hint:'除所选好友外的其他好友可阅读和批注，游客不可见。'}]
const mode=ref('private'),selected=ref([]),query=ref(''),busy=ref(false),status=ref(''),accent=computed(()=>currentAccent(isDark.value))
const modeInfo=computed(()=>modes.find(item=>item.id===mode.value)||modes[1])
const friends=computed(()=>contactsState.friends.filter(person=>(person.name+' '+person.username).toLowerCase().includes(query.value.trim().toLowerCase())))
function updateSelected(values){const shown=new Set(friends.value.map(person=>person.id));selected.value=[...new Set([...selected.value.filter(id=>!shown.has(id)),...values])]}
watch(()=>props.note.id,()=>{mode.value=props.note.visibility||(props.note.published?'public':'private');selected.value=[...(props.note.visibilityIds||[])];status.value=''}, {immediate:true})
async function save(){
	if(busy.value||!canEditNote(props.note))return
	if(!contactsState.ready && !await refreshContacts()){status.value='服务尚未就绪，可见范围未更改';return}
	if(mode.value==='selected'&&!selected.value.length){status.value='请至少选择一位好友';return}
	const uid=user.id,id=props.note.id
	busy.value=true;status.value=''
	try{
		await cloudVisibilityInfo()
		const current=getNoteById(id)||props.note
		if(!user.cloud||user.id!==uid||!canEditNote(current))throw Error('账号已切换，请重新打开笔记')
		await saveNote({...current,visibility:mode.value,visibilityIds:['selected','excluded'].includes(mode.value)?[...selected.value]:[],published:mode.value==='public'})
		await syncAdapter.flush()
		if(user.id!==uid)return
		const saved=getNoteById(id)
		status.value=saved?.synced&&saved.visibility===mode.value?'可见范围已同步到云端':'已保存在本机，等待云端同步；同步完成前云端仍使用原范围'
	}catch(error){status.value=error.message||'保存失败，可见范围未确认'}finally{busy.value=false}
}
onMounted(refreshContacts)
</script>
<style scoped>
.visibility-panel{margin-top:24px;padding:20px;border:1px solid var(--line);border-radius:12px;background:var(--paper);color:var(--ink)}.visibility-title{display:block;font-size:16px;line-height:24px}
.visibility-tabs{display:flex;width:fit-content;max-width:100%;gap:4px;padding:4px;margin-top:16px;border:1px solid var(--line-strong);border-radius:999px;overflow-x:auto}.visibility-panel button{margin:0;padding:8px 13px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--ink);font-size:12px;line-height:20px;white-space:nowrap}.visibility-panel button::after{border:0}.visibility-tabs button{border:0}.visibility-tabs .is-active{color:var(--blue);background:var(--blue-wash)}
.visibility-hint,.visibility-error{display:block;margin-top:12px;color:var(--muted);font-size:12px;line-height:20px}.visibility-error{color:#df365d}.visibility-friend-head,.visibility-save{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:18px;font-size:12px}.visibility-search{height:36px;padding:0 10px;margin-top:12px;border:1px solid var(--line);border-radius:8px;color:var(--ink);background:var(--card);font-size:13px}.visibility-friends{max-height:240px;margin-top:8px}.visibility-friends label{display:flex;align-items:center;gap:8px;padding:9px 0;font-size:13px;line-height:20px}.visibility-save{align-items:flex-start;flex-wrap:wrap}.visibility-save>text{flex:1;min-width:180px;color:var(--muted);font-size:11px;line-height:20px}.visibility-save>button{color:var(--blue);border-color:var(--blue-line);background:var(--blue-wash)}
</style>
