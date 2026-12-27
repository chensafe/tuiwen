import {draftInput,editInput,verifyDraft,maxPhotos} from '../src/contracts'
import {writingMessage} from '../server/ai'
import {draftRequest,readMaterials,fillPhotoNotes} from '../src/WritingMaterials'
import {expect,it} from 'vitest'
import {Editor} from '@tiptap/core'
import {composeArticle} from '../src/composeArticle'
import {buildPrompt,instruction,scenes} from '../src/prompts'
import {exportBody,extensions} from '../src/document'
import {coverLayouts} from '../src/vendor/core/cover'
import {registry} from '../src/materials'

const response={title:'校园开放日',blocks:[
 {type:'paragraph',text:'第 02 组将展示作品。'},
 {type:'heading',text:'校园开放日'},
 {type:'heading',text:'参观安排'},
 {type:'paragraph',text:'时间：【待填写：日期】'},
 {type:'placeholder',text:'学生作品'},
 {type:'tip',text:'提前十分钟到场。'},
]}
it.each(scenes)('$name 提示词、版式、可编辑素材和预览与新稿一致',scene=>{
 const prompt=buildPrompt(instruction(scene),'第 02 组 $&')
 expect(prompt).toContain(scene.name)
 expect(scene.suggestedText).toBeTruthy()
 expect(scene.suggestedImages).toBeTruthy()
 expect(prompt).toContain('直接省略')
 expect(prompt).not.toMatch(/待填写|待核实/)
 for(const label of ['逐份审阅与定位','成稿结构','配图与素材库','交稿核对'])expect(prompt).toContain(`【${label}】`)
 expect(prompt).toContain('第 02 组 $&')
 expect(prompt).not.toContain('{{sel}}')
 expect(coverLayouts.some(l=>l.id===scene.cover)).toBe(true)
 const {html,content,design}=composeArticle(scene,response)
 expect(design.templateId).toBe(scene.template)
 expect(html).not.toMatch(/校园开放日|渲染失败|contenteditable/)
 expect(html).not.toMatch(/配图建议|待填写|待核实/)
 expect(html).toContain('提前十分钟到场。')
 const materials=content.filter(n=>n.type==='material')
 expect(materials).toHaveLength(4)
 for(const n of materials)expect(registry.has(n.attrs?.spec.key)).toBe(true)
 const editor=new Editor({element:document.createElement('div'),extensions,content:{type:'doc',attrs:{design},content}})
 try{
  expect(exportBody(editor).html).toBe(html)
  editor.commands.insertContent('补充')
  expect(editor.getText()).toContain('补充')
 }finally{editor.destroy()}
})
it('保留自定义指令及材料，兼容 md 的选区占位符',()=>{
 expect(buildPrompt('简洁：{{ SEL }}','第 02 组')).toBe('简洁：第 02 组')
 expect(buildPrompt('自定义','原文')).toBe('自定义\n\n写作材料：\n原文')
})
it('拒绝无正文和任意素材指令，富文本字符串按纯文本展示',()=>{
 const compose=(blocks:unknown[])=>composeArticle(scenes[0],{title:'测试',blocks})
 expect(()=>compose([{type:'heading',text:'只有标题'}])).toThrow()
 expect(()=>compose([...response.blocks,{type:'material',text:'未知'}])).toThrow()
 const {html}=compose([{type:'paragraph',text:'<strong>不解析</strong>'}])
 expect(html).toContain('&lt;strong&gt;不解析&lt;/strong&gt;')
})

