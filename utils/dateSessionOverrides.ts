import type { CharacterProfile, DateStyleConfig } from '../types';

/** Only the author's four experience fields belong to the encounter, never role appearance or reply length. */
export function dateSessionOverrides(patch: Partial<CharacterProfile> = {}): Partial<CharacterProfile> {
    const style: Partial<DateStyleConfig> = {};
    const source = patch.dateStyleConfig;
    if (source) for (const key of ['sceneSeed', 'tone', 'style', 'digDeeper'] as const) {
        if (Object.prototype.hasOwnProperty.call(source, key)) Object.assign(style, { [key]: source[key] });
    }
    return Object.keys(style).length ? { dateStyleConfig: style } : {};
}

export function resolveDateSessionCharacter(base: CharacterProfile, patch: Partial<CharacterProfile> = {}): CharacterProfile {
    const options = dateSessionOverrides(patch);
    return { ...base, ...(base.dateStyleConfig || options.dateStyleConfig ? {
        dateStyleConfig: { ...base.dateStyleConfig, ...options.dateStyleConfig },
    } : {}) };
}

/** Explicit save never overwrites unrelated role settings from a suspended scene. */
export function dateSessionDefaultPatch(base: CharacterProfile, patch: Partial<CharacterProfile>): Partial<CharacterProfile> {
    const options = dateSessionOverrides(patch);
    return options.dateStyleConfig ? { dateStyleConfig: { ...base.dateStyleConfig, ...options.dateStyleConfig } } : {};
}
