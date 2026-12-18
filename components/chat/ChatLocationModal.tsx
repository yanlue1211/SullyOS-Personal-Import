import { useRef, useState } from 'react';
import Modal from '../os/Modal';
import { encodeChatLocation } from '../../utils/chatLocation';

interface Props {
    onClose: () => void;
    onSend: (content: string) => Promise<boolean>;
}

export default function ChatLocationModal({ onClose, onSend }: Props) {
    const [name, setName] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState(false);
    const sendingRef = useRef(false);
    const content = encodeChatLocation(name);
    const close = () => { if (!sendingRef.current) onClose(); };
    const send = async () => {
        if (!content || sendingRef.current) return;
        sendingRef.current = true;
        setSending(true);
        setError(false);
        try {
            if (await onSend(content)) onClose();
            else setError(true);
        } catch {
            setError(true);
        } finally {
            sendingRef.current = false;
            setSending(false);
        }
    };
    return (
        <Modal isOpen title="发送位置" onClose={close} footer={
            <button type="submit" form="chat-location-form" disabled={!content || sending}
                className="w-full rounded-2xl bg-primary py-3 font-medium text-white disabled:opacity-50">
                {sending ? '发送中…' : '发送'}
            </button>
        }>
            <form id="chat-location-form" onSubmit={event => { event.preventDefault(); void send(); }}>
                <label htmlFor="chat-location-name" className="mb-2 block text-sm font-medium">地点名称</label>
                <input id="chat-location-name" value={name} onChange={event => setName(event.target.value)}
                    maxLength={120} disabled={sending} placeholder="输入地点名称"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-900" />
                {error && <p role="alert" className="mt-2 text-sm text-red-600">发送失败，请重试</p>}
            </form>
        </Modal>
    );
}
