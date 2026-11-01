import {Hono} from 'hono'
import {compare} from 'bcryptjs'
import {SignJWT,jwtVerify} from 'jose'

type Env={DB:D1Database;SYNC_API_KEY:string;CEO_API_KEY:string;APP_VERSION?:string;UPDATE_X64_URL?:string;UPDATE_X64_SHA256?:string;UPDATE_X86_URL?:string;UPDATE_X86_SHA256?:string}
type SyncEvent={id:string;type:string;entity_id:string;branch_id:number|null;device_id:string;created_at:string;payload:Record<string,unknown>}
const app=new Hono<{Bindings:Env}>()
const denied=(c:any)=>c.json({detail:'Invalid synchronization credentials'},401)
const validKey=(actual:string|undefined,expected:string|undefined)=>Boolean(actual&&expected&&actual===expected)
const credentialHash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(byte=>byte.toString(16).padStart(2,'0')).join('')

async function validOwner(c:any){
  if(validKey(c.req.header('X-CEO-Key'),c.env.CEO_API_KEY))return true
  try{
    const token=c.req.header('X-Owner-Token');if(!token)return false
    const {payload}=await jwtVerify(token,new TextEncoder().encode(c.env.CEO_API_KEY),{issuer:'bidzy-sync',audience:'bidzy-desktop'})
    if(payload.device_id!==c.req.header('X-Device-Id'))return false
    const owner:any=await c.env.DB.prepare('SELECT password_hash FROM cloud_owner WHERE id=1').first()
    const device:any=await c.env.DB.prepare('SELECT status,credential_hash FROM device_registry WHERE device_id=?1').bind(payload.device_id).first()
    return Boolean(owner&&device?.status==='approved'&&device.credential_hash===await credentialHash(c.req.header('X-Device-Credential')||'')&&payload.owner_version===await credentialHash(owner.password_hash))
  }catch{return false}
}

async function registerDevice(c:any,deviceId:string,branch:string,deviceName:string,architecture:string,appVersion:string){
  const credential=c.req.header('X-Device-Credential')||'',legacy=validKey(c.req.header('X-Sync-Key'),c.env.SYNC_API_KEY)
  if(!credential&&!legacy)return null
  const hash=credential?await credentialHash(credential):null,activationCode=String((await c.req.json().catch(()=>({}))).activation_code||'').replace(/\D/g,'').slice(0,6)
  await c.env.DB.prepare("INSERT INTO device_registry(device_id,device_name,branch_name,architecture,app_version,credential_hash,activation_code,status) VALUES(?1,?2,?3,?4,?5,?6,?7,'pending') ON CONFLICT(device_id) DO UPDATE SET device_name=excluded.device_name,branch_name=CASE WHEN ?8=1 AND excluded.branch_name!='Unassigned' THEN excluded.branch_name ELSE device_registry.branch_name END,architecture=excluded.architecture,app_version=excluded.app_version,credential_hash=COALESCE(device_registry.credential_hash,excluded.credential_hash),activation_code=COALESCE(NULLIF(excluded.activation_code,''),device_registry.activation_code),last_seen=CURRENT_TIMESTAMP").bind(deviceId,deviceName,branch||'Unassigned',architecture,appVersion,hash,activationCode,legacy?1:0).run()
  const device:any=await c.env.DB.prepare('SELECT * FROM device_registry WHERE device_id=?1').bind(deviceId).first()
  if(!device||(!legacy&&device.credential_hash!==hash))return null
  return device
}
const deviceDenied=(c:any,status:string)=>c.json({detail:status==='disabled'?'This laptop has been disabled by the CEO':'This laptop is awaiting CEO approval',device_status:status},403)

