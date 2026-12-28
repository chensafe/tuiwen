// @vitest-environment node
import {createHash,createHmac} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import Database from 'better-sqlite3'
import Fastify,{type FastifyInstance} from 'fastify'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {installAPI} from '../server/api'
import type {installAuth} from '../server/auth'
import {createStore} from '../server/store'
import type {personalModels} from '../server/personalAI'

const config={STUDIO_UPLOAD_PROVIDER:'qiniu',STUDIO_QINIU_ACCESS_KEY:'demo-ak',STUDIO_QINIU_SECRET_KEY:'demo-sk',STUDIO_QINIU_BUCKET:'demo-bucket',STUDIO_QINIU_DOMAIN:'https://img.example.com/',STUDIO_UPLOAD_URL:'https://custom.example.com/'}
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const hash=createHash('sha256').update(Buffer.from(png.split(',')[1],'base64')).digest('hex')
const keyPath=`qingjian/sha256/${hash}.png`
const archive=`qingjian/u_001/2027/01/${hash}.png`
const lookup={hash,mime:'image/png'}
const http=vi.fn()
const apps:FastifyInstance[]=[]
let dir:string
beforeEach(()=>{
 dir=mkdtempSync(join(tmpdir(),'qiniu-test-'))
 vi.useFakeTimers({toFake:['Date']})
 vi.setSystemTime(new Date('2026-12-31T16:01:00Z'))
 vi.stubGlobal('fetch',http.mockReset())
})
afterEach(async()=>{
 await Promise.all(apps.splice(0).map(app=>app.close()))
 vi.useRealTimers();vi.unstubAllGlobals()
 rmSync(dir,{recursive:true,force:true})
})

function images(env:Record<string,string|undefined>){
 const app=Fastify()
 apps.push(app)
 const store=createStore(dir)
 app.addHook('onClose',async()=>store.close())
 const auth={requireSession:async(req:{headers:Record<string,string>})=>({user:store.user(Number(req.headers.owner),'同学')}),limit:()=>{},active:()=>true} as unknown as ReturnType<typeof installAuth>
 installAPI(app,env,store,auth,{} as ReturnType<typeof personalModels>)
 return async(image=png,query?:object,owner=31001)=>{
  const res=await app.inject({method:'POST',url:query?'/api/images/lookup':'/api/images',headers:{owner:String(owner)},payload:query??{image}})
  return {status:res.statusCode,body:res.json()}
 }
}

it('使用限时、限定对象的七牛凭证和原图上传，只返回绑定域名地址',async()=>{
 http.mockImplementation(async(_url:string,{body}:{body:FormData})=>body?Response.json({key:body.get('key')}):{status:612})
 const result=await images(config)()
 expect(result.status).toBe(200)
 const [url,{body}]=http.mock.calls[1]
 expect(url).toBe('https://up.qiniup.com/')
 const key=body.get('key')
 expect(key).toBe(archive)
 expect(result.body).toEqual({url:`https://img.example.com/${key}`})
 const [accessKey,signature,policy]=body.get('token').split(':')
 expect(accessKey).toBe('demo-ak')
 expect(signature).toBe(createHmac('sha1','demo-sk').update(policy).digest('base64url')+'=')
 const rules=JSON.parse(Buffer.from(policy,'base64url').toString())
 expect(rules.insertOnly).toBe(1)
 expect(rules.scope).toBe(`demo-bucket:${key}`)
 expect(rules.deadline).toBeGreaterThan(Date.now()/1000)
 expect(body.get('file').type).toBe('image/png')
 expect(Buffer.from(await body.get('file').arrayBuffer()).toString('base64')).toBe(png.split(',')[1])
})

