import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {Editor} from '@tiptap/core'
import {extensions,exportBody,materialNode,paragraph} from '../src/document'
import {imageTextRaw} from '../src/materials'
import {initialStyle} from '../src/themes'
import {bodyImages,uploadImage} from '../src/imageUploads'
import {draftImages} from '../src/DraftCenter'
import {assetPath} from '../src/draftStorage'
import {prepareRichTextForCopy} from '../src/vendor/core/clipboard'

const storage=vi.hoisted(()=>new Map<string,string>())
vi.mock('idb-keyval',()=>({get:async(k:string)=>storage.get(k),set:async(k:string,v:string)=>storage.set(k,v)}))
const first='data:image/png;base64,aGVsbG8=',second='data:image/jpeg;base64,d29ybGQ='
const url='https://img.example.com/demo.png'
const request=vi.fn()
beforeEach(()=>{vi.stubEnv('IMAGE_PROVIDER','custom');storage.clear();vi.stubGlobal('fetch',request.mockReset().mockImplementation(async()=>Response.json({url})))})
afterEach(()=>{vi.unstubAllEnvs();storage.clear();vi.unstubAllGlobals()})

it('只取实际显示的正文原图和组图，导出时替换，原稿、图注及普通文字保持不变',()=>{
 const raw=imageTextRaw([{src:first,alt:'甲'},{src:second,alt:'乙'}],'图注')
 const unused='data:image/png;base64,QUJD'
 const e=new Editor({element:document.createElement('div'),extensions,content:{type:'doc',attrs:{design:initialStyle},content:[paragraph(unused),{type:'image',attrs:{src:first,caption:'照片'}},materialNode({key:'jinshu/img-double',params:{},raw})]}})
 try{
  expect(bodyImages(e.view.dom)).toEqual(new Set([first,second]))
  const before=e.getJSON(),result=exportBody(e,initialStyle,new Map([[first,url]]))
  expect(result.html).toContain(url)
  expect(result.html).not.toContain(first)
  expect(result.html).toContain(second)
  expect(result.html).toContain(unused)
  expect(result.html).toContain('照片')
  expect(e.getJSON()).toEqual(before)
 }finally{e.destroy()}
})

it('复制私有图片只提交素材编号，不下载原图或把工作台地址写入正文',async()=>{
 vi.stubEnv('IMAGE_PROVIDER','qiniu')
 const assetId='12345678-1234-4321-8123-123456789abc',src='/api/assets/'+assetId
 const e=new Editor({element:document.createElement('div'),extensions,content:{type:'doc',attrs:{design:initialStyle},content:[{type:'image',attrs:{src}}]}})
 try{
  const exported=exportBody(e,initialStyle)
  const result=await prepareRichTextForCopy(exported.html,uploadImage,s=>assetPath.test(s))
  expect(request).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledWith('/api/images',expect.objectContaining({body:JSON.stringify({assetId})}))
  expect(result.html).toContain(url)
  expect(result.html).not.toContain('/api/assets/')
  expect(result.unresolved).toEqual([])
 }finally{e.destroy()}
})

it('只处理嵌入图片资源，不上传其他网络地址或旁边的素材',()=>{
 const root=document.createElement('div')
 root.innerHTML=`<img src="https://example.org/a.jpg"><img src="http://192.168.1.2/private"><svg><image href="${first}"/></svg><section style="background-image:url('${second}')"></section>`
 expect(bodyImages(root)).toEqual(new Set([first,second]))
 bodyImages(root,new Map([[first,url],[second,url]]))
 expect(bodyImages(root).size).toBe(0)
})

it('并发上传、重新打开和复制共用内容缓存，换图不会错用旧地址',async()=>{
 expect(await Promise.all([uploadImage(first),uploadImage(first)])).toEqual([url,url])
 expect([...storage.keys()][0]).toMatch(/:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824$/)
 const result=await prepareRichTextForCopy(`<img src="${first}">`,uploadImage)
 expect(result.html).toContain(url)
 expect(request).toHaveBeenCalledOnce()
 request.mockResolvedValueOnce(Response.json({url:url+'2'}))
 expect(await uploadImage(second)).toBe(url+'2')
 expect(request).toHaveBeenCalledTimes(2)
})

