import React,{useId} from 'react';
/** Quiet, theme-coloured scenery. All details are decorative; no image of the UI. */
export function WishAtmosphere(){
 const id=useId().replace(/:/g,'');
 return <svg className="swish-atmosphere" viewBox="0 0 390 844" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
 <defs><linearGradient id={`${id}pane`} x2=".8" y2="1"><stop stopColor="white" stopOpacity=".5"/><stop offset="1" stopColor="var(--swish-accent)" stopOpacity=".08"/></linearGradient><radialGradient id={`${id}light`}><stop stopColor="#fff4d5" stopOpacity=".65"/><stop offset="1" stopColor="#fff4d5" stopOpacity="0"/></radialGradient></defs>
 <circle cx="322" cy="124" r="130" fill={`url(#${id}light)`}/>
 <g fill="none" stroke="white" strokeWidth="1" opacity=".55"><path d="M245 258V64a56 56 0 0 1 112 0v194Z" fill={`url(#${id}pane)`}/><path d="M253 250V66a48 48 0 0 1 96 0v184Z M301 11v239 M246 101h110 M246 181h110"/><path d="M231 260h141M228 265h147" strokeWidth="3"/></g>
 <g opacity=".6"><path d="M264 8v81 M337 0v143" stroke="#f9e4bc" strokeWidth="1"/><path d="m264 81 4 8 9 1-7 7 2 9-8-4-8 4 2-9-7-7 9-1Z" fill="#fff4d5" stroke="white"/><path d="M343 138c-16 2-17 23 0 25-8 5-20-1-20-12s11-18 20-13" fill="#fff4d5" stroke="white"/></g>
 <path d="M375 250q-28-51-14-108 M365 213q-25-18-29-38 26 4 29 38 M362 184q21-24 20-39-24 9-20 39 M360 160q-17-20-16-34 20 10 16 34" fill="var(--swish-accent)" fillOpacity=".13" stroke="white" strokeOpacity=".5"/>
 <g fill="white" opacity=".5"><circle cx="218" cy="95" r="1.3"/><circle cx="330" cy="236" r="1.5"/><circle cx="374" cy="303" r="1"/><circle cx="34" cy="198" r="1.4"/><circle cx="69" cy="608" r="1.2"/><circle cx="346" cy="686" r="1.6"/></g>
 <g fill="none" stroke="white" strokeOpacity=".6"><path d="M24 251v10m-5-5h10 M209 288v7m-3-3h6 M353 570v12m-6-6h12"/></g>
 </svg>;
}