app.get('/api/health',c=>c.json({status:'ok',service:'Bidzy synchronization service'}))
app.get('/api/app/version',async c=>{
  const version=c.env.APP_VERSION||'2.5.1',base=`https://github.com/windbox1/bidzy-inventory-downloads/releases/download/v${version}`
  const x64Url=c.env.UPDATE_X64_URL||`${base}/BidzyInventory-Setup-x64.exe`,x86Url=c.env.UPDATE_X86_URL||`${base}/BidzyInventory-Setup-x86.exe`
  const readHash=async(url:string,configured?:string)=>configured||await fetch(`${url}.sha256`).then(r=>r.ok?r.text():'').then(v=>v.trim().split(/\s+/)[0]).catch(()=>'')
  const [x64Hash,x86Hash]=await Promise.all([readHash(x64Url,c.env.UPDATE_X64_SHA256),readHash(x86Url,c.env.UPDATE_X86_SHA256)])
  return c.json({version,x64:{url:x64Url,sha256:x64Hash},x86:{url:x86Url,sha256:x86Hash}})
})

app.post('/api/device/register',async c=>{
  const body=await c.req.json<any>(),deviceId=String(body.device_id||'').trim()
  if(!deviceId)return c.json({detail:'Device ID is required'},400)
  const device=await registerDevice(c,deviceId,String(body.branch||''),String(body.device_name||''),String(body.architecture||''),String(body.app_version||''))
  if(!device)return denied(c)
  const control:any=await c.env.DB.prepare('SELECT generation FROM sync_control WHERE id=1').first()
  return c.json({device_id:device.device_id,status:device.status,branch:device.branch_name,last_seen:device.last_seen,generation:Number(control?.generation||0)})
})

app.post('/api/sync/owner/authenticate',async c=>{
  const body=await c.req.json<any>(),deviceId=c.req.header('X-Device-Id')||''
  if(!deviceId)return c.json({detail:'Device ID is required'},400)
  const device=await registerDevice(c,deviceId,'',c.req.header('X-Device-Name')||'',c.req.header('X-Architecture')||'',c.req.header('X-App-Version')||'')
  if(!device)return denied(c)
  if(device.status!=='approved')return deviceDenied(c,device.status)
  const login=String(body.login||'').trim().toLowerCase(),owner:any=await c.env.DB.prepare('SELECT login,name,password_hash FROM cloud_owner WHERE id=1').first()
  if(!owner)return c.json({detail:'The cloud administrator account has not been set up'},409)
  if(String(owner.login).trim().toLowerCase()!==login||!await compare(String(body.password||''),String(owner.password_hash||'')))return c.json({detail:'Invalid phone number, email or password'},401)
  const access_token=await new SignJWT({device_id:deviceId,owner_version:await credentialHash(owner.password_hash)}).setProtectedHeader({alg:'HS256'}).setIssuer('bidzy-sync').setAudience('bidzy-desktop').setIssuedAt().setExpirationTime('8h').sign(new TextEncoder().encode(c.env.CEO_API_KEY))
  return c.json({account:{login:owner.login,name:owner.name,role:'admin',cloud_token:access_token}})
})

app.post('/api/sync/owner/change-password',async c=>{
  const body=await c.req.json<any>(),deviceId=c.req.header('X-Device-Id')||''
  if(!deviceId)return c.json({detail:'Device ID is required'},400)
  const device=await registerDevice(c,deviceId,'',c.req.header('X-Device-Name')||'',c.req.header('X-Architecture')||'',c.req.header('X-App-Version')||'')
  if(!device)return denied(c)
  if(device.status!=='approved')return deviceDenied(c,device.status)
  const login=String(body.login||'').trim().toLowerCase(),owner:any=await c.env.DB.prepare('SELECT login,password_hash FROM cloud_owner WHERE id=1 AND lower(login)=?1').bind(login).first()
  if(!owner||!await compare(String(body.current_password||''),String(owner.password_hash||'')))return c.json({detail:'Current CEO password is incorrect'},401)
  const passwordHash=String(body.password_hash||''),name=String(body.name||'').trim()
  if(!/^\$2[aby]\$/.test(passwordHash)||!name)return c.json({detail:'New owner account details are invalid'},400)
  await c.env.DB.prepare('UPDATE cloud_owner SET name=?1,password_hash=?2,updated_at=CURRENT_TIMESTAMP WHERE id=1').bind(name,passwordHash).run()
  return c.json({ok:true})
})

