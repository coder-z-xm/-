import test from 'node:test'
import assert from 'node:assert/strict'
import { bindMermaidEditor } from '../prdone-app/common/mermaidEditor.js'

function node() { const listeners=new Map(), classes=new Set();return {value:'',selectionStart:0,selectionEnd:0,scrollLeft:0,scrollTop:0,style:{},attrs:{},children:[],classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},setAttribute(key,value){this.attrs[key]=value},appendChild(child){this.children.push(child)},replaceChildren(child){this.children=[child]},addEventListener(type,fn){listeners.set(type,fn)},removeEventListener(type){listeners.delete(type)},emit(type,event={}){listeners.get(type)?.(event)},setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end},setRangeText(text,start,end){this.value=this.value.slice(0,start)+text+this.value.slice(end);this.selectionStart=this.selectionEnd=start+text.length},remove(){this.removed=true},get listenerCount(){return listeners.size}} }
function harness(value) { const host=node();host.ownerDocument={createElement:node,createDocumentFragment:node,createTextNode:text=>({textContent:text})};const values=[];const editor=bindMermaidEditor(host,{value,onChange:value=>values.push(value)});return {host,editor,input:editor.input,values} }
test('native Mermaid editing keeps cursor, newlines and selection while highlighting updates',()=>{
	const h=harness('flowchart TD\nA --> B'), input=h.input
	input.value='flowchart TD\nA --> B\nB --> C';input.setSelectionRange(16,16);input.emit('input')
	assert.equal(h.values.at(-1),input.value);assert.equal(input.selectionStart,16)
	h.editor.setValue(input.value);assert.equal(input.selectionStart,16)
	assert.equal(input.spellcheck,false);assert.equal(input.attrs.wrap,'off')
	input.scrollLeft=50;input.scrollTop=120;input.emit('scroll');assert.equal(h.host.children[0].style.transform,'translate(-50px, -120px)')
	h.editor.destroy();assert.equal(input.listenerCount,0);assert.equal(input.removed,true)
})
test('IME publishes only completed text, and an external replacement cancels stale composition',()=>{
	const h=harness('old'), input=h.input
	input.emit('compositionstart');input.value='中文';input.emit('input');assert.equal(h.values.length,0)
	input.emit('compositionend');assert.equal(h.values.at(-1),'中文')
	input.emit('compositionstart');input.value='旧账号';h.editor.setValue('new account');input.value='旧账号提交';input.emit('input');input.emit('compositionend')
	assert.equal(input.value,'new account');assert.equal(h.values.at(-1),'中文')
	h.editor.destroy()
})
test('Tab and Shift+Tab edit indentation without losing the remainder of the document',()=>{
	const h=harness('A\n  B\nC'), input=h.input
	input.setSelectionRange(4,4);input.emit('keydown',{key:'Tab',shiftKey:true,preventDefault(){}});assert.equal(input.value,'A\nB\nC')
	input.setSelectionRange(2,2);input.emit('keydown',{key:'Tab',shiftKey:false,preventDefault(){}});assert.equal(input.value,'A\n  B\nC')
	h.editor.destroy()
})
