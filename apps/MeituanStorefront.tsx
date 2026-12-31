import { PersonalMotif } from '../features/personal/appearance';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowClockwise, CaretLeft, CaretRight, Check, MagnifyingGlass, Minus,
  Plus, Receipt, ShoppingCart, SlidersHorizontal, Storefront, Trash, UserCircle, X, MapPin,
} from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import { extractContent, extractJson, safeFetchJson } from '../utils/safeApi';
import {
  addTaobaoCartItem, checkoutTaobaoProducts, normalizeProducts,
  normalizeTaobaoCatalog, saveTaobaoCatalog, appendTaobaoProducts,
  deleteTaobaoAddress, saveTaobaoAddress, setDefaultTaobaoAddress,
  readCommerce, saveCommerceMembers, saveCommercePreferences,
  setTaobaoCartQuantity, type CommerceOrder, type CommerceProduct, type CommerceShop,
  type TaobaoCartLine, type TaobaoAddress, type TaobaoProfile, orderStatus,
  resolveCommerceSelection, taobaoCartLineKey, type CommerceSelectedOptions,
} from '../utils/personalCommerce';
import './taobao.css';
import './meituan.css';

type Page = 'home' | 'cart' | 'orders' | 'people';
type PurchaseMode = 'user-char' | 'char-user' | 'user-user' | 'char-char';
type CheckoutLine = TaobaoCartLine;

const money = (price: number) => price.toFixed(2).replace(/\.00$/, '');
const visuals: {keys:string[];emoji:string}[] = [
 {keys:['汉堡','炸鸡','鸡排'],emoji:'🍔'},{keys:['奶茶','咖啡','饮品','茶','豆浆'],emoji:'🧋'},
 {keys:['面','粉','米线','拉面'],emoji:'🍜'},{keys:['饺','馄饨','锅贴','烧卖'],emoji:'🥟'},
 {keys:['饭','盖浇','便当','炒饭'],emoji:'🍱'},{keys:['粥','汤'],emoji:'🥣'},
 {keys:['甜','蛋糕','布丁','冰淇淋'],emoji:'🍰'},{keys:['蔬','轻食','沙拉'],emoji:'🥗'},
 {keys:['烤','串','烧烤'],emoji:'🍢'},{keys:['包','饼','早餐'],emoji:'🥯'},
 {keys:['披萨','意面'],emoji:'🍕'},{keys:['水果'],emoji:'🍊'},
];
const foodIcon=(text:string)=>visuals.find(v=>v.keys.some(k=>text.includes(k)))?.emoji||'🍽️';
function ProductVisual({ product, large = false }: { product: CommerceProduct; large?: boolean }) {
  const text = (product.title + ' ' + (product.category || '')).toLowerCase();
  const emoji = foodIcon(text);
  const hue = [...product.id].reduce((s, c) => s + c.charCodeAt(0), 0) % 5;
  return <div className={`tb-product-visual tb-visual-${hue} ${large ? 'tb-product-visual-large' : ''}`} aria-label="餐品示意图">
    <span className="tb-visual-glow" aria-hidden="true" /><span className="tb-visual-emoji" aria-hidden="true">{emoji}</span>

  </div>;
}
function EmptyPanel({ icon, title, text, action }: { icon: string; title: string; text: string; action?: React.ReactNode }) {
  return <div className="tb-empty"><span className="tb-empty-icon">{icon}</span><b>{title}</b><p>{text}</p>{action}</div>;
}

