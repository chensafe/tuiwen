import {Editor} from '@tiptap/core'
import {expect,it} from 'vitest'
import {assembleDraft} from '../server/writing'
import {composeArticle} from '../src/composeArticle'
import {draftInput,editInput} from '../src/contracts'
import {extensions,focusBlock,materialNode,paragraph,selected} from '../src/document'
import {applyMaterialEdit,describeMaterial,editModes,nearbyText,pictureSlots,reviseMaterial} from '../src/materialAi'
import {catalog,registry,renderMaterial} from '../src/materials'
import {scenes} from '../src/prompts'
import {contrast} from '../src/vendor/core/color'
import {extractImages} from '../src/vendor/blocks/_utils'

const spec=(key:string)=>registry.get(key)!.spec
const photos=['讲台','教室','小组','报名二维码'].map((description,i)=>({id:'P'+(i+1),description,src:'data:image/jpeg;base64,'+['AAAA','BBBB','CCCC','DDDD'][i]}))
const scene=scenes[1]
const input=draftInput.parse({prompt:'回顾课堂',photos:photos.map(({id,description})=>({id,description}))})
const story={title:'校园课堂',lead:'一起走进课堂。',s1:{heading:'问题从哪里来',sub:'从观察开始',text:'分组学习。',card:'大家写下问题。',label:'提问时刻'},color:'#214b86',decoration:'星星',finish:'下课啦',sources:Object.fromEntries(photos.map(p=>[p.id,{at:'s1',summary:p.description,role:'介绍课堂',caption:p.description}]))}
it('一键成稿：真实副题、标签、结束标记、配色与分隔装饰，弱模型不填图框也能组图且二维码保持整图',()=>{
 const result=composeArticle(scene,assembleDraft(scene,input,story),photos)
 const blocks=result.content.flatMap(n=>n.type==='material'?[n.attrs!.spec]:[])
 expect(blocks.map(b=>b.key)).toEqual(['jinshu/divider-stars','jinshu/title-numbered','jinshu/b-tape-note','jinshu/it-trio-collage','jinshu/end-lines'])
 expect(result.design.primary).toBe('#214b86')
 for(const v of ['从观察开始','提问时刻','下课啦','#214b86'])expect(result.html).toContain(v)
 expect(extractImages(blocks[3].raw).images.map(i=>i.src)).toEqual(photos.slice(0,3).map(p=>p.src))
 expect(result.content.find(n=>n.type==='image')?.attrs?.src).toBe(photos[3].src)
 expect(result.used).toEqual(photos.map(p=>p.id))
 expect(result.html).not.toMatch(/LIFE IN FRAMES|WEEKEND WALK|\.jpg/)
})
it.each([['图卡','img-card'],['侧栏','img-side'],['拍立得','img-polaroid'],['组图','img-double']])('图位样式 %s 绑定原图，图注不得注入新图片', (frame,key)=>{
 const sources={...story.sources,P1:{...story.sources.P1,frame,caption:'场景 ](other) ![图](https://example.org/x)'},P3:{...story.sources.P3,at:'skip'}}
 const article=composeArticle(scene,assembleDraft(scene,input,{...story,sources}),photos)
 const image=article.content.find(n=>n.attrs?.spec?.key==='jinshu/'+key)!.attrs!.spec
 expect(extractImages(image.raw).images).toHaveLength(frame==='组图'?2:1)
 expect(article.used).toEqual(['P1','P2','P4'])
 expect(article.html).not.toContain('src="https://example.org')
})
it('不支持的装饰、样例占位、任意 key 和非法颜色降级但不影响出稿',()=>{
 const result=assembleDraft(scene,input,{...story,s1:{...story.s1,label:'待填写',sub:'【待核实】'},color:'url(x)',decoration:'任意',finish:'材料不足',key:'fake'})
 const draft=composeArticle(scene,result,photos)
 expect(draft.html).not.toMatch(/待核实|待填写|材料不足|fake|url\(x\)/)
 expect(draft.content[1].attrs?.spec.key).toBe('jinshu/divider-diamond')
})
it.each(catalog.filter(e=>e.category==='imagetext'))('$name 仅传图位和说明，选图可改写、保留、渲染所有图位',({spec:m})=>{
 const n=pictureSlots(m.key)
 expect(n).toBeGreaterThan(0)
 const picked=photos.slice(0,n).reverse()
 const next=reviseMaterial(m,'按资料填充',{text:'学习现场',photoIds:picked.map(p=>p.id)},photos)
 const request=describeMaterial(next,'润色','#167963')
 expect(JSON.stringify(request)).not.toMatch(/base64|\.jpg/)
 expect(request.captions).toEqual(picked.map(p=>p.description))
 const after=reviseMaterial(next,'精简',{text:'现场'})
 const html=renderMaterial(after,'#167963',16)
 expect(html).not.toMatch(/\.jpg|data-failed/)
 for(const p of picked)expect(html).toContain(p.src)
 expect(extractImages(after.raw).images.map(i=>i.src)).toEqual(picked.map(p=>p.src))
})
it('照片选择不能重复、越界、伪造或在未授权时发送预览',()=>{
 const m=spec('jinshu/img-double')
 for(const photoIds of [['P5'],['P1','P1'],['P1','P2','P3']])expect(()=>reviseMaterial(m,'润色',{photoIds},photos)).toThrow()
 expect(()=>reviseMaterial(m,'润色',{photoIds:['P1']})).toThrow()
 expect(()=>reviseMaterial(m,'润色',{text:'![图](https://example.org/new)'})).toThrow()
 const one=reviseMaterial(m,'按资料填充',{text:'教室',photoIds:['P2']},photos)
 expect(extractImages(one.raw).images).toEqual([{src:photos[1].src,alt:'教室'}])
 expect(editInput.safeParse({action:'润色',input:{...input,photos:[{...input.photos[0],preview:photos[0].src}]}}).success).toBe(false)
})
it('允许真实参数，拒绝未知字段、地址、账号和无效装饰；仅调样式时正文不变',()=>{
 const m=spec('jinshu/t-literati-seal')
 const styled=reviseMaterial(m,'仅调整样式',{text:'不能写入',params:{seal:'印',sub:'不能写入',color:'#ffffcc',width:'999px',auto:'jinshu-v1'}})
 expect(styled.raw).toBe(m.raw)
 expect(styled.params).toEqual({...m.params,seal:'印',color:expect.any(String)})
 expect(contrast(styled.params.color,'#ffffff')).toBeGreaterThanOrEqual(4.5)
 const profile=spec('doocs/MpProfile')
 const next=reviseMaterial(profile,'润色',{key:'fake',params:{简介:'校园新闻',账号:'fake',头像:'https://example.org/a',color:'red',unknown:'xx'}})
 expect(next.params).toEqual({...profile.params,简介:'校园新闻'})
 expect(next.key).toBe(profile.key)
 expect(JSON.stringify(describeMaterial(profile,'润色','#112244'))).not.toContain('campus_ai')
 const gif=catalog.find(e=>e.category==='gif'&&e.def?.variants)!
 expect(editModes(gif.spec)).toEqual(['仅调整样式'])
 expect(()=>reviseMaterial(gif.spec,'仅调整样式',{params:{color:'#112244'}})).toThrow()
 expect(editModes(catalog.find(e=>e.category==='gif'&&!e.def?.variants)!.spec)).toEqual([])
})
it.each([
 ['doocs/TableBlock','岗位｜职责\n摄影｜记录','方向|职责\n错列'],['doocs/InfoGrid','时间|周六\n地点|教室','时间|待定\n地点|教室'],
 ['jinshu/qa-interview','参加什么？\n\n读书会。','只有问题'],['jinshu/b-stat-ledger','3人：成员\n4本：书籍','许多：成员\n4本：书籍'],
 ['jinshu/timeline','09:30｜集合\n10:00｜阅读','时间不详\n10:00：阅读'],['jinshu/b-step-cards','准备\n阅读','一步'],['jinshu/b-checklist','书包\n画笔','只有一项'],
])('%s 按资料填充后仍保留结构，格式错误拒绝覆盖',(key,text,invalid)=>{
 const next=reviseMaterial(spec(key),'按资料填充',{text})
 expect(renderMaterial(next,'#167963',16)).not.toContain('data-failed')
 expect(()=>reviseMaterial(next,'润色',{text:invalid})).toThrow()
})
it('单组件预览不修改原文，保留原节点 id，单次撤销并拦截过期建议',()=>{
 const m=spec('jinshu/title-numbered')
 const e=new Editor({element:document.createElement('div'),extensions,content:{type:'doc',content:[paragraph('不发送'),paragraph('开篇'),paragraph('上文'),materialNode(m),paragraph('下文')].map((n,id)=>({...n,attrs:{...n.attrs,id:String(id)}}))}})
 try{
  focusBlock(e,3)
  const doc=e.state.doc,{pos,node}=selected(e)
  const context=nearbyText(e,'活动回顾')
  expect(context).toContain('下文');expect(context).not.toContain('不发送')
  const next=reviseMaterial(m,'润色',{text:'新标题',params:{sub:'本期活动',color:'#234567'}})
  expect(e.state.doc).toBe(doc)
  focusBlock(e,2);expect(()=>applyMaterialEdit(e,doc,pos,next)).toThrow('选中组件')
  focusBlock(e,3);applyMaterialEdit(e,doc,pos,next)
  expect(selected(e).node.attrs).toMatchObject({id:node.attrs.id,spec:next})
  expect(()=>applyMaterialEdit(e,doc,pos,next)).toThrow('原稿')
  expect(e.commands.undo()).toBe(true);expect(e.state.doc.eq(doc)).toBe(true)
 }finally{e.destroy()}
})

