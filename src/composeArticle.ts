import {Editor,type JSONContent} from '@tiptap/core'
import {verifyDraft,omitMissing,type LocalPhoto,type WritingDocument,type featureKinds} from './contracts'
import {imageTextRaw,registry} from './materials'
import {extensions,exportBody,materialNode,paragraph} from './document'
import {styleFor} from './themes'
import type {Scene} from './prompts'

const features:Record<typeof featureKinds[number],[string,Record<string,string>]>={
 '背景':['card-border',{}],'现场手记':['b-tape-note',{label:'现场手记'}],
 '作品卡':['b-gradient-frame',{label:'作品一览'}],'成果卡':['card-gradient',{title:'作品亮点'}],
 '问题卡':['card-dashed',{}],'重点卡':['card-topbar',{title:'要点'}],
 '重点批注':['b-sidebar-label',{label:'重点'}],'回忆卡':['b-folded-card',{label:'校园记忆'}],'寄语':['b-centered-quote',{}],
}

export function composeArticle(scene:Scene,result:unknown,photos:LocalPhoto[]=[],documents:WritingDocument[]=[]){
 const {title,blocks,reviews,color,decoration,finish}=verifyDraft(result,photos,documents)
 const design=styleFor(scene.template)
 if(color)design.primary=color
 const divider=decoration?{圆点:'dots',菱形:'diamond',渐变:'gradient',星星:'stars',双线:'double',色块:'bars'}[decoration]:scene.divider
 const used:string[]=[]
 const content:JSONContent[]=[]
 const components=new Set<string>()
 function card(key:string,raw:string,params:Record<string,string>={}){
  components.add(registry.get(key)!.name)
  content.push(materialNode({key,raw,params,plain:true}))
 }
 let chapter=0,sectionTitle=''
 for(let i=0;i<blocks.length;i++){
  const block=blocks[i]
  if(block.type==='image'){
   const group=[block]
   if(block.frame==='组图')while(group.length<3){
    const next=blocks[i+1]
    if(next?.type!=='image'||next.frame!=='组图')break
    group.push(next);i++
   }
   const images=group.map(item=>{
    const photo=photos.find(p=>p.id===item.photoId)!
    used.push(photo.id)
    reviews.find(r=>r.id===photo.id)!.position+=' · 第 '+used.length+' 张配图'
    return {src:photo.src,alt:item.text||omitMissing(photo.description)}
   })
   const {src,alt}=images[0]
   if(!block.frame||block.frame==='原图')content.push({type:'image',attrs:{src,alt,caption:alt}})
   else{
    const key=images.length===3?'it-trio-collage':images.length===2?'img-double':block.frame==='侧栏'&&alt?'img-side':block.frame==='拍立得'?'img-polaroid':'img-card'
    const caption=images.map(img=>img.alt).filter(Boolean).join(' · ')
    card('jinshu/'+key,imageTextRaw(images,caption),images.length===3?{label:sectionTitle||'图集'}:{})
   }
   continue
  }
  switch(block.type){
   case 'feature':{
    const [key,defaults]=features[block.kind],params={...defaults}
    if(block.label&&defaults.label)params.label=block.label
    if(block.label&&defaults.title)params.title=block.label
    if(block.sub&&block.kind==='重点批注')params.sub=block.sub
    card('jinshu/'+key,block.text,params);continue
   }
   case 'timeline':card('jinshu/timeline',block.items.join('\n'));continue
   case 'checklist':card('jinshu/b-checklist',block.items.join('\n'),{title:block.label||'事项清单'});continue
   case 'info':case 'table':card(block.type==='info'?'doocs/InfoGrid':'doocs/TableBlock',block.rows.map(row=>row.join('|')).join('\n'));continue
   case 'steps':card('jinshu/b-step-cards',block.items.join('\n'),{title:block.label||'步骤'});continue
   case 'stats':card('jinshu/b-stat-ledger',block.rows.map(row=>row.join('：')).join('\n'),{title:block.label||'关键数据'});continue
   case 'qa':card('jinshu/qa-interview',block.question+'\n\n'+block.answer);continue
   case 'quote':card('jinshu/quote-big',block.text);continue
   case 'letter':card('jinshu/card-paper',block.text);continue
   case 'tip':card('doocs/TipBlock',block.text,{标题:block.label||'温馨提示'});continue
  }
  const {type,text}=block
  if(type==='heading'){
   if(text===title)continue
   if(content.length&&!chapter){
    content.push(materialNode({key:'jinshu/divider-'+divider,raw:'',params:{}}))
   }
   sectionTitle=text
   const no=String(++chapter).padStart(2,'0')
   const params:Record<string,string>={}
   if(['numbered','badge','chapter','part'].includes(scene.heading))params.no=no
   if(block.sub&&['numbered','leftbar','chapter'].includes(scene.heading))params.sub=block.sub
   card('jinshu/title-'+scene.heading,text,params)
  }else content.push(paragraph(text))
 }
 const ending=scene.cover==='literary'?'end-circle':'end-lines'
 content.push(materialNode({key:'jinshu/'+ending,raw:'',params:finish?{text:finish}:{}}))
 const editor=new Editor({element:document.createElement('div'),editable:false,extensions,content:{type:'doc',attrs:{design},content}})
 try{return {title,content,design,used,reviews,components:[...components],html:exportBody(editor).html}}
 finally{editor.destroy()}
}
