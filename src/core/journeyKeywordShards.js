import { journeyFeatures, keywordColors } from './journeyMotion.js'
const fontSize=180,padding=54,step=4
const random=index=>{const value=Math.sin(index*127.1+311.7)*43758.5453;return value-Math.floor(value)}

export function sampleKeywordFragments(data,width,height,{size=fontSize,pad=padding,pitch=step,inkWidth=width-2*pad}={}){
	const origins=[],colors=[],seeds=[],delays=[]
	for(let y=pitch/2;y<height;y+=pitch)for(let x=pitch/2;x<width;x+=pitch){
		const offset=(Math.floor(y)*width+Math.floor(x))*4
		if(data[offset+3]<100)continue
		const index=origins.length/3
		origins.push((x-width/2)/size,(height/2-y)/size,(random(index+17)-.5)*.012)
		colors.push(data[offset]/255,data[offset+1]/255,data[offset+2]/255)
		seeds.push(random(index+1),random(index+101),random(index+509),random(index+881))
		delays.push(Math.max(0,Math.min(1,(x-pad)/inkWidth))*.70)
	}
	return{origins,colors,seeds,delays,count:delays.length}
}

export const keywordSurfaceVertex=`
varying vec2 vUv;
void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`
export const keywordSurfaceFragment=`
uniform sampler2D uAtlas;
uniform vec2 uSize;
uniform float uFill;
uniform float uStroke;
uniform vec3 uColor;
uniform float uBreak;
uniform float uOpacity;
uniform float uPadding;
uniform float uInkWidth;
varying vec2 vUv;
void main(){
  float core=texture2D(uAtlas,vUv).a,coverage=core;
  if(uFill<.999){
    vec2 d=vec2(uStroke)/uSize;
    float inner=core;
    inner=min(inner,texture2D(uAtlas,vUv+vec2(d.x,0.0)).a);
    inner=min(inner,texture2D(uAtlas,vUv-vec2(d.x,0.0)).a);
    inner=min(inner,texture2D(uAtlas,vUv+vec2(0.0,d.y)).a);
    inner=min(inner,texture2D(uAtlas,vUv-vec2(0.0,d.y)).a);
    inner=min(inner,texture2D(uAtlas,vUv+d).a);
    inner=min(inner,texture2D(uAtlas,vUv-d).a);
    inner=min(inner,texture2D(uAtlas,vUv+vec2(d.x,-d.y)).a);
    inner=min(inner,texture2D(uAtlas,vUv+vec2(-d.x,d.y)).a);
    float outline=max(0.0,core-inner);
    float boundary=mix(uPadding/uSize.y,1.0-uPadding/uSize.y,uFill);
    float filled=uFill<.001?0.0:1.0-smoothstep(boundary-.012,boundary+.012,vUv.y);
    coverage=max(outline,core*filled);
  }
  float column=floor(vUv.x*uSize.x/4.0)*4.0+2.0;
  float delay=clamp((column-uPadding)/uInkWidth,0.0,1.0)*.70;
  float intact=1.0-smoothstep(delay,delay+.025,uBreak);
  float alpha=coverage*intact*uOpacity;
  if(alpha<.003)discard;
  gl_FragColor=vec4(uColor,alpha);
  #include <colorspace_fragment>
}`
export const keywordShardVertex=`
attribute vec3 aOrigin;
attribute vec3 aColor;
attribute vec4 aSeed;
attribute float aDelay;
uniform float uBreak;
uniform float uFade;
uniform float uChip;
varying vec3 vColor;
varying float vOpacity;
vec3 rotateAxis(vec3 point,vec3 axis,float angle){return point*cos(angle)+cross(axis,point)*sin(angle)+axis*dot(axis,point)*(1.0-cos(angle));}
void main(){
  float age=max(0.0,uBreak-aDelay)*1.65;
  vec3 axis=normalize(aSeed.xyz-vec3(.48,.52,.43));
  float spin=age*(3.0+aSeed.w*12.0);
  vec3 flake=rotateAxis(position,axis,spin)*uChip*(.60+aSeed.z*.75);
  vec3 velocity=vec3(1.1+(aSeed.x-.25)*5.2,(aSeed.y-.44)*4.0,(aSeed.z-.20)*3.8);
  vec3 drift=velocity*age+vec3(sin(age*5.0+aSeed.w*6.28)*age*.25,age*age*.5,0.0);
  vec3 point=aOrigin+flake+drift;
  vec3 litNormal=rotateAxis(normal,axis,spin);
  vColor=pow(aColor,vec3(2.2))*(.64+.36*abs(litNormal.z));
  vOpacity=step(aDelay+.002,uBreak)*uFade;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(point,1.0);
}`
export const keywordShardFragment=`
varying vec3 vColor;
varying float vOpacity;
void main(){if(vOpacity<.003)discard;gl_FragColor=vec4(vColor,vOpacity);
  #include <colorspace_fragment>
}`

