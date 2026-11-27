// @vitest-environment jsdom
import {beforeEach,it,expect} from 'vitest';
import {DB} from './db';
import {normalizeProducts,saveProducts,createCommerceOrder,readCommerce,reconcileCommerce,orderStatus,commerceContext,consumeCommerceAction,saveCommerceMembers,saveCommercePreferences,commerceContext as getContext,orderText,normalizeShops,saveShops,saveShopProducts,addTaobaoCartItem,setTaobaoCartQuantity,checkoutTaobaoProducts,normalizeTaobaoCatalog,saveTaobaoCatalog,appendTaobaoProducts,saveTaobaoAddress,deleteTaobaoAddress,setDefaultTaobaoAddress,resolveCommerceSelection,taobaoCartLineKey} from './personalCommerce';
let productId:string;
beforeEach(async()=>{await DB.deleteDB();const p=normalizeProducts([{title:'热汤面',shop:'小面馆',price:22,detail:'清汤'}],'meituan');await saveProducts(p,'meituan');productId=p[0].id;await saveCommerceMembers('meituan',['a','b']);});
const input=()=>({charId:'a',charName:'甲',userName:'我',productId,buyer:'char' as const,recipient:'user' as const});
it('serializes concurrent autonomous gifts across characters and replays each delivery once',async()=>{
 const now=Date.now();const r=await Promise.allSettled([createCommerceOrder({...input(),requestId:'one'},now),createCommerceOrder({...input(),charId:'b',requestId:'two'},now)]);
 expect(r.filter(v=>v.status==='fulfilled')).toHaveLength(1);const {orders}=await readCommerce();expect(orders).toHaveLength(1);expect(orders[0].eta-now).toBe(35*60000);
 await reconcileCommerce(now+36*60000);await reconcileCommerce(now+36*60000);const msgs=await DB.getMessagesByCharId(orders[0].charId);expect(msgs.filter(m=>(m.metadata as any)?.scoreCard?.type==='commerce_order')).toHaveLength(2);
});
it('keeps repeated reply execution idempotent and explicit user requests available during cooldown',async()=>{
 const a=await createCommerceOrder({...input(),requestId:'same'});const b=await createCommerceOrder({...input(),requestId:'same'});expect(a.id).toBe(b.id);
 await expect(createCommerceOrder({...input(),explicitRequest:true})).resolves.toBeDefined();expect((await readCommerce()).orders).toHaveLength(2);
});
it('keeps pending context brief and removes it after arrival without deleting the order',async()=>{
 const o=await createCommerceOrder({...input(),explicitRequest:true},Date.now()-36*60000);expect(orderStatus(o)).toBe('已送达');expect((await commerceContext('a')).pending).toBe('');expect((await readCommerce()).orders).toHaveLength(1);
});
it('rejects invented product IDs and malformed action data without saving an order',async()=>{
 await expect(consumeCommerceAction('a','甲','我','<购物>{"productId":"fake","recipient":"user"}</购物>')).rejects.toThrow('商品');expect((await readCommerce()).orders).toHaveLength(0);
});
it('normalizes prices and rejects unusable catalogs',()=>{
 expect(()=>normalizeProducts([{title:'坏价格',price:-1}],'taobao')).toThrow();expect(normalizeProducts([{title:'杯子',price:19.999}],'taobao')[0].price).toBe(20);
});

