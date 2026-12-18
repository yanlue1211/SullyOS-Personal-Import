// Shared original MemoryRepairPortal presentation; no memory behavior.
export const memoryRepairStyles = `
                .memory-repair-root {
                    --ink: #f5efff;
                    --muted: rgba(229, 218, 247, .62);
                    --line: rgba(207, 181, 255, .18);
                    position: fixed; inset: 0; z-index: 1600;
                    overflow: hidden; color: var(--ink);
                    background:
                        radial-gradient(circle at 50% 18%, rgba(161, 123, 220, .22), transparent 27rem),
                        radial-gradient(circle at 12% 90%, rgba(89, 119, 158, .18), transparent 30rem),
                        linear-gradient(155deg, #171422 0%, #0c0c15 58%, #11131b 100%);
                    font-family: ui-serif, "Songti SC", "Noto Serif SC", serif;
                    animation: memoryRepairEnter .55s ease both;
                }
                .memory-repair-root::before {
                    content: ""; position: absolute; inset: 0; pointer-events: none; opacity: .34;
                    background-image: radial-gradient(rgba(255,255,255,.28) .6px, transparent .6px);
                    background-size: 23px 23px;
                    mask-image: linear-gradient(to bottom, black, transparent 75%);
                }
                .memory-repair-scroll { position: relative; height: 100%; overflow-y: auto; overscroll-behavior: contain; }
                .memory-repair-shell { width: min(760px, 100%); min-height: 100%; margin: 0 auto; padding: calc(76px + var(--safe-top, 0px)) 22px 140px; }
                .memory-guide-orbit {
                    width: 156px; height: 156px; margin: 8px auto 22px; position: relative;
                    display: grid; place-items: center;
                }
                .memory-guide-orbit::before, .memory-guide-orbit::after {
                    content: ""; position: absolute; border-radius: 999px; inset: 16px;
                    border: 1px solid rgba(216, 193, 255, .22);
                    animation: memoryOrbit 8s linear infinite;
                }
                .memory-guide-orbit::after { inset: 0; border-style: dashed; animation-duration: 14s; animation-direction: reverse; }
                .memory-guide-image {
                    max-width: 126px; max-height: 126px; object-fit: contain;
                    filter: drop-shadow(0 12px 28px rgba(152, 114, 222, .3));
                    animation: memoryFloat 4.8s ease-in-out infinite;
                }
                .memory-guide-light {
                    width: 38px; height: 38px; border-radius: 999px;
                    background: #fff8df;
                    box-shadow: 0 0 18px #fff2bc, 0 0 48px rgba(199,160,255,.9), 0 0 96px rgba(128,107,201,.65);
                    animation: memoryBreathe 3.2s ease-in-out infinite;
                }
                .memory-guide-name { text-align: center; letter-spacing: .32em; font-size: 12px; color: rgba(238,228,255,.55); }
                .memory-guide-line {
                    max-width: 540px; margin: 14px auto 42px; text-align: center;
                    font-size: clamp(16px, 4vw, 20px); line-height: 1.9; letter-spacing: .04em;
                    text-wrap: balance; animation: memoryTextIn .9s .2s ease both;
                }
                .memory-trail { position: relative; max-width: 660px; margin: 0 auto; padding-left: 28px; }
                .memory-trail::before {
                    content: ""; position: absolute; left: 7px; top: 11px; bottom: 8px; width: 1px;
                    background: linear-gradient(to bottom, rgba(225,205,255,.55), rgba(225,205,255,.04));
                }
                .memory-trail-title { color: var(--muted); font-size: 13px; letter-spacing: .12em; margin-bottom: 18px; }
                .memory-search {
                    position: relative; margin: 0 0 10px;
                }
                .memory-search svg {
                    position: absolute; left: 12px; top: 50%; transform: translateY(-50%);
                    color: rgba(222,203,255,.48); pointer-events: none;
                }
                .memory-search input {
                    width: 100%; min-height: 42px; padding: 0 40px;
                    color: #f7f0ff; border: 1px solid rgba(226,205,255,.13); border-radius: 14px;
                    outline: none; background: rgba(255,255,255,.035);
                    font: 13px/1 ui-sans-serif, system-ui;
                    transition: border-color .2s ease, background .2s ease;
                }
                .memory-search input:focus {
                    border-color: rgba(218,185,255,.42); background: rgba(255,255,255,.055);
                }
                .memory-search input::placeholder { color: rgba(235,225,248,.34); }
                .memory-search-clear {
                    position: absolute; right: 8px; top: 50%; transform: translateY(-50%);
                    width: 30px; height: 30px; display: grid; place-items: center;
                    color: rgba(235,225,248,.45); border: 0; background: transparent;
                }
                .memory-search-status {
                    min-height: 24px; padding: 4px 8px 3px;
                    color: rgba(229,218,247,.46); font: 11px/1.5 ui-sans-serif, system-ui;
                }
                .memory-strip {
                    position: relative; width: 100%; text-align: left; color: inherit; border: 0;
                    border-bottom: 1px solid var(--line); background: transparent;
                    padding: 17px 8px 17px 12px; opacity: 0; transform: translateY(14px);
                    transition: background .25s ease, border-color .25s ease, opacity .7s ease, transform .7s ease;
                }
                .memory-strip.is-revealed { opacity: 1; transform: translateY(0); }
                .memory-strip::before {
                    content: ""; position: absolute; left: -25px; top: 25px; width: 9px; height: 9px;
                    border-radius: 50%; background: #d7c0ff; box-shadow: 0 0 16px rgba(205,178,255,.72);
                }
                .memory-strip:hover, .memory-strip.is-suspect { background: linear-gradient(90deg, rgba(174,130,236,.12), transparent); border-color: rgba(232,211,255,.38); }
                .memory-strip.is-suspect::before { background: #ffd69b; box-shadow: 0 0 18px rgba(255,194,111,.9); }
                .memory-strip-kicker { display: flex; gap: 8px; align-items: center; margin-bottom: 7px; font: 600 11px/1.2 ui-sans-serif, system-ui; color: rgba(222,203,255,.63); letter-spacing: .08em; }
                .memory-strip-copy { font-size: 15px; line-height: 1.7; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
                .memory-suspect-reason { margin-top: 9px; color: #ffdca8; font: 12px/1.6 ui-sans-serif, system-ui; }
                .memory-actions {
                    position: fixed; z-index: 5; left: 50%; bottom: max(22px, env(safe-area-inset-bottom));
                    transform: translateX(-50%); width: min(660px, calc(100% - 32px));
                    display: flex; gap: 10px; padding: 10px;
                    border: 1px solid rgba(222,201,255,.16); border-radius: 22px;
                    background: rgba(19,17,29,.76); backdrop-filter: blur(20px);
                    box-shadow: 0 18px 70px rgba(0,0,0,.38);
                }
                .memory-action-primary, .memory-action-quiet {
                    min-height: 46px; border-radius: 15px; padding: 0 18px; border: 1px solid transparent;
                    font: 600 13px/1 ui-sans-serif, system-ui; transition: transform .2s ease, background .2s ease;
                }
                .memory-action-primary { flex: 1; color: #1b1228; background: linear-gradient(135deg, #f6e9ff, #d5b7ff); }
                .memory-action-quiet { color: #eee4ff; background: rgba(255,255,255,.055); border-color: rgba(255,255,255,.08); }
                .memory-action-primary:active, .memory-action-quiet:active { transform: scale(.98); }
                .memory-top {
                    position: fixed; inset: max(14px, env(safe-area-inset-top)) 16px auto; z-index: 8;
                    display: flex; justify-content: space-between; align-items: center; pointer-events: none;
                }
                .memory-top button { pointer-events: auto; }
                .memory-icon-btn {
                    width: 42px; height: 42px; display: grid; place-items: center; border-radius: 50%;
                    color: #eee5fb; border: 1px solid rgba(255,255,255,.1); background: rgba(14,13,22,.58); backdrop-filter: blur(18px);
                }
                .memory-settings {
                    position: fixed; right: 16px; top: 64px; z-index: 12; width: 230px; padding: 14px;
                    border: 1px solid rgba(255,255,255,.1); border-radius: 16px; background: rgba(23,20,34,.94);
                    box-shadow: 0 18px 54px rgba(0,0,0,.4); font: 13px/1.5 ui-sans-serif, system-ui;
                }
                .memory-drawer {
                    position: fixed; z-index: 20; inset: 0; background: rgba(4,4,9,.54); backdrop-filter: blur(8px);
                    display: flex; align-items: flex-end; animation: memoryVeilIn .25s ease both;
                }
                .memory-drawer-sheet {
                    width: min(760px, 100%); max-height: min(82vh, 820px); margin: 0 auto;
                    overflow-y: auto; border-radius: 30px 30px 0 0; padding: 20px 20px max(28px, env(safe-area-inset-bottom));
                    border: 1px solid rgba(228,210,255,.14);
                    background: linear-gradient(170deg, rgba(39,32,52,.98), rgba(17,16,25,.99));
                    box-shadow: 0 -22px 80px rgba(0,0,0,.48); animation: memorySheetIn .42s cubic-bezier(.2,.8,.2,1) both;
                }
                .memory-editor {
                    padding: 16px 0 20px; border-bottom: 1px solid rgba(255,255,255,.08);
                }
                .memory-editor textarea, .memory-dialogue textarea {
                    width: 100%; resize: vertical; color: #f8f2ff; border-radius: 15px;
                    border: 1px solid rgba(226,205,255,.16); outline: none; background: rgba(255,255,255,.045);
                    padding: 14px; font: 14px/1.7 ui-sans-serif, system-ui;
                }
                .memory-editor textarea:focus, .memory-dialogue textarea:focus { border-color: rgba(218,185,255,.5); }
                .memory-dialogue-log { display: grid; gap: 11px; margin: 18px 0; }
                .memory-dialogue-bubble { max-width: 87%; padding: 11px 14px; border-radius: 17px; font: 13px/1.65 ui-sans-serif, system-ui; }
                .memory-dialogue-bubble.user { margin-left: auto; color: #251a31; background: #dec9f7; border-bottom-right-radius: 5px; }
                .memory-dialogue-bubble.guide { background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08); border-bottom-left-radius: 5px; }
                .memory-empty { padding: 32px 0; text-align: center; color: var(--muted); line-height: 1.8; }
                .memory-notice {
                    position: fixed; z-index: 30; top: 70px; left: 50%; transform: translateX(-50%);
                    width: min(520px, calc(100% - 42px)); padding: 10px 14px; text-align: center;
                    color: #f8edff; border: 1px solid rgba(237,215,255,.16); border-radius: 14px;
                    background: rgba(32,26,43,.92); font: 12px/1.5 ui-sans-serif, system-ui;
                }
                .memory-farewell {
                    position: fixed; z-index: 40; inset: 0; display: grid; place-items: center;
                    padding: 30px; text-align: center; background: rgba(10,9,16,.9);
                    font-size: clamp(18px, 5vw, 25px); line-height: 1.9; letter-spacing: .08em;
                    animation: memoryFarewell 1.8s ease both;
                }
                .memory-farewell-copy { display: grid; gap: 8px; }
                .memory-farewell-line {
                    opacity: 0; transform: translateY(7px);
                    animation: memoryFarewellLine .48s ease forwards;
                }
                .memory-farewell-line:first-child {
                    color: rgba(239,228,255,.72); font-size: .78em; letter-spacing: .14em;
                    animation-delay: .18s;
                }
                .memory-farewell-line:last-child { animation-delay: .68s; }
                .memory-repair-root.is-farewell > :not(.memory-farewell) { animation: memoryDissolve .8s ease both; }
                @keyframes memoryRepairEnter { from { opacity: 0; } to { opacity: 1; } }
                @keyframes memoryTextIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
                @keyframes memoryFloat { 0%,100% { transform: translateY(3px); } 50% { transform: translateY(-7px); } }
                @keyframes memoryBreathe { 0%,100% { transform: scale(.88); opacity: .72; } 50% { transform: scale(1.08); opacity: 1; } }
                @keyframes memoryOrbit { to { transform: rotate(360deg); } }
                @keyframes memoryVeilIn { from { opacity: 0; } to { opacity: 1; } }
                @keyframes memorySheetIn { from { transform: translateY(100%); } to { transform: translateY(0); } }
                @keyframes memoryDissolve { to { opacity: 0; filter: blur(12px); transform: scale(1.015); } }
                @keyframes memoryFarewell { 0% { opacity: 0; letter-spacing: .02em; } 35%,75% { opacity: 1; } 100% { opacity: 0; letter-spacing: .14em; } }
                @keyframes memoryFarewellLine { to { opacity: 1; transform: translateY(0); } }
                @media (prefers-reduced-motion: reduce) {
                    .memory-repair-root *, .memory-repair-root *::before, .memory-repair-root *::after {
                        animation-duration: .01ms !important; animation-iteration-count: 1 !important;
                        transition-duration: .01ms !important;
                    }
                }
            `;
