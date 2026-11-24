const icons = {
    lamb: 'M6 14c-4 1-5-4-1-5-1-4 4-6 6-3 2-3 7-1 7 3 4 0 4 5 0 5m-12-2v2a6 6 0 0 0 12 0v-2m-8 2h.01m4 0h.01m-3 3h2',
    puppy: 'M7 7C4 4 2 8 3 13c1 3 4 1 5-2m8-4c3-3 6 1 5 6-1 3-4 1-5-2M7 7a8 8 0 0 1 10 0l1 8c0 6-12 6-12 0l1-8Zm2 6h.01m6 0h.01m-4 3h2',
    fox: 'M3 3l6 5a11 11 0 0 1 6 0l6-5-1 11c-1 3-5 5-8 7-3-2-7-4-8-7L3 3Zm1 11c4 0 6 1 8 5 2-4 4-5 8-5m-12-2h.01m8 0h.01',
};

export type ChatAnimal = keyof typeof icons;

export default function ChatAnimalIcon({ animal }: { animal: ChatAnimal }) {
    return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d={icons[animal]}/>
    </svg>;
}