it('enforces per-app membership in context and order execution, including explicit requests',async()=>{
 await saveCommerceMembers('meituan',[]);
 expect((await commerceContext('a')).guide).toBe('');
 await expect(createCommerceOrder({...input(),explicitRequest:true})).rejects.toThrow('尚未接入');
 await saveCommerceMembers('taobao',['a']);
 await expect(createCommerceOrder({...input(),explicitRequest:true})).rejects.toThrow('尚未接入');
 await saveCommerceMembers('meituan',['a']);
 expect((await commerceContext('a')).guide).toContain('<逛商城>');
 expect((await commerceContext('a')).guide).not.toContain(productId);
 const order=await createCommerceOrder({...input(),explicitRequest:true});
 expect(orderText(order)).not.toMatch(/模拟|真实支付|平台物流/);
 expect(orderText(order,true)).not.toContain('模拟');
 await saveCommerceMembers('meituan',[]);
 expect((await commerceContext('a')).pending).toContain('热汤面');
 await expect(createCommerceOrder({...input(),explicitRequest:true})).rejects.toThrow('尚未接入');
});
it('saves categorized shops and menus independently without changing historical orders',async()=>{
 const order=await createCommerceOrder({...input(),explicitRequest:true});
 const shops=normalizeShops([{name:'面馆',category:'面食',description:'汤面'}],'meituan');
 await saveShops(shops,'meituan');
 await saveShopProducts(normalizeProducts([{title:'牛肉面',price:28}],'meituan'),shops[0]);
 const state=await readCommerce();expect(state.shops[0].category).toBe('面食');
 expect(state.products[0].shopId).toBe(shops[0].id);expect(state.products[0].shop).toBe('面馆');
 expect(state.orders[0].product.title).toBe(order.product.title);
});
it('migrates the old flat catalog into stable stores without enrolling every character',async()=>{
 await DB.saveAsset('personal_commerce_v1',JSON.stringify({products:[{id:'legacy-product',kind:'taobao',title:'杯子',shop:'杯子铺',price:20,detail:''}],orders:[]}));
 const first=await readCommerce(),second=await readCommerce();
 expect(first.members).toEqual({taobao:[],meituan:[]});
 expect(first.shops[0].id).toBe(second.shops[0].id);expect(first.products[0].shopId).toBe(first.shops[0].id);
 expect((await commerceContext('a')).guide).toBe('');
});

it('saves generation preferences separately for the two apps without injecting them into role shopping rules',async()=>{
 await saveCommercePreferences('taobao','复古书店');await saveCommercePreferences('meituan','夜宵热汤');
 const s=await readCommerce();expect(s.preferences).toEqual({taobao:'复古书店',meituan:'夜宵热汤'});
 expect((await commerceContext('a')).guide).not.toContain('夜宵热汤');
});

it('keeps a durable, quantity-aware Taobao cart without touching Meituan products',async()=>{
 const shop=normalizeShops([{name:'小小杂货铺',category:'生活',description:'随心买'}],'taobao')[0];
 await saveShops([shop],'taobao');
 const [a,b]=normalizeProducts([{title:'小杯子',price:18},{title:'小玩偶',price:25}],'taobao');
 await saveShopProducts([a,b],shop);
 await Promise.all([addTaobaoCartItem(a.id,2),addTaobaoCartItem(a.id,1),addTaobaoCartItem(b.id,1)]);
 expect((await readCommerce()).cart).toEqual([{productId:a.id,quantity:3},{productId:b.id,quantity:1}]);
 await setTaobaoCartQuantity(a.id,2);
 expect((await readCommerce()).cart.find(x=>x.productId===a.id)?.quantity).toBe(2);
 await setTaobaoCartQuantity(b.id,0);
 expect((await readCommerce()).cart).toEqual([{productId:a.id,quantity:2}]);
 expect((await readCommerce()).products.some(x=>x.kind==='meituan'&&x.id===productId)).toBe(true);
});

it('checks out selected Taobao cart lines atomically and keeps other items for later',async()=>{
 const shop=normalizeShops([{name:'日常小店',category:'日用',description:''}],'taobao')[0];
 await saveShops([shop],'taobao');
 const [a,b]=normalizeProducts([{title:'小熊玩偶',price:33.6},{title:'小盒子',price:12}],'taobao');
 await saveShopProducts([a,b],shop);
 await saveCommerceMembers('taobao',['a']);
 await addTaobaoCartItem(a.id,3);
 await addTaobaoCartItem(b.id,2);
 const who={charId:'a',charName:'甲',userName:'我',buyer:'user' as const,recipient:'char' as const};
 await expect(checkoutTaobaoProducts({...who,lines:[{productId:a.id,quantity:4}],removeFromCart:true})).rejects.toThrow('数量已变化');
 expect((await readCommerce()).orders).toHaveLength(0);
 const [order]=await checkoutTaobaoProducts({...who,lines:[{productId:a.id,quantity:3}],removeFromCart:true});
 expect(order.quantity).toBe(3);
 expect(orderText(order)).toContain('小熊玩偶 ×3');
 expect(orderText(order)).toContain('100.80');
 expect((await readCommerce()).cart).toEqual([{productId:b.id,quantity:2}]);
 const messages=await DB.getMessagesByCharId('a');
 expect(messages.filter(m=>(m.metadata as any)?.scoreCard?.type==='commerce_order')).toHaveLength(1);
 const [second]=await checkoutTaobaoProducts({...who,lines:[{productId:b.id,quantity:2}],removeFromCart:false});
 expect(second.quantity).toBe(2);
 expect((await readCommerce()).cart).toEqual([{productId:b.id,quantity:2}]);
});

