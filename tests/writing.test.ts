import {expect,it} from 'vitest'
import {assembleDraft,writingPrompt} from '../server/writing'
import {composeArticle} from '../src/composeArticle'
import {draftInput} from '../src/contracts'
import {registry} from '../src/materials'
import {scenes,outline,instruction,type CardKind} from '../src/prompts'

const input=draftInput.parse({prompt:'只用已有材料'})
const club=scenes.find(s=>s.name==='社团招新')!
const base={title:'校园摄影社招新',lead:'用相机记录校园里的光影。',end:'欢迎来一起拍摄。'}
function sample(kind:CardKind){
 switch(kind){
  case '对照表':case '日程表':case '岗位表':case '名单表':return '方向｜内容\n记录组｜拍摄'
  case '信息网格':return '时间｜周六\n地点｜东门'
  case '数据卡':return '10人｜到场\n5张｜作品'
  case '访谈问答':return '最喜欢拍什么？｜光影。'
  case '时间轴':return '09:30｜集合\n10:00｜拍摄'
  case '清单':return '证件\n作品集'
  case '步骤卡':return '准备相机\n检查电量'
  default:return kind+'的独立内容'
 }
}
it.each(scenes)('$name 所有栏目按固定顺序生成，配合库中真实组件，标题连续编号',scene=>{
 const sections=scene.structure.map((p,i)=>['s'+(i+1),{text:'章节内容'+i,card:sample(p.kind)}] as const)
 const result=assembleDraft(scene,input,{...base,...Object.fromEntries(sections.reverse())})
 const article=composeArticle(scene,result)
 const titles=result.blocks.filter(b=>b.type==='heading').map(b=>'text' in b?b.text:'')
 expect(titles).toEqual(scene.structure.map(p=>p.name))
 expect(article.html).not.toMatch(/渲染失败|待填写|示例图片|日常手记|灵感备忘|收藏这一页/)
 expect(article.content.filter(n=>n.type==='material')).toHaveLength(2*scene.structure.length+2)
 const keys=article.content.filter(n=>n.type==='material').map(n=>n.attrs!.spec.key)
 for(const key of keys)expect(registry.has(key)).toBe(true)
 const numbered=article.content.map(n=>n.attrs?.spec?.params.no).filter(Boolean)
 if(numbered.length)expect(numbered).toEqual(titles.map((_,i)=>String(i+1).padStart(2,'0')))
 const headingKey='jinshu/title-'+scene.heading
 expect(keys.filter(k=>k===headingKey)).toHaveLength(titles.length)
 expect(article.components).toContain(registry.get(headingKey)!.name)
 const other=keys.filter(k=>k!==headingKey)
 expect(new Set(other).size).toBe(other.length)
 for(const prompt of [instruction(scene),instruction(scene,true),writingPrompt(scene,input)]){
  expect(prompt).toContain('章节标题默认统一')
  expect(prompt).toContain('除章节标题外，每款素材库组件最多使用一次')
 }
 for(const p of scene.structure){
  expect(outline(scene)).toContain(p.name)
  expect(writingPrompt(scene,input)).toContain(p.task)
 }
})
it('短稿不强塞章节，图位、空栏目、重复段落与额外组件指令都不会写入正文',()=>{
 const result=assembleDraft(club,input,{...base,s1:{heading:'空标题',text:'【待填写：主题】'},s2:base.lead,s3:null,s5:'越界',blocks:[{type:'material',key:'fake'}]})
 expect(result.blocks).toEqual([{type:'paragraph',text:base.lead},{type:'paragraph',text:base.end}])
})
it('弱模型漏标题、表格不齐、步骤为数组、错误卡片对象：保留有效文字并排成指定栏目',()=>{
 const result=assembleDraft(club,input,{...base,s4:{card:['填写表单','递交作品']},s1:'每周举行摄影分享。',s2:{text:'分为两个组。',card:'岗位｜工作\n摄影组｜拍摄｜每周'},s3:{text:['自备设备。','自备设备。'],card:{type:'html'}}})
 expect(result.blocks.map(b=>b.type)).toEqual(['paragraph','heading','paragraph','heading','paragraph','paragraph','heading','paragraph','heading','steps','paragraph'])
 expect(result.blocks[5]).toMatchObject({text:'岗位，工作；摄影组，拍摄，每周'})
 expect(result.blocks[9]).toMatchObject({items:['填写表单','递交作品']})
})
it('照片与文稿按编号定位，跳过空节，覆盖所有输入并忽略不存在的照片',()=>{
 const photos=[{id:'P1',description:'报名码'},{id:'P2',description:'作品'},{id:'P3',description:'合影'}]
 const docs=[{id:'D1',name:'招新.md',text:'周六交表'}]
 const withFiles=draftInput.parse({...input,photos,documents:docs})
 const source={summary:'校内拍摄',role:'说明'}
 const result=assembleDraft(club,withFiles,{...base,s1:'校园摄影',s4:'周六交表',sources:{P1:{...source,at:'s4'},P2:{...source,at:'S1'},P3:{...source,at:'s3'},D1:{...source,at:'s4'},P8:{...source,at:'lead'}}})
 expect(result.blocks.flatMap(b=>b.type==='image'?[b.photoId]:[])).toEqual(['P2','P1'])
 expect(result.reviews.map(r=>r.position)).toEqual(['怎样报名','怎样报名','加入后能做什么','未采用'])
 expect(()=>assembleDraft(club,withFiles,base)).toThrow('D1')
})
it('弱模型未填卡片时，识别正文末尾的表格和编号清单，不把普通段落当作引语',()=>{
 const result=assembleDraft(club,input,{...base,s2:'选一个方向。\n|岗位|任务|\n|---|---|\n|摄影组|拍摄|',s3:'- 作品集\n- 相机',s4:'1. 填写表单\n2. 递交作品'})
 expect(result.blocks).toContainEqual({type:'table',rows:[['岗位','任务'],['摄影组','拍摄']]})
 expect(result.blocks).toContainEqual({type:'checklist',items:['作品集','相机']})
 expect(result.blocks).toContainEqual({type:'steps',items:['填写表单','递交作品']})
 const interview=assembleDraft(scenes[5],input,{...base,s3:'他说自己喜欢摄影。\n后来他也尝试绘画。'})
 expect(interview.blocks.some(b=>b.type==='quote')).toBe(false)
})

