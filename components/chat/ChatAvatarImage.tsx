import React, { useLayoutEffect, useRef, useState } from 'react';
import { useBlobRefUrl } from '../../utils/blobRef';
type Props = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & { value?: string | null };

/** Reserve the avatar box; never paint a broken-image glyph while the source resolves. */
export default function ChatAvatarImage({value, style, alt = '', onLoad, onError, ...rest}: Props) {
    const src = useBlobRefUrl(value) || undefined;
    const [readySrc, setReadySrc] = useState<string>();
    const ref = useRef<HTMLImageElement>(null);
    useLayoutEffect(() => {
        const image = ref.current;
        if (src && image?.complete && image.naturalWidth > 0) setReadySrc(src);
    }, [src]);
    const ready = !!src && readySrc === src;
    return <img {...rest} ref={ref} src={src} alt={ready ? alt : ''}
        loading="eager" decoding="auto"
        style={ready ? style : {...style, visibility:'hidden'}}
        onLoad={event => {
            if (src && event.currentTarget.naturalWidth > 0) setReadySrc(src);
            onLoad?.(event);
        }}
        onError={event => {setReadySrc(undefined); onError?.(event);}} />;
}