it('rejects outdated cart products after refreshing stores, preserving old orders and cart',async()=>{
 const shop=normalizeShops([{name:'可爱商店',category:'玩具',description:''}],'taobao')[0];
 await saveShops([shop],'taobao');
 const [p]=normalizeProducts([{title:'猫猫挂件',price:18}],'taobao');
 await saveShopProducts([p],shop);
 await saveCommerceMembers('taobao',['a']);
 await addTaobaoCartItem(p.id,2);
 const who={charId:'a',charName:'甲',userName:'我',buyer:'user' as const,recipient:'user' as const};
 await saveShops(normalizeShops([{name:'新店',category:'玩具',description:''}],'taobao'),'taobao');
 await expect(checkoutTaobaoProducts({...who,lines:[{productId:p.id,quantity:2}],removeFromCart:true})).rejects.toThrow('已下架');
 const state=await readCommerce();
 expect(state.orders).toHaveLength(0);
 expect(state.cart).toEqual([{productId:p.id,quantity:2}]);
 expect(state.products.find(v=>v.kind==='meituan')?.id).toBe(productId);
});

it('requires eight complete shops with eight products each before any catalog write',async()=>{
 const raw=Array.from({length:8},(_,i)=>({name:`商店${i}`,category:'家居',description:'杂货',products:Array.from({length:8},(_,j)=>({title:`物品${i}-${j}`,detail:'日常好物',price:10+i+j,deliveryMinutes:4320}))}));
 expect(()=>normalizeTaobaoCatalog(raw.slice(0,7))).toThrow('8家');
 expect(()=>normalizeTaobaoCatalog(raw.map((s,i)=>i===4?{...s,products:s.products.slice(0,7)}:s))).toThrow('8件');
 const catalog=normalizeTaobaoCatalog(raw);
 expect(catalog.shops).toHaveLength(8);expect(catalog.products).toHaveLength(64);
 await saveTaobaoCatalog(catalog);
 const data=await readCommerce();
 expect(data.products.filter(p=>p.kind==='taobao')).toHaveLength(64);
 expect(data.products.find(p=>p.kind==='meituan')?.id).toBe(productId);
 const before=data.shops.find(p=>p.kind==='taobao')!.id;
 await expect(saveTaobaoCatalog({...catalog,products:catalog.products.slice(0,63)})).rejects.toThrow('不完整');
 expect((await readCommerce()).shops.find(p=>p.kind==='taobao')?.id).toBe(before);
});
it('appends new products without replacing the old shop goods',async()=>{
 const raw=Array.from({length:8},(_,i)=>({name:`商店${i}`,category:'服饰',description:'穿搭',products:Array.from({length:8},(_,j)=>({title:`衣服${i}-${j}`,detail:'棉质',price:29}))}));
 const catalog=normalizeTaobaoCatalog(raw);await saveTaobaoCatalog(catalog);
 const shop=catalog.shops[0],first=catalog.products.find(p=>p.shopId===shop.id)!;
 await appendTaobaoProducts(shop,normalizeProducts([{title:'新款外套',price:98},{title:'新款帽子',price:28}],'taobao'));
 const state=await readCommerce();
 expect(state.products.filter(p=>p.shopId===shop.id)).toHaveLength(10);
 expect(state.products.some(p=>p.id===first.id)).toBe(true);
 expect(state.products.filter(p=>p.shopId===catalog.shops[1].id)).toHaveLength(8);
 await expect(appendTaobaoProducts({...shop,id:'nope'},normalizeProducts([{title:'新商品',price:30}],'taobao'))).rejects.toThrow('已更新');
});
it('stores separate delivery addresses and snapshots the selected recipient address on each order',async()=>{
 const shop=normalizeShops([{name:'茶具屋',category:'家居',description:''}],'taobao')[0];
 await saveShops([shop],'taobao');const [product]=normalizeProducts([{title:'玻璃杯',price:24}],'taobao');
 await saveShopProducts([product],shop);await saveCommerceMembers('taobao',['a','b']);
 const home=await saveTaobaoAddress('a',{label:'家',recipientName:'甲',phone:'123',detail:'青山路1号'});
 const office=await saveTaobaoAddress('a',{label:'公司',recipientName:'甲',phone:'456',detail:'朝阳路2号'});
 const mine=await saveTaobaoAddress('__user__',{label:'家',recipientName:'我',phone:'789',detail:'远洋路3号'});
 await setDefaultTaobaoAddress('a',office.id);
 const [o]=await checkoutTaobaoProducts({charId:'a',charName:'甲',userName:'我',buyer:'user',recipient:'char',lines:[{productId:product.id,quantity:1}],removeFromCart:false,addressId:home.id});
 expect(o.deliveryAddress?.detail).toBe('青山路1号');
 const auto=await createCommerceOrder({charId:'a',charName:'甲',userName:'我',buyer:'char',recipient:'char',productId:product.id,explicitRequest:true});
 expect(auto.deliveryAddress?.id).toBe(office.id);
 const [me]=await checkoutTaobaoProducts({charId:'a',charName:'甲',userName:'我',buyer:'user',recipient:'user',lines:[{productId:product.id,quantity:1}],removeFromCart:false,addressId:mine.id});
 expect(me.deliveryAddress?.id).toBe(mine.id);
 await expect(checkoutTaobaoProducts({charId:'b',charName:'乙',userName:'我',buyer:'user',recipient:'char',lines:[{productId:product.id,quantity:1}],removeFromCart:false,addressId:home.id})).rejects.toThrow('地址不存在');
 await deleteTaobaoAddress('a',home.id);
 const state=await readCommerce();
 expect(state.taobaoProfiles.a.addresses).toHaveLength(1);
 expect(state.taobaoProfiles.a.defaultAddressId).toBe(office.id);
 expect(state.orders.find(x=>x.id===o.id)?.deliveryAddress?.detail).toBe('青山路1号');
});
it('loads old backup state without user profiles',async()=>{
 await DB.saveAsset('personal_commerce_v1',JSON.stringify({shops:[],products:[{id:'x',kind:'taobao',title:'笔',shop:'文具',price:10,detail:''}],orders:[]}));
 const state=await readCommerce();expect(state.cart).toEqual([]);expect(state.taobaoProfiles).toEqual({});
});

