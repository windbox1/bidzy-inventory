import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {hash} from 'bcryptjs';

const mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'tmp/sync-worker-test/index.js',compatibilityDate:'2026-08-01',d1Databases:{DB:'test-db'},bindings:{CEO_API_KEY:'test-only-owner-signing-key-with-enough-entropy',SYNC_API_KEY:'test-only-legacy-key'}}));
try{
  const db=await mf.getD1Database('DB');
  const schema=await readFile('db/sync-schema.sql','utf8');
  for(const statement of schema.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
  await db.prepare('INSERT INTO cloud_owner(id,login,name,password_hash) VALUES(1,?1,?2,?3)').bind('owner@test','Owner',await hash('test-owner-password',10)).run();
  const base={'Content-Type':'application/json','X-Device-Id':'TEST-DEVICE','X-Device-Credential':'test-device-credential'};
  async function call(path,body,extra={}){return mf.dispatchFetch('https://test.invalid'+path,{method:body===undefined?'GET':'POST',headers:{...base,...extra},body:body===undefined?undefined:JSON.stringify(body)})}
  let response=await call('/api/device/register',{device_id:'TEST-DEVICE',activation_code:'123456'});
  assert.equal(response.status,200);assert.equal((await response.json()).status,'pending');
  await db.prepare("UPDATE device_registry SET status='approved',branch_name='Branch A' WHERE device_id='TEST-DEVICE'").run();
  response=await call('/api/sync/owner/authenticate',{login:'owner@test',password:'test-owner-password'});
  assert.equal(response.status,200);const token=(await response.json()).account.cloud_token;assert.ok(token);
  assert.equal((await call('/api/ceo/devices')).status,401);
  assert.equal((await call('/api/ceo/devices',undefined,{'X-Owner-Token':'forged'})).status,401);
  const ownerHeaders={'X-Owner-Token':token};
  assert.equal((await call('/api/ceo/devices',undefined,ownerHeaders)).status,200);
  const event=(id,type,payload)=>({id,type,entity_id:'PEN',device_id:'TEST-DEVICE',branch_id:1,created_at:new Date().toISOString(),payload:{branch:'Branch A',sku:'PEN',...payload}});
  async function push(events,headers=ownerHeaders,generation=0){const r=await call('/api/sync/push',{events,generation},headers);assert.equal(r.status,200);return r.json()}
  const opening=event('open','product.created',{name:'Pen',category:'Stationery',stock:10,reorder_level:1,cost_price:20,selling_price:25});
  assert.deepEqual((await push([opening])).accepted,['open']);
  await push([event('sale','sale.completed',{sale_id:'1',invoice_no:'1',items:[{sku:'PEN',quantity:2}]})]);
  await push([event('manager-price','product.priced',{selling_price:30})],{});
  let product=await db.prepare("SELECT * FROM cloud_products WHERE sku='PEN'").first();assert.equal(product.cost_price,20);assert.equal(product.selling_price,30);
  assert.deepEqual((await push([event('illegal-cost','product.priced',{selling_price:1,cost_price:1})],{})).accepted,[]);
  await push([event('owner-price','product.priced',{selling_price:28,cost_price:22})]);
  await push([opening]);
  await push([event('duplicate-opening','product.created',{name:'Pen',stock:99,cost_price:99,selling_price:99})]);
  response=await call('/api/ceo/inventory',undefined,ownerHeaders);
  product=(await response.json()).products[0];assert.equal(product.stock,8);assert.equal(product.cost_price,22);assert.equal(product.selling_price,28);
  // The same SKU is independent in another branch, visible to the CEO.
  await push([event('other-branch','product.created',{branch:'Branch B',name:'Pen',stock:4,cost_price:20,selling_price:25})]);
  assert.equal((await (await call('/api/ceo/inventory',undefined,ownerHeaders)).json()).products.length,2);
  await db.prepare("INSERT INTO cloud_user_removals(login,name,role,branch_name) VALUES('removed-staff','Removed','manager','Branch A')").run();
  assert.deepEqual((await push([event('stale-user','user.upserted',{login:'removed-staff',name:'Removed',password_hash:'stale',role:'manager',active:true})])).accepted,['stale-user']);
  assert.equal(await db.prepare("SELECT login FROM cloud_users WHERE login='removed-staff'").first(),null);
  assert.equal((await call('/api/sync/account?login=removed-staff')).status,403);
  const removedAccount=(await (await call('/api/sync/accounts')).json()).accounts.find(a=>a.login==='removed-staff');
  assert.equal(removedAccount.active,0);assert.equal(removedAccount.password_hash,'');
  await db.prepare('UPDATE sync_control SET generation=1').run();
  assert.equal((await call('/api/sync/push',{events:[opening],generation:0},ownerHeaders)).status,409);
  assert.equal((await (await call('/api/device/register',{device_id:'TEST-DEVICE'})).json()).generation,1);
  await db.prepare("UPDATE device_registry SET status='disabled' WHERE device_id='TEST-DEVICE'").run();
  assert.equal((await call('/api/ceo/devices',undefined,ownerHeaders)).status,401);
  console.log('PASS: cloud CEO identity, branch inventory, price permissions, price/stock separation, idempotency, reset generation, and device revocation');
}finally{await mf.dispose()}
