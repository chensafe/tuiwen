import Database from 'better-sqlite3'
import {mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {HttpError} from './errors.js'

const migration1=`
 CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT NOT NULL);
 CREATE TABLE user_ai_settings(owner_id INTEGER PRIMARY KEY REFERENCES users(id), url TEXT NOT NULL, model TEXT NOT NULL, secret TEXT NOT NULL);
 CREATE TABLE drafts(id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL, data TEXT NOT NULL);
 CREATE INDEX drafts_by_owner ON drafts(owner_id,updated DESC,id);
 CREATE TABLE assets(id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES users(id), mime TEXT NOT NULL, hash TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, UNIQUE(owner_id,hash));
 CREATE TABLE draft_assets(draft_id TEXT NOT NULL REFERENCES drafts(id), asset_id TEXT NOT NULL REFERENCES assets(id), PRIMARY KEY(draft_id,asset_id));`
const migration2=`
 CREATE TABLE qiniu_folders(id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL UNIQUE REFERENCES users(id));
 CREATE TABLE qiniu_images(
  id INTEGER PRIMARY KEY, bucket TEXT NOT NULL, prefix TEXT NOT NULL, hash TEXT NOT NULL,
  object_key TEXT NOT NULL, uploader_id INTEGER REFERENCES users(id), bytes INTEGER, uploaded INTEGER,
  UNIQUE(bucket,prefix,hash), UNIQUE(bucket,object_key));
 CREATE TABLE qiniu_usage(
  image_id INTEGER NOT NULL REFERENCES qiniu_images(id), owner_id INTEGER NOT NULL REFERENCES users(id),
  first_used INTEGER NOT NULL, last_used INTEGER NOT NULL, PRIMARY KEY(image_id,owner_id));
 CREATE INDEX qiniu_by_owner ON qiniu_usage(owner_id,last_used DESC);
 CREATE VIEW draft_qiniu_images AS
  SELECT d.draft_id, a.owner_id, u.image_id FROM draft_assets d
   JOIN assets a ON a.id=d.asset_id JOIN qiniu_usage u ON u.owner_id=a.owner_id
   JOIN qiniu_images i ON i.id=u.image_id AND i.hash=a.hash
  UNION
  SELECT d.id,d.owner_id,i.id FROM drafts d JOIN qiniu_images i ON instr(d.data,'/'||i.object_key)>0
   WHERE i.uploaded IS NOT NULL;`

export type Asset={id:string;mime:string;hash:string;width:number;height:number}
export function createStore(directory:string){
 const root=resolve(directory),assets=join(root,'assets')
 mkdirSync(assets,{recursive:true,mode:0o700})
 const db=new Database(join(root,'studio.sqlite'))
 try{
  db.pragma('foreign_keys = ON');db.pragma('journal_mode = WAL')
  const version=db.pragma('user_version',{simple:true})
  if(version===0||version===1)db.transaction(()=>{
   if(version===0)db.exec(migration1)
   db.exec(migration2);db.pragma('user_version = 2')
  })()
  else if(version!==2)throw Error('数据库版本不受此版本青简支持。')
 }catch(err){db.close();throw err}
 const userStmt=db.prepare('INSERT INTO users(id,name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name')
 const find=db.prepare('SELECT data,version,updated FROM drafts WHERE owner_id=? AND id=?')
 const insert=db.prepare('INSERT INTO drafts(id,owner_id,title,version,updated,data) VALUES(?,?,?,1,?,?)')
 const update=db.prepare('UPDATE drafts SET title=?, version=version+1, updated=?, data=? WHERE owner_id=? AND id=? AND version=?')
 const list=db.prepare(`SELECT id,title,version,updated,
  (SELECT count(*) FROM draft_assets WHERE draft_id=drafts.id) AS assetCount
  FROM drafts WHERE owner_id=? ORDER BY updated DESC,id LIMIT ? OFFSET ?`)
 const count=db.prepare('SELECT count(*) FROM drafts WHERE owner_id=?').pluck()
 const link=db.prepare('INSERT INTO draft_assets VALUES(?,?)')
 const unlink=db.prepare('DELETE FROM draft_assets WHERE draft_id=?')
 const getAsset=db.prepare('SELECT id,mime,hash,width,height FROM assets WHERE owner_id=? AND id=?')
 const hashAsset=db.prepare('SELECT id,mime,hash,width,height FROM assets WHERE owner_id=? AND hash=?')
 function asset(owner:number,id:string){
  const row=getAsset.get(owner,id) as Asset|undefined
  if(!row)throw new HttpError(404,'找不到该图片。')
  return row
 }
 function draft(owner:number,id:string){
  const row=find.get(owner,id) as {data:string;version:number;updated:number}|undefined
  if(!row)throw new HttpError(404,'找不到该草稿。')
  return {...JSON.parse(row.data),id,version:row.version,updated:row.updated}
 }
 const writeDraft=db.transaction((owner:number,data:{title:string},images:Set<string>,id?:string,version?:number)=>{
  for(const image of images)asset(owner,image)
  const time=Date.now(),json=JSON.stringify(data),draftId=id??randomUUID()
  if(id){
   if(!update.run(data.title,time,json,owner,id,version).changes){
    draft(owner,id)
    throw new HttpError(409,'草稿已在其他设备更新。可下载备份或另存为新稿。')
   }
   unlink.run(id)
  }else insert.run(draftId,owner,data.title,time,json)
  for(const image of images)link.run(draftId,image)
  return {id:draftId,version:id?version!+1:1,updated:time}
 })
 const getAI=db.prepare('SELECT url,model,secret FROM user_ai_settings WHERE owner_id=?')
 const putAI=db.prepare('INSERT INTO user_ai_settings VALUES(?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET url=excluded.url,model=excluded.model,secret=excluded.secret')
 const clearAI=db.prepare('DELETE FROM user_ai_settings WHERE owner_id=?')
 const addAsset=db.prepare('INSERT INTO assets VALUES(?,?,?,?,?,?)')
 const folder=db.prepare('INSERT INTO qiniu_folders(owner_id) VALUES(?) ON CONFLICT(owner_id) DO NOTHING')
 const folderId=db.prepare('SELECT id FROM qiniu_folders WHERE owner_id=?').pluck()
 const image=db.prepare('SELECT object_key FROM qiniu_images WHERE bucket=? AND prefix=? AND hash=?').pluck()
 const reserve=db.prepare(`INSERT INTO qiniu_images(bucket,prefix,hash,object_key,uploader_id,bytes)
  VALUES(?,?,?,?,?,?) ON CONFLICT(bucket,prefix,hash) DO NOTHING`)
 const confirm=db.prepare(`INSERT INTO qiniu_images(bucket,prefix,hash,object_key,bytes,uploaded)
  VALUES(?,?,?,?,?,?) ON CONFLICT(bucket,prefix,hash) DO UPDATE SET
  bytes=coalesce(qiniu_images.bytes,excluded.bytes), uploaded=coalesce(qiniu_images.uploaded,excluded.uploaded)
  WHERE qiniu_images.object_key=excluded.object_key RETURNING id`).pluck()
 const usage=db.prepare(`INSERT INTO qiniu_usage VALUES(?,?,?,?)
  ON CONFLICT(image_id,owner_id) DO UPDATE SET last_used=excluded.last_used`)
 const qiniu={
  key:(bucket:string,prefix:string,hash:string)=>image.get(bucket,prefix,hash) as string|undefined,
  // Reserve before sending bytes so a retry after a lost upload response checks the same key.
  reserve:db.transaction((bucket:string,prefix:string,hash:string,owner:number,ext:string,bytes:number)=>{
   folder.run(owner)
   const user=String(folderId.get(owner)).padStart(3,'0')
   const month=new Date(Date.now()+8*3600000).toISOString().slice(0,7).replace('-','/') // UTC+8
   reserve.run(bucket,prefix,hash,`${prefix}/u_${user}/${month}/${hash}.${ext}`,owner,bytes)
   return image.get(bucket,prefix,hash) as string
  }),
  confirm:(bucket:string,prefix:string,hash:string,key:string,bytes:number|null,uploaded:number)=>{
   const id=confirm.get(bucket,prefix,hash,key,bytes,uploaded) as number|undefined
   if(!id)throw Error('图床对象路径冲突')
   return id
  },
  use:(id:number,owner:number,now:number)=>usage.run(id,owner,now,now)
 }
 return {close:()=>db.close(),assets,qiniu,user(id:number,name:string){userStmt.run(id,name);return {id,name}},draft,writeDraft,
  count:(owner:number)=>count.get(owner),
  list:(owner:number,limit:number,offset:number)=>list.all(owner,limit,offset),asset,
  findAsset:(owner:number,hash:string)=>hashAsset.get(owner,hash) as Asset|undefined,
  addAsset:(owner:number,a:Asset)=>addAsset.run(a.id,owner,a.mime,a.hash,a.width,a.height),
  getAI:(owner:number)=>getAI.get(owner) as {url:string;model:string;secret:string}|undefined,
  putAI:(owner:number,url:string,model:string,secret:string)=>putAI.run(owner,url,model,secret),
  clearAI:(owner:number)=>clearAI.run(owner)}
}
export type Store=ReturnType<typeof createStore>
