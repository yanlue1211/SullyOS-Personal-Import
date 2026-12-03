/** Author #951: repair only the original bundled focus rule; preserve appended custom CSS. */
export function resolveAcidOrbitCss(css:string):string {
 if(!css.includes("/* ACID GOTHIC LACE */"))return css;
 return css.replace(".sully-chat-root :is(button,a,textarea):focus-visible { outline: 2px solid #e4d1ff !important; outline-offset: 3px; }",".sully-chat-root :is(button,a,textarea):not(:where(.sully-chat-textarea)):focus-visible { outline: 2px solid #e4d1ff !important; outline-offset: 3px; }\n.sully-chat-textarea:focus { outline: none; }\n.sully-chat-root .sully-chat-input-wrap:focus-within { border-color: currentColor !important; }");
}