it('共享空间内查重、上传和复用都限定在指定目录，忽略旧目录的缓存',async()=>{
 const send=images({...config,STUDIO_QINIU_PREFIX:'tuiwen/'})
 const key='tuiwen/u_001/2027/01/'+hash+'.png'
 const cached=config.STUDIO_QINIU_DOMAIN+'qingjian/2026-01-01/12345678-1234-1234-1234-123456789abc.png'
 http.mockResolvedValueOnce({status:612}).mockResolvedValueOnce({status:612})
  .mockResolvedValueOnce(Response.json({key})).mockResolvedValueOnce(Response.json({hash:'etag'}))
 expect((await send(png,{...lookup,cached})).body.url).toBeNull()
 const result={status:200,body:{url:config.STUDIO_QINIU_DOMAIN+key}}
 expect(await send()).toEqual(result)
 expect(await send(png,lookup)).toEqual(result)
 expect(http).toHaveBeenCalledTimes(4)
 for(const i of [0,1,3]){
  const path=new URL(http.mock.calls[i][0]).pathname
  expect(Buffer.from(path.slice('/stat/'.length),'base64url').toString()).toBe('demo-bucket:'+(i===3?key:'tuiwen/sha256/'+hash+'.png'))
 }
 const form=http.mock.calls[2][1].body
 expect(form.get('key')).toBe(key)
 const policy=form.get('token').split(':')[2]
 expect(JSON.parse(Buffer.from(policy,'base64url').toString()).scope).toBe('demo-bucket:'+key)
})

it('拒绝无效的七牛目录，避免写到其他路径',async()=>{
 for(const prefix of ['/','../other','tuiwen/../other','tuiwen?x','/tuiwen']){
  expect((await images({...config,STUDIO_QINIU_PREFIX:prefix})()).status).toBe(503)
 }
 expect(http).not.toHaveBeenCalled()
})

it('缺少密钥、域名错误或图片格式不支持时不上传，也不回退到自定义图床',async()=>{
 const cases:Record<string,string>[]=[{STUDIO_QINIU_SECRET_KEY:''},{STUDIO_QINIU_DOMAIN:'http://img.example.com'},{STUDIO_QINIU_DOMAIN:'https://img.example.com/path'},{STUDIO_QINIU_REGION:'https://example.com'}]
 for(const invalid of cases){
  expect((await images({...config,...invalid})()).status).toBe(503)
 }
 expect((await images(config)('data:text/plain;base64,YQ==')).status).toBe(400)
 expect(http).not.toHaveBeenCalled()
})

it('指定区域上传，拒绝上游错误和不匹配的对象名',async()=>{
 const send=images({...config,STUDIO_QINIU_REGION:'z1'})
 http.mockResolvedValueOnce({status:612}).mockResolvedValueOnce(new Response('',{status:403})).mockResolvedValueOnce({status:612}).mockResolvedValueOnce(Response.json({key:'other'}))
 expect((await send()).status).toBe(502)
 expect((await send()).status).toBe(502)
 expect(http.mock.calls.filter(([url])=>url.startsWith('https://up-')).map(([url])=>url)).toEqual(['https://up-z1.qiniup.com/','https://up-z1.qiniup.com/'])
})

it('支持一篇 40 张图片逐张转存',async()=>{
 const send=images({...config,STUDIO_QINIU_REGION:'cn-east-2'})
 http.mockImplementation(async(_url:string,{body}:{body:FormData})=>body?Response.json({key:body.get('key')}):{status:612})
 for(let i=0;i<40;i++)expect((await send()).status).toBe(200)
 expect(http).toHaveBeenCalledTimes(80)
 expect(http.mock.calls[1][0]).toBe('https://up-cn-east-2.qiniup.com/')
})

it('未选择七牛时保留原自定义 JSON 上传接口',async()=>{
 http.mockResolvedValue(Response.json({url:'https://cdn.example.com/test.png'}))
 const send=images({STUDIO_UPLOAD_URL:config.STUDIO_UPLOAD_URL,STUDIO_UPLOAD_TOKEN:'demo'})
 expect((await send()).body.url).toBe('https://cdn.example.com/test.png')
 expect(http).toHaveBeenCalledWith(config.STUDIO_UPLOAD_URL,expect.objectContaining({body:JSON.stringify({image:png})}))
})

