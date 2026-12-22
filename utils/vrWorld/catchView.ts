import { FISH_CATALOG, type FishHats } from './fishingMarket';

export type CatchFilter = { species: string; hat: 'all' | 'hatted' | 'christmas' | 'halloween' | 'plain'; ascending: boolean };
export const initialCatchFilter: CatchFilter = { species: '', hat: 'all', ascending: false };
type Row = FishHats & { speciesId?: string; quality?: number; sizeCm?: number };
const fishIds = new Set(FISH_CATALOG.filter(f=>f.category==='fish').map(f=>f.id));

// Only order the view. Inventory order and individual catch IDs belong to the market.
export function catchView<T extends Row>(items: readonly T[], filter: CatchFilter) {
    const counts = new Map<string, number>();
    const rows: T[] = [];
    const others: T[] = [];
    let fishCount = 0;
    for (const item of items) {
        const id = item.speciesId;
        if (!id || !fishIds.has(id)) {
            if (!filter.species && filter.hat === 'all') others.push(item);
            continue;
        }
        const hat = item.christmasHat ? 'christmas' : item.halloweenHat ? 'halloween' : 'plain';
        if (filter.hat !== 'all' && (filter.hat === 'hatted' ? hat === 'plain' : hat !== filter.hat)) continue;
        counts.set(id, (counts.get(id) ?? 0) + 1);
        fishCount++;
        if (!filter.species || filter.species === '*' || filter.species === id) rows.push(item);
    }
    const direction = filter.ascending ? 1 : -1;
    rows.sort((a,b) => direction * (((a.quality ?? 0) - (b.quality ?? 0)) || ((a.sizeCm ?? 0) - (b.sizeCm ?? 0))));
    return { rows: rows.concat(others), counts, fishCount, visibleFish: rows.length };
}
