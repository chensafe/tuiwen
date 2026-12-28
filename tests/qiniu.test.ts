// @vitest-environment node
import {createHash,createHmac} from 'node:crypto'
import Fastify,{type FastifyInstance} from 'fastify'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {installAPI} from '../server/api'
import type {installAuth} from '../server/auth'
import type {Store} from '../server/store'
import type {personalModels} from '../server/personalAI'

const config={STUDIO_UPLOAD_PROVIDER:'qiniu',STUDIO_QINIU_ACCESS_KEY:'demo-ak',STUDIO_QINIU_SECRET_KEY:'demo-sk',STUDIO_QINIU_BUCKET:'demo-bucket',STUDIO_QINIU_DOMAIN:'https://img.example.com/',STUDIO_UPLOAD_URL:'https://custom.example.com/'}
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const hash=createHash('sha256').update(Buffer.from(png.split(',')[1],'base64')).digest('hex')
const keyPath=`qingjian/sha256/${hash}.png`
const lookup={hash,mime:'image/png'}
const http=vi.fn()
const apps:FastifyInstance[]=[]
beforeEach(()=>{vi.stubGlobal('fetch',http.mockReset())})
afterEach(async()=>{await Promise.all(apps.splice(0).map(app=>app.close()));vi.unstubAllGlobals()})

function images(env:Record<string,string>){
 const app=Fastify()
 apps.push(app)
 const auth={requireSession:async()=>({user:{id:1}}),limit:()=>{},active:()=>true} as unknown as ReturnType<typeof installAuth>
 installAPI(app,env,{} as Store,auth,{} as ReturnType<typeof personalModels>)
 return async(image=png,query?:object)=>{
  const res=await app.inject({method:'POST',url:query?'/api/images/lookup':'/api/images',payload:query??{image}})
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
 expect(key).toBe(keyPath)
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
 const key='tuiwen/sha256/'+hash+'.png'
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
  expect(Buffer.from(path.slice('/stat/'.length),'base64url').toString()).toBe('demo-bucket:'+key)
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
 expect((await send()).body.url).toBe(config.STUDIO_QINIU_DOMAIN+keyPath)
 http.mockResolvedValueOnce({status:612}).mockResolvedValueOnce({status:614}).mockResolvedValueOnce({status:612})
 expect((await send()).status).toBe(502)
})
