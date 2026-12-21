import {Editor} from '@tiptap/core'
import {describe,it,expect} from 'vitest'
import {existsSync} from 'node:fs'
import {catalog,registry,renderMaterial,localizeExample} from '../src/materials'
import {extensions,parseArticle,exportBody,move,setDesign,layoutSource,applyLayout} from '../src/document'
import {initialStyle,styleFor,templates,themes,sheet} from '../src/themes'
import {verifyLayout} from '../src/contracts'
import {coverLayouts} from '../src/vendor/core/cover'
import {lintHtml} from '../src/vendor/core/lint'
import gifs from '../src/vendor/materials/gifs.json'
function editor(input:string){return new Editor({element:document.createElement('div'),extensions,content:{type:'doc',attrs:{design:initialStyle},content:parseArticle(input)}})}
describe('全量目录',()=>{
 it('核对分类与唯一键',()=>{expect(registry.size).toBe(228);expect(templates).toHaveLength(10);expect(new Set(themes.map(t=>t.id)).size).toBe(11);expect(coverLayouts).toHaveLength(6)})
 it.each(catalog)('$spec.key 样例可渲染',item=>{const html=renderMaterial(item.spec,initialStyle.primary,16);expect(html.trim()).not.toBe('');expect(html).not.toMatch(/data-failed|渲染失败|未知组件|<script/i);if(item.category==='gif')expect(html).toContain('.gif');if(item.category==='svg')expect(html).toContain('<svg')})
 it('124 个 GIF 变体可寻址',()=>{const files=gifs.flatMap(g=>(g.variants||[null]).map(v=>g.id+(v&&v!==g.defaultColor?'-'+v:'')+'.gif'));expect(new Set(files).size).toBe(124);for(const f of files)expect(existsSync('public/materials/gif/'+f)).toBe(true)})
 it.each(templates)('$name 导入、渲染、保存还原',t=>{const e=editor(t.content);setDesign(e,styleFor(t.id));const doc=e.getJSON();expect(doc.content?.length).toBeGreaterThan(1);const html=exportBody(e).html;expect(html).not.toMatch(/data-failed|data-id=|ProseMirror|contenteditable|渲染失败|未知组件/);expect(e.schema.nodeFromJSON(doc).toJSON()).toEqual(doc);e.destroy()})
 it.each(themes)('$name 切换主题不改原文',t=>{const e=editor(templates[0].content);const before=e.getJSON().content;setDesign(e,{theme:t.id});expect(e.getJSON().content).toEqual(before);expect(sheet({...initialStyle,theme:t.id})).not.toContain('var(--');e.commands.undo();expect(e.state.doc.attrs.design.theme).toBe('simple');e.destroy()})
})
it('图片与图注移动和撤销',()=>{const e=editor('![图注](/team.jpg)\n\n第 02 组\n\n第 02 组');expect(e.state.doc.childCount).toBe(3);move(e,0,2);expect(e.state.doc.lastChild?.attrs.caption).toBe('图注');e.commands.undo();expect(e.state.doc.firstChild?.attrs.caption).toBe('图注');e.destroy()})
it('纯文本保留空格、空行与重复内容',()=>{const text='   02 组\n\n02 组\n02 组';expect(parseArticle(text,false).map(x=>x.content?.[0]?.text||'').join('\n')).toBe(text)})
it('拒绝错序、缺块和替换文字',()=>{const source=[{id:'a',text:'01'},{id:'b',text:'02'}];const blocks=source.map(({id})=>({id,role:'heading'}));expect(verifyLayout(source,{blocks})).toEqual({blocks});for(const bad of [blocks.slice(1),blocks.toReversed(),[blocks[0],blocks[0]],[{...blocks[0],text:'改字'},blocks[1]]])expect(()=>verifyLayout(source,{blocks:bad})).toThrow()})
it('检查范围仅含版式与资源',()=>{expect(lintHtml('<p>第一，最低价，错别字</p>')).toEqual([]);expect(lintHtml('<img src="/x.jpg">').length).toBe(1)})

