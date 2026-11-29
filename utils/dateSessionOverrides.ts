import type { CharacterProfile } from '../types';

/** Supplements belong to the role, including when reading older suspended scenes. */
export function dateSessionOverrides(patch: Partial<CharacterProfile> = {}): Partial<CharacterProfile> {
    if (!patch.dateStyleConfig) return patch;
    const { extra: _extra, ...style } = patch.dateStyleConfig;
    const { dateStyleConfig: _style, ...rest } = patch;
    return Object.keys(style).length ? { ...rest, dateStyleConfig: style } : rest;
}

export function resolveDateSessionCharacter(base: CharacterProfile, patch: Partial<CharacterProfile> = {}): CharacterProfile {
    const options = dateSessionOverrides(patch);
    return { ...base, ...options, ...(base.dateStyleConfig || options.dateStyleConfig ? {
        dateStyleConfig: { ...base.dateStyleConfig, ...options.dateStyleConfig },
    } : {}) };
}

/** Explicitly saving scene defaults must not resurrect an obsolete supplement. */
export function dateSessionDefaultPatch(base: CharacterProfile, patch: Partial<CharacterProfile>): Partial<CharacterProfile> {
    const options = dateSessionOverrides(patch);
    return { ...options, ...(options.dateStyleConfig ? {
        dateStyleConfig: { ...base.dateStyleConfig, ...options.dateStyleConfig },
    } : {}) };
}