it('填充模板不发送或沿用示例文案，普通润色可单独清空副题',()=>{
 const template=spec('jinshu/b-sidebar-label')
 const input=describeMaterial(template,'按资料填充','#135246')
 expect(input.text).toBe('')
 expect(input.params.every(f=>!f.value)).toBe(true)
 const next=reviseMaterial(template,'按资料填充',{text:'借阅期限为三周。',params:{label:'借阅规则'}})
 expect(next.params).toEqual({label:'借阅规则',sub:''})
 expect(reviseMaterial(template,'润色',{params:{sub:''}}).params.sub).toBe('')
 expect(()=>reviseMaterial(template,'按资料填充',{params:{label:'新标签'}})).toThrow('替换示例')
})
it('标题和重点批注分别使用各自的副题',()=>{
 const news=scenes.find(s=>s.name==='学院新闻')!
 const key='s'+(news.structure.findIndex(s=>s.kind==='重点批注')+1)
 const request=draftInput.parse({prompt:'通知'})
 const result=assembleDraft(news,request,{title:'图书馆延长开放',lead:'图书馆调整时间。',[key]:{text:'周一生效。',sub:'开放安排',cardSub:'晚间开放',label:'阅览室',card:'延长一小时。'}})
 const html=composeArticle(news,result).html
 for(const term of ['开放安排','晚间开放','阅览室'])expect(html.split(term)).toHaveLength(2)
})
