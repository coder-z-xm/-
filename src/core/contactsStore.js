import { reactive, watch } from 'vue'
import { user } from './userStore.js'
import { CloudError, isCloudAvailable, readCloudSession } from './cloud.js'
export const contactsState=reactive({uid:'',friends:[],incoming:[],outgoing:[],blocked:[],loading:false,ready:false,error:''})
let generation=0,service
const identity=()=>user.cloud&&user.loggedIn?user.id:''
watch(identity,()=>{generation++;Object.assign(contactsState,{uid:'',friends:[],incoming:[],outgoing:[],blocked:[],loading:false,ready:false,error:''})})
async function request(method,payload={}){
	const uid=identity(),session=readCloudSession(),token=session?.token
	if(!uid||!token||session.user?.uid!==uid)throw new CloudError('NO_SESSION','请先登录云端账号')
	if(!isCloudAvailable())throw new CloudError('CLOUD_UNAVAILABLE','当前环境未连接云服务')
	if(!service)service=uniCloud.importObject('zhixu-social',{customUI:true})
	if(typeof service[method]!=='function')throw new CloudError('CLOUD_NOT_DEPLOYED','用户关系服务需要更新部署，当前操作尚未生效')
	const result=await service[method]({...payload,token})
	if(identity()!==uid||readCloudSession()?.token!==token)throw new CloudError('SESSION_CHANGED','账号已切换，请重新操作')
	if(!result?.ok)throw new CloudError(result?.code||'CLOUD_ERROR',result?.message||'联系人操作失败')
	return result
}
export async function refreshContacts(){
	const turn=++generation,uid=identity()
	if(!uid){contactsState.ready=false;return false}
	contactsState.loading=true;contactsState.error=''
	try{const result=await request('listContacts');if(turn!==generation)return false
		Object.assign(contactsState,{uid,friends:result.friends||[],incoming:result.incoming||[],outgoing:result.outgoing||[],blocked:result.blocked||[],ready:true});return true
	}catch(error){if(turn===generation){contactsState.error=error.message||'联系人读取失败';contactsState.ready=false}return false}
	finally{if(turn===generation)contactsState.loading=false}
}
export async function changeContact(action,target){
	const result=await request('changeContact',{action,...(typeof target==='string'?{username:target}:{targetId:target.id})})
	await refreshContacts();return result
}
export function isBlockedAuthor(id){return contactsState.uid===identity()&&contactsState.blocked.some(person=>person.id===id)}