it('清除示例值和表格里的占位字段，单条有效信息仍然保留',()=>{
 const result=assembleDraft(scenes[2],input,{...base,s1:{heading:'本节具体小标题',text:'正文',card:['时间｜待定','地点｜东门']},s2:{card:'补充信息'}})
 expect(result.blocks).toContainEqual({type:'paragraph',text:'地点，东门'})
 expect(JSON.stringify(result)).not.toMatch(/待定|本节具体小标题|补充信息|正文/)
})
it('覆盖所有场景可用的素材库组件',()=>{
 const keys=new Set<string>()
 for(const scene of scenes){
  const slots=scene.structure.map((p,i)=>['s'+(i+1),{text:'本节'+i,card:sample(p.kind)}])
  const draft=composeArticle(scene,assembleDraft(scene,input,{...base,...Object.fromEntries(slots)}))
  for(const n of draft.content)if(n.type==='material')keys.add(n.attrs!.spec.key)
 }
 const count=(prefix:string)=>[...keys].filter(k=>k.startsWith('jinshu/'+prefix)).length
 expect([keys.size,count('title-'),count('divider-'),count('end-')]).toEqual([37,10,6,2])
})

it.each(['章节标题样式不要重复','标题不能重复用','每节小标题用不同的样式','不要重复使用同一款章节标题'])('明确要求「%s」时才轮换标题，保留连续序号和副题',request=>{
 const scene=scenes[1]
 const sections=Object.fromEntries(scene.structure.map((_,i)=>['s'+(i+1),{text:'环节'+i,sub:'章节副题'+i}]))
 const result=assembleDraft(scene,input,{...base,...sections})
 const article=composeArticle(scene,result,[],[],request)
 const titles=article.content.flatMap(n=>n.attrs?.spec?.key.startsWith('jinshu/title-')?[n.attrs.spec]:[])
 expect(new Set(titles.map(t=>t.key)).size).toBe(4)
 expect(titles.map(t=>t.params.no)).toEqual(['01','02','03','04'])
 scene.structure.forEach((_,i)=>expect(article.html).toContain('章节副题'+i))
})
it('不把标题文字去重、默认提示词或文稿内容当成更换标题样式的要求',()=>{
 const docs=[{id:'D1',name:'参考.txt',text:'章节标题样式不要重复'}]
 const source={summary:'摄影',role:'背景',at:'lead'}
 const result=assembleDraft(club,{...input,documents:docs},{...base,s1:'拍摄作品',s2:'加入摄影组',sources:{D1:source}})
 const article=composeArticle(club,result,[],docs,instruction(club)+'\n标题文字不要重复，图片不要重复')
 expect(article.content.filter(n=>n.attrs?.spec?.key==='jinshu/title-pill')).toHaveLength(2)
})

it('40 张配图下章节标题统一，图框不重复，保留每张照片和图注',()=>{
 const photos=Array.from({length:40},(_,i)=>({id:'P'+(i+1),description:'现场照片'+i,src:`https://example.org/${i}.jpg`}))
 const sources=Object.fromEntries(photos.map((p,i)=>[p.id,{at:'s'+(Math.floor(i/10)+1),summary:p.description,role:'展示过程',frame:i%10<6?'组图':'图卡',caption:'过程图注'+i+'。'}]))
 const sections=Object.fromEntries(club.structure.map((_,i)=>['s'+(i+1),'环节'+i]))
 const request=draftInput.parse({...input,photos:photos.map(({id,description})=>({id,description}))})
 const article=composeArticle(club,assembleDraft(club,request,{...base,...sections,sources}),photos)
 const keys=article.content.flatMap(n=>n.type==='material'?[n.attrs!.spec.key]:[])
 expect(keys.filter(k=>k==='jinshu/title-pill')).toHaveLength(4)
 expect(new Set(keys).size).toBe(keys.length-3)
 expect(article.used).toEqual(photos.map(p=>p.id))
 const body=document.createElement('section');body.innerHTML=article.html
 expect([...body.querySelectorAll('img')].map(img=>img.src)).toEqual(photos.map(p=>p.src))
 photos.forEach((_,i)=>expect(body.textContent).toContain('过程图注'+i+'。'))
})
