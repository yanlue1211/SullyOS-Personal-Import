import React, { useState } from 'react';
import { useBlobRefUrl } from '../../utils/blobRef';
type Props = Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & { value?: string | null };

/** Direct sources render immediately, including non-hydrated decoration previews.
 * A legacy unresolved Blob or failed source must never show the browser's broken-image glyph.
 */
export default function ChatAvatarImage({value, style, alt = '', onLoad, onError, ...rest}: Props) {
    const src = useBlobRefUrl(value) || undefined;
    const [failedSrc, setFailedSrc] = useState<string>();
    const visible = !!src && failedSrc !== src;
    return <img {...rest} src={visible ? src : undefined} alt={visible ? alt : ''}
        loading="eager" decoding="auto"
        style={visible ? style : {...style, visibility:'hidden'}}
        onLoad={event => {setFailedSrc(undefined);onLoad?.(event);}}
        onError={event => {setFailedSrc(src);onError?.(event);}} />;
}
