import React, {useEffect, useState} from 'react';
import {DB} from '../../utils/db';
import type {CustomAppSummary} from '../../utils/customApps/installed';
import type {CustomAppWidget} from '../../utils/customApps/types';
import {customAppWidgetDataKey,customAppWidgetText,fillCustomAppWidget} from '../../utils/customApps/widgets';
import {parseWidgetSize} from '../../utils/launcherWidgetKinds';
import {TemplateWidgetFrame} from './TemplateWidgetFrame';

function Tile({app,widget,open}:{app:CustomAppSummary;widget:CustomAppWidget;open:(id:string)=>void}) {
    const [stored,setStored] = useState<unknown>(null);
    const [failed,setFailed] = useState(false);
    const sizeKey = widget.sizes[0];
    const size = parseWidgetSize(sizeKey);
    useEffect(()=>{
        let live = true;
        const read = async()=>{
            try {
                const row = await DB.getCustomAppData(app.id,customAppWidgetDataKey(widget.id));
                const next = row ? JSON.parse(row.value) : null;
                if (live) {setStored(next);setFailed(false);}
            } catch { if (live) setFailed(true); }
        };
        void read();
        return ()=>{live=false;};
    },[app.id,widget.id,app.updatedAt]);
    if (!size) return null;
    const filled = fillCustomAppWidget(widget,customAppWidgetText(widget,stored));
    return <div style={{gridColumn:'span '+size.w}} className="min-w-0">
        <div className="relative overflow-hidden rounded-2xl bg-white/80" style={{aspectRatio:size.w+'/'+size.h}}>
            {failed ? <span className="text-xs text-slate-500">暂时无法读取</span> :
                <TemplateWidgetFrame widget={filled} data={{}} sizeKey={sizeKey}/>}
            <button className="absolute inset-0 w-full h-full" aria-label={'打开'+app.name+' · '+widget.name} onClick={()=>open(app.id)}/>
        </div>
        <p className="truncate mt-1 text-center text-xs">{app.name} · {widget.name}</p>
    </div>;
}

export default function AppWidgetsPage({apps,open,visible,color}:{apps:CustomAppSummary[];open:(id:string)=>void;visible:boolean;color:string}) {
    return <div className="launcher-page w-full flex-shrink-0 snap-center snap-always px-5 pt-12 pb-8 h-full" style={{color}}>
        <div className="overflow-y-auto h-full no-scrollbar">
            <div className="grid grid-cols-4 items-start gap-3 pb-8">
                {visible && apps.flatMap(app=>app.widgets?.map(widget=>
                    <Tile key={app.id+':'+widget.id} app={app} widget={widget} open={open}/>) ?? [])}
            </div>
        </div>
    </div>;
}
