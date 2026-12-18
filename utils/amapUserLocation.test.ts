// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAmapLocationUrl, parseAmapLocation, queryAmapLocation } from './amapUserLocation';
import { wgs84ToAmap } from './amapCoordinates';

afterEach(() => vi.unstubAllGlobals());
const fix = { latitude: 30, longitude: 120, accuracy: 10 };
describe('AMap location adapter', () => {
    it.each([['10001', 'Key 无效'], ['10009', 'Key 类型不匹配'], ['10005', '访问限制'], ['10003', '已超限'], ['unexpected', '没有返回有效地点']])('turns error %s into safe guidance without echoing the provider response', (infocode, hint) => {
        try { parseAmapLocation({ status: '0', infocode, info: 'SECRET-KEY-AND-COORDINATES' }); }
        catch (error: any) { expect(error.message).toContain(hint); expect(error.message).not.toContain('SECRET'); return; }
        throw new Error('must reject failed geocoding');
    });
    it('converts device coordinates on the client and constructs only the fixed JSON endpoint', () => {
        const [lng, lat] = wgs84ToAmap(120, 30);
        expect(lng).toBeCloseTo(120.00466044559735, 8); expect(lat).toBeCloseTo(29.997534331696095, 8);
        expect(wgs84ToAmap(103.8198, 1.3521)).toEqual([103.8198, 1.3521]);
        const url = new URL(buildAmapLocationUrl(fix, 'test-key'));
        expect(url.origin + url.pathname).toBe('https://restapi.amap.com/v3/geocode/regeo');
        expect(url.searchParams.get('location')).toBe('120.004660,29.997534');
        expect(url.searchParams.has('callback')).toBe(false);
        expect(url.searchParams.get('output')).toBe('JSON');
        expect(() => buildAmapLocationUrl(fix, '<script>')).toThrow();
    });
    it('returns only useful address text and nearby POI, handles absent arrays and rejects provider failures', () => {
        const result = parseAmapLocation({ status: '1', regeocode: { formatted_address: '演示市演示路123号', pois: [{ name: '错误零距离', distance: null }, { name: '演示广场', distance: '25', location: 'secret-coordinate', tel: 'secret-phone' }, { name: '远处公园', distance: 500 }] } });
        expect(result).toBe('演示市演示路123号；附近地点：演示广场');
        expect(parseAmapLocation({ status: '1', regeocode: { addressComponent: { province: '北京市', city: [], district: '演示区', streetNumber: { street: '演示路', number: '123号' } } } })).toBe('北京市演示区演示路123号');
        expect(() => parseAmapLocation({ status: '0', info: 'INVALID_USER_KEY' })).toThrow();
        expect(() => parseAmapLocation({ status: '1', regeocode: {} })).toThrow();
    });
    it('requests only JSON, sends no credentials or referrer, and creates no iframe', async () => {
        const controller = new AbortController();
        const fetchMock = vi.fn(async () => new Response(JSON.stringify({status:'1'})));
        vi.stubGlobal('fetch', fetchMock);
        await expect(queryAmapLocation(fix, 'test-key', controller.signal)).resolves.toEqual({status:'1'});
        expect(fetchMock).toHaveBeenCalledWith(buildAmapLocationUrl(fix,'test-key'), {signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer', cache:'no-store'});
        expect(document.querySelector('iframe')).toBeNull();
    });
    it('does not send an aborted request, and keeps provider URLs out of errors', async () => {
        const controller = new AbortController(); controller.abort();
        const fetchMock = vi.fn(async () => { throw new Error('SECRET-KEY-AND-COORDINATES'); });
        vi.stubGlobal('fetch',fetchMock);
        await expect(queryAmapLocation(fix,'test-key',controller.signal)).rejects.toThrow('取消');
        expect(fetchMock).not.toHaveBeenCalled();
        await expect(queryAmapLocation(fix,'test-key',new AbortController().signal)).rejects.toThrow('高德地点查询失败');
        expect(fetchMock).toHaveBeenCalledOnce();
    });
    it('passes abort through fetch and does not retry or fall back', async () => {
        const controller = new AbortController();
        const fetchMock = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve,reject) => {
            init.signal!.addEventListener('abort',()=>reject(new Error('aborted')), {once:true});
        }));
        vi.stubGlobal('fetch',fetchMock);
        const pending = queryAmapLocation(fix,'test-key',controller.signal);
        controller.abort();
        await expect(pending).rejects.toThrow('取消');
        expect(fetchMock).toHaveBeenCalledOnce();
    });
});