app.post('/api/sync/push',async c=>{
  const body=await c.req.json<{events?:SyncEvent[];generation?:number}>()
  const control:any=await c.env.DB.prepare('SELECT generation FROM sync_control WHERE id=1').first()
  if(Number(body.generation||0)!==Number(control?.generation||0))return c.json({detail:'Business records were reset. Update every laptop to version 2.5.7 or later and synchronize before sending new records.'},409)
  if(!Array.isArray(body.events)||body.events.length===0)return c.json({accepted:[]})
  if(body.events.length>100)return c.json({detail:'A synchronization batch cannot exceed 100 events'},400)
  const first=body.events[0],branch=String(first?.payload?.branch||'')
  const device=await registerDevice(c,first.device_id,branch,c.req.header('X-Device-Name')||'',c.req.header('X-Architecture')||'',c.req.header('X-App-Version')||'')
  if(!device)return denied(c)
  if(device.status!=='approved')return deviceDenied(c,device.status)
  const legacy=validKey(c.req.header('X-Sync-Key'),c.env.SYNC_API_KEY),isOwner=await validOwner(c)
  const accepted:string[]=[]
  for(const event of body.events){
    if(!event?.id||!event.type||!event.device_id||!event.payload)continue
    const payload=event.payload
    if(event.device_id!==device.device_id)continue
    if(!legacy&&!isOwner&&String(payload.branch||'')!==device.branch_name)continue
    if(await c.env.DB.prepare('SELECT id FROM sync_events WHERE id=?1').bind(event.id).first()){accepted.push(event.id);continue}
    if(event.type==='user.upserted'&&await c.env.DB.prepare('SELECT login FROM cloud_user_removals WHERE login=?1').bind(String(payload.login||'')).first()){accepted.push(event.id);continue}
    const statements=[c.env.DB.prepare('INSERT OR IGNORE INTO sync_events(id,event_type,entity_id,branch_id,device_id,event_created_at,payload) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(event.id,event.type,event.entity_id,event.branch_id,event.device_id,event.created_at,JSON.stringify(payload))]
    if(event.type==='sale.completed')statements.push(c.env.DB.prepare('INSERT OR IGNORE INTO cloud_sales(event_id,local_sale_id,invoice_no,branch_name,customer_name,user_name,user_role,subtotal,discount,total,payment_method,sold_at,device_id,items_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)').bind(event.id,String(payload.sale_id||event.entity_id),String(payload.invoice_no||''),String(payload.branch||'Unassigned'),String(payload.customer||'Walk-in customer'),String(payload.user||'Unknown'),String(payload.role||'sales'),Number(payload.subtotal||0),Number(payload.discount||0),Number(payload.total||0),String(payload.payment_method||''),String(payload.created_at||event.created_at),event.device_id,JSON.stringify(payload.items||[])))
    if(event.type==='sale.completed'&&Array.isArray(payload.items))for(const item of payload.items as Record<string,unknown>[])statements.push(c.env.DB.prepare('INSERT OR IGNORE INTO cloud_stock_movements(movement_id,event_id,branch_name,sku,quantity_change,reason,occurred_at,device_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)').bind(`${event.id}:${String(item.sku||'')}`,event.id,String(payload.branch||'Unassigned'),String(item.sku||''),-Math.abs(Number(item.quantity||0)),'sale',String(payload.created_at||event.created_at),event.device_id))
    if(event.type==='product.created')statements.push(c.env.DB.prepare('INSERT INTO cloud_products(event_id,local_product_id,sku,name,category,branch_name,stock,reorder_level,cost_price,selling_price,created_by,device_id,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(branch_name,sku) DO NOTHING').bind(event.id,String(payload.product_id||event.entity_id),String(payload.sku||''),String(payload.name||''),String(payload.category||''),String(payload.branch||'Unassigned'),Number(payload.stock||0),Number(payload.reorder_level||0),isOwner?Number(payload.cost_price||0):0,Number(payload.selling_price||0),String(payload.created_by||'Unknown'),event.device_id,event.created_at))
    if(event.type==='product.priced'){
      const price=Number(payload.selling_price),cost=Number(payload.cost_price)
      if(!Number.isFinite(price)||price<=0)continue
      if(payload.cost_price!==undefined&&!isOwner)continue
      if(!await c.env.DB.prepare('SELECT sku FROM cloud_products WHERE branch_name=?1 AND sku=?2').bind(String(payload.branch),String(payload.sku)).first())continue
      if(payload.cost_price!==undefined){
        if(!Number.isFinite(cost)||cost<0)continue
        statements.push(c.env.DB.prepare('UPDATE cloud_products SET selling_price=?1,cost_price=?2,updated_at=?3 WHERE branch_name=?4 AND sku=?5 AND updated_at<=?3').bind(price,cost,event.created_at,String(payload.branch),String(payload.sku)))
      }else statements.push(c.env.DB.prepare('UPDATE cloud_products SET selling_price=?1,updated_at=?2 WHERE branch_name=?3 AND sku=?4 AND updated_at<=?2').bind(price,event.created_at,String(payload.branch),String(payload.sku)))
    }
    if(event.type==='stock.adjusted')statements.push(c.env.DB.prepare('INSERT OR IGNORE INTO cloud_stock_movements(movement_id,event_id,branch_name,sku,quantity_change,reason,occurred_at,device_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)').bind(event.id,event.id,String(payload.branch||'Unassigned'),String(payload.sku||''),Number(payload.quantity_change||0),String(payload.reason||'adjustment'),String(payload.created_at||event.created_at),event.device_id))
    if(event.type==='debt.upserted')statements.push(c.env.DB.prepare('INSERT INTO cloud_debts(branch_name,local_debt_id,debtor_name,phone,amount,created_by,note,debt_date,paid_at,paid_by,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,CURRENT_TIMESTAMP) ON CONFLICT(branch_name,local_debt_id) DO UPDATE SET debtor_name=excluded.debtor_name,phone=excluded.phone,amount=excluded.amount,created_by=excluded.created_by,note=excluded.note,debt_date=excluded.debt_date,paid_at=excluded.paid_at,paid_by=excluded.paid_by,updated_at=CURRENT_TIMESTAMP').bind(String(payload.branch||'Unassigned'),String(payload.debt_id||event.entity_id),String(payload.debtor_name||''),String(payload.phone||''),Number(payload.amount||0),String(payload.created_by||'Unknown'),String(payload.note||''),String(payload.debt_date||event.created_at),payload.paid_at?String(payload.paid_at):null,payload.paid_by?String(payload.paid_by):null))
    if(event.type==='user.upserted')statements.push(c.env.DB.prepare("INSERT INTO cloud_users(login,name,password_hash,role,branch_name,active,must_change_password,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8) ON CONFLICT(login) DO UPDATE SET name=excluded.name,password_hash=excluded.password_hash,role=excluded.role,branch_name=excluded.branch_name,active=excluded.active,must_change_password=excluded.must_change_password,updated_at=excluded.updated_at").bind(String(payload.login||''),String(payload.name||''),String(payload.password_hash||''),String(payload.role||'sales'),String(payload.branch||'Unassigned'),payload.active?1:0,payload.must_change_password?1:0,event.created_at))
    try{await c.env.DB.batch(statements);accepted.push(event.id)}catch(error){console.error('Sync event failed',event.id,error)}
  }
  return c.json({accepted})
})

app.get('/api/sync/account',async c=>{
  const deviceId=c.req.header('X-Device-Id')||'',login=String(c.req.query('login')||'').trim().toLowerCase()
  if(!deviceId||!login)return c.json({detail:'Device ID and login are required'},400)
  const device=await registerDevice(c,deviceId,'',c.req.header('X-Device-Name')||'',c.req.header('X-Architecture')||'',c.req.header('X-App-Version')||'')
  if(!device)return denied(c)
  if(device.status!=='approved')return deviceDenied(c,device.status)
  if(!device.branch_name||device.branch_name==='Unassigned')return c.json({detail:'This laptop has no branch assigned. Ask the CEO to assign its branch before signing in.'},403)
  if(await c.env.DB.prepare('SELECT login FROM cloud_user_removals WHERE login=?1 AND branch_name=?2').bind(login,device.branch_name).first())return c.json({detail:'This staff account has been removed by the CEO'},403)
  const account=await c.env.DB.prepare('SELECT login,name,password_hash,role,branch_name AS branch,active,must_change_password,updated_at FROM cloud_users WHERE login=?1 AND branch_name=?2').bind(login,device.branch_name).first()
  if(!account)return c.json({detail:'Staff account has not synchronized yet'},404)
  return c.json({account})
})

app.get('/api/sync/accounts',async c=>{
  const deviceId=c.req.header('X-Device-Id')||''
  if(!deviceId)return c.json({detail:'Device ID is required'},400)
  const device=await registerDevice(c,deviceId,'',c.req.header('X-Device-Name')||'',c.req.header('X-Architecture')||'',c.req.header('X-App-Version')||'')
  if(!device)return denied(c)
  if(device.status!=='approved')return deviceDenied(c,device.status)
  if(!device.branch_name||device.branch_name==='Unassigned')return c.json({accounts:[]})
  const result=await c.env.DB.prepare("SELECT login,name,password_hash,role,branch_name AS branch,active,must_change_password,updated_at FROM cloud_users WHERE branch_name=?1 UNION ALL SELECT login,name,'' AS password_hash,role,branch_name AS branch,0 AS active,0 AS must_change_password,removed_at AS updated_at FROM cloud_user_removals WHERE branch_name=?1 ORDER BY name").bind(device.branch_name).all()
  return c.json({accounts:result.results})
})

app.get('/api/sync/products',async c=>{
  const branch=c.req.query('branch')?.trim()
  if(!branch)return c.json({detail:'Branch is required'},400)
  const deviceId=c.req.header('X-Device-Id')||''
  if(!deviceId)return c.json({detail:'Device ID is required'},400)
  const device=await registerDevice(c,deviceId,branch,c.req.header('X-Device-Name')||'',c.req.header('X-Architecture')||'',c.req.header('X-App-Version')||'')
  if(!device)return denied(c)
  if(device.status!=='approved')return deviceDenied(c,device.status)
  if(!validKey(c.req.header('X-Sync-Key'),c.env.SYNC_API_KEY)&&branch!==device.branch_name)return c.json({detail:'This laptop is assigned to another branch'},403)
  const result=await c.env.DB.prepare('SELECT p.local_product_id AS product_id,p.sku,p.name,p.category,p.branch_name AS branch,MAX(0,p.stock+COALESCE(SUM(m.quantity_change),0)) AS stock,p.reorder_level,p.cost_price,p.selling_price,p.updated_at FROM cloud_products p LEFT JOIN cloud_stock_movements m ON m.branch_name=p.branch_name AND m.sku=p.sku WHERE p.branch_name=?1 GROUP BY p.branch_name,p.sku ORDER BY p.name').bind(branch).all()
  return c.json({products:result.results})
})

app.get('/api/ceo/summary',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const start=c.req.query('start')||'0001-01-01',end=c.req.query('end')||'9999-12-31'
  const totals=await c.env.DB.prepare('SELECT COUNT(*) AS transactions,COALESCE(SUM(total),0) AS revenue,COALESCE(SUM(discount),0) AS discounts FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2)').bind(start,end).first()
  const branches=await c.env.DB.prepare('SELECT branch_name AS branch,COUNT(*) AS transactions,COALESCE(SUM(total),0) AS revenue,MAX(received_at) AS last_update FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2) GROUP BY branch_name ORDER BY branch_name').bind(start,end).all()
  return c.json({start,end,...totals,branches:branches.results})
})

app.get('/api/ceo/sales',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const start=c.req.query('start')||'0001-01-01',end=c.req.query('end')||'9999-12-31'
  const result=await c.env.DB.prepare('SELECT event_id,invoice_no,branch_name AS branch,customer_name AS customer,user_name AS user,user_role AS role,subtotal,discount,total,payment_method,sold_at,device_id,items_json FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2) ORDER BY sold_at DESC LIMIT 5000').bind(start,end).all()
  return c.json({start,end,sales:result.results})
})

