import { describe, expect, it } from 'vitest';
import { catchView, initialCatchFilter as all } from './catchView';
import { availableCatches, createFishingMarketState, type FishingCatch } from './fishingMarket';
import { sarWarehouseItems } from './sarWarehouse';

const fish=(id:string,quality:1|2|3,sizeCm:number,extra:Partial<FishingCatch>={}):FishingCatch=>({
    id,quality,sizeCm,ownerId:'user',ownerName:'我',speciesId:'glass-minnow',caughtAt:1,
    weather:'rain',weatherLabel:'有雨',weatherSource:'simulated',...extra
});
const stock=[fish('small',3,10,{christmasHat:true}),fish('big',3,30,{halloweenHat:true}),
    fish('long',1,90),fish('toy',3,99,{speciesId:'dinosaur-egg'}),fish('ray',2,40,{speciesId:'cocoa-ray'})];
const ids=(rows:{id:string}[])=>rows.map(x=>x.id);
describe('鱼仓与布告板共用的视图',()=>{
    it('先星级再长度，反向同时颠倒两级，藏品保留，原数组不变',()=>{
        expect(ids(catchView(stock,all).rows)).toEqual(['big','small','ray','long','toy']);
        expect(ids(catchView(stock,{...all,ascending:true}).rows)).toEqual(['long','ray','small','big','toy']);
        expect(ids(stock)).toEqual(['small','big','long','toy','ray']);
        expect(catchView(stock,{...all,species:'*'}).rows).toHaveLength(4);
    });
    it('跨页统计，同尺寸同星级也保留各自 ID',()=>{
        const rows=Array.from({length:27},(_,i)=>fish(String(i),2,35));
        const v=catchView([...stock,...rows],{...all,species:'glass-minnow'});
        expect(v.visibleFish).toBe(30);
        expect(v.counts.get('cocoa-ray')).toBe(1);
        expect(ids(v.rows.slice(2,29))).toEqual(ids(rows));
    });
    it('帽子与鱼种取交集，不改变装扮',()=>{
        const view=catchView(stock,{...all,hat:'hatted'});
        expect(ids(view.rows)).toEqual(['big','small']);
        expect(view.counts.get('glass-minnow')).toBe(2);
        expect(ids(catchView(stock,{...all,hat:'christmas'}).rows)).toEqual(['small']);
        expect(ids(catchView(stock,{...all,hat:'halloween'}).rows)).toEqual(['big']);
        expect(ids(catchView(stock,{...all,hat:'plain'}).rows)).toEqual(['ray','long']);
        expect(catchView(stock,{...all,hat:'hatted',species:'cocoa-ray'}).rows).toEqual([]);
    });
    it('仓库按主人计数，挂板选择仅含可交易库存',()=>{
        const state=createFishingMarketState(31);
        state.inventory=[...stock,fish('other',3,100,{ownerId:'other'}),fish('busy',2,85,{incubatingUntil:9999})];
        const inventory=sarWarehouseItems(state,'user',123).filter(i=>i.kind==='catch');
        expect(ids(catchView(inventory,{...all,species:'glass-minnow'}).rows)).toEqual(['big','small','busy','long']);
        expect(ids(catchView(availableCatches(state,'user',123),{...all,species:'glass-minnow'}).rows)).toEqual(['big','small','long']);
    });
});
