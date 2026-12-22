import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import NovelWriter from '../../components/novel/NovelWriter';
import { OSPreviewProvider } from '../../context/OSContext';
import type { CharacterProfile, NovelBook, UserProfile } from '../../types';

const user = { name: '测试用户', bio: 'USER_BASE_BIO_画家' } as UserProfile;
const author = {
    id: 'author', name: '测试作者', avatar: '', description: '', systemPrompt: '作者核心人物卡',
    mountedWorldbooks: [
        { id: 'enabled', title: '已选', constant: true, position: 1, content: 'WORLD_ENABLED' },
        { id: 'disabled', title: '未选', constant: true, position: 1, content: 'WORLD_DISABLED' },
    ],
} as CharacterProfile;
const reader = { id: 'reader', name: '视角人物', avatar: '', description: '' } as CharacterProfile;
const guest = { ...reader, id: 'guest', name: '客串', description: 'ONLY_USER_REMARK', systemPrompt: 'GUEST_CARD_CORE', worldview: 'GUEST_ORIGINAL_WORLD', mountedWorldbooks: [
    { id: 'guest-book', title: '客串资料', constant: true, position: 1, content: 'WORLD_CAST_ONLY' },
] } as CharacterProfile;
const characters = [author, reader, guest];
const characterMode = new URLSearchParams(location.search).has('chapters');
const initial: NovelBook = {
    id: 'novel-test', title: characterMode ? '测试手稿' : '', summary: '', coverStyle: 'parchment', worldSetting: '',
    protagonists: [{ id: 'guest-cast', name: '客串人物别名', role: '配角', description: '', sourceCharacterId: guest.id }], collaboratorIds: characterMode ? [author.id, reader.id] : [], segments: [],
    writingMode: characterMode ? 'chapters' : 'single', creativeIdentity: characterMode ? 'independent' : 'ai',
    narration: { viewpoint: { kind: 'omniscient', bias: { kind: 'character', characterId: characterMode ? reader.id : 'novel-cast:guest-cast' } }, userPerson: 'third' },
    sourceSettings: { corePersona: false, worldbookIds: ['enabled', 'guest-book'] }, targetWords: 20000,
    createdAt: 1, lastActiveAt: 1,
};

function App() {
    const [book, setBook] = useState(initial);
    const [target, setTarget] = useState(characterMode ? author.id : '');
    const apiConfig = { baseUrl: `${location.origin}/novel-test-main/v1`, apiKey: 'mock', model: 'mock-main', stream: !new URLSearchParams(location.search).has('nonstream') };
    const value = {
        addToast: (message: string) => console.info(message), characterGroups: [],
        memoryPalaceConfig: { lightLLM: { baseUrl: `${location.origin}/novel-test-summary/v1`, apiKey: 'mock', model: 'mock-summary' } },
    } as unknown as React.ComponentProps<typeof OSPreviewProvider>['value'];

    return <OSPreviewProvider value={value}>
        <output data-testid="novel-book-summary" className="sr-only">{book.summary}</output>
        <NovelWriter activeBook={book} characters={characters} userProfile={user} apiConfig={apiConfig}
            onBack={() => {}} updateCharacter={() => {}} collaborators={characterMode ? [author, reader] : []}
            targetCharId={target} setTargetCharId={setTarget} onOpenSettings={() => {}}
            updateNovel={async (_, patch) => setBook(current => ({ ...current, ...(typeof patch === 'function' ? patch(current) : patch) }))} />
    </OSPreviewProvider>;
}

createRoot(document.getElementById('root')!).render(<App />);
