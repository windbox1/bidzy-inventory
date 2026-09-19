import {Hono} from 'hono'
import {getCookie,setCookie,deleteCookie} from 'hono/cookie'
import {compare,hash} from 'bcryptjs'
type Owner={login:string;name:string;password_hash:string}
const app=new Hono<{Bindings:{DB:D1Database;ASSETS:Fetcher};Variables:{owner:Owner;session:string}}>()
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(v=>v.toString(16).padStart(2,'0')).join('')
const now=()=>Math.floor(Date.now()/1000),cookie='__Host-bidzy-ceo'
const inventorySql='SELECT p.sku,p.name,p.category,p.branch_name AS branch,MAX(0,p.stock+COALESCE(SUM(m.quantity_change),0)) AS stock,p.reorder_level,p.cost_price,p.selling_price,MAX(COALESCE(m.received_at,p.updated_at)) AS last_update FROM cloud_products p LEFT JOIN cloud_stock_movements m ON m.branch_name=p.branch_name AND m.sku=p.sku GROUP BY p.branch_name,p.sku ORDER BY p.branch_name,p.name'
app.use('*',async(c,next)=>{
  c.header('X-Content-Type-Options','nosniff');c.header('X-Frame-Options','DENY');c.header('Referrer-Policy','same-origin');c.header('Strict-Transport-Security','max-age=31536000')
  c.header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
  if(c.req.path.startsWith('/api/')){
    c.header('Cache-Control','no-store')
    if(!['GET','HEAD'].includes(c.req.method)&&c.req.header('Origin')!==new URL(c.req.url).origin)return c.json({detail:'Request origin rejected'},403)
    if(Number(c.req.header('Content-Length')||0)>8192)return c.json({detail:'Request too large'},413)
  }
  await next()
})
app.onError((e,c)=>{console.error('CEO request failed',e.name);return c.json({detail:'Request could not be completed. Try again.'},500)})
app.post('/api/login',async c=>{
  const client=await digest(c.req.header('CF-Connecting-IP')||'local'),time=now()
  await c.env.DB.prepare('INSERT INTO ceo_login_limits(client_hash,attempts,reset_at) VALUES(?1,1,?2) ON CONFLICT(client_hash) DO UPDATE SET attempts=CASE WHEN reset_at<=?3 THEN 1 ELSE attempts+1 END,reset_at=CASE WHEN reset_at<=?3 THEN ?2 ELSE reset_at END').bind(client,time+900,time).run()
  const limit=await c.env.DB.prepare('SELECT attempts FROM ceo_login_limits WHERE client_hash=?1').bind(client).first<{attempts:number}>()
  if(Number(limit?.attempts)>8)return c.json({detail:'Too many attempts. Try again in 15 minutes.'},429)
  const b=await c.req.json<any>(),owner=await c.env.DB.prepare('SELECT login,name,password_hash FROM cloud_owner WHERE id=1').first<Owner>()
  if(!owner||String(b.email||'').trim().toLowerCase()!==owner.login.toLowerCase()||!await compare(String(b.password||''),owner.password_hash))return c.json({detail:'Email or password is incorrect'},401)
  const token=crypto.randomUUID()+crypto.randomUUID()
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM ceo_sessions WHERE expires_at<=?1').bind(time),c.env.DB.prepare('DELETE FROM ceo_login_limits WHERE reset_at<=?1 OR client_hash=?2').bind(time,client),c.env.DB.prepare('INSERT INTO ceo_sessions VALUES(?1,?2,?3)').bind(await digest(token),await digest(owner.password_hash),time+28800)])
  setCookie(c,cookie,token,{httpOnly:true,secure:true,sameSite:'Strict',path:'/',maxAge:28800});return c.json({name:owner.name,email:owner.login})
})
app.use('/api/*',async(c,next)=>{
  if(c.req.path==='/api/login')return next()
  const token=getCookie(c,cookie)
  if(!token)return c.json({detail:'Please sign in'},401)
  const session=await digest(token),row=await c.env.DB.prepare('SELECT owner_hash,expires_at FROM ceo_sessions WHERE token_hash=?1').bind(session).first<{owner_hash:string;expires_at:number}>(),owner=await c.env.DB.prepare('SELECT login,name,password_hash FROM cloud_owner WHERE id=1').first<Owner>()
  if(!row||row.expires_at<=now()||!owner||row.owner_hash!==await digest(owner.password_hash))return c.json({detail:'Session expired. Please sign in again.'},401)
  c.set('owner',owner);c.set('session',session);await next()
})
app.get('/api/me',c=>c.json({name:c.get('owner').name,email:c.get('owner').login}))
app.post('/api/logout',async c=>{await c.env.DB.prepare('DELETE FROM ceo_sessions WHERE token_hash=?1').bind(c.get('session')).run();deleteCookie(c,cookie,{secure:true,path:'/'});return c.json({ok:true})})
app.post('/api/password',async c=>{
  const b=await c.req.json<any>(),owner=c.get('owner'),next=String(b.new_password||'')
  if(next.length<8||new TextEncoder().encode(next).length>72)return c.json({detail:'Use 8 or more characters, up to 72 bytes'},400)
  if(!await compare(String(b.current_password||''),owner.password_hash))return c.json({detail:'Current password is incorrect'},400)
  const result=await c.env.DB.prepare('UPDATE cloud_owner SET password_hash=?1,updated_at=CURRENT_TIMESTAMP WHERE id=1 AND password_hash=?2').bind(await hash(next,10),owner.password_hash).run()
  if(!result.meta.changes)return c.json({detail:'Password changed elsewhere. Sign in again.'},409)
  await c.env.DB.prepare('DELETE FROM ceo_sessions').run();deleteCookie(c,cookie,{secure:true,path:'/'});return c.json({ok:true})
})
app.get('/api/overview',async c=>{
  const start=c.req.query('start')||'0001-01-01',end=c.req.query('end')||'9999-12-31'
  const [summary,sales,inventory,devices,staff,branches,debts]=await Promise.all([
    c.env.DB.prepare('SELECT COUNT(*) AS transactions,COALESCE(SUM(total),0) AS revenue,COALESCE(SUM(discount),0) AS discounts,MAX(received_at) AS last_received FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2)').bind(start,end).first(),
    c.env.DB.prepare('SELECT invoice_no,branch_name AS branch,customer_name AS customer,user_name AS user,user_role AS role,total,discount,payment_method,sold_at,received_at,items_json FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2) ORDER BY sold_at DESC LIMIT 5000').bind(start,end).all(),
    c.env.DB.prepare(inventorySql).all(),
    c.env.DB.prepare("SELECT device_id,device_name,activation_code,branch_name AS branch,architecture,app_version,status,last_seen FROM device_registry ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,last_seen DESC").all(),
    c.env.DB.prepare('SELECT login,name,role,branch_name AS branch,active,updated_at FROM cloud_users ORDER BY name').all(),
    c.env.DB.prepare("SELECT branch_name AS name FROM device_registry WHERE branch_name!='Unassigned' UNION SELECT branch_name FROM cloud_products UNION SELECT branch_name FROM cloud_users ORDER BY name").all(),
    c.env.DB.prepare('SELECT branch_name AS branch,local_debt_id AS id,debtor_name,phone,amount,created_by,note,debt_date,paid_at,paid_by,updated_at FROM cloud_debts ORDER BY paid_at IS NOT NULL,debt_date DESC').all()
  ])
  return c.json({summary,sales:sales.results,inventory:inventory.results,devices:devices.results,staff:staff.results,branches:branches.results,debts:debts.results,updated_at:new Date().toISOString(),sales_limit:5000})
})
app.patch('/api/devices/:id',async c=>{
  const b=await c.req.json<any>(),branch=String(b.branch||'').trim()
  if(!['approved','disabled'].includes(b.status)||!branch||branch==='Unassigned')return c.json({detail:'Assign a branch and valid status'},400)
  const result=await c.env.DB.prepare("UPDATE device_registry SET status=?1,branch_name=?2,approved_at=CASE WHEN ?1='approved' THEN CURRENT_TIMESTAMP ELSE approved_at END,approved_by='CEO phone portal' WHERE device_id=?3").bind(b.status,branch,c.req.param('id')).run()
  return result.meta.changes?c.json({ok:true}):c.json({detail:'Device not found'},404)
})
app.post('/api/staff',async c=>{
  const b=await c.req.json<any>(),login=String(b.login||'').trim(),name=String(b.name||'').trim(),branch=String(b.branch||'').trim(),password=String(b.password||'')
  if(!/^\+?[0-9]{7,15}$/.test(login)||!name||!branch||!['sales','manager'].includes(b.role)||password.length<8||new TextEncoder().encode(password).length>72)return c.json({detail:'Enter a valid phone number, name, branch, role and password'},400)
  if(await c.env.DB.prepare('SELECT login FROM cloud_users WHERE login=?1').bind(login).first())return c.json({detail:'Phone number already exists'},409)
  await c.env.DB.prepare('INSERT INTO cloud_users(login,name,password_hash,role,branch_name,active,must_change_password) VALUES(?1,?2,?3,?4,?5,1,1)').bind(login,name,await hash(password,10),b.role,branch).run();return c.json({ok:true},201)
})
app.patch('/api/staff/:login',async c=>{
  const b=await c.req.json<any>()
  if(typeof b.active!=='boolean')return c.json({detail:'Invalid status'},400)
  const result=await c.env.DB.prepare('UPDATE cloud_users SET active=?1,updated_at=CURRENT_TIMESTAMP WHERE login=?2').bind(b.active?1:0,c.req.param('login')).run()
  return result.meta.changes?c.json({ok:true}):c.json({detail:'Account not found'},404)
})
app.post('/api/products',async c=>{
  const b=await c.req.json<any>(),sku=String(b.sku||'').trim().toUpperCase(),name=String(b.name||'').trim(),branch=String(b.branch||'').trim(),stock=Number(b.stock),price=Number(b.selling_price),cost=Number(b.cost_price),reorder=Number(b.reorder_level)
  if(!sku||!name||!branch||!Number.isSafeInteger(stock)||stock<0||!Number.isSafeInteger(reorder)||reorder<0||!Number.isFinite(price)||price<0||!Number.isFinite(cost)||cost<0)return c.json({detail:'Enter valid product details and non-negative values'},400)
  if(await c.env.DB.prepare('SELECT sku FROM cloud_products WHERE branch_name=?1 AND sku=?2').bind(branch,sku).first())return c.json({detail:'This SKU exists in this branch'},409)
  const id=crypto.randomUUID()
  await c.env.DB.prepare('INSERT INTO cloud_products(event_id,local_product_id,sku,name,category,branch_name,stock,reorder_level,cost_price,selling_price,created_by,device_id,updated_at) VALUES(?1,?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)').bind(id,sku,name,String(b.category||'').trim(),branch,stock,reorder,cost,price,c.get('owner').name,'CEO-PHONE',new Date().toISOString()).run();return c.json({ok:true},201)
})
app.post('/api/debts',async c=>{
  const b=await c.req.json<any>(),branch=String(b.branch||'').trim(),name=String(b.debtor_name||'').trim(),amount=Number(b.amount),date=String(b.debt_date||'')
  if(!branch||!name||!Number.isFinite(amount)||amount<=0||!/^\d{4}-\d{2}-\d{2}$/.test(date))return c.json({detail:'Enter a debtor, branch, valid amount and debt date'},400)
  const id=crypto.randomUUID()
  await c.env.DB.prepare('INSERT INTO cloud_debts(branch_name,local_debt_id,debtor_name,phone,amount,created_by,note,debt_date) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)').bind(branch,id,name,String(b.phone||''),amount,c.get('owner').name,String(b.note||''),date).run()
  return c.json({ok:true,id},201)
})
app.patch('/api/debts/:branch/:id/paid',async c=>{
  const result=await c.env.DB.prepare('UPDATE cloud_debts SET paid_at=CURRENT_TIMESTAMP,paid_by=?1,updated_at=CURRENT_TIMESTAMP WHERE branch_name=?2 AND local_debt_id=?3 AND paid_at IS NULL').bind(c.get('owner').name,decodeURIComponent(c.req.param('branch')),c.req.param('id')).run()
  return result.meta.changes?c.json({ok:true}):c.json({detail:'Debt not found or already paid'},404)
})
app.get('/api/export',async c=>{
  const [sales,products,movements,staff,devices,debts]=await Promise.all([c.env.DB.prepare('SELECT * FROM cloud_sales').all(),c.env.DB.prepare('SELECT * FROM cloud_products').all(),c.env.DB.prepare('SELECT * FROM cloud_stock_movements').all(),c.env.DB.prepare('SELECT login,name,role,branch_name,active,must_change_password,updated_at FROM cloud_users').all(),c.env.DB.prepare('SELECT device_id,device_name,branch_name,status,last_seen FROM device_registry').all(),c.env.DB.prepare('SELECT * FROM cloud_debts').all()])
  c.header('Content-Disposition','attachment; filename="Bidzy-cloud-records-'+new Date().toISOString().slice(0,10)+'.json"')
  return c.json({exported_at:new Date().toISOString(),notice:'Cloud records only, not a desktop backup/restore package. Passwords and device secrets excluded.',sales:sales.results,products:products.results,stock_movements:movements.results,staff:staff.results,devices:devices.results,debts:debts.results})
})
app.all('/api/*',c=>c.json({detail:'Not found'},404))
app.all('*',async c=>{
  const asset=await c.env.ASSETS.fetch(c.req.raw),headers=new Headers(asset.headers)
  headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','DENY');headers.set('Referrer-Policy','same-origin');headers.set('Strict-Transport-Security','max-age=31536000')
  headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
  return new Response(asset.body,{status:asset.status,statusText:asset.statusText,headers})
})
export default app