it('失败或关闭时不写缓存，重试只发送失败图',async()=>{
 await expect(uploadImage(first,()=>false)).rejects.toThrow('取消')
 expect(request).not.toHaveBeenCalled()
 request.mockResolvedValueOnce(Response.json({error:'图床不可用'},{status:503}))
 await expect(uploadImage(first)).rejects.toThrow('图床不可用')
 expect(storage.size).toBe(0)
 expect(await uploadImage(first)).toBe(url)
 expect(request).toHaveBeenCalledTimes(2)
})

it('无效输入及非 HTTPS 地址不进入缓存',async()=>{
 request.mockResolvedValueOnce(Response.json({url:'http://cdn.example.com/image.png'}))
 await expect(uploadImage('data:text/plain;base64,aGVsbG8=')).rejects.toThrow('图片格式不受支持')
 await expect(uploadImage(first)).rejects.toThrow('HTTPS')
 expect(storage.size).toBe(0)
})

it('七牛云无缓存时只发送摘要查询，清缓存后再次使用不传原图',async()=>{
 vi.stubEnv('IMAGE_PROVIDER','qiniu')
 expect(await Promise.all([uploadImage(first),uploadImage(first)])).toEqual([url,url])
 storage.clear()
 expect(await uploadImage(first)).toBe(url)
 expect(request).toHaveBeenCalledTimes(2)
 for(const [path,options] of request.mock.calls){
  expect(path).toBe('/api/images/lookup')
  expect(JSON.parse(options.body)).toEqual({hash:'2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',mime:'image/png'})
 }
})

it('七牛云有缓存仍核查，云端删除后复制会补传原图并刷新缓存',async()=>{
 vi.stubEnv('IMAGE_PROVIDER','qiniu')
 await uploadImage(first)
 request.mockResolvedValueOnce(Response.json({url:null})).mockResolvedValueOnce(Response.json({url:url+'2'}))
 const result=await prepareRichTextForCopy(`<img src="${first}">`,uploadImage)
 expect(result.html).toContain(url+'2')
 expect(request.mock.calls.map(([path])=>path)).toEqual(['/api/images/lookup','/api/images/lookup','/api/images'])
 expect(JSON.parse(request.mock.calls[1][1].body).cached).toBe(url)
 expect(JSON.parse(request.mock.calls[2][1].body)).toEqual({image:first})
 expect([...storage.values()]).toEqual([url+'2'])
})

it('七牛云查询出错、结果不明或等待期间关闭，不上传原图',async()=>{
 vi.stubEnv('IMAGE_PROVIDER','qiniu')
 request.mockResolvedValueOnce(Response.json({error:'查询失败'},{status:502})).mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({url:null}))
 await expect(uploadImage(first)).rejects.toThrow('查询失败')
 await expect(uploadImage(first)).rejects.toThrow()
 await expect(uploadImage(first,vi.fn().mockReturnValueOnce(true).mockReturnValue(false))).rejects.toThrow('取消')
 expect(request.mock.calls.map(([path])=>path)).toEqual(Array(3).fill('/api/images/lookup'))
 expect(storage.size).toBe(0)
})

it('文稿中心只收集正文实际配图，组图去重且备选素材单列',()=>{
 const [one,two,spare]=[1,2,3].map(n=>'/api/assets/12345678-1234-4321-8123-123456789ab'+n)
 const raw=imageTextRaw([{src:one,alt:'甲'},{src:two,alt:'乙'}],'图注')
 const content=[paragraph(spare),{type:'image',attrs:{src:one,caption:spare}},materialNode({key:'jinshu/img-double',params:{},raw}),{type:'image',attrs:{src:url}}]
 const photos=[one,spare].map((src,i)=>({id:'P'+i,src,description:''}))
 expect(draftImages({doc:{type:'doc',attrs:{design:initialStyle},content},photos})).toEqual({used:[one,two],spare:[spare],external:[url]})
})