app.get('/api/ceo/export',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const [sales,products,devices]=await Promise.all([c.env.DB.prepare('SELECT * FROM cloud_sales ORDER BY sold_at DESC').all(),c.env.DB.prepare('SELECT * FROM cloud_products ORDER BY branch_name,name').all(),c.env.DB.prepare('SELECT device_id,MAX(received_at) AS last_seen,COUNT(*) AS events FROM sync_events GROUP BY device_id ORDER BY device_id').all()])
  return c.json({exported_at:new Date().toISOString(),sales:sales.results,products:products.results,devices:devices.results})
})

app.get('/api/ceo/inventory',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const result=await c.env.DB.prepare('SELECT p.sku,p.name,p.category,p.branch_name AS branch,MAX(0,p.stock+COALESCE(SUM(m.quantity_change),0)) AS stock,p.reorder_level,p.cost_price,p.selling_price,MAX(COALESCE(m.received_at,p.updated_at)) AS last_update FROM cloud_products p LEFT JOIN cloud_stock_movements m ON m.branch_name=p.branch_name AND m.sku=p.sku GROUP BY p.branch_name,p.sku ORDER BY p.branch_name,p.name').all()
  return c.json({products:result.results})
})

app.get('/api/ceo/devices',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const result=await c.env.DB.prepare("SELECT d.device_id,d.device_name,d.activation_code,d.branch_name AS branch,d.architecture,d.app_version,d.status,d.first_seen,d.last_seen,d.approved_at,COUNT(e.id) AS events FROM device_registry d LEFT JOIN sync_events e ON e.device_id=d.device_id GROUP BY d.device_id ORDER BY CASE d.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,d.last_seen DESC").all()
  return c.json({devices:result.results})
})

