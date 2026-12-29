// @vitest-environment node
import {beforeEach,afterEach,expect,it,vi} from 'vitest'
import {mkdtempSync,rmSync,readFileSync,cpSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import type {FastifyInstance} from 'fastify'
import Database from 'better-sqlite3'
import {createApp} from '../server/app'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
const start=(dir:string,lan=false)=>createApp({STUDIO_DATA_DIR:dir,STUDIO_AI_ALLOW_LAN:String(lan),UNIFIED_AUTH_BASE_URL:'http://auth.example',STUDIO_AI_ALLOWED_ORIGINS:'http://model.example,http://other.example',STUDIO_AI_ENCRYPTION_KEY:'a4'.repeat(32),STUDIO_AI_KEY:'must-not-use',STUDIO_UPLOAD_PROVIDER:'qiniu',STUDIO_QINIU_ACCESS_KEY:'test',STUDIO_QINIU_SECRET_KEY:'test',STUDIO_QINIU_BUCKET:'test',STUDIO_QINIU_DOMAIN:'https://img.example'})
let app:FastifyInstance,root:string,dir:string,valid=true
const fetcher=vi.fn(async (input:URL|string,init?:RequestInit)=>{
 const url=new URL(input)
 if(url.host==='auth.example'){
  if(url.pathname.endsWith('/login')){
   const body=JSON.parse(String(init?.body))
   return Response.json(body.password==='demo'?{code:200,data:{name:'测试 '+body.studentId,token:'mock+'+body.studentId}}:{code:401})
  }
  if(url.pathname.endsWith('/validation-token'))return Response.json({code:200,data:valid})
  return Response.json({code:200,data:Number(url.searchParams.get('token')?.slice(5))})
 }
 if(url.hostname.endsWith('qiniuapi.com'))return Response.json({hash:'test-etag'})
 return Response.json({choices:[{message:{content:JSON.stringify(JSON.parse(String(init?.body)).messages[1].content==='测试连接'?{ok:true}:{blocks:[{id:'b1',role:'paragraph'}]})}}]})
})
beforeEach(async()=>{
 root=mkdtempSync(join(tmpdir(),'qingjian-test-'));dir=join(root,'data');valid=true
 vi.stubGlobal('fetch',fetcher.mockClear());app=await start(dir)
})
afterEach(async()=>{vi.useRealTimers();vi.unstubAllGlobals();await app.close();rmSync(root,{recursive:true,force:true})})
const client={'x-studio-client':'1'}
const login=(studentId='1001',password='demo')=>app.inject({method:'POST',url:'/api/auth/login',headers:client,payload:{studentId,password}})
async function session(id='1001'){
 const response=await login(id)
 expect(response.statusCode).toBe(200)
 return {...client,cookie:String(response.headers['set-cookie']).split(';')[0],'x-studio-workspace':response.json().workspace}
}
const draft={title:'私人草稿',doc:{type:'doc',attrs:{design:{}},content:[{type:'paragraph',content:[{type:'text',text:'正文'}]}]},original:'',cover:{layout:'minimal'},photos:[]}
async function asset(headers:Record<string,string>,mime='image/png'){
 const boundary='qingjian-test-boundary'
 const payload=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: ${mime}\r\n\r\n`),png,Buffer.from(`\r\n--${boundary}--\r\n`)])
 return app.inject({method:'POST',url:'/api/assets',headers:{...headers,'content-type':`multipart/form-data; boundary=${boundary}`},payload})
}
it('登录、退出、来源限制、会话复验和跨标签账号围栏',async()=>{
 expect((await app.inject('/api/drafts')).statusCode).toBe(401)
 expect((await login('1001','wrong')).statusCode).toBe(401)
 const a=await session(),b=await session('1002')
 const fenced={...a,cookie:b.cookie}
 expect((await app.inject({url:'/api/drafts',headers:fenced})).headers['x-studio-session-changed']).toBe('1')
 expect((await app.inject({method:'POST',url:'/api/drafts',headers:{...a,origin:'http://other.example'},payload:draft})).statusCode).toBe(403)
 expect((await app.inject({method:'POST',url:'/api/auth/logout',headers:a,payload:{}})).statusCode).toBe(200)
 expect((await app.inject({url:'/api/drafts',headers:a})).statusCode).toBe(401)
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(Date.now()+301000);valid=false
 expect((await app.inject({url:'/api/drafts',headers:b})).statusCode).toBe(401)
})
it('草稿和原图按账号隔离，版本冲突不覆盖，备份后可在新实例恢复',async()=>{
 const a=await session(),b=await session('1002')
 const img=await asset(a)
 expect(img.statusCode).toBe(201)
 expect((await asset(a)).json().id).toBe(img.json().id)
 expect((await asset(a,'image/jpeg')).statusCode).toBe(400)
 const {url,id:assetId}=img.json()
 const data={...draft,photos:[{id:'P1',description:'图',src:url}]}
 const create=(headers:Record<string,string>)=>app.inject({method:'POST',url:'/api/drafts',headers,payload:data})
 expect((await create(b)).statusCode).toBe(404)
 const created=await create(a);expect(created.statusCode).toBe(201)
 const {id,version}=created.json(),endpoint='/api/drafts/'+id
 expect((await app.inject({url:endpoint,headers:b})).statusCode).toBe(404)
 expect((await app.inject({url,headers:b})).statusCode).toBe(404)
 expect((await app.inject({method:'POST',url:'/api/images',headers:b,payload:{assetId}})).statusCode).toBe(404)
 expect(fetcher.mock.calls.filter(([u])=>String(u).includes('qiniu'))).toHaveLength(0)
 const exported=await app.inject({method:'POST',url:'/api/images',headers:a,payload:{assetId}})
 expect(exported.json().url).toMatch(/^https:\/\/img\.example\/qingjian\/sha256\//)
 const update=(headers:Record<string,string>,title:string)=>app.inject({method:'PUT',url:endpoint,headers,payload:{...data,title,expectedVersion:version}})
 expect((await update(b,'不应该保存')).statusCode).toBe(404)
 expect((await update(a,'第一台保存')).statusCode).toBe(200)
 expect((await update(a,'第二台过期')).statusCode).toBe(409)
 const list=await app.inject({url:'/api/drafts',headers:a})
 expect(list.json().items[0]).not.toHaveProperty('doc')
 expect(list.json()).toMatchObject({total:1,items:[{assetCount:1}]})
 const download=url+'?download=1'
 expect((await app.inject({url:download,headers:b})).statusCode).toBe(404)
 expect((await app.inject({url:download})).statusCode).toBe(401)
 const original=await app.inject({url:download,headers:a})
 expect(original.headers['content-disposition']).toBe(`attachment; filename="${assetId}.png"`)
 expect(original.rawPayload).toEqual(png)
 await app.close();const copy=join(root,'restored');cpSync(dir,copy,{recursive:true});app=await start(copy)
 expect((await app.inject({url:endpoint,headers:a})).statusCode).toBe(401)
 const resumed=await session()
 expect((await app.inject({url:endpoint,headers:resumed})).json()).toMatchObject({title:'第一台保存',photos:data.photos,version:2})
 expect((await app.inject({url,headers:resumed})).rawPayload).toEqual(png)
})
it('旧库升级保留私有草稿，同图跨账号只发布一次，草稿引用按各自保存结果更新',async()=>{
 const old=await session()
 const first=(await asset(old)).json()
 const withImage=(src:string)=>({...draft,photos:[{id:'P1',description:'图片',src}]})
 const create=(headers:Record<string,string>,src:string)=>app.inject({method:'POST',url:'/api/drafts',headers,payload:withImage(src)})
 const saved=(await create(old,first.url)).json()
 await app.close()
 const file=join(dir,'studio.sqlite'),v1=new Database(file)
 v1.exec('DROP VIEW draft_qiniu_images; DROP TABLE qiniu_usage; DROP TABLE qiniu_images; DROP TABLE qiniu_folders; PRAGMA user_version=1')
 v1.close()
 app=await start(dir)
 const a=await session(),b=await session('1002')
 const second=(await asset(b)).json()
 expect(first.id).not.toBe(second.id)
 const endpoint='/api/drafts/'+saved.id
 expect((await app.inject({url:endpoint,headers:a})).json().photos[0].src).toBe(first.url)
 expect((await app.inject({url:first.url,headers:b})).statusCode).toBe(404)
 let key='',uploads=0
 vi.stubGlobal('fetch',async(input:string|URL,init?:RequestInit)=>{
  const host=new URL(input).hostname
  if(host.endsWith('qiniuapi.com'))return key?Response.json({hash:'etag'}):{status:612}
  if(host==='up.qiniup.com'){
   const form=init!.body as FormData
   key=String(form.get('key'));uploads++
   return Response.json({key})
  }
  return fetcher(input,init)
 })
 const publish=(headers:Record<string,string>,assetId:string)=>app.inject({method:'POST',url:'/api/images',headers,payload:{assetId}})
 const url=(await publish(a,first.id)).json().url
 expect(url).toMatch(/^https:\/\/img\.example\/qingjian\/u_001\/\d{4}\/\d{2}\/[a-f0-9]{64}\.png$/)
 expect((await publish(b,second.id)).json().url).toBe(url)
 expect(uploads).toBe(1)
 const other=(await create(b,second.url)).json()
 const direct=(await create(b,url)).json()
 const db=new Database(file,{readonly:true})
 try{
  expect(db.pragma('user_version',{simple:true})).toBe(2)
  const links=db.prepare('SELECT draft_id FROM draft_qiniu_images').pluck()
  expect(new Set(links.all())).toEqual(new Set([saved.id,other.id,direct.id]))
  expect((await app.inject({method:'PUT',url:endpoint,headers:a,payload:{...draft,expectedVersion:saved.version}})).statusCode).toBe(200)
  expect(new Set(links.all())).toEqual(new Set([other.id,direct.id]))
  expect(db.prepare('SELECT count(*) FROM qiniu_usage').pluck().get()).toBe(2)
  expect(db.pragma('foreign_key_check')).toEqual([])
 }finally{db.close()}
})

it('开启内网模型后可直接配置私网 IPv4 和校内域名，仍排除本机和链路本地地址',async()=>{
 await app.close();app=await start(dir,true)
 const headers=await session()
 const save=(url:string,key='test-only')=>app.inject({method:'POST',url:'/api/ai-settings',headers,payload:{action:'save',url,model:'test',key}})
 for(const url of ['http://10.0.0.10:8000','http://172.16.0.1:11434','https://172.31.255.254:8443','http://192.168.1.20','http://model.lan:8080','http://campus-model:8000']){
  const r=await save(url)
  expect(r.statusCode).toBe(200)
  expect(r.json()).toMatchObject({ready:true,url:url+'/v1/chat/completions'})
  expect((await save(url,'')).statusCode).toBe(200)
 }
 expect((await save('http://10.0.0.20:8000','')).statusCode).toBe(400)
 for(const url of ['http://localhost:8000','http://127.0.0.1','http://0.0.0.0','http://[::1]','http://169.254.169.254','https://172.32.0.1:8443']){
  expect((await save(url)).statusCode).toBe(400)
 }
})

it('个人模型支持公网 HTTP 基础地址和自定义端口，不跨协议复用密钥',async()=>{
 const headers=await session()
 const save=(url:string,key='test-only')=>app.inject({method:'POST',url:'/api/ai-settings',headers,payload:{action:'save',url,model:'test',key}})
 const saved=await save('http://api.example.com:80')
 expect(saved.statusCode).toBe(200)
 expect(saved.json()).toMatchObject({ready:true,url:'http://api.example.com/v1/chat/completions'})
 expect((await save('https://api.example.com/v1','')).statusCode).toBe(400)
 expect((await save('https://api.example.com/v1')).statusCode).toBe(200)
 expect((await save('http://api.example.com/v1','')).statusCode).toBe(400)
 expect((await save('http://api.example.com:8000/v1/chat/completions')).json()).toMatchObject({ready:true,url:'http://api.example.com:8000/v1/chat/completions'})
 for(const url of ['http://localhost:8000','http://10.0.0.10:8000','http://169.254.169.254','http://[::1]','ftp://api.example.com','http://user:pass@api.example.com']){
  expect((await save(url)).statusCode).toBe(400)
 }
})

it('个人模型按当前用户调用，密钥不回显、更换地址不能沿用、清除不回退',async()=>{
 const a=await session(),b=await session('1002')
 const action=(headers:Record<string,string>,payload:object)=>app.inject({method:'POST',url:'/api/ai-settings',headers,payload})
 const calls=(headers:Record<string,string>)=>app.inject({method:'POST',url:'/api/layout',headers,payload:{blocks:[{id:'b1',text:'正文'}]}})
 expect((await calls(a)).statusCode).toBe(503)
 const key='A-test-key-plaintext',url='http://model.example/v1',model='model-a'
 expect((await action(a,{action:'test',url,model,key})).json()).toEqual({ok:true})
 expect((await action(a,{action:'read'})).json().ready).toBe(false)
 const result=await action(a,{action:'save',url,model,key});expect(result.json().ready).toBe(true);expect(result.body).not.toContain(key)
 expect((await action(a,{action:'save',url:'http://other.example/v1',model,key:''})).statusCode).toBe(400)
 expect((await action(a,{action:'save',url:'http://127.0.0.1/v1',model,key})).statusCode).toBe(400)
 expect((await action(b,{action:'save',url:'http://other.example/v1',model:'model-b',key:'B-test-key'})).statusCode).toBe(200)
 expect((await calls(a)).statusCode).toBe(200)
 expect(fetcher.mock.lastCall?.[1]?.headers).toHaveProperty('Authorization','Bearer '+key)
 expect((await calls(b)).statusCode).toBe(200)
 expect(fetcher.mock.lastCall?.[1]?.headers).toHaveProperty('Authorization','Bearer B-test-key')
 expect(readFileSync(join(dir,'studio.sqlite-wal')).includes(Buffer.from(key))).toBe(false)
 expect((await action(a,{action:'reset'})).json().ready).toBe(false)
 expect((await calls(a)).statusCode).toBe(503)
 expect((await action(b,{action:'read'})).json().model).toBe('model-b')
})

it('文稿中心按保存时间倒序分页，统计不包含其他账号',async()=>{
 const a=await session(),b=await session('1002')
 vi.useFakeTimers({toFake:['Date']})
 for(let i=0;i<51;i++){
  vi.setSystemTime(Date.now()+1000)
  const created=await app.inject({method:'POST',url:'/api/drafts',headers:a,payload:{...draft,title:String(i)}})
  expect(created.statusCode).toBe(201)
 }
 const first=(await app.inject({url:'/api/drafts',headers:a})).json()
 expect(first).toMatchObject({total:51,more:true})
 expect(first.items).toHaveLength(50)
 expect(first.items[0].title).toBe('50')
 expect((await app.inject({url:'/api/drafts?offset=50',headers:a})).json()).toMatchObject({total:51,more:false,items:[{title:'0'}]})
 expect((await app.inject({url:'/api/drafts',headers:b})).json()).toEqual({total:0,more:false,items:[]})
})

it.runIf(existsSync('dist/index.html'))('工作台和文稿深链接可直接打开前端页面',async()=>{
 for(const url of ['/login','/workspace','/editor/new','/editor/00000000-0000-4000-8000-000000000000']){
  const response=await app.inject({url})
  expect(response.statusCode).toBe(200)
  expect(response.headers['content-type']).toContain('text/html')
  expect(response.body).toContain('<div id=\"root\"></div>')
 }
})