export function createJourneyKeywordShards(THREE,scene){
	const root=new THREE.Group(),words=[];scene.add(root)
	if(typeof document==='undefined')return{root,words,available:false,update(){root.visible=false}}
	try{
		const family=typeof getComputedStyle==='function'?getComputedStyle(document.documentElement).getPropertyValue('--font-sans'):'system-ui, sans-serif'
		for(const [featureIndex,feature]of journeyFeatures.entries()){
			const canvas=document.createElement('canvas'),advance=fontSize*.955,inkWidth=advance*feature.word.length
			canvas.width=Math.ceil(inkWidth+padding*2);canvas.height=fontSize+padding*2
			const context=canvas.getContext('2d',{willReadFrequently:true});if(!context?.getImageData)throw new Error('Text mask unavailable')
			context.font=`700 ${fontSize}px ${family||'system-ui, sans-serif'}`;context.textBaseline='middle';context.textAlign='left'
			context.fillStyle=keywordColors[featureIndex]
			Array.from(feature.word).forEach((letter,index)=>{context.fillText(letter,padding+advance*index,canvas.height/2)})
			const sampled=sampleKeywordFragments(context.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,{inkWidth})
			if(!sampled.count)throw new Error('Empty text mask')
			const group=new THREE.Group();root.add(group)
			const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter
			const surfaceMaterial=new THREE.ShaderMaterial({uniforms:{uAtlas:{value:texture},uSize:{value:new THREE.Vector2(canvas.width,canvas.height)},uFill:{value:0},uStroke:{value:3},uColor:{value:new THREE.Color(keywordColors[featureIndex])},uBreak:{value:0},uOpacity:{value:0},uPadding:{value:padding},uInkWidth:{value:inkWidth}},vertexShader:keywordSurfaceVertex,fragmentShader:keywordSurfaceFragment,transparent:true,depthWrite:false,depthTest:false})
			const surface=new THREE.Mesh(new THREE.PlaneGeometry(canvas.width/fontSize,canvas.height/fontSize),surfaceMaterial)
			const offset=-.10*inkWidth/fontSize;surface.position.x=offset;surface.frustumCulled=false;surface.renderOrder=20;group.add(surface)
			const base=new THREE.TetrahedronGeometry(1,0),geometry=new THREE.InstancedBufferGeometry()
			geometry.setAttribute('position',base.getAttribute('position').clone());geometry.setAttribute('normal',base.getAttribute('normal').clone());base.dispose()
			geometry.setAttribute('aOrigin',new THREE.InstancedBufferAttribute(new Float32Array(sampled.origins),3));geometry.setAttribute('aColor',new THREE.InstancedBufferAttribute(new Float32Array(sampled.colors),3));geometry.setAttribute('aSeed',new THREE.InstancedBufferAttribute(new Float32Array(sampled.seeds),4));geometry.setAttribute('aDelay',new THREE.InstancedBufferAttribute(new Float32Array(sampled.delays),1));geometry.instanceCount=sampled.count
			const material=new THREE.ShaderMaterial({uniforms:{uBreak:{value:0},uFade:{value:1},uChip:{value:step/fontSize*.68}},vertexShader:keywordShardVertex,fragmentShader:keywordShardFragment,transparent:true,depthWrite:false,side:THREE.DoubleSide})
			const shards=new THREE.Mesh(geometry,material);shards.position.x=offset;shards.frustumCulled=false;shards.renderOrder=21;group.add(shards)
			words.push({group,surface,shards,texture,color:keywordColors[featureIndex]})
		}
	}catch{
		root.traverse(object=>{object.geometry?.dispose();object.material?.uniforms?.uAtlas?.value?.dispose();object.material?.dispose()});root.clear();return{root,words:[],available:false,update(){root.visible=false}}
	}
	const right=new THREE.Vector3(),up=new THREE.Vector3(),forward=new THREE.Vector3()
	return{root,words,available:true,update(keyword,camera,width,height){
		root.visible=keyword.index>=0
		if(!root.visible)return
		const distance=900,halfHeight=Math.tan(camera.fov*Math.PI/360)*distance,halfWidth=halfHeight*camera.aspect
		right.set(1,0,0).applyQuaternion(camera.quaternion);up.set(0,1,0).applyQuaternion(camera.quaternion);forward.set(0,0,-1).applyQuaternion(camera.quaternion)
		root.position.copy(camera.position).addScaledVector(forward,distance).addScaledVector(right,(keyword.x/width-.5)*2*halfWidth).addScaledVector(up,(.5-keyword.y/height)*2*halfHeight)
		root.quaternion.copy(camera.quaternion);root.scale.setScalar(2*halfHeight*keyword.font/height)
		words.forEach((word,index)=>{
			word.group.visible=index===keyword.index;if(!word.group.visible)return
			word.surface.visible=keyword.textOpacity>0;word.shards.visible=keyword.breakup>0
			const uniforms=word.surface.material.uniforms;uniforms.uFill.value=keyword.fill;uniforms.uStroke.value=fontSize/keyword.font*1.25;uniforms.uBreak.value=keyword.breakup;uniforms.uOpacity.value=keyword.opacity
			word.shards.material.uniforms.uBreak.value=keyword.breakup;word.shards.material.uniforms.uFade.value=keyword.fragmentOpacity
		})
		root.updateMatrixWorld(true)
	}}
}