const photos=[{id:'P1',description:'集体合影',src:'data:image/png;base64,AAAA'},{id:'P2',description:'展板',src:'data:image/png;base64,BBBB'}]
const reviews=[{id:'P1',summary:'班级集体照',role:'收束全文',position:'结尾'},{id:'P2',summary:'学生作品展板',role:'展示成果',position:'导语'}]
const photoResult={title:'开放日',reviews,blocks:[{type:'paragraph',text:'介绍作品。'},{type:'image',photoId:'P2',text:'现场展板'},{type:'paragraph',text:'活动结束。'},{type:'image',photoId:'P1',text:''}]}
it('根据模型选择的编号和顺序绑定本地照片、图注，未选图片不进入正文',()=>{
 const result={...photoResult,reviews:[...reviews,{id:'P3',summary:'另一角度的展板',role:'内容重复',position:'未采用'}]}
 const draft=composeArticle(scenes[1],result,[...photos,{id:'P3',description:'未选用',src:'data:image/png;base64,CCCC'}])
 expect(draft.used).toEqual(['P2','P1'])
 expect(draft.content[1].attrs).toEqual({src:photos[1].src,caption:'现场展板',alt:'现场展板'})
 expect(draft.content[3].attrs?.caption).toBe('集体合影')
 expect(draft.html).toContain(photos[1].src)
 expect(draft.html).not.toContain('CCCC')
 expect(draft.html).not.toMatch(/内容重复|收束全文|学生作品展板/)
 expect(draft.reviews[1].position).toContain('第 1 张配图')
})
it('拒绝不存在、重复、夹带图片地址的引用',()=>{
 for(const image of [{type:'image',photoId:'P3',text:''},photoResult.blocks[1],{...photoResult.blocks[1],src:'https://example.org/a.jpg'}]){
  const result={...photoResult,blocks:[...photoResult.blocks,image]}
  expect(()=>verifyDraft(result,photos)).toThrow()
  expect(()=>composeArticle(scenes[0],result,photos)).toThrow()
 }
 expect(()=>verifyDraft(photoResult,[])).toThrow()
})
it('默认只发送编号说明；有授权时使用逐图对应的缩略图消息',async()=>{
 const body=await draftRequest('写作',photos,false)
 expect(JSON.stringify(body)).not.toContain('base64')
 expect(writingMessage(draftInput.parse(body))).toContain('集体合影')
 expect(writingMessage(draftInput.parse(body))).toContain('未提供图片像素')
 const preview='data:image/jpeg;base64,AAAA'
 const pictures=body.photos.map(p=>({...p,preview}))
 expect(draftInput.safeParse({...body,photos:pictures}).success).toBe(false)
 expect(draftInput.safeParse({...body,photos:[pictures[0],pictures[0]],vision:true}).success).toBe(false)
 const parts=writingMessage(draftInput.parse({...body,photos:pictures,vision:true}))
 expect(parts.slice(1,3)).toEqual([{type:'text',text:'P1'},{type:'image_url',image_url:{url:preview}}])
 expect(writingMessage(draftInput.parse({prompt:'纯文稿'}))).toBe('纯文稿')
})
it('每篇可用 40 张照片，文稿不占名额，起稿和改写都拒绝第 41 张',async()=>{
 const full=Array.from({length:40},(_,i)=>({...photos[0],id:'P'+(i+1)}))
 const doc=Object.assign(new File(['活动'],'活动.md'),{text:async()=>'活动'})
 const batch=await readMaterials([doc],full)
 expect(batch.photos).toHaveLength(40)
 expect(batch.documents).toHaveLength(1)
 const extra=new File(['image'],'extra.jpg',{type:'image/jpeg'})
 await expect(readMaterials([extra],full)).rejects.toThrow('最多添加 40 张')
 await expect(readMaterials([extra,extra],full.slice(1))).rejects.toThrow('还可添加 1 张')
 const request=await draftRequest('回顾',batch.photos,false,batch.documents)
 expect(draftInput.parse(request).photos[39].id).toBe('P40')
 const input={...request,vision:true,photos:full.map(p=>({id:p.id,description:p.description,preview:p.src.replace('image/png','image/jpeg')}))}
 expect(editInput.parse({action:'润色',input}).input.photos).toHaveLength(40)
 expect(writingMessage(draftInput.parse(input)).slice(-2)).toEqual([{type:'text',text:'P40'},{type:'image_url',image_url:{url:input.photos[39].preview}}])
 input.photos.push({...input.photos[0],id:'P41'})
 expect(draftInput.safeParse(input).success).toBe(false)
 expect(editInput.safeParse({action:'润色',input}).success).toBe(false)
})
it('拒绝超量照片和非素材文件',async()=>{
 const bad=new File(['bad'],'bad.xyz')
 await expect(readMaterials([bad],[])).rejects.toThrow('请选择')
 await expect(readMaterials([bad],Array(maxPhotos).fill(photos[0]))).rejects.toThrow('最多')
})
it('十二个场景各有独立的素材依据、结构、组件建议与核对项',()=>{
 expect(scenes).toHaveLength(12)
 for(const field of ['suggestedText','suggestedImages','focus','sources','structure','visuals','check'] as const)expect(new Set(scenes.map(scene=>scene[field])).size).toBe(scenes.length)
})
it('只给主题也可以生成短文，不要求附件、小标题或配图',()=>{
 const {prompt,documents}=draftInput.parse({prompt:buildPrompt(instruction(scenes[2]),'校园开放日')})
 expect(prompt).toContain('校园开放日')
 const article=composeArticle(scenes[2],{title:'相约校园开放日',blocks:[response.blocks[0]]},[],documents)
 expect(article.html).toContain('第 02 组将展示作品。')
 expect(article.used).toEqual([])
 expect(article.components).toEqual([])
})
it('旧模型输出的缺项、图位和空章节不进入预览及稿件，保留同段有效内容',()=>{
 const article=composeArticle(scenes[2],{title:'校园开放日【待填写：日期】',blocks:[
  {type:'paragraph',text:'欢迎来校园。活动时间：【待核实：日期】。现场可以体验编程。'},
  {type:'heading',text:'报名信息'},
  {type:'info',rows:[['时间','待定'],['地点','待补充']]},
  {type:'tip',text:'【配图建议：主海报】'},
  {type:'placeholder',text:'活动二维码'},
 ]})
 expect(article.title).toBe('校园开放日')
 expect(article.html).toContain('欢迎来校园。现场可以体验编程。')
 expect(JSON.stringify(article.content)).not.toMatch(/报名信息|待定|配图|二维码|待补充|活动时间/)
})
it('信息网格只删除缺项，保留已知时间地点和正常的等待确认文案',()=>{
 const result=verifyDraft({title:'活动预告',blocks:[{type:'paragraph',text:'报名后请等待确认。'},
  {type:'info',rows:[['时间','周六下午'],['地点','东门'],['费用','未提供']]}]},[])
 expect(result.blocks).toEqual([{type:'paragraph',text:'报名后请等待确认。'},{type:'info',rows:[['时间','周六下午'],['地点','东门']]}])
})
it('文稿分批上传保留独立编号、名称与全文，图片预览逐张对应',async()=>{
 const file=(name:string,text:string)=>Object.assign(new File([text],name),{text:async()=>text})
 const batch=await readMaterials([file('报名.md','本期通知'),file('参考.txt','往期示例')],[])
 const {documents}=await readMaterials([file('更新.md','更正日期')],[],batch.documents.slice(1))
 expect(documents).toEqual([{id:'D2',name:'参考.txt',text:'往期示例'},{id:'D3',name:'更新.md',text:'更正日期'}])
 const input=await draftRequest('预告',photos,false,documents)
 const parts=writingMessage(draftInput.parse({...input,vision:true,photos:input.photos.map(p=>({...p,preview:'data:image/jpeg;base64,'+p.id}))}))
 if(typeof parts==='string')throw Error('未发送预览')
 expect(parts[0]).toMatchObject({text:expect.stringContaining(JSON.stringify(documents))})
 expect(parts.slice(1)).toEqual(photos.flatMap(p=>[{type:'text',text:p.id},{type:'image_url',image_url:{url:'data:image/jpeg;base64,'+p.id}}]))
 expect(draftInput.safeParse({...input,documents:[documents[0],documents[0]]}).success).toBe(false)
 expect(draftInput.safeParse({...input,prompt:'字'.repeat(45000)}).success).toBe(false)
 await expect(readMaterials([file('空.txt',' ')],[])).rejects.toThrow('没有可读取的文字')
})
it('必须逐项定位所有上传素材，包括未用、重复和缺少信息的素材',()=>{
 const docs=[{id:'D1',name:'通知.txt',text:'举办开放日'}]
 const doc={id:'D1',summary:'举办开放日',role:'确定主题',position:'导语'}
 const result={...photoResult,reviews:[doc,...reviews]}
 expect(verifyDraft(result,photos,docs).reviews).toHaveLength(3)
 expect(()=>verifyDraft(photoResult,photos,docs)).toThrow('D1')
 expect(()=>verifyDraft({...result,reviews:[doc,reviews[0]]},photos,docs)).toThrow('P2')
 expect(()=>verifyDraft({...result,reviews:[doc,doc,...reviews]},photos,docs)).toThrow('重复')
 expect(()=>verifyDraft({...result,reviews:[{...doc,id:'D2'},...reviews]},photos,docs)).toThrow('未知')
 expect(()=>verifyDraft({...result,reviews:[doc,reviews[0],{...reviews[1],position:'未采用'}]},photos,docs)).toThrow('不一致')
})
it.each([
 [{type:'info',rows:[['时间','周一'],['地点','东门']]},'doocs/InfoGrid','东门'],
 [{type:'table',rows:[['队名','作品'],['甲队','望远镜']]},'doocs/TableBlock','望远镜'],
 [{type:'steps',items:['登录','提交报名表']},'jinshu/b-step-cards','提交报名表'],
 [{type:'stats',rows:[['20人','到场'],['5套','教具']]},'jinshu/b-stat-ledger','20人'],
 [{type:'qa',question:'如何起步？',answer:'从一次试验开始。'},'jinshu/qa-interview','从一次试验开始'],
 [{type:'quote',text:'原文 ![图](https://example.org/a.png)'},'jinshu/quote-big','原文'],
 [{type:'letter',text:'祝你一路顺风。'},'jinshu/card-paper','一路顺风'],
] as const)('素材库组件 %s 只填入本稿纯文本，预览与可编辑稿一致',(block,key,expected)=>{
 const draft=composeArticle(scenes[0],{title:'测试',blocks:[response.blocks[0],block]})
 expect(draft.components).toEqual([registry.get(key)?.name])
 expect(draft.content[1].attrs?.spec.key).toBe(key)
 expect(draft.html).toContain(expected)
 expect(draft.html).not.toMatch(/<img|渲染失败/)
 const editor=new Editor({element:document.createElement('div'),extensions,content:{type:'doc',attrs:{design:draft.design},content:draft.content}})
 try{expect(exportBody(editor).html).toBe(draft.html)}finally{editor.destroy()}
})
it('拒绝错列表格、单步流程、无数字指标和任意组件参数',()=>{
 for(const block of [{type:'table',rows:[['甲','乙'],['甲','乙','丙']]},{type:'steps',items:['一步']},{type:'stats',rows:[['很多','人数'],['不少','天数']]},{type:'quote',text:'原话',params:{author:'未知'}}]){
  expect(()=>verifyDraft({title:'测试',blocks:[response.blocks[0],block]},[])).toThrow()
 }
})