it('normalizes color, weight and print options without affecting old products',()=>{
 const [dog,shirt]=normalizeProducts([
  {title:'狗粮',price:59,variants:[{name:'克重',options:[{label:'1kg',price:59},{label:'5kg',price:239}]}]},
  {title:'印花上衣',price:39,variants:[{name:'印花',options:['小熊','樱桃']},{name:'尺码',options:['S','M']}]}
 ],'taobao');
 expect(resolveCommerceSelection(dog,{克重:'5kg'}).price).toBe(239);
 expect(resolveCommerceSelection(shirt,{印花:'樱桃',尺码:'M'}).summary).toContain('樱桃');
 expect(()=>resolveCommerceSelection(shirt,{印花:'不存在'})).toThrow('规格已下架');
 expect(normalizeProducts([{title:'旧商品',price:12}],'taobao')[0].variants).toEqual([]);
});
it('keeps two variants of one product as distinct cart lines, prices and order snapshots',async()=>{
 const shop=normalizeShops([{name:'萌宠生活',category:'宠物',description:'店'}],'taobao')[0];
 await saveShops([shop],'taobao');await saveCommerceMembers('taobao',['a']);
 const [dog]=normalizeProducts([{title:'小狗粮',price:65,variants:[{name:'克重',options:[{label:'1kg',price:65},{label:'5kg',price:249}]},{name:'口味',options:['鸡肉','牛肉']}]}],'taobao');
 await saveShopProducts([dog],shop);
 const small={克重:'1kg',口味:'鸡肉'},large={克重:'5kg',口味:'牛肉'};
 await addTaobaoCartItem(dog.id,2,small);await addTaobaoCartItem(dog.id,1,large);
 let cart=(await readCommerce()).cart;
 expect(cart).toHaveLength(2);
 expect(new Set(cart.map(taobaoCartLineKey)).size).toBe(2);
 await setTaobaoCartQuantity(dog.id,3,large);
 cart=(await readCommerce()).cart;expect(cart[0].quantity).toBe(2);expect(cart[1].quantity).toBe(3);
 const orders=await checkoutTaobaoProducts({charId:'a',charName:'甲',userName:'我',buyer:'user',recipient:'char',removeFromCart:true,lines:cart});
 expect(orders.map(o=>o.unitPrice)).toEqual([65,249]);
 expect(orders[1].selectedOptions).toEqual(large);
 expect(orderText(orders[1])).toContain('5kg');
 expect((await readCommerce()).cart).toHaveLength(0);
 expect((await readCommerce()).orders).toHaveLength(2);
});

