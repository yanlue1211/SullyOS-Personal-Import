import penUrl from '../../assets/fonts/yiyu-pen.woff2?url';
import supplementUrl from '@fontpkg/ramega-zhang-qingping-yingbi-xingshu/瑞美加张清平行楷.ttf?url';
import {finePenRange} from '../yiyu/finePenRange';

// Trusted bundled URLs only. The same GB2312 supplement as YiyuFinePen,
// with the original face underneath so the existing glyphs and fallback survive.
// CSS loads the faces on demand, only when a star's text is actually displayed.
export const starwishHandwritingCss = `
@font-face {
  font-family: StarwishFinePen;
  src: url(${JSON.stringify(penUrl)}) format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: StarwishFinePen;
  src: url(${JSON.stringify(supplementUrl)}) format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
  unicode-range: ${finePenRange};
  size-adjust: 95.238095%;
}
`;