// Fetch may receive Kodo's non-standard codes; the Response constructor only accepts 200–599.
it('按区域查询 Kodo，签名仅针对目标空间和图片，不向 CDN 发送凭证',async()=>{
 http.mockResolvedValueOnce(Response.json({hash:'etag',status:0}))
 const result=await images({...config,STUDIO_QINIU_REGION:'cn-east-2'})(png,lookup)
 expect(result).toEqual({status:200,body:{url:config.STUDIO_QINIU_DOMAIN+keyPath}})
 expect(http).toHaveBeenCalledOnce()
 const [url,{headers,redirect}]=http.mock.calls[0]
 const host='rs-cn-east-2.qiniuapi.com'
 const path='/stat/'+Buffer.from(`demo-bucket:${keyPath}`).toString('base64').replace(/\+/g,'-').replace(/\//g,'_')
 expect(url).toBe(`https://${host}${path}`)
 expect(redirect).toBe('error')
 const date=headers['X-Qiniu-Date']
 expect(date).toMatch(/^\d{8}T\d{6}Z$/)
 const signed=`GET ${path}\nHost: ${host}\nContent-Type: application/x-www-form-urlencoded\nX-Qiniu-Date: ${date}\n\n`
 expect(headers.Authorization).toBe('Qiniu demo-ak:'+createHmac('sha1','demo-sk').update(signed).digest('base64url')+'=')
})

it('只把 612 当作不存在，查询异常和禁用图片不触发补传',async()=>{
 const send=images(config)
 http.mockResolvedValueOnce({status:612})
 expect(await send(png,lookup)).toEqual({status:200,body:{url:null}})
 for(const failure of [new Response('',{status:403}),new Response('',{status:404}),Response.json({}),Response.json({hash:'etag',status:1})]){
  http.mockResolvedValueOnce(failure)
  expect((await send(png,lookup)).status).toBe(502)
 }
 expect(http).toHaveBeenCalledTimes(5)
})

it('旧版随机地址仅允许查询当前域名下的历史图片',async()=>{
 const send=images(config)
 const cached=config.STUDIO_QINIU_DOMAIN+'qingjian/2026-01-01/12345678-1234-1234-1234-123456789abc.png'
 http.mockResolvedValueOnce({status:612}).mockResolvedValueOnce(Response.json({hash:'etag'}))
 expect((await send(png,{...lookup,cached})).body.url).toBe(cached)
 http.mockResolvedValueOnce({status:612})
 expect((await send(png,{...lookup,cached:'https://other.example.com/a.png'})).body.url).toBeNull()
 expect((await send(png,{...lookup,hash:'other'})).status).toBe(400)
 expect((await send(png,{...lookup,mime:'image/svg+xml'})).status).toBe(400)
 expect(http).toHaveBeenCalledTimes(3)
})

it('并发写入收到 614 时复查成功才复用，不覆盖对象',async()=>{
 const send=images(config)
 http.mockResolvedValueOnce({status:612}).mockResolvedValueOnce({status:614}).mockResolvedValueOnce(Response.json({hash:'etag'}))
 expect((await send()).body.url).toBe(config.STUDIO_QINIU_DOMAIN+archive)
 http.mockResolvedValueOnce({status:612}).mockResolvedValueOnce({status:614}).mockResolvedValueOnce({status:612})
 expect((await send()).status).toBe(502)
})

it('两人并发转存只上传一次，重启、跨月和更换域名后仍复用，分别记录使用时间',async()=>{
 const send=images(config),first=Date.now()
 const uploads:string[]=[]
 http.mockImplementation(async(_url:string,{body}:{body?:FormData})=>{
  if(body){
   await new Promise(resolve=>setTimeout(resolve,15))
   uploads.push(String(body.get('key')))
   return Response.json({key:body.get('key')})
  }
  return uploads.length?Response.json({hash:'etag'}):{status:612}
 })
 const expected={status:200,body:{url:config.STUDIO_QINIU_DOMAIN+archive}}
 expect(await Promise.all([send(),send(png,undefined,31002)])).toEqual([expected,expected])
 expect(uploads).toEqual([archive])
 await apps.pop()!.close()
 vi.setSystemTime(new Date('2027-04-01T00:00:00Z'))
 const other=images({...config,STUDIO_QINIU_DOMAIN:'https://new.example.com'})
 expect((await other(png,lookup,31002)).body.url).toBe('https://new.example.com/'+archive)
 expect(uploads).toHaveLength(1)
 const db=new Database(join(dir,'studio.sqlite'),{readonly:true})
 try{
  expect(db.prepare('SELECT object_key,uploader_id,bytes,uploaded FROM qiniu_images').all()).toEqual([
   {object_key:archive,uploader_id:31001,bytes:Buffer.from(png.split(',')[1],'base64').length,uploaded:first}
  ])
  expect(db.prepare('SELECT owner_id,first_used,last_used FROM qiniu_usage ORDER BY owner_id').all()).toEqual([
   {owner_id:31001,first_used:first,last_used:first},{owner_id:31002,first_used:first,last_used:Date.now()}
  ])
 }finally{db.close()}
})

it('跨账号补传沿用首次路径，查询故障不上传，切换空间或目录独立归档',async()=>{
 const send=images(config)
 http.mockImplementation(async(_url:string,{body}:{body?:FormData})=>body?Response.json({key:body.get('key')}):{status:612})
 expect((await send()).body.url).toBe(config.STUDIO_QINIU_DOMAIN+archive)
 vi.setSystemTime(new Date('2027-04-01T00:00:00Z'))
 http.mockResolvedValueOnce(new Response('',{status:403}))
 expect((await send(png,undefined,31002)).status).toBe(502)
 expect((await send(png,lookup,31002)).body.url).toBeNull()
 expect((await send(png,undefined,31002)).body.url).toBe(config.STUDIO_QINIU_DOMAIN+archive)
 for(const change of [{STUDIO_QINIU_BUCKET:'other'},{STUDIO_QINIU_PREFIX:'other'}]){
  const target=images({...config,...change})
  expect((await target(png,undefined,31002)).body.url).toBe(config.STUDIO_QINIU_DOMAIN+(change.STUDIO_QINIU_PREFIX||'qingjian')+'/u_002/2027/04/'+hash+'.png')
 }
 expect(http.mock.calls.filter(([,init])=>init.body)).toHaveLength(4)
})

it('上传响应丢失时不计为成功，重启后核实原路径再复用',async()=>{
 http.mockResolvedValueOnce({status:612}).mockRejectedValueOnce(new Error('connection lost'))
 expect((await images(config)()).status).toBe(502)
 await apps.pop()!.close()
 const db=new Database(join(dir,'studio.sqlite'),{readonly:true})
 try{
  expect(db.prepare('SELECT uploaded FROM qiniu_images').pluck().get()).toBeNull()
  expect(db.prepare('SELECT count(*) FROM qiniu_usage').pluck().get()).toBe(0)
 }finally{db.close()}
 vi.setSystemTime(new Date('2027-04-01T00:00:00Z'))
 http.mockResolvedValueOnce(Response.json({hash:'etag',fsize:68,putTime:17987870000000000}))
 expect((await images(config)(png,lookup,31002)).body.url).toBe(config.STUDIO_QINIU_DOMAIN+archive)
 expect(http).toHaveBeenCalledTimes(3)
 expect(Buffer.from(new URL(http.mock.calls[2][0]).pathname.slice(6),'base64url').toString()).toBe('demo-bucket:'+archive)
})
