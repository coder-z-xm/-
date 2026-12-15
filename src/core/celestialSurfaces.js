export const solarVertexShader = `
varying vec2 vSolarUv;
void main(){
  vSolarUv=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
}`
export const solarFragmentShader = `
uniform vec3 solarBase;
uniform vec3 solarAccent;
uniform vec3 flareOrange;
uniform vec3 flareRed;
uniform float solarTime;
varying vec2 vSolarUv;
vec2 cellHash(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
void main(){
  vec2 field=vSolarUv*vec2(180.0,90.0);
  vec2 cell=floor(field),local=fract(field);
  float first=8.0,second=8.0;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 neighbor=vec2(float(x),float(y));
    vec2 seed=cellHash(cell+neighbor);
    vec2 offset=neighbor+seed+sin(seed*6.28318+solarTime*.12)*.06-local;
    float distance=dot(offset,offset);
    if(distance<first){second=first;first=distance;}else if(distance<second){second=distance;}
  }
  float wall=1.0-step(.045,second-first);
  float filament=abs(sin(vSolarUv.y*106.0+sin(vSolarUv.x*43.0+solarTime*.05)*3.6+sin(vSolarUv.x*19.0+vSolarUv.y*12.0)*5.0));
  float magnetic=sin(vSolarUv.x*43.0+sin(vSolarUv.y*31.0)*2.0)*sin(vSolarUv.y*39.0+sin(vSolarUv.x*27.0)*1.8);
  vec3 ink=solarBase;
  if(wall>.5)ink=vec3(1.0);
  if(filament<.022)ink=flareOrange;
  if(magnetic>.92&&magnetic<.95)ink=flareRed;
  if(magnetic>.97)ink=solarAccent;
  gl_FragColor=vec4(ink,1.0);
  #include <colorspace_fragment>
}`

export const cachedSolarFragmentShader=`
uniform sampler2D solarAtlas;
uniform float solarTime;
varying vec2 vSolarUv;
void main(){
  vec2 uv=vSolarUv+vec2(sin(vSolarUv.y*28.0+solarTime*.14)*.0009,solarTime*.00025);
  gl_FragColor=vec4(texture2D(solarAtlas,uv).rgb,1.0);
  #include <colorspace_fragment>
}`

// Bake the expensive granulation field once. Flying close to the Sun then needs
// one texture lookup per fragment, while CME geometry and surface advection move.
export function cacheSolarSurface(THREE,renderer,source){
	if(!renderer.setRenderTarget||!renderer.getRenderTarget)return null
	const width=Math.min(2048,renderer.capabilities?.maxTextureSize||2048),height=width/2
	const target=new THREE.WebGLRenderTarget(width,height,{depthBuffer:false,stencilBuffer:false,minFilter:THREE.LinearMipmapLinearFilter,magFilter:THREE.LinearFilter,generateMipmaps:true})
	target.texture.colorSpace=THREE.SRGBColorSpace;target.texture.wrapS=target.texture.wrapT=THREE.RepeatWrapping
	const previous=renderer.getRenderTarget(),scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10),geometry=new THREE.PlaneGeometry(2,2)
	camera.position.z=1;scene.background=new THREE.Color(0x000000);scene.add(new THREE.Mesh(geometry,source))
	try{
		renderer.setRenderTarget(target);renderer.render(scene,camera)
		const material=new THREE.ShaderMaterial({uniforms:{...source.uniforms,solarAtlas:{value:target.texture}},vertexShader:solarVertexShader,fragmentShader:cachedSolarFragmentShader,polygonOffset:source.polygonOffset,polygonOffsetFactor:source.polygonOffsetFactor,polygonOffsetUnits:source.polygonOffsetUnits})
		material.userData.baseOpacity=source.userData.baseOpacity??1
		return{target,material}
	}catch{target.dispose();return null}
	finally{renderer.setRenderTarget(previous);geometry.dispose()}
}

/** Rasterize real land polygons once, using only blue, black and white. */
export function paintEarthSurface(context,data,width=4096,height=2048){
	context.fillStyle='#000000';context.fillRect(0,0,width,height)
	context.fillStyle='#0047FD';context.strokeStyle='#ffffff';context.lineWidth=2.2
	let count=0
	for(const geometry of data?.geometries||[]){
		const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.type==='MultiPolygon'?geometry.coordinates:[]
		for(const polygon of polygons){
			for(const shift of[-width,0,width]){
				context.beginPath()
				for(const ring of polygon){
					let previous=null,offset=shift
					for(let i=0;i<ring.length;i++){
						const [longitude,latitude]=ring[i];let x=(longitude+180)/360*width+offset
						if(previous!==null){if(x-previous>width/2){offset-=width;x-=width}else if(previous-x>width/2){offset+=width;x+=width}}
						const y=(90-latitude)/180*height
						if(i)context.lineTo(x,y);else context.moveTo(x,y)
						previous=x
					}
					context.closePath()
				}
				context.fill('evenodd');context.stroke()
			}
			count++
		}
	}
	return count
}
