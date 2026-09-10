import {Hono} from 'hono'

type Env={DB:D1Database;SYNC_API_KEY:string;CEO_API_KEY:string}
type SyncEvent={id:string;type:string;entity_id:string;branch_id:number|null;device_id:string;created_at:string;payload:Record<string,unknown>}
const app=new Hono<{Bindings:Env}>()
const denied=(c:any)=>c.json({detail:'Invalid synchronization credentials'},401)
const validKey=(actual:string|undefined,expected:string|undefined)=>Boolean(actual&&expected&&actual===expected)

app.get('/api/health',c=>c.json({status:'ok',service:'Bidzy synchronization service'}))

app.post('/api/sync/push',async c=>{
  if(!validKey(c.req.header('X-Sync-Key'),c.env.SYNC_API_KEY))return denied(c)
  const body=await c.req.json<{events?:SyncEvent[]}>()
  if(!Array.isArray(body.events)||body.events.length===0)return c.json({accepted:[]})
  if(body.events.length>100)return c.json({detail:'A synchronization batch cannot exceed 100 events'},400)
  const accepted:string[]=[]
  for(const event of body.events){
    if(!event?.id||!event.type||!event.device_id||!event.payload)continue
    const payload=event.payload
    const statements=[c.env.DB.prepare('INSERT OR IGNORE INTO sync_events(id,event_type,entity_id,branch_id,device_id,event_created_at,payload) VALUES(?1,?2,?3,?4,?5,?6,?7)').bind(event.id,event.type,event.entity_id,event.branch_id,event.device_id,event.created_at,JSON.stringify(payload))]
    if(event.type==='sale.completed')statements.push(c.env.DB.prepare('INSERT OR IGNORE INTO cloud_sales(event_id,local_sale_id,invoice_no,branch_name,customer_name,user_name,user_role,subtotal,discount,total,payment_method,sold_at,device_id,items_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)').bind(event.id,String(payload.sale_id||event.entity_id),String(payload.invoice_no||''),String(payload.branch||'Unassigned'),String(payload.customer||'Walk-in customer'),String(payload.user||'Unknown'),String(payload.role||'sales'),Number(payload.subtotal||0),Number(payload.discount||0),Number(payload.total||0),String(payload.payment_method||''),String(payload.created_at||event.created_at),event.device_id,JSON.stringify(payload.items||[])))
    if(event.type==='sale.completed'&&Array.isArray(payload.items))for(const item of payload.items as Record<string,unknown>[])statements.push(c.env.DB.prepare('INSERT OR IGNORE INTO cloud_stock_movements(movement_id,event_id,branch_name,sku,quantity_change,reason,occurred_at,device_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)').bind(`${event.id}:${String(item.sku||'')}`,event.id,String(payload.branch||'Unassigned'),String(item.sku||''),-Math.abs(Number(item.quantity||0)),'sale',String(payload.created_at||event.created_at),event.device_id))
    if(event.type==='product.created')statements.push(c.env.DB.prepare('INSERT INTO cloud_products(event_id,local_product_id,sku,name,category,branch_name,stock,reorder_level,cost_price,selling_price,created_by,device_id,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(branch_name,sku) DO UPDATE SET name=excluded.name,category=excluded.category,stock=excluded.stock,reorder_level=excluded.reorder_level,cost_price=excluded.cost_price,selling_price=excluded.selling_price,created_by=excluded.created_by,device_id=excluded.device_id,updated_at=excluded.updated_at,event_id=excluded.event_id').bind(event.id,String(payload.product_id||event.entity_id),String(payload.sku||''),String(payload.name||''),String(payload.category||''),String(payload.branch||'Unassigned'),Number(payload.stock||0),Number(payload.reorder_level||0),Number(payload.cost_price||0),Number(payload.selling_price||0),String(payload.created_by||'Unknown'),event.device_id,event.created_at))
    if(event.type==='stock.adjusted')statements.push(c.env.DB.prepare('INSERT OR IGNORE INTO cloud_stock_movements(movement_id,event_id,branch_name,sku,quantity_change,reason,occurred_at,device_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)').bind(event.id,event.id,String(payload.branch||'Unassigned'),String(payload.sku||''),Number(payload.quantity_change||0),String(payload.reason||'adjustment'),String(payload.created_at||event.created_at),event.device_id))
    try{await c.env.DB.batch(statements);accepted.push(event.id)}catch(error){console.error('Sync event failed',event.id,error)}
  }
  return c.json({accepted})
})

