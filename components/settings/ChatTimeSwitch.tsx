import React, { useState } from 'react';
import Modal from '../os/Modal';

// Only edit the current character draft. Cloud scheduling is managed separately.
export default function ChatTimeSwitch({ enabled = true, onChange }: {
    enabled?: boolean;
    onChange: (enabled: boolean) => void;
}) {
    const [confirming, setConfirming] = useState(false);
    const cancel = () => setConfirming(false);
    return <>
        <button type="button" role="switch" aria-label="聊天时间感知强化" aria-checked={enabled}
            onClick={() => enabled ? setConfirming(true) : onChange(true)}
            className={`w-12 h-7 rounded-full transition-colors relative shrink-0 ${enabled ? 'bg-primary' : 'bg-slate-200'}`}>
            <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow-md transition-transform ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
        <Modal portal isOpen={confirming} title="关闭聊天时间感知？" onClose={cancel}
            footer={<>
                <button type="button" onClick={cancel} className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-2xl text-sm font-bold">取消</button>
                <button type="button" onClick={() => { cancel(); onChange(false); }} className="flex-1 py-3 bg-indigo-600 text-white rounded-2xl text-sm font-bold">确认关闭</button>
            </>}>
            <div className="space-y-2 text-sm text-slate-600 leading-relaxed">
                <p>关闭后，聊天时将不再提供现实时间和消息时间戳。见面的时间感知不变。</p>
                <p>如果开启了主动消息 2.0，它仍会按现实时间或角色时区发送，问候可能和剧情时间对不上。</p>
            </div>
        </Modal>
    </>;
}