it.each(['meituan', 'taobao'] as const)('keeps %s order and receipt events separate after delivery', async kind => {
 const createdAt = new Date(2026, 10, 10, 15).getTime();
 const eta = createdAt + 35 * 60_000;
 const nextDay = createdAt + 24 * 60 * 60_000;
 const [product] = normalizeProducts([{title:'奶茶', shop:'奶茶店', price:22}], kind);
 const order = {
  id:'historic-order', charId:'a', charName:'甲', userName:'我', product,
  buyer:'user' as const, recipient:'char' as const, createdAt, eta, autonomous:false,
 };
 expect(orderStatus(order, nextDay)).toBe(kind === 'meituan' ? '已送达' : '已签收');
 expect(orderText(order)).toContain(new Date(createdAt).toLocaleString());
 expect(orderText(order)).toContain('下单了奶茶');
 expect(orderText(order)).not.toContain('已收到');
 expect(orderText(order, true)).toContain(new Date(eta).toLocaleString());
 expect(orderText(order, true)).toContain('甲已收到奶茶');
 expect(orderText(order, true)).not.toContain('下单');
});

it('keeps food options, carts and addresses independent and checks out one restaurant atomically',async()=>{
 const shop=normalizeShops([{name:'新面馆',category:'面食'}],'meituan')[0];
 await saveShops([shop],'meituan');
 const [meal,drink]=normalizeProducts([{title:'牛肉面',price:20,menuCategory:'招牌',deliveryMinutes:25,variants:[{name:'加料',options:[{label:'不要'},{label:'加蛋',addPrice:3}]},{name:'饮品',options:[{label:'不要'},{label:'柠檬茶',addPrice:5}]}]},{title:'豆浆',price:4,deliveryMinutes:35}],'meituan');
 await saveShopProducts([meal,drink],shop);
 const choices={'加料':'加蛋','饮品':'柠檬茶'};
 expect(resolveCommerceSelection(meal,choices).price).toBe(28);
 await addTaobaoCartItem(meal.id,2,choices,'meituan');
 await addTaobaoCartItem(drink.id,1,undefined,'meituan');
 expect((await readCommerce()).cart).toEqual([]);
 const addr=await saveTaobaoAddress('a',{label:'家',recipientName:'甲',phone:'',detail:'虚构地址'},undefined,'meituan');
 const before=await readCommerce();
 expect(before.taobaoProfiles).toEqual({});
 const who={charId:'a',charName:'甲',userName:'我',buyer:'user' as const,recipient:'char' as const};
 await expect(checkoutTaobaoProducts({...who,lines:[{productId:meal.id,quantity:3,selectedOptions:choices}],removeFromCart:true},Date.now(),'meituan')).rejects.toThrow('数量已变化');
 const orders=await checkoutTaobaoProducts({...who,lines:before.meituanCart!,removeFromCart:true,addressId:addr.id},1000,'meituan');
 expect(orders.map(o=>o.unitPrice)).toEqual([28,4]);
 expect(orders[0].batchId).toBe(orders[1].batchId);
 expect(orders[0].eta).toBe(1000+35*60000);
 expect(orders[0].deliveryAddress).toEqual(addr);
 expect((await readCommerce()).meituanCart).toEqual([]);
 expect((await readCommerce()).cart).toEqual([]);
});
it('normalizes a complete food catalog and keeps old food orders and unrelated Taobao catalog',async()=>{
 const old=await createCommerceOrder({...input(),explicitRequest:true});
 const tb=normalizeProducts([{title:'茶杯',price:20}],'taobao');await saveProducts(tb,'taobao');
 const raw=Array.from({length:8},(_,i)=>({name:'食店'+i,category:'面食',products:Array.from({length:8},(_,j)=>({title:'面'+j,price:20,deliveryMinutes:30,menuCategory:'主食'}))}));
 const batch=normalizeTaobaoCatalog(raw,'meituan');await saveTaobaoCatalog(batch,'meituan');
 await appendTaobaoProducts(batch.shops[0],normalizeProducts([{title:'炸鸡',price:15}],'meituan'),'meituan');
 const state=await readCommerce();expect(state.products.filter(p=>p.kind==='meituan')).toHaveLength(65);
 expect(state.products.find(p=>p.kind==='taobao')).toEqual(tb[0]);expect(state.orders[0].id).toBe(old.id);
});

