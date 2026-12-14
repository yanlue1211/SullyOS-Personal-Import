import type {Message} from '../../types';
import {validMedia} from '../moments/schema';
import {isBlobRef} from '../../utils/blobRef';

// Only frozen copies with retained descriptions. Never rewrite the source post.
export function archivedCard(m:Message) {
 const md=m.metadata;
 if(!md || md.realMedia) return;
 if(m.type==='friend_feed_share_card'){
  const s=md.friendFeedShare;
  if(s?.version!==1 || !s.imagesEnabled || s.warning || s.images?.length || s.imageCards?.length ||
     !Array.isArray(s.imageRefs) || !s.imageRefs.length || s.imageRefs.length!==s.imageCount ||
     s.imageCount>18 || !s.imageRefs.every(isBlobRef) || !md.visionRecognizedAt ||
     typeof md.visionDescription!=='string' || !md.visionDescription.trim()) return;
  return {refs:s.imageRefs as string[],metadata:{...md,friendFeedShare:{...s,imageRefs:[],localImagesCleared:true}}};
 }
 if(m.type!=='moments_card'|| !Array.isArray(md.momentsActivityParts))return;
 const refs:string[]=[];
 const parts=md.momentsActivityParts.map((part:any)=>{
  const p=part?.post;
  if(p?.owner!=='user'|| p.id!==part.postId || !Array.isArray(p.media)||p.media.some((v:any)=>!v)||!validMedia(p.media))return part;
  const media=p.media.map((item:any)=>{
   if(item.kind!=='image'||item.virtual||item.cleared||!item.description.trim())return item;
   const {ref,frames,...rest}=item;
   refs.push(ref,...frames.map((f:any)=>f.image));
   return {...rest,cleared:true};
  });
  return {...part,post:{...p,media}};
 });
 if(refs.length)return {refs,metadata:{...md,momentsActivityParts:parts,activityImagesCleared:true}};
}