export default function MeituanStorefront() {
  const { characters, userProfile, apiConfig, closeApp, addToast } = useOS();
  const [page, setPage] = useState<Page>('home');
  const [shops, setShops] = useState<CommerceShop[]>([]);
  const [items, setItems] = useState<CommerceProduct[]>([]);
  const [orders, setOrders] = useState<CommerceOrder[]>([]);
  const [cart, setCart] = useState<TaobaoCartLine[]>([]);
  const [members, setMembers] = useState<string[]>([]);
  const [charId, setCharId] = useState('');
  const [query, setQuery] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [category, setCategory] = useState('全部');
  const [menuCategory,setMenuCategory]=useState('全部');
  const [orderFilter,setOrderFilter]=useState<'all'|'active'|'done'>('all');
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),15000);return()=>window.clearInterval(timer);},[]);
  const [shop, setShop] = useState<CommerceShop | null>(null);
  const [detail, setDetail] = useState<CommerceProduct | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [detailOptions,setDetailOptions] = useState<CommerceSelectedOptions>({});
  const [preferences, setPreferences] = useState('');
  const edited = useRef(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [checkout, setCheckout] = useState<CheckoutLine[] | null>(null);
  const [fromCart, setFromCart] = useState(false);
  const [purchaseMode, setPurchaseMode] = useState<PurchaseMode>('user-user');
  const [generationOpen, setGenerationOpen] = useState(false);
  const [generationMode, setGenerationMode] = useState<'catalog' | 'shop'>('catalog');
  const [generationKeyword, setGenerationKeyword] = useState('');
  const [profiles, setProfiles] = useState<Record<string,TaobaoProfile>>({});
  const [profileOwner, setProfileOwner] = useState<string | null>(null);
  const [addressEdit, setAddressEdit] = useState<TaobaoAddress | 'new' | null>(null);
  const [addressDraft, setAddressDraft] = useState({ label:'家', recipientName:'', phone:'', detail:'' });
  const [addressId, setAddressId] = useState('');

  const connected = characters.filter(c => members.includes(c.id));
  const who = (id: string) => id === '__user__' ? userProfile.name || '我' : characters.find(c => c.id === id)?.name || '';
  const profile = profileOwner ? profiles[profileOwner] : undefined;
  const profileOrders = profileOwner ? orders.filter(o => profileOwner === '__user__'
    ? o.buyer === 'user' || o.recipient === 'user' : o.charId === profileOwner) : [];
  const recipientOwner = purchaseMode.endsWith('-char') ? charId : '__user__';
  const recipientProfile = profiles[recipientOwner];
  const deliveryAddressId = addressId && recipientProfile?.addresses.some(a => a.id === addressId)
    ? addressId : recipientProfile?.defaultAddressId || '';
  const openGenerator = (mode: 'catalog' | 'shop') => {
    setGenerationMode(mode);setGenerationKeyword('');setGenerationOpen(true);
  };
  const openAddress = (address?:TaobaoAddress) => {
    setAddressEdit(address || 'new');
    setAddressDraft(address ? {label:address.label,recipientName:address.recipientName,phone:address.phone,detail:address.detail}
      : {label:'家',recipientName:'',phone:'',detail:''});
  };
  const liveProducts = new Map(items.map(p => [p.id, p]));
  const allCategories = ['全部', ...new Set(shops.map(s => s.category))];
  const matchesSearch = (text: string) => !searchTerm || text.toLowerCase().includes(searchTerm.toLowerCase());
  const visibleShops = shops.filter(s => (category === '全部' || s.category === category)
    && (matchesSearch(s.name + s.category + s.description)||items.some(p=>p.shopId===s.id&&matchesSearch(p.title+' '+p.detail))));
  const visibleProducts = items.filter(p => (!shop || p.shopId === shop.id)
    && (category === '全部' || p.category === category || !!shop)
    && (!shop || menuCategory==='全部' || (p.menuCategory||'招牌推荐')===menuCategory)
    && matchesSearch(p.title + p.detail + p.shop + (p.category || '')));
  const cartKey=(line:TaobaoCartLine)=>taobaoCartLineKey(line);
  const linePrice=(line:TaobaoCartLine)=>{const p=liveProducts.get(line.productId);if(!p)return 0;try{return resolveCommerceSelection(p,line.selectedOptions).price;}catch{return 0;}};
  const openDetail=(p:CommerceProduct,choices?:CommerceSelectedOptions)=>{setDetail(p);setQuantity(1);setDetailOptions(resolveCommerceSelection(p,choices).options);};
  const selectedDetail=detail?resolveCommerceSelection(detail,detailOptions):undefined;
  const validCart = cart.filter(line => liveProducts.has(line.productId));
  const shopLines=shop?validCart.filter(line=>liveProducts.get(line.productId)?.shopId===shop.id):[];
  const shopTotal=shopLines.reduce((n,line)=>n+linePrice(line)*line.quantity,0);
  const shopUnits=shopLines.reduce((n,line)=>n+line.quantity,0);
  const menuCategories=['全部',...new Set(items.filter(p=>p.shopId===shop?.id).map(p=>p.menuCategory||'招牌推荐'))];
  const orderGroups=Array.from(orders.reduce((map,o)=>{const key=o.batchId||o.id;map.set(key,[...(map.get(key)||[]),o]);return map;},new Map<string,CommerceOrder[]>()).values());
  const cartUnits = cart.reduce((total, line) => total + line.quantity, 0);
  const selectedLines = validCart.filter(line => selected.includes(cartKey(line)));
  const total = selectedLines.reduce((sum, line) => sum + linePrice(line) * line.quantity, 0);

  const load = async () => {
    const s = await readCommerce();
    setShops(s.shops.filter(v => v.kind === 'meituan'));
    setItems(s.products.filter(v => v.kind === 'meituan'));
    setOrders(s.orders.filter(v => v.product.kind === 'meituan').reverse());
    setCart(s.meituanCart || []);
    setMembers(s.members.meituan);
    setProfiles(s.meituanProfiles || {});
    setCharId(previous => s.members.meituan.includes(previous) && characters.some(c => c.id === previous)
      ? previous : characters.find(c => s.members.meituan.includes(c.id))?.id || '');
  };
  useEffect(() => {
    let alive = true;
    const sync = () => { void load().catch(() => { if (alive) addToast('美团数据读取失败，请重试', 'error'); }); };
    sync();
    void readCommerce().then(s => { if (alive && !edited.current) setPreferences(s.preferences.meituan); }).catch(() => {});
    window.addEventListener('commerce-updated', sync);
    return () => { alive = false; window.removeEventListener('commerce-updated', sync); };
  }, []);

  const requestCatalog = async (instruction: string) => {
    if (!apiConfig.model) throw new Error('请先在设置中配置商城可用的 API');
    await saveCommercePreferences('meituan', preferences);
    const suffix = preferences.trim() ? `\n用户偏好（店铺和餐品都要遵循）：\n${preferences.trim()}` : '';
    const response = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiConfig.apiKey}` },
      body: JSON.stringify({
        model: apiConfig.model, stream: false, temperature: 0.85, max_tokens: 12000,
        messages: [
          { role: 'system', content: '你负责设计真实自然的商店和餐品。仅返回指定结构的完整 JSON 数组，不扮演角色、不写台词、不输出图片网址。餐品名称、规格与价格自然合理。' },
          { role: 'user', content: instruction + suffix },
        ],
      }),
    }, 0, 180000);
    return extractJson(extractContent(response));
  };
  const generateCatalog = async (keyword:string) => {
    if(busy)return;
    setBusy(true);
    try {
      const context=keyword.trim()?('主题关键词：'+keyword.trim()):'自由发挥，搭配多种日常餐饮';
      const data=await requestCatalog(`一次生成完整美团外卖目录：严格8家不同店铺、每店8件餐品，共64件。至少3种餐饮分类，例如面食、家常菜、早餐、汉堡炸鸡、甜品饮品。主题：${context}。
只返回8项JSON数组，每项 {"name":"店名","category":"餐饮分类","description":"店铺特色","products":[{"title":"餐品名称","detail":"简洁口味和份量","price":20,"deliveryMinutes":30,"menuCategory":"主食","variants":[{"name":"口味","options":[{"label":"不辣"},{"label":"微辣"}]},{"name":"加料","options":[{"label":"不加"},{"label":"加蛋","addPrice":3}]}]}]}。每店8件；menuCategory为店内点餐分类。价格为基础单价，外卖配送15至90分钟；规格0至3组，每组2至5项，份量、口味、温度、加料、套餐小吃按实际餐品设置，addPrice表示在基础价上增加的金额，多个加价可叠加，不加价则省略；不要编造图片链接或优惠，不要多余文字。`);
      const batch=normalizeTaobaoCatalog(data,'meituan');
      await saveTaobaoCatalog(batch,'meituan');
      setShop(null);setCategory('全部');setSearchTerm('');setQuery('');setSelected([]);
      await load();
      setGenerationOpen(false);
      addToast('8家店铺和64件餐品都已上新', 'success');
    } catch(e:any){addToast(e.message||'生成失败，之前的店铺已保留','error');}
    finally{setBusy(false);}
  };
  const generateExtraProducts = async (target: CommerceShop, keyword:string) => {
    if(busy)return;
    setBusy(true);
    try {
      const existing=items.filter(p=>p.shopId===target.id).map(p=>p.title).slice(-40).join('、');
      const context=keyword.trim()?('新增餐品关键词：'+keyword.trim()):'自由发挥，为该店补充合适的菜单';
      const data=await requestCatalog(`为外卖店「${target.name}」额外生成8件全新餐品，不替换、不重复，分类：${target.category}；特色：${target.description}。${context}。已有餐品：${existing||'暂无'}。只返回严格8项JSON数组，每项 {"title":"餐品名称","detail":"口味份量","price":19.9,"deliveryMinutes":30,"menuCategory":"主食","variants":[{"name":"口味","options":[{"label":"不辣"},{"label":"微辣"}]},{"name":"加料","options":[{"label":"不加"},{"label":"加蛋","addPrice":3}]}]}。配送15至90分钟，可选规格0至3组，按餐品实际情况设置，addPrice为额外加价，无规格可省略variants。`);
      if(!Array.isArray(data)||data.length!==8)throw new Error('本次餐品没有生成完整，原餐品仍在');
      const additions=normalizeProducts(data,'meituan');
      if(additions.length!==8)throw new Error('部分餐品数据不完整，原餐品仍在');
      await appendTaobaoProducts(target,additions,'meituan');
      await load();setGenerationOpen(false);
      addToast('已为这家店新增餐品','success');
    } catch(e:any){addToast(e.message||'新增餐品失败，旧餐品已保留','error');}
    finally{setBusy(false);}
  };
  const enterShop = (target: CommerceShop) => {
    setShop(target);setCategory('全部');setMenuCategory('全部');setSearchTerm('');setQuery('');
  };
  const saveAddress = async () => {
    if(!profileOwner || !addressEdit || busy)return;
    setBusy(true);
    try{
      await saveTaobaoAddress(profileOwner,addressDraft,addressEdit==='new'?undefined:addressEdit.id,'meituan');
      await load();setAddressEdit(null);addToast('地址已保存','success');
    }catch(e:any){addToast(e.message||'地址保存失败','error');}
    finally{setBusy(false);}
  };
  const removeAddress = async (id:string) => {
    if(!profileOwner||busy)return;
    try{await deleteTaobaoAddress(profileOwner,id,'meituan');await load();addToast('地址已删除','success');}
    catch(e:any){addToast(e.message||'删除地址失败','error');}
  };
  const makeDefaultAddress = async (id:string) => {
    if(!profileOwner||busy)return;
    try{await setDefaultTaobaoAddress(profileOwner,id,'meituan');await load();}
    catch(e:any){addToast(e.message||'设置默认地址失败','error');}
  };
  const toggleMember = async (id: string) => {
    if (busy) return;
    setBusy(true);
    try { await saveCommerceMembers('meituan', members.includes(id) ? members.filter(x => x !== id) : [...members, id]); await load(); }
    catch { addToast('保存接入角色失败', 'error'); }
    finally { setBusy(false); }
  };
  const addCart = async (product: CommerceProduct) => {
    if(busy)return;
    setBusy(true);
    try { await addTaobaoCartItem(product.id, quantity, detailOptions,'meituan'); await load(); setDetail(null); addToast(`已加入购物车 · ${quantity}份`, 'success'); }
    catch (e: any) { addToast(e.message || '购物车保存失败', 'error'); }
    finally{setBusy(false);}
  };
  const changeQuantity = async (line:TaobaoCartLine,value:number) => {
    try { await setTaobaoCartQuantity(line.productId,value,line.selectedOptions,'meituan');await load();if(value<=0)setSelected(old=>old.filter(id=>id!==cartKey(line))); }
    catch (e: any) { addToast(e.message || '数量修改失败', 'error'); }
  };
  const startCheckout = (lines: CheckoutLine[], cartCheckout: boolean) => {
    if (!lines.length) { addToast('请先选中想买的餐品', 'error'); return; }
    if (!connected.length) { setDetail(null); setPage('people'); addToast('请先接入一位角色，才能创建订单', 'error'); return; }
    if(new Set(lines.map(l=>{const p=liveProducts.get(l.productId);return p?.shopId||p?.shop;})).size!==1){addToast('外卖请按店铺分别结算','error');return;}
    setDetail(null);setFromCart(cartCheckout); setCheckout(lines); setPurchaseMode('user-user');setAddressId('');
  };
  const purchase = async () => {
    if (!checkout || busy) return;
    const char = connected.find(c => c.id === charId);
    if (!char) { addToast('请先选择接入的角色', 'error'); return; }
    const [buyer, recipient] = purchaseMode.split('-') as ['user' | 'char', 'user' | 'char'];
    setBusy(true);
    try {
      const created = await checkoutTaobaoProducts({
        charId: char.id, charName: char.name, userName: userProfile.name, buyer, recipient,
        lines: checkout, removeFromCart: fromCart, addressId:deliveryAddressId||undefined,
      },Date.now(),'meituan');
      setCheckout(null); setDetail(null); setSelected([]); setShop(null); setPage('orders');
      await load();
      addToast(`下单成功，共${created.reduce((n,o)=>n+(o.quantity||1),0)}份餐品`, 'success');
    } catch (e: any) { addToast(e.message || '结算失败，餐品和购物车已保留', 'error'); }
    finally { setBusy(false); }
  };
  const navigate = (to: Page) => { setPage(to); setDetail(null); setCheckout(null); setSettingsOpen(false);setGenerationOpen(false);setProfileOwner(null);setAddressEdit(null); if (to === 'home') {setShop(null);setCategory('全部');setSearchTerm('');setQuery('');} };

  return <div className="tb-root mt-root" style={{ paddingTop: 'var(--safe-top)' }}>
    <header className="tb-header">
      <div className="tb-header-top">
        <button type="button" className="tb-back" aria-label="返回糯米机桌面" onClick={()=>{if(shop&&page==='home')setShop(null);else if(page!=='home')navigate('home');else closeApp();}}><CaretLeft size={19} /></button>
        <div className="tb-brand"><b>{page==='orders'?'订单':page==='people'?'我的':page==='cart'?'购物车':shop?'点菜':'外卖'}</b></div>
        <div className="tb-header-actions">
          <button type="button" aria-label="生成偏好" title="生成偏好" onClick={() => setSettingsOpen(true)}><SlidersHorizontal size={22} /></button>
          <button type="button" className="tb-icon-cart" aria-label="打开购物车" onClick={() => navigate('cart')}><ShoppingCart size={23} />{cartUnits > 0 && <span>{cartUnits > 99 ? '99+' : cartUnits}</span>}</button>
        </div>
      </div>
      {page==='home'&&!shop&&<button className="mt-home-address" onClick={()=>{navigate('people');setProfileOwner('__user__');}}><MapPin size={16}/>{profiles.__user__?.addresses.find(a=>a.id===profiles.__user__?.defaultAddressId)?.label||'送餐地址'}<CaretRight size={14}/></button>}
      {page==='home'&&!shop&&<form className="tb-search" onSubmit={e => { e.preventDefault(); setSearchTerm(query.trim()); setPage('home'); setShop(null); }}>
        <MagnifyingGlass size={19} weight="bold" /><input value={query} maxLength={100} onChange={e => setQuery(e.target.value)} placeholder="搜餐品、店铺" aria-label="搜索店铺和餐品" />
        <button type="submit">搜索</button>
      </form>}
    </header>

    <main className="tb-main" key={page}>
      {page==='home' && (shop ? <div className="mt-store">
        <div className="mt-shop-head"><div className="tb-shop-heading"><button className="tb-go-back" onClick={()=>setShop(null)}><CaretLeft size={18}/>店铺列表</button><button className="tb-outline-btn" disabled={busy} onClick={()=>openGenerator('shop')}><Plus size={16}/>新增餐品</button></div>
          <h2>{shop.name}</h2><p>{shop.description||shop.category}</p><b>点菜</b>
        </div>
        <div className="mt-menu"><aside aria-label="餐品分类">{menuCategories.map(c=><button key={c} className={c===menuCategory?'active':''} onClick={()=>setMenuCategory(c)}>{c}</button>)}</aside>
          <section className="mt-dishes">
            {visibleProducts.length?visibleProducts.map(p=><article key={p.id} className="mt-dish"><button className="mt-dish-picture" onClick={()=>openDetail(p)}><ProductVisual product={p}/></button><div className="mt-dish-copy"><b onClick={()=>openDetail(p)}>{p.title}</b><p>{p.detail}</p><small>预计 {p.deliveryMinutes||35} 分钟送达</small><div><strong>¥{money(p.price)}{p.variants?.length?' 起':''}</strong><button aria-label={p.title+'选规格'} onClick={()=>openDetail(p)}>{p.variants?.length?'选规格':'+'}</button></div></div></article>):<EmptyPanel icon="🍽️" title="店里还没有餐品" text="可以为这家店添加菜单。" action={<button className="tb-primary-small" disabled={busy} onClick={()=>openGenerator('shop')}>新增餐品</button>}/>}
          </section></div>
      </div>:<>
        <div className="mt-menu-title"><strong>今天吃什么？</strong><PersonalMotif theme="yellow" variant="alternate" className="mt-fox"/></div>
        <div className="mt-category-grid">{allCategories.map(c=><button className={category===c?'active':''} key={c} onClick={()=>setCategory(c)}><span>{c==='全部'?'🍴':foodIcon(c)}</span><b>{c}</b></button>)}</div>
        <div className="tb-catalog-actions"><span>外卖店铺</span><button disabled={busy} onClick={()=>openGenerator('catalog')}><ArrowClockwise size={17}/>{shops.length?'换一批店铺':'生成店铺'}</button></div>
        {searchTerm&&<div className="tb-search-summary">“{searchTerm}” 的搜索结果 <button onClick={()=>{setSearchTerm('');setQuery('');}}>清除</button></div>}
        <div className="tb-section-heading"><strong>附近商家</strong><span>{visibleShops.length} 家</span></div>
        {visibleShops.map(s=>{const dishes=items.filter(p=>p.shopId===s.id);return <button className="mt-shop-card" key={s.id} onClick={()=>enterShop(s)}><div className="mt-shop-photo">{dishes[0]?<ProductVisual product={dishes[0]}/>:<span>{foodIcon(s.category)}</span>}</div><div><strong>{s.name}</strong><small>{s.category} · {dishes.length} 款餐品</small><p>{s.description}</p>{dishes.length>0&&<em>¥{money(Math.min(...dishes.map(p=>p.price)))} 起 · 预计 {Math.min(...dishes.map(p=>p.deliveryMinutes||35))} 分钟</em>}</div></button>})}
        {!visibleShops.length&&!busy&&<EmptyPanel icon="🍜" title={shops.length?'没有找到相关店铺':'今天想吃什么？'} text={shops.length?'换个关键词或分类试试。':'生成8家店铺与各自菜单，即可开始点餐。'} action={!shops.length?<button className="tb-primary-small" onClick={()=>openGenerator('catalog')}>生成店铺</button>:undefined}/>}
        {busy&&<div className="tb-working"><ArrowClockwise size={18}/>正在准备店铺和菜单…</div>}
      </>)}

      {page === 'cart' && <>
        <div className="tb-page-title"><h2>购物车 <span>({cartUnits})</span></h2><small>按店铺结算</small></div>
        {cart.length ? <div className="tb-cart-list">
          {shops.concat(cart.map(line => liveProducts.get(line.productId)).filter(Boolean).map(p => ({ id: p!.shopId||'legacy-' + p!.shop, name: p!.shop, kind: 'meituan' as const, category: '', description: '' })))
            .filter((s, idx, arr) => arr.findIndex(x => x.id === s.id) === idx)
            .filter(s => cart.some(line => (liveProducts.get(line.productId)?.shopId||'legacy-'+liveProducts.get(line.productId)?.shop) === s.id))
            .map(s => <section className="tb-cart-shop" key={s.id}>
              <div className="tb-cart-shop-name"><Storefront size={18} /> <strong>{s.name}</strong><button className="tb-primary-small" onClick={()=>startCheckout(validCart.filter(line=>(liveProducts.get(line.productId)?.shopId||'legacy-'+liveProducts.get(line.productId)?.shop)===s.id),true)}>本店结算</button></div>
              {cart.filter(line => (liveProducts.get(line.productId)?.shopId||'legacy-'+liveProducts.get(line.productId)?.shop) === s.id).map(line => {
                const product = liveProducts.get(line.productId)!;
                return <div className="tb-cart-row" key={cartKey(line)}>
                  <button className={`tb-check ${selected.includes(cartKey(line)) ? 'checked' : ''}`} aria-label={`选择${product.title}`} onClick={() => setSelected(v => v.includes(cartKey(line)) ? v.filter(id => id !== cartKey(line)) : [...v.filter(id=>validCart.some(l=>cartKey(l)===id&&(liveProducts.get(l.productId)?.shopId||liveProducts.get(l.productId)?.shop)===(product.shopId||product.shop))), cartKey(line)])}>{selected.includes(cartKey(line)) && <Check size={14} weight="bold" />}</button>
                  <button className="tb-cart-thumb" onClick={() => openDetail(product,line.selectedOptions)}><ProductVisual product={product} /></button>
                  <div className="tb-cart-info"><b>{product.title}</b><p>{resolveCommerceSelection(product,line.selectedOptions).summary||product.detail}</p><span className="tb-cart-price">¥{money(linePrice(line))}</span><div className="tb-cart-row-bottom"><div className="tb-counter"><button aria-label="减少数量" onClick={() => void changeQuantity(line, line.quantity - 1)}><Minus size={14} /></button><span>{line.quantity}</span><button aria-label="增加数量" onClick={() => void changeQuantity(line, line.quantity + 1)}><Plus size={14} /></button></div><button aria-label="移除餐品" className="tb-remove" onClick={() => void changeQuantity(line, 0)}><Trash size={18} /></button></div></div>
                </div>;
              })}
            </section>)}
          {cart.filter(line => !liveProducts.has(line.productId)).map(line => <div className="tb-expired" key={cartKey(line)}><span>这件餐品已随店铺刷新下架，不能结算</span><button onClick={() => void changeQuantity(line, 0)}>移除</button></div>)}
        </div> : <EmptyPanel icon="🛒" title="购物车还是空空的" text="看到喜欢的餐品，就把它先装进来。" action={<button className="tb-primary-small" onClick={() => navigate('home')}>去逛逛</button>} />}
      </>}

      {page==='orders'&&<>
        <div className="mt-order-tabs">{([['all','全部订单'],['active','配送中'],['done','已完成']] as const).map(([v,label])=><button key={v} className={orderFilter===v?'active':''} onClick={()=>setOrderFilter(v)}>{label}</button>)}</div>
        {orderGroups.filter(group=>orderFilter==='all'||(orderFilter==='done'?group[0].eta<=now:group[0].eta>now)).map(group=>{const o=group[0];const canRepeat=group.every(x=>liveProducts.has(x.product.id));return <section key={o.batchId||o.id} className="tb-order-card mt-order-card">
          <div className="tb-order-top"><span><Storefront size={17}/>{o.product.shop}</span><b>{orderStatus(o,now)}</b></div>
          <div className="mt-order-foods">{group.map(x=><div key={x.id}><ProductVisual product={x.product}/><b>{x.product.title}</b><small>{Object.values(x.selectedOptions||{}).join(' · ')} ×{x.quantity||1}</small></div>)}</div>
          <div className="tb-order-foot"><span>{o.buyer==='char'?o.charName:o.userName} 买给 {o.recipient==='char'?o.charName:o.userName}<br/>{o.eta<=now?'送达':'预计送达'} {new Date(o.eta).toLocaleString()}</span><strong>¥{money(group.reduce((n,x)=>n+(x.unitPrice??x.product.price)*(x.quantity||1),0))}<br/><small>共 {group.reduce((n,x)=>n+(x.quantity||1),0)} 份</small></strong></div>
          {canRepeat&&<div className="mt-order-action"><button onClick={()=>startCheckout(group.map(x=>({productId:x.product.id,quantity:x.quantity||1,selectedOptions:x.selectedOptions})),false)}>再来一单</button></div>}
        </section>})}
        {!orderGroups.some(group=>orderFilter==='all'||(orderFilter==='done'?group[0].eta<=now:group[0].eta>now))&&<EmptyPanel icon="🍱" title="暂无相关订单" text="下单后可在这里查看外卖进度。"/>}
        {orderFilter==='all'&&orders.length>0&&<section className="mt-bought"><div className="tb-section-heading"><strong>买过的店</strong></div><div>{Array.from(new Map(orders.map(o=>[o.product.shopId||o.product.shop,o.product])).values()).map(p=><button key={p.shopId||p.shop} onClick={()=>{const target=shops.find(s=>s.id===p.shopId||(!p.shopId&&s.name===p.shop));if(target){navigate('home');enterShop(target);}else addToast('该店已不在当前目录中','error');}}><ProductVisual product={p}/><b>{p.shop}</b></button>)}</div></section>}
      </>}

      {page === 'people' && <>
        {!profileOwner ? <>
          <div className="tb-page-title"><h2>我的美团</h2><small>点餐伙伴与地址管理</small></div>
          <section className="tb-people-card tb-profile-index">
            <button className="tb-profile-link" onClick={() => setProfileOwner('__user__')}>
              <span className="tb-person-initial"><UserCircle size={24} /></span>
              <span><b>我的送餐信息</b><small>地址管理 · {profiles.__user__?.addresses.length||0} 个地址</small></span><CaretRight size={18} />
            </button>
          </section>
          <div className="tb-section-heading"><strong>一起逛美团</strong><span>{members.length} 位已接入</span></div>
          <section className="tb-people-card tb-profile-index">
            {characters.map(c => <button className="tb-profile-link" key={c.id} onClick={() => setProfileOwner(c.id)}>
              <span className="tb-person-initial">{c.name.slice(0,1)}</span>
              <span><b>{c.name}</b><small>{members.includes(c.id)?'已接入':'未接入'} · {orders.filter(o=>o.charId===c.id).length} 笔订单</small></span>
              <CaretRight size={18} />
            </button>)}
            {!characters.length && <p>还没有角色，先去神经链接创建吧。</p>}
          </section>
        </> : <>
          <button className="tb-go-back tb-profile-back" onClick={() => {setProfileOwner(null);setAddressEdit(null);}}><CaretLeft size={17} /> 返回</button>
          <div className="tb-page-title"><h2>{who(profileOwner)}的美团</h2><small>{profileOwner === '__user__' ? '我的个人中心':'外卖个人中心'}</small></div>
          {profileOwner!=='__user__' && <section className="tb-people-card tb-profile-settings">
            <label className="tb-person-row"><span className="tb-person-initial">{who(profileOwner).slice(0,1)}</span><span className="tb-person-copy"><b>接入美团</b><small>开启后可在聊天中选购餐品</small></span>
              <input type="checkbox" checked={members.includes(profileOwner)} disabled={busy} onChange={() => void toggleMember(profileOwner)} /></label>
          </section>}
          <section className="tb-people-card">
            <div className="tb-address-header"><strong>常用送餐地址</strong><button onClick={() => openAddress()}><Plus size={17}/> 新增</button></div>
            {profile?.addresses.map(a=><div className="tb-address-entry" key={a.id}>
              <MapPin size={21} className="tb-address-pin"/>
              <div><b>{a.recipientName} <small>{a.phone}</small></b><p>{a.detail}</p><div className="tb-address-tag">{profile.defaultAddressId===a.id && <span>默认</span>}{a.label&&<span>{a.label}</span>}</div>
                <div className="tb-address-controls"><button onClick={() => void makeDefaultAddress(a.id)} disabled={profile.defaultAddressId===a.id}>设为默认</button><button onClick={() => openAddress(a)}>编辑</button><button onClick={() => void removeAddress(a.id)}>删除</button></div>
              </div>
            </div>)}
            {!profile?.addresses.length && <p className="tb-address-empty">还没有保存送餐地址</p>}
          </section>
          {profileOwner!=='__user__'&&<>
            <div className="tb-section-heading"><strong>TA 的订单</strong><span>{profileOrders.length} 笔</span></div>
            {profileOrders.length?<div className="tb-order-list">
              {profileOrders.map(o=><section key={o.id} className="tb-order-card">
                <div className="tb-order-top"><span><Storefront size={17}/>{o.product.shop}</span><b>{orderStatus(o)}</b></div>
                <div className="tb-order-body"><ProductVisual product={o.product}/><div><b>{o.product.title}</b><p>{o.product.detail}</p><span>¥{money(o.unitPrice??o.product.price)} × {o.quantity||1}</span></div></div>
                <div className="tb-order-foot"><span>{o.buyer==='char'?o.charName:o.userName} 买给 {o.recipient==='char'?o.charName:o.userName}{o.deliveryAddress&&<><br/>送餐：{o.deliveryAddress.recipientName} · {o.deliveryAddress.detail}</>}</span><strong>¥{money((o.unitPrice??o.product.price)*(o.quantity||1))}</strong></div>
              </section>)}
            </div>:<EmptyPanel icon="📦" title="还没有订单" text="TA 购买或收到的餐品会出现在这里。" />}
          </>}
        </>}
      </>}
    </main>

    {page==='home'&&shop&&<div className="mt-shop-checkout"><button aria-label="查看购物车" onClick={()=>navigate('cart')}><ShoppingCart size={26}/><i>{shopUnits}</i></button><div><strong>¥{money(shopTotal)}</strong><small>已选 {shopUnits} 份餐品</small></div><button disabled={!shopUnits||busy} onClick={()=>startCheckout(shopLines,true)}>去结算</button></div>}
    {page === 'cart' && cart.length > 0 && <div className="tb-cart-checkout"><span>按店铺结算</span><div className="tb-cart-total"><small>合计</small><b>¥{money(total)}</b></div><button disabled={!selectedLines.length} onClick={() => startCheckout(selectedLines, true)}>结算 ({selectedLines.length})</button></div>}
    {!(page==='home'&&shop)&&<nav className="tb-bottom-nav" aria-label="美团导航">
      {([
        ['home', Storefront, '首页'], ['cart', ShoppingCart, '购物车'],
        ['orders', Receipt, '订单'], ['people', UserCircle, '我的'],
      ] as const).map(([name, Icon, title]) => <button className={page === name ? 'active' : ''} key={name} onClick={() => navigate(name)}><span className="tb-nav-icon"><Icon size={24} weight={page === name ? 'fill' : 'regular'} />{name === 'cart' && cartUnits > 0 && <i>{cartUnits > 99 ? '99+' : cartUnits}</i>}</span><span>{title}</span></button>)}
    </nav>}

    {settingsOpen && <div className="tb-overlay" onClick={() => setSettingsOpen(false)}><section className="tb-sheet tb-settings-sheet" onClick={e => e.stopPropagation()}>
      <div className="tb-sheet-top"><div><h2>店铺生成偏好</h2><p>设置喜欢的店铺和口味</p></div><button aria-label="关闭生成偏好" onClick={() => setSettingsOpen(false)}><X size={23} /></button></div>
      <label className="tb-field-label" htmlFor="tb-pref">偏好描述（可留空）</label><textarea id="tb-pref" rows={5} maxLength={2000} value={preferences} disabled={busy} onChange={e => { edited.current = true; setPreferences(e.target.value); }} placeholder="例如：家常菜、清淡少辣、早餐粥铺、价格亲民……" />
      <p className="tb-muted">刷新店铺和店内餐品时使用，不会改动已经创建的订单。</p>
      <button className="tb-wide-primary" disabled={busy} onClick={() => { void saveCommercePreferences('meituan', preferences).then(() => { setSettingsOpen(false); addToast('偏好已保存', 'success'); }).catch(() => addToast('保存失败，请重试', 'error')); }}>保存并收起</button>
    </section></div>}


    {generationOpen && <div className="tb-overlay" onClick={() => {if(!busy)setGenerationOpen(false);}}><section className="tb-sheet tb-generator-sheet" onClick={e=>e.stopPropagation()}>
      <div className="tb-sheet-top"><div><h2>{generationMode==='catalog'?'生成新店铺':'为店铺新增餐品'}</h2>
        <p>{generationMode==='catalog'?'一次生成8家店铺，每家8件餐品':`为「${shop?.name||''}」追加8件餐品`}</p></div>
        <button aria-label="关闭生成面板" disabled={busy} onClick={()=>setGenerationOpen(false)}><X size={23}/></button>
      </div>
      <label className="tb-field-label" htmlFor="tb-generation-keyword">关键词（可留空）</label>
      <input id="tb-generation-keyword" className="tb-generator-input" value={generationKeyword} maxLength={160}
        disabled={busy} onChange={e=>setGenerationKeyword(e.target.value)}
        placeholder={generationMode==='catalog'?'例如：馄饨、家常菜、奶茶、宵夜':'例如：加几款汤面、饮品、套餐'} />
      <p className="tb-muted">不填写就随机发挥。{generationMode==='catalog'?'会在整批数据完成后替换原店铺；历史订单不会删除。':'只添加新餐品，不会覆盖店内已有餐品。'}</p>
      <button className="tb-wide-primary" disabled={busy || (generationMode==='shop'&&!shop)}
        onClick={()=>{if(generationMode==='catalog')void generateCatalog(generationKeyword);else if(shop)void generateExtraProducts(shop,generationKeyword);}}>
        {busy?'正在准备餐品…':generationMode==='catalog'?'生成店铺与餐品':'添加到店铺'}
      </button>
    </section></div>}

    {addressEdit && profileOwner && <div className="tb-overlay" onClick={()=>{if(!busy)setAddressEdit(null);}}><section className="tb-sheet tb-address-sheet" onClick={e=>e.stopPropagation()}>
      <div className="tb-sheet-top"><div><h2>{addressEdit==='new'?'新增送餐地址':'编辑送餐地址'}</h2><p>{who(profileOwner)}的送餐信息</p></div>
        <button aria-label="关闭地址编辑" disabled={busy} onClick={()=>setAddressEdit(null)}><X size={23}/></button></div>
      <label className="tb-field-label" htmlFor="tb-address-name">联系人</label>
      <input id="tb-address-name" value={addressDraft.recipientName} maxLength={60} onChange={e=>setAddressDraft(v=>({...v,recipientName:e.target.value}))} placeholder="姓名"/>
      <label className="tb-field-label" htmlFor="tb-address-phone">联系电话</label>
      <input id="tb-address-phone" type="tel" value={addressDraft.phone} maxLength={40} onChange={e=>setAddressDraft(v=>({...v,phone:e.target.value}))} placeholder="联系电话（可留空）"/>
      <label className="tb-field-label" htmlFor="tb-address-detail">详细地址</label>
      <textarea id="tb-address-detail" rows={3} value={addressDraft.detail} maxLength={320} onChange={e=>setAddressDraft(v=>({...v,detail:e.target.value}))} placeholder="省市区、街道、门牌号" />
      <label className="tb-field-label" htmlFor="tb-address-label">地址标签</label>
      <input id="tb-address-label" value={addressDraft.label} maxLength={24} onChange={e=>setAddressDraft(v=>({...v,label:e.target.value}))} placeholder="家 / 公司 / 学校"/>
      <button className="tb-wide-primary" disabled={busy||!addressDraft.recipientName.trim()||!addressDraft.detail.trim()} onClick={()=>void saveAddress()}>{busy?'正在保存…':'保存地址'}</button>
    </section></div>}

    {detail&&!checkout&&<div className="tb-overlay mt-spec-overlay" onClick={()=>setDetail(null)}><section role="dialog" aria-label="选择餐品规格" className="tb-sheet mt-spec-sheet" onClick={e=>e.stopPropagation()}>
      <div className="tb-sheet-top"><div><h2>{detail.title}</h2><p>{detail.detail}</p></div><button aria-label="关闭规格" onClick={()=>setDetail(null)}><X size={23}/></button></div>
      {detail.variants?.map(group=><section key={group.name} className="tb-detail-options"><b>{group.name}</b><div role="group" aria-label={group.name} className="tb-variant-pills">{group.options.map(option=><button key={option.label} className={detailOptions[group.name]===option.label?'selected':''} aria-pressed={detailOptions[group.name]===option.label} onClick={()=>setDetailOptions(old=>({...old,[group.name]:option.label}))}>{option.label}{option.addPrice!==undefined&&option.addPrice>0?<small>+¥{money(option.addPrice)}</small>:option.price!==undefined?<small>¥{money(option.price)}</small>:null}</button>)}</div></section>)}
      <div className="tb-detail-quantity"><b>份数</b><div className="tb-counter"><button aria-label="减少份数" onClick={()=>setQuantity(n=>Math.max(1,n-1))}><Minus size={16}/></button><span>{quantity}</span><button aria-label="增加份数" onClick={()=>setQuantity(n=>Math.min(99,n+1))}><Plus size={16}/></button></div></div>
      <div className="mt-spec-selected">已选：{selectedDetail?.summary||'默认规格'} · {quantity}份</div><div className="mt-spec-bottom"><strong>¥{money((selectedDetail?.price||detail.price)*quantity)}</strong><button disabled={busy} onClick={()=>void addCart(detail)}>＋ 加入购物车</button></div>
    </section></div>}

    {checkout && <div className="tb-overlay" onClick={() => { if (!busy) setCheckout(null); }}><section className="tb-sheet tb-checkout-sheet" onClick={e => e.stopPropagation()}>
      <div className="tb-sheet-top"><div><h2>确认订单</h2><p>确认一下餐品和送餐信息</p></div><button aria-label="关闭结算" disabled={busy} onClick={() => setCheckout(null)}><X size={23} /></button></div>
      <div className="tb-checkout-items">{checkout.map(line => { const p = liveProducts.get(line.productId); return p && <div className="tb-checkout-line" key={cartKey(line)}><ProductVisual product={p} /><div><b>{p.title}</b><small>{p.shop} · {resolveCommerceSelection(p,line.selectedOptions).summary||'默认规格'} · ×{line.quantity}</small></div><strong>¥{money(linePrice(line) * line.quantity)}</strong></div>; })}</div>
      <label className="tb-field-label" htmlFor="tb-purchase-char">关联角色</label><select id="tb-purchase-char" value={charId} onChange={e => setCharId(e.target.value)}><option value="">请选择已接入的角色</option>{connected.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <div className="tb-field-label">谁来买，送给谁？</div><div className="tb-buy-modes">{([
        ['user-user', '我给自己买'], ['user-char', '我送给 TA'], ['char-user', '请 TA 送我'], ['char-char', 'TA 给自己买'],
      ] as const).map(([mode, label]) => <button className={purchaseMode === mode ? 'active' : ''} key={mode} onClick={() => setPurchaseMode(mode)}>{label}</button>)}</div>
      <div className="tb-field-label">送餐地址 · {who(recipientOwner)}</div>
      {recipientProfile?.addresses.length ? <select aria-label="选择送餐地址" value={deliveryAddressId} onChange={e=>setAddressId(e.target.value)}>
        {recipientProfile.addresses.map(a=><option key={a.id} value={a.id}>{a.label||'送餐'} · {a.recipientName} · {a.detail}</option>)}
      </select> : <p className="tb-muted">还没有保存地址，可以先下单，稍后再去角色页面填写。</p>}
      <div className="tb-checkout-bottom"><span>合计 <b>¥{money(checkout.reduce((s, line) => s + linePrice(line) * line.quantity, 0))}</b></span><button disabled={busy || !charId} onClick={() => void purchase()}>{busy ? '正在下单…' : '确认下单'}</button></div>
    </section></div>}
  </div>;
}