it('旧稿名称与手改内容优先，不按序号覆盖换过的图片',()=>{
 const notes={description:'识别名称',details:'模型摆放在展台上。'}
 const batch=[photos[0],{...photos[1],description:''}]
 const returned={P1:notes,P2:notes}
 const current=[batch[0],{...batch[1],description:'识别中手改'}]
 expect(fillPhotoNotes(current,batch,returned)).toEqual(current.map(p=>({...p,details:notes.details})))
 const changed=[{...batch[0],src:'changed'},{...batch[1],details:'用户填写的内容'}]
 expect(fillPhotoNotes(changed,batch,returned)).toEqual([changed[0],{...changed[1],description:notes.description}])
})
it('关闭写作看图仍使用画面描述，图注不照搬长描述',async()=>{
 const annotated=photos.map(p=>({...p,details:'后方展板上有作品草图和制作过程。'}))
 const request=await draftRequest('回顾',annotated,false)
 for(const parsed of [draftInput.parse(request),editInput.parse({action:'润色',input:request}).input]){
  const message=writingMessage(parsed)
  expect(message).toContain(annotated[0].details)
  expect(message).toContain(annotated[0].description)
  expect(message).not.toContain('base64')
 }
 const article=composeArticle(scenes[1],photoResult,annotated)
 expect(article.html).not.toContain(annotated[0].details)
 expect(article.content[3].attrs?.caption).toBe('集体合影')
})

it('不同编号指向同一原图只保留正文首次出现的一张，并同步审阅记录',()=>{
 const article=composeArticle(scenes[0],photoResult,[{...photos[0],src:photos[1].src},photos[1]])
 expect(article.used).toEqual(['P2'])
 expect(article.reviews[0]).toMatchObject({position:'未采用',role:expect.stringContaining('P2')})
 expect(article.html.match(/<img/g)).toHaveLength(1)
})
it('同款内容卡只使用一次，重复卡片的文字仍可编辑且不影响另一篇',()=>{
 const blocks=[response.blocks[0],{type:'tip',text:'请走东门。'},{type:'tip',label:'入场',text:'出示学生证。'}]
 for(let i=0;i<2;i++){
  const article=composeArticle(scenes[0],{title:'安排',blocks})
  expect(article.content.filter(n=>n.attrs?.spec?.key==='doocs/TipBlock')).toHaveLength(1)
  expect(article.content[2].type).toBe('paragraph')
  expect(article.html).toContain('出示学生证。')
  expect(article.html).toContain('入场')
 }
})
