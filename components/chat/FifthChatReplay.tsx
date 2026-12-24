import React from 'react';
import { useOS } from '../../context/OSContext';
import { fifthLaneOf } from '../../utils/christmas2026/fifthBook';
import { resolveCharacterUser } from '../../utils/christmas2026/identity';
import { FifthSession } from '../events/christmas/fifth/FifthSession';

// Resolve the current identity from the original private message. The card itself contains
// only the route. No duplicate letter, drawing or player response goes into chat history.
export default function FifthChatReplay({charId, runId, onClose}: {charId:string; runId:string; onClose:()=>void}) {
    const {characters, userProfile, apiConfig} = useOS();
    const char = characters.find(c => c.id === charId);
    if (!char || !runId) return <>
        <p role="status">找不到这晚的收藏。</p>
        <button onClick={onClose}>返回私聊</button>
    </>;
    const user = resolveCharacterUser(userProfile, char);
    const lane = fifthLaneOf(char, user);
    return <FifthSession key={JSON.stringify([charId,lane,runId])} char={char} user={user} lane={lane}
        record={char.specialMomentRecords?.christmas_2026} globalApi={apiConfig} confirm={async()=>false}
        onSave={()=>{}} replayId={runId} onClose={onClose}/>;
}