app.get('/api/sync/products',async c=>{
  if(!validKey(c.req.header('X-Sync-Key'),c.env.SYNC_API_KEY))return denied(c)
  const branch=c.req.query('branch')?.trim()
  if(!branch)return c.json({detail:'Branch is required'},400)
  const result=await c.env.DB.prepare('SELECT p.local_product_id AS product_id,p.sku,p.name,p.category,p.branch_name AS branch,MAX(0,p.stock+COALESCE(SUM(m.quantity_change),0)) AS stock,p.reorder_level,p.cost_price,p.selling_price,p.updated_at FROM cloud_products p LEFT JOIN cloud_stock_movements m ON m.branch_name=p.branch_name AND m.sku=p.sku WHERE p.branch_name=?1 GROUP BY p.branch_name,p.sku ORDER BY p.name').bind(branch).all()
  return c.json({products:result.results})
})

app.get('/api/ceo/summary',async c=>{
  if(!validKey(c.req.header('X-CEO-Key'),c.env.CEO_API_KEY))return c.json({detail:'CEO access required'},401)
  const start=c.req.query('start')||'0001-01-01',end=c.req.query('end')||'9999-12-31'
  const totals=await c.env.DB.prepare('SELECT COUNT(*) AS transactions,COALESCE(SUM(total),0) AS revenue,COALESCE(SUM(discount),0) AS discounts FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2)').bind(start,end).first()
  const branches=await c.env.DB.prepare('SELECT branch_name AS branch,COUNT(*) AS transactions,COALESCE(SUM(total),0) AS revenue,MAX(received_at) AS last_update FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2) GROUP BY branch_name ORDER BY branch_name').bind(start,end).all()
  return c.json({start,end,...totals,branches:branches.results})
})

app.get('/api/ceo/sales',async c=>{
  if(!validKey(c.req.header('X-CEO-Key'),c.env.CEO_API_KEY))return c.json({detail:'CEO access required'},401)
  const start=c.req.query('start')||'0001-01-01',end=c.req.query('end')||'9999-12-31'
  const result=await c.env.DB.prepare('SELECT event_id,invoice_no,branch_name AS branch,customer_name AS customer,user_name AS user,user_role AS role,subtotal,discount,total,payment_method,sold_at,device_id,items_json FROM cloud_sales WHERE date(sold_at)>=date(?1) AND date(sold_at)<=date(?2) ORDER BY sold_at DESC LIMIT 5000').bind(start,end).all()
  return c.json({start,end,sales:result.results})
})

app.get('/api/ceo/export',async c=>{
  if(!validKey(c.req.header('X-CEO-Key'),c.env.CEO_API_KEY))return c.json({detail:'CEO access required'},401)
  const [sales,products,devices]=await Promise.all([c.env.DB.prepare('SELECT * FROM cloud_sales ORDER BY sold_at DESC').all(),c.env.DB.prepare('SELECT * FROM cloud_products ORDER BY branch_name,name').all(),c.env.DB.prepare('SELECT device_id,MAX(received_at) AS last_seen,COUNT(*) AS events FROM sync_events GROUP BY device_id ORDER BY device_id').all()])
  return c.json({exported_at:new Date().toISOString(),sales:sales.results,products:products.results,devices:devices.results})
})

app.get('/api/ceo/inventory',async c=>{
  if(!validKey(c.req.header('X-CEO-Key'),c.env.CEO_API_KEY))return c.json({detail:'CEO access required'},401)
  const result=await c.env.DB.prepare('SELECT p.sku,p.name,p.category,p.branch_name AS branch,MAX(0,p.stock+COALESCE(SUM(m.quantity_change),0)) AS stock,p.reorder_level,p.cost_price,p.selling_price,MAX(COALESCE(m.received_at,p.updated_at)) AS last_update FROM cloud_products p LEFT JOIN cloud_stock_movements m ON m.branch_name=p.branch_name AND m.sku=p.sku GROUP BY p.branch_name,p.sku ORDER BY p.branch_name,p.name').all()
  return c.json({products:result.results})
})

app.get('/api/ceo/devices',async c=>{
  if(!validKey(c.req.header('X-CEO-Key'),c.env.CEO_API_KEY))return c.json({detail:'CEO access required'},401)
  const result=await c.env.DB.prepare('SELECT device_id,MAX(received_at) AS last_seen,COUNT(*) AS events FROM sync_events GROUP BY device_id ORDER BY device_id').all()
  return c.json({devices:result.results})
})

app.all('*',c=>c.json({detail:'Route not found'},404))
export default app