it('publishes one immutable meal card and one delivery card per same-shop checkout, even on replay',async()=>{
 const shop=normalizeShops([{name:'面馆',category:'面食'}],'meituan')[0];await saveShops([shop],'meituan');
 const [meal,drink]=normalizeProducts([{title:'牛肉面',price:20,deliveryMinutes:20},{title:'豆浆',price:4,deliveryMinutes:35}],'meituan');await saveShopProducts([meal,drink],shop);
 const now=Date.now();
 const orders=await checkoutTaobaoProducts({charId:'a',charName:'甲',userName:'我',buyer:'user',recipient:'char',lines:[{productId:meal.id,quantity:2},{productId:drink.id,quantity:1}],removeFromCart:false},now,'meituan');
 const messages=async()=>(await DB.getMessagesByCharId('a')).filter(m=>(m.metadata as any)?.scoreCard?.type==='commerce_order');
 const created=await messages();expect(created).toHaveLength(1);
 const card=(created[0].metadata as any).scoreCard;expect(card.order.batchItems).toHaveLength(2);
 expect(orderText(card.order)).toContain('牛肉面 ×2、豆浆');expect(orderText(card.order)).toContain('44.00');
 const pending=(await commerceContext('a')).pending;expect(pending).toContain('牛肉面 ×2、豆浆');expect(pending.match(/外卖下单记录/g)).toHaveLength(1);
 await reconcileCommerce(now+21*60000);expect(await messages()).toHaveLength(1);
 await reconcileCommerce(now+36*60000);await reconcileCommerce(now+36*60000);
 const all=await messages();expect(all).toHaveLength(2);
 const delivery=all.map(m=>(m.metadata as any).scoreCard).find(c=>c.delivered);expect(orderText(delivery.order,true)).toContain('牛肉面 ×2、豆浆');
 expect((await readCommerce()).orders.every(o=>o.createdNotified&&o.deliveredNotified)).toBe(true);
 expect(orders[0].eta).toBe(orders[1].eta);
});
it('allows one autonomous meal basket, rejects cross-shop items and reuses the request id',async()=>{
 const a=normalizeShops([{name:'面馆',category:'面食'},{name:'饮料店',category:'饮品'}],'meituan');await saveShops(a,'meituan');
 const [meal,drink]=normalizeProducts([{title:'面',price:20},{title:'豆浆',price:4}],'meituan');const other=normalizeProducts([{title:'奶茶',price:10}],'meituan')[0];
 await saveShopProducts([meal,drink],a[0]);await saveShopProducts([other],a[1]);
 const action=(ids:string[])=>'<购物>'+JSON.stringify({recipient:'user',items:ids.map(productId=>({productId,quantity:2}))})+'</购物>';
 await expect(consumeCommerceAction('a','甲','我',action([meal.id,other.id]),'mixed')).rejects.toThrow('分别结算');
 expect((await readCommerce()).orders).toHaveLength(0);
 await consumeCommerceAction('a','甲','我',action([meal.id,drink.id]),'one');
 await consumeCommerceAction('a','甲','我',action([meal.id,drink.id]),'one');
 await expect(consumeCommerceAction('a','甲','我',action([meal.id]),'two')).rejects.toThrow();
 expect((await readCommerce()).orders).toHaveLength(2);
 expect((await DB.getMessagesByCharId('a')).filter(m=>(m.metadata as any)?.scoreCard?.type==='commerce_order')).toHaveLength(1);
});
