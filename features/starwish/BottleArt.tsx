import React, {useId,useMemo} from 'react';
import {packStars} from './packing';
import {PALETTES,type Bottle,type Shape} from './model';
export const outlines:Record<Shape,string>={
 classic:'M83 45 Q80 34 88 31 L152 31 Q160 34 157 45 L155 65 Q155 84 178 103 Q202 124 201 156 L201 215 Q200 236 180 238 L60 238 Q40 237 39 215 L39 156 Q38 124 62 103 Q85 84 85 65Z',
 star:'M119 60 Q126 57 131 69 L157 112 L207 121 Q222 124 211 140 L177 178 L182 224 Q185 242 169 238 L120 218 L71 238 Q54 242 58 224 L63 178 L29 140 Q18 124 33 121 L83 112 L109 69 Q113 60 119 60Z',
 heart:'M120 105 C78 43 22 94 34 139 C43 176 88 218 120 238 C154 218 198 176 207 139 C220 94 163 43 120 105Z',
 bear:'M120 91 C85 78 86 48 58 56 C30 64 37 100 52 110 C16 144 28 216 66 229 Q120 248 174 229 C212 216 224 144 188 110 C203 100 210 64 182 56 C154 48 155 78 120 91Z',
 moon:'M177 73 C89 33 25 102 36 164 C44 228 111 259 183 222 Q199 212 183 206 C112 224 76 137 137 105 Q156 94 177 91 Q193 86 177 73Z',
 shell:'M120 71 C98 41 79 60 76 86 C52 61 31 87 42 112 C13 109 9 143 31 158 C12 179 38 216 72 224 L168 224 C202 216 228 179 209 158 C231 143 227 109 198 112 C209 87 188 61 164 86 C161 60 142 41 120 71Z',
 lollipop:'M116 183 L108 231 Q120 244 132 231 L124 183 C205 182 224 95 178 59 C130 19 53 47 43 106 C34 155 71 184 116 183Z',
};
export function PaperStar({color='#c9afea',className='',style}: {color?:string;className?:string;style?:React.CSSProperties}){const id=useId().replace(/:/g,'');return <svg width={typeof style?.width==='number'?style.width:100} height={typeof style?.height==='number'?style.height:100} viewBox="0 0 100 100" aria-hidden="true" className={className} style={style}><defs><linearGradient id={id} x2=".6" y2="1"><stop stopColor="white" stopOpacity=".95"/><stop offset=".4" stopColor={color}/><stop offset="1" stopColor={color}/></linearGradient></defs><path d="M50 5 64 32 94 39 74 62 77 92 50 79 23 92 26 62 6 39 36 32Z" fill={`url(#${id})`} stroke="white" strokeOpacity=".65" strokeWidth="2"/><path d="M50 5 50 51 6 39 36 32Z" fill="white" opacity=".3"/><path d="M94 39 50 51 64 32Z" fill="white" opacity=".44"/><path d="M74 62 50 51 77 92Z" fill="#443266" opacity=".16"/><path d="M23 92 50 51 50 79Z" fill="#604575" opacity=".2"/><path d="M26 62 50 51 6 39Z" fill="white" opacity=".2"/><path d="M50 5 50 51 77 92 M94 39 50 51 23 92 M6 39 50 51" fill="none" stroke="white" strokeOpacity=".36"/></svg>}
export function BottleArt({bottle,small=false,motion=''}:{bottle:Pick<Bottle,'shape'|'palette'|'stars'|'capacity'>;small?:boolean;motion?:string}){
 const id=useId().replace(/:/g,'');const path=outlines[bottle.shape];const palette=PALETTES[bottle.palette];const stars=bottle.stars.filter(s=>!s.openedAt);const count=Math.min(stars.length,85);const positions=useMemo(()=>packStars(path,count),[path,count]);
 return <svg viewBox="0 0 240 275" role="img" aria-label={`${bottle.shape}，瓶内${stars.length}颗星星`} className={`sw-bottle ${small?'sw-mini':''} ${motion}`}>
 <defs><linearGradient id={`${id}glass`} x1="0" y1="0" x2="1" y2=".8"><stop stopColor="#fff" stopOpacity=".8"/><stop offset=".19" stopColor={palette.colors[0]} stopOpacity=".17"/><stop offset=".43" stopColor="white" stopOpacity=".1"/><stop offset=".67" stopColor={palette.colors[1]} stopOpacity=".28"/><stop offset=".84" stopColor="white" stopOpacity=".7"/><stop offset="1" stopColor={palette.colors[0]} stopOpacity=".2"/></linearGradient><linearGradient id={`${id}ribbon`} x2=".7" y2="1"><stop stopColor="white"/><stop offset=".4" stopColor={palette.colors[1]}/><stop offset=".66" stopColor={palette.colors[0]}/><stop offset="1" stopColor={palette.colors[1]}/></linearGradient><linearGradient id={`${id}cork`} x2=".3" y2="1"><stop stopColor="#f3d8b8"/><stop offset="1" stopColor="#c69b77"/></linearGradient><clipPath id={`${id}clip`}><path d={path}/></clipPath><radialGradient id={`${id}halo`}><stop stopColor="white" stopOpacity=".8"/><stop offset="1" stopColor={palette.colors[1]} stopOpacity="0"/></radialGradient></defs>
 <ellipse cx="120" cy="252" rx="84" ry="12" fill={palette.ink} opacity=".1"/><circle cx="120" cy="158" r="111" fill={`url(#${id}halo)`}/>
 <path d="M107 62 L107 105 Q120 113 133 105 L133 62" fill={`url(#${id}glass)`} stroke="white" strokeOpacity=".6" strokeWidth="2"/>
 <path d={path} fill={`url(#${id}glass)`} stroke={palette.colors[1]} strokeOpacity=".7" strokeWidth="5"/>
 <g clipPath={`url(#${id}clip)`}><path d={path} fill="none" stroke="white" strokeWidth="14" opacity=".42"/>
 {positions.map((position,i)=>{const star=stars[i];return <g key={star.id} transform={`translate(${position.x} ${position.y}) rotate(${position.rotation} ${position.size/2} ${position.size/2})`} className="sw-piled-star"><PaperStar color={star.color} style={{width:position.size,height:position.size,overflow:'visible'}}/></g>;})}
 <path d="M55 116 Q38 146 49 177 M66 196 Q77 221 96 223 M157 97 Q187 123 189 153" fill="none" stroke="white" strokeLinecap="round" strokeWidth="7" opacity=".65"/>
 {bottle.shape==='shell'&&<path d="M120 217 49 121 M120 217 80 88 M120 217 120 75 M120 217 160 88 M120 217 191 122" fill="none" stroke="white" strokeWidth="4" opacity=".46"/>}
 {bottle.shape==='lollipop'&&<path d="M121 147 C75 146 71 96 106 84 C149 68 176 114 148 135 C126 154 95 128 109 111 C120 100 140 111 130 121" fill="none" stroke="white" strokeOpacity=".4" strokeWidth="8"/>}</g>
 <path d={path} fill="none" stroke="white" strokeWidth="2" opacity=".8"/>
 <g transform={`translate(0 ${bottle.shape==='classic'?0:17})`}><path d="M92 36 89 14 Q119 4 151 14 L148 36Z" fill={`url(#${id}cork)`} stroke="#f8e6d1" strokeWidth="2"/><ellipse cx="120" cy="14" rx="30" ry="6" fill="#f5dfc3"/><path d="M98 20 99 29 M110 17 112 25 M139 20 140 29" stroke="#a97957" strokeOpacity=".3" strokeWidth="2"/>
 <path d="M85 39 Q120 31 155 39 L154 52 Q120 45 86 52Z" fill={`url(#${id}glass)`} stroke="white" strokeOpacity=".8" strokeWidth="2"/>
 <path d="M120 52 Q77 23 70 44 Q62 73 117 59 M120 52 Q163 23 170 44 Q178 73 123 59 M119 55 Q109 93 96 104 L93 84 81 85 Q103 67 114 54 M123 55 Q128 78 149 94 L145 75 160 76 Q139 61 127 52" fill={`url(#${id}ribbon)`} stroke="white" strokeOpacity=".7" strokeWidth="1.5"/>
 <g transform="translate(108 41)"><PaperStar color="#ffe1a0" style={{width:25,height:25}}/></g></g>
 <path d="M36 80 v12 M30 86 h12 M204 197 v16 M196 205 h16 M190 56 v8 M186 60 h8" stroke="white" strokeLinecap="round" strokeWidth="2" opacity=".9"/>
 </svg>;
}
