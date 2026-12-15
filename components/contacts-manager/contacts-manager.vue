<template>
	<view class="contacts-manager">
		<view class="contacts-head"><text>好友与黑名单</text><button v-if="loggedIn" @click="refreshContacts">{{contactsState.loading?'刷新中…':'刷新'}}</button></view>
		<text v-if="!loggedIn" class="contacts-hint">登录云端账号后管理好友、申请和黑名单。</text>
		<template v-else>
			<view class="contacts-tabs" role="group" aria-label="联系人分组"><button v-for="item in tabs" :key="item.id" :class="{'is-active':tab===item.id}" @click="tab=item.id">{{item.label}} · {{contactsState[item.id].length}}</button></view>
			<view class="contacts-add"><input v-model="account" aria-label="对方登录账号" placeholder="输入对方的登录账号" maxlength="32" @confirm="run(tab==='blocked'?'block':'request',account)"/><button :disabled="busy||!account.trim()" @click="run(tab==='blocked'?'block':'request',account)">{{tab==='blocked'?'加入黑名单':'发送好友申请'}}</button></view>
			<text class="contacts-hint">好友申请须对方接受；黑名单优先于笔记可见范围，拉黑后双方无法互相访问笔记或批注。</text>
			<text v-if="contactsState.error" class="contacts-error" role="alert">{{contactsState.error}}</text>
			<scroll-view class="contacts-list" scroll-y>
				<view v-for="person in contactsState[tab]" :key="person.id" class="contacts-row"><view><text class="contact-name">{{person.name}}</text><text class="contact-account">@{{person.username}}</text></view><view class="contact-actions"><button v-if="tab==='incoming'" :disabled="busy" @click="run('accept',person)">接受</button><button v-if="tab==='incoming'" :disabled="busy" @click="run('reject',person)">忽略</button><button v-if="tab==='friends'" :disabled="busy" @click="confirm('remove',person)">移除</button><button v-if="tab==='friends'" :disabled="busy" @click="confirm('block',person)">拉黑</button><button v-if="tab==='blocked'" :disabled="busy" @click="run('unblock',person)">解除拉黑</button><button v-if="tab==='outgoing'" :disabled="busy" @click="run('remove',person)">撤回申请</button></view></view>
				<text v-if="contactsState.ready&&!contactsState[tab].length" class="contacts-hint">这个分组暂无联系人。</text>
			</scroll-view>
		</template>
	</view>
</template>
<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { user } from '../../src/core/userStore.js'
import { changeContact, contactsState, refreshContacts } from '../../src/core/contactsStore.js'
const loggedIn=computed(()=>user.cloud&&user.loggedIn),tab=ref('friends'),account=ref(''),busy=ref(false)
const tabs=[{id:'friends',label:'好友'},{id:'incoming',label:'新的申请'},{id:'outgoing',label:'已发申请'},{id:'blocked',label:'黑名单'}]
async function run(action,target){if(busy.value||typeof target==='string'&&!target.trim())return;busy.value=true
	try{await changeContact(action,typeof target==='string'?target.trim():target);account.value='';uni.showToast({title:action==='request'?'好友申请已处理':'已更新联系人',icon:'none'})}
	catch(error){uni.showToast({title:error.message||'操作失败',icon:'none'})}finally{busy.value=false}}
function confirm(action,person){uni.showModal({title:action==='block'?'加入黑名单':'移除好友',content:person.name+'（@'+person.username+'）',success:result=>{if(result.confirm)run(action,person)}})}
watch(()=>user.id,()=>{account.value='';if(loggedIn.value)refreshContacts()})
onMounted(()=>{if(loggedIn.value)refreshContacts()})
</script>
<style scoped>
.contacts-manager{padding:24px;border:1px solid var(--blue-line);border-radius:var(--r-md);background:var(--card);color:var(--ink)}
.contacts-head,.contacts-add,.contacts-row,.contact-actions{display:flex;align-items:center;justify-content:space-between;gap:12px}.contacts-head>text{font-size:var(--type-h5-size);line-height:var(--type-h5-line)}
.contacts-manager button{flex-shrink:0;margin:0;padding:7px 11px;border:1px solid var(--line-strong);border-radius:999px;background:transparent;color:var(--ink);font-size:12px;line-height:20px}.contacts-manager button::after{border:0}.contacts-manager button[disabled]{opacity:.4}
.contacts-tabs{display:flex;width:fit-content;max-width:100%;overflow-x:auto;margin:18px 0;padding:4px;gap:4px;border:1px solid var(--line);border-radius:999px}.contacts-tabs button{border:0;white-space:nowrap}.contacts-tabs .is-active{background:var(--blue-wash);color:var(--blue)}
.contacts-add input{flex:1;min-width:0;height:38px;padding:0 12px;box-sizing:border-box;background:var(--paper);color:var(--ink);border:1px solid var(--line-strong);border-radius:8px;font-size:13px}
.contacts-hint,.contacts-error{display:block;margin-top:12px;font-size:12px;line-height:20px;color:var(--muted)}.contacts-error{color:var(--coral,#df365d)}.contacts-list{max-height:400px;margin-top:16px}.contacts-row{padding:14px 0;border-bottom:1px solid var(--line)}.contact-name{display:block;font-size:14px;line-height:22px}.contact-account{display:block;color:var(--muted);font-size:11px;line-height:18px}
@media(max-width:600px){.contacts-manager{padding:18px}.contacts-row,.contacts-add{align-items:stretch;flex-direction:column}.contact-actions{justify-content:flex-end;flex-wrap:wrap}}
</style>
