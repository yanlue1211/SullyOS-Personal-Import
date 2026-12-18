import React, { useLayoutEffect, useRef } from 'react';
import { MAX_ALBUM_PHOTOS } from '../../utils/albumPhotoSend';

/** 按会话挂载。切换会话后停止派发队列，已在处理的单张仍由原发送函数负责。 */
export default function AlbumPhotoPicker({ inputRef, onImageSelect, onVideoSelect }: {
    inputRef: React.RefObject<HTMLInputElement>;
    onImageSelect: (file: File) => void | Promise<void>;
    onVideoSelect?: (file: File) => void;
}) {
    const latestSelect = useRef(onImageSelect);
    const mounted = useRef(true);
    useLayoutEffect(() => { latestSelect.current = onImageSelect; });
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    return <input type="file" ref={inputRef} className="hidden" accept={onVideoSelect ? "image/*,video/*" : "image/*"} multiple onChange={async e => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        if (onVideoSelect && files.some(file => file.type.startsWith('video/'))) {
            if (files.length === 1) onVideoSelect(files[0]);
            else window.alert('视频请单独选择，刚才选的文件均未发送。');
            return;
        }
        if (files.length > MAX_ALBUM_PHOTOS) window.alert('一次最多 10 张，本次只发送前 10 张。');
        for (const file of files.slice(0, MAX_ALBUM_PHOTOS)) {
            if (!mounted.current) break;
            await latestSelect.current(file);
        }
    }} />;
}
