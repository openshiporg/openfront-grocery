// Run the actual projection, client handlers, action and mutation with local ports.
const {readFileSync}=require('node:fs')
const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const strip=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
const read=p=>readFileSync('features/'+p,'utf8')
function part(s,first,last){
 const i=s.indexOf(first),j=s.indexOf(last,i)
 assert(i>=0&&j>i);return s.slice(i,j)
}
const capacity=read('keystone/mutations/manageStoreCapacity.ts')
const operations=read('keystone/projections/platformProjections.ts')
const ui=read('platform/pickup/components/PickupOperationsClient.tsx')
const actions=read('platform/pickup/actions.ts')
const query=read('platform/lib/platformProjections.ts')
const gqlSchema=read('keystone/mutations/index.ts')
function load(source,ret,scope){
 return Function(...Object.keys(scope),strip(source.replaceAll('export ',''))+';return '+ret)(...Object.values(scope))
}
const configure=load(part(capacity,'async function assertDelivery','export async function configureParkingSpot'),'configurePickupSlot',{
 requireFreshCapability:async ctx=>{if(!ctx.allowed)throw Error('denied')},
 requireSessionStore:async()=>({id:'A'}),publicError:m=>Error(m)
})
const projection=load(part(operations,'function likePattern','export async function groceryPlatformInventory'),'groceryPlatformPickup',{
 requirePermission:async ctx=>{if(!ctx.allowed)throw Error('denied')},requireSessionStore:async()=>({id:'A',timezone:'UTC'}),
 pageArgs:()=>({search:'',pageSize:10,skip:0}),collectionPage:()=>({}),iso:d=>d.toISOString(),zonedDateKeyOffset:()=>'',zonedStartOfDateKey:()=>new Date(0)
})
function fixture(change={}){
 const slot={id:'slot',storeId:'A',date:new Date('2027-01-01T00:00:00Z'),startTime:'09:00',endTime:'10:00',isActive:true,isAvailable:false,maxOrders:5,currentOrders:5,...change}
 const log={writes:0,locks:0,sql:[],messages:[],variables:null}
 const prisma={
 $queryRawUnsafe:async(sql,id)=>{
 if(sql.includes('FOR UPDATE')){assert.equal(id,slot.id);log.locks++;return []}
 log.sql.push(sql)
 return sql.startsWith('SELECT "id" FROM "PickupSlot"')?[{id:slot.id}]:[]
 },parkingSpot:{findMany:async()=>[]},pickupSlot:{
 findUnique:async()=>{assert(log.locks>0);return slot},
 update:async({data})=>{log.writes++;Object.assign(slot,data);return slot},
 findMany:async({where,select})=>where.storeId && where.storeId!==slot.storeId?[]:[Object.fromEntries(Object.keys(select).map(k=>[k,slot[k]]))]
 }}
 const ctx={allowed:true,prisma,transaction:fn=>fn({prisma})}
 const invoke=input=>configure(null,{slotId:slot.id,idempotencyKey:'slot-attempt-001',...input},ctx)
 const update=load(part(actions,'export async function updatePickupSlotState','export async function updateParkingSpotState'),'updatePickupSlotState',{
 randomUUID:()=> 'attempt',revalidatePath:()=>{},gql:strings=>strings[0],
 keystoneClient:async(doc,variables)=>{
 log.variables=variables
 const declared=Object.fromEntries(Object.entries(variables).filter(([k])=>doc.includes('$'+k)))
 return {success:true,data:{configurePickupSlot:await invoke(declared)}}
 }})
 const click=async(kind,row)=>{
 const callback=part(ui,'runAction(`slot-'+kind+'-${slot.id}`, async () => {','})}')
 const body=callback.slice(callback.indexOf('async () => {'))+'}'
 return load('const onClick='+body,'onClick',{slot:row,updatePickupSlotState:update,must:r=>{assert(r.ok);return r.data},setMessage:m=>log.messages.push(m)})()
 }
 const display=async(view='all')=>(await projection(null,{slotView:view},ctx)).pickupSlots[0]
 return {slot,ctx,log,invoke,display,click}
}
test('full active slot can be closed and stays closed when capacity grows',async()=>{
 const f=fixture();await f.click('toggle',await f.display())
 assert.equal(f.slot.isActive,false);assert.equal(f.slot.isAvailable,false);assert.equal(f.log.writes,1)
 await f.invoke({maxOrders:7});assert.equal(f.slot.isAvailable,false)
})
test('opening a closed full slot reports the capacity limit',async()=>{
 const f=fixture({isActive:false});await f.click('toggle',await f.display())
 assert.equal(f.slot.isActive,true);assert.equal(f.slot.isAvailable,false)
 assert.match(f.log.messages[0],/full/i)
})
test('a stale plus click cannot decrease another manager’s capacity',async()=>{
 const f=fixture();const row=await f.display();f.slot.maxOrders=10;f.slot.isAvailable=true
 await assert.rejects(f.click('plus',row),/changed|refresh/i);assert.equal(f.slot.maxOrders,10);assert.equal(f.log.writes,0)
})
test('a stale capacity click cannot modify a newly closed slot',async()=>{
 const f=fixture();const row=await f.display();f.slot.isActive=false
 await assert.rejects(f.click('plus',row),/changed|refresh/i);assert.equal(f.log.writes,0)
})
test('decrease at booking floor offers no false reduction',()=>{
 assert.ok(/disabled=\{isPending \|\| slot.maxOrders <= Math.max\(1, slot.currentOrders\)\} aria-label="Decrease capacity"/.test(ui))
})
test('projection carries operator state and filters the active configuration',async()=>{
 const f=fixture();assert.equal((await f.display('closed')).isActive,true)
 assert.match(f.log.sql.find(s=>s.startsWith('SELECT "id" FROM "PickupSlot"')),/"isActive" = false/)
 assert.match(query,/pickupSlots \{ id date startTime endTime maxOrders currentOrders isActive isAvailable \}/)
 assert.match(part(gqlSchema,'type GroceryPlatformPickupSlot','type GroceryPlatformParkingSpot'),/isActive: Boolean!/)
})
test('second read of slot ids remains scoped to store',async()=>{
 assert.equal(await fixture({storeId:'B'}).display(),undefined)
})
test('slot mutation schema includes both edit preconditions',()=>{
 assert.ok(/configurePickupSlot\([^)]*expectedMaxOrders: Int[^)]*expectedActive: Boolean/.test(gqlSchema))
})
test('legitimate increase restores availability and retry does not write twice',async()=>{
 const f=fixture();const row=await f.display()
 await f.click('plus',row);await f.click('plus',row)
 assert.equal(f.slot.maxOrders,6);assert.equal(f.slot.isAvailable,true);assert.equal(f.log.writes,1)
})
test('close and reopen a partially booked slot',async()=>{
 const f=fixture({currentOrders:2,isAvailable:true})
 await f.click('toggle',await f.display());assert.equal(f.slot.isAvailable,false)
 await f.click('toggle',await f.display());assert.equal(f.slot.isAvailable,true)
})
test('late booking and denial preserve counters',async()=>{
 const f=fixture({currentOrders:4,isAvailable:true});const row=await f.display()
 f.slot.currentOrders=5;await assert.rejects(f.click('minus',row),/below current orders/)
 f.ctx.allowed=false;await assert.rejects(f.invoke({maxOrders:8}),/denied/)
 assert.equal(f.log.writes,0)
})
test('wrong store rejected under lock',async()=>{
 const f=fixture({storeId:'B'});await assert.rejects(f.invoke({maxOrders:7}),/not found/);assert.equal(f.log.writes,0)
})
test('staff request binds GraphQL variables to the preconditions',()=>{
 assert.ok(actions.includes('expectedMaxOrders: $expectedMaxOrders, expectedActive: $expectedActive'))
 assert.ok(actions.includes('$expectedMaxOrders: Int!, $expectedActive: Boolean!'))
})