it('Markdown 导入保持用户图片 URL 与图注原样',()=>{
 const src='![学校照片](https://picsum.photos/seed/our-campus/640/400)'
 const content=parseArticle(src)
 expect(content[0].attrs?.src).toBe('https://picsum.photos/seed/our-campus/640/400')
 expect(content[0].attrs?.caption).toBe('学校照片')
 expect(parseArticle(src,false)[0].content?.[0]?.text).toBe(src)
})
it('仅对内置示例使用本地演示图',()=>{
 expect(localizeExample('![示例](https://picsum.photos/seed/demo/800/500)')).toContain('](/campus.jpg)')
 const source='![我的照片](https://picsum.photos/seed/private/800/500)'
 expect(parseArticle(source)[0].attrs?.src).toBe('https://picsum.photos/seed/private/800/500')
})
it('未知和未闭合素材块以原文保留并报告',()=>{
 const unknown=new Set<string>()
 const src='保留段落\n\n:::future-block{title="X"}\n不能丢失的正文\n:::'
 const result=parseArticle(src,true,unknown)
 expect([...unknown]).toEqual(['future-block'])
 expect(result.some(n=>n.content?.some(c=>c.text==='不能丢失的正文'))).toBe(true)
 const unclosed=parseArticle(':::future-block\n原文仍在末尾',true,unknown)
 expect(unclosed.some(n=>n.content?.some(c=>c.text==='原文仍在末尾'))).toBe(true)
 expect(unknown).toContain('future-block')
})
it('图文素材内的原图地址不参与示例图替换',()=>{
 const url='https://picsum.photos/seed/own/640/400?photo=02'
 const e=editor(`:::img-side{title="原图"}\n![现场](${url})\n说明\n:::`)
 expect(exportBody(e).html).toContain(url)
 e.destroy()
})
it('AI 排版保留重复段、行内标记、图片与原有标题级别，过期建议不写入',async()=>{
 const e=editor('第 **02** 组\n\n![现场](/team.jpg)\n\n第 **02** 组\n\n### 三级标题')
 await new Promise(resolve=>e.on('create',()=>resolve(true)))
 const before=e.state.doc
 const blocks=layoutSource(before).map(({id},i)=>({id,role:i===1?'paragraph':'heading'}))
 expect(blocks).toHaveLength(3)
 expect(()=>applyLayout(e,before,{blocks:blocks.toReversed()})).toThrow()
 expect(e.state.doc).toBe(before)
 expect(applyLayout(e,before,{blocks})).toBe(true)
 const next=e.state.doc
 next.check()
 expect(next.firstChild?.type.name).toBe('heading')
 expect(next.firstChild?.attrs).not.toHaveProperty('caption')
 expect(next.firstChild?.content.eq(before.firstChild!.content)).toBe(true)
 expect(next.child(1).eq(before.child(1))).toBe(true)
 expect(next.child(2).eq(before.child(2))).toBe(true)
 expect(next.lastChild?.attrs.level).toBe(3)
 expect(()=>applyLayout(e,before,{blocks})).toThrow('原稿已更新')
 e.commands.undo()
 expect(e.state.doc.eq(before)).toBe(true)
 e.destroy()
})
it.each(templates)('$name 同稿预览与确认导出一致，可一次撤销',t=>{
 const e=editor('## 校园活动\n\n第 02 组\n\n第 02 组\n\n![现场](/team.jpg)\n\n:::divider-diamond\n:::')
 setDesign(e,{templateId:'',line:2,fontSize:18,gap:21})
 const before=e.getJSON(),style=styleFor(t.id,e.state.doc.attrs.design)
 const preview=exportBody(e,style)
 expect(e.getJSON()).toEqual(before)
 const body=new DOMParser().parseFromString(preview.html,'text/html').body
 const p=body.querySelector<HTMLParagraphElement>('section > p')!
 expect(p.style.letterSpacing).not.toBe('')
 expect(p.style.fontSize).toBe('18px')
 expect(p.style.lineHeight).toBe('2')
 expect(body.querySelector('figcaption')?.textContent).toBe('现场')
 expect(body.querySelector('figure img')?.getAttribute('src')).toMatch(/\/team.jpg$/)
 setDesign(e,style)
 expect(exportBody(e).html).toBe(preview.html)
 expect(e.getJSON().content).toEqual(before.content)
 e.commands.undo()
 expect(e.getJSON()).toEqual(before)
 e.destroy()
})