app.patch('/api/ceo/devices/:deviceId',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const body=await c.req.json<{status?:string;branch?:string}>(),next=String(body.status||''),branch=String(body.branch||'').trim()
  if(!['approved','disabled'].includes(next))return c.json({detail:'Status must be approved or disabled'},400)
  const existing:any=await c.env.DB.prepare('SELECT branch_name FROM device_registry WHERE device_id=?1').bind(c.req.param('deviceId')).first(),assignedBranch=branch||String(existing?.branch_name||'')
  if(next==='approved'&&(!assignedBranch||assignedBranch==='Unassigned'))return c.json({detail:'Assign a branch before approving this laptop'},400)
  const result=await c.env.DB.prepare("UPDATE device_registry SET status=?1,branch_name=CASE WHEN ?1='approved' THEN ?2 ELSE branch_name END,approved_at=CASE WHEN ?1='approved' THEN CURRENT_TIMESTAMP ELSE approved_at END,approved_by='CEO' WHERE device_id=?3").bind(next,assignedBranch,c.req.param('deviceId')).run()
  if(!result.meta.changes)return c.json({detail:'Device not found'},404)
  return c.json({ok:true,status:next})
})

app.patch('/api/ceo/owner',async c=>{
  if(!await validOwner(c))return c.json({detail:'CEO access required'},401)
  const body=await c.req.json<any>(),login=String(body.login||'').trim().toLowerCase(),name=String(body.name||'').trim(),passwordHash=String(body.password_hash||'')
  if(!login||!name||!/^\$2[aby]\$/.test(passwordHash))return c.json({detail:'Owner account details are invalid'},400)
  await c.env.DB.prepare('INSERT INTO cloud_owner(id,login,name,password_hash,updated_at) VALUES(1,?1,?2,?3,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET login=excluded.login,name=excluded.name,password_hash=excluded.password_hash,updated_at=CURRENT_TIMESTAMP').bind(login,name,passwordHash).run()
  return c.json({ok:true,login,name})
})

app.all('*',c=>c.json({detail:'Route not found'},404))
export default app
