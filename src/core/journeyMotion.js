// Shape-preserving Hermite interpolation: position and velocity are continuous
// through every waypoint, without the old stop/start easing at each cut.
export function createJourneyTrack(keys){
	const times=keys.map(key=>key[0]),values=keys.map(key=>key[1]),size=values[0].length
	const spans=times.slice(1).map((time,index)=>time-times[index])
	const slopes=spans.map((span,index)=>values[index].map((value,axis)=>(values[index+1][axis]-value)/span))
	const tangent=values.map(()=>new Array(size).fill(0))
	for(let axis=0;axis<size;axis++){
		tangent[0][axis]=slopes[0][axis];tangent.at(-1)[axis]=slopes.at(-1)[axis]
		for(let i=1;i<values.length-1;i++){
			const a=slopes[i-1][axis],b=slopes[i][axis]
			if(a*b>0){const w1=2*spans[i]+spans[i-1],w2=spans[i]+2*spans[i-1];tangent[i][axis]=(w1+w2)/(w1/a+w2/b)}
		}
	}
	return{sample(progress){
		if(progress<=times[0])return values[0].slice()
		if(progress>=times.at(-1))return values.at(-1).slice()
		const index=times.findIndex(time=>time>progress)-1,h=spans[index],t=(progress-times[index])/h,t2=t*t,t3=t2*t
		return values[index].map((value,axis)=>(2*t3-3*t2+1)*value+(t3-2*t2+t)*h*tangent[index][axis]+(-2*t3+3*t2)*values[index+1][axis]+(t3-t2)*h*tangent[index+1][axis])
	}}
}

export const journeyFeatures=[
	{start:0,end:.17,word:'思维导图',english:'MIND MAP',kind:'network'},
	{start:.17,end:.34,word:'代码分割',english:'CODE SPLIT',kind:'code'},
	{start:.34,end:.50,word:'公式实验',english:'FORMULA LAB',kind:'formula'},
	{start:.50,end:.675,word:'笔记分享',english:'NOTE SHARING',kind:'sharing'}
]
export const keywordColors=['#25e5df','#9852fa','#ef4ad9','#2485ff']
export function journeyKeyword(progress,seconds=progress*7){
	const index=journeyFeatures.findIndex(phase=>progress>=phase.start&&progress<phase.end)
	if(index<0)return{index:-1,opacity:0,word:'',english:'',kind:'',color:'#ffffff',fill:0,blur:0,breakup:1,fragmentOpacity:0,textOpacity:0,stage:'hidden'}
	const item=journeyFeatures[index],t=(progress-item.start)/(item.end-item.start)
	const smooth=value=>{const x=Math.max(0,Math.min(1,value));return x*x*(3-2*x)}
	const fill=smooth((t-.18)/.18),breakup=Math.max(0,Math.min(1,(t-.56)/.30)),fade=1-smooth((t-.88)/.12)
	return{...item,index,color:keywordColors[index],opacity:Math.min(1,t/.06)*fade,phase:t,fill,blur:0,glow:0,breakup,fragmentOpacity:fade,textOpacity:breakup>=1?0:1,stage:t<.18?'outline':t<.36?'fill':t<.56?'hold':t<.86?'break':'scatter'}
}

export function journeyKeywordLayout(keyword,width,height){
	const mobile=width<=600,t=keyword.phase||0
	const routes=mobile?[[.30,.18,.34,.23,.285,.44],[.30,.30,.34,.26,.295,.52],[.30,.17,.35,.22,.305,.45],[.30,.26,.34,.30,.295,.54]]:[[.25,.18,.31,.23,.255,.45],[.23,.32,.29,.27,.255,.53],[.27,.17,.33,.23,.275,.45],[.24,.27,.30,.32,.255,.55]]
	const [x1,y1,x2,y2,imageX,imageY]=routes[Math.max(0,keyword.index)]
	const font=mobile?Math.max(36,Math.min(52,width*.10)):Math.max(58,Math.min(112,width*.06)),wordWidth=font*keyword.word.length
	return{font,wordWidth,x:Math.max(24+wordWidth*.6,Math.min(width-24-wordWidth*.4,width*(x1+(x2-x1)*t))),y:height*(y1+(y2-y1)*t),imageX:width*(imageX+(t-.5)*.025),imageY:height*(imageY+Math.sin(t*Math.PI)*.018)}
}
