import { useLayoutEffect, useRef, useState } from 'react';

// Only the four existing tracks explicitly selected from the user's own repository.
// Do not route these through assetUrl: its mirrors are fixed to the author's repo.
export const FIFTH_TRACKS = ['jinghuashuiyue.mp3', 'shilianxunhuan.mp3', 'spr.mp3', 'titie.mp3'] as const;
const sources = (track: string) => [
    'https://raw.githubusercontent.com/yanlue1211/yan/main/' + track,
    'https://cdn.jsdelivr.net/gh/yanlue1211/yan@main/' + track,
    'https://fastly.jsdelivr.net/gh/yanlue1211/yan@main/' + track,
    'https://gcore.jsdelivr.net/gh/yanlue1211/yan@main/' + track,
];

function shuffled(previous?: string) {
    const list = [...FIFTH_TRACKS];
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    if (list[0] === previous) [list[0], list[1]] = [list[1], list[0]];
    return list;
}

// At most one Fifth Minute session (including chat-card replays) owns playback.
// When a replay closes, the still-foreground previous session may resume.
const eligible: FifthPlaylist[] = [];
let owner: FifthPlaylist | undefined;
function chooseOwner() {
    const next = eligible[eligible.length - 1];
    if (owner === next) return;
    owner?.pause();
    owner = next;
    owner?.resume();
}
class FifthPlaylist {
    private audio?: HTMLAudioElement;
    private order = shuffled();
    private index = 0;
    private mirror = 0;
    private failures = 0;
    private pending = false;
    private attempt = 0;
    private stopped = false;
    private audible = false;
    private ended = () => {
        if (owner !== this || this.stopped) return;
        this.failures = 0;
        this.next();
    };
    private error = () => {
        if (owner !== this || this.stopped) return;
        if (++this.mirror < sources(this.order[this.index]).length) this.load();
        else if (++this.failures < FIFTH_TRACKS.length) this.next();
        else {
            // All sources failed: stop rather than loop failed network requests.
            this.stopped = true;
            this.pause();
        }
    };
    private next() {
        const previous = this.order[this.index];
        if (++this.index === this.order.length) {
            this.order = shuffled(previous);
            this.index = 0;
        }
        this.mirror = 0;
        this.load();
    }
    private load() {
        if (!this.audio) return;
        this.pause();
        this.audio.src = sources(this.order[this.index])[this.mirror];
        this.resume();
    }
    resume() {
        if (owner !== this || this.stopped || !this.audible || document.hidden) return;
        if (!this.audio) {
            const audio = this.audio = new Audio();
            audio.preload = 'none';
            audio.volume = .32;
            audio.addEventListener('ended', this.ended);
            audio.addEventListener('error', this.error);
            audio.src = sources(this.order[this.index])[this.mirror];
        }
        const audio = this.audio;
        if (this.pending || !audio.paused) return;
        const attempt = ++this.attempt;
        this.pending = true;
        // Autoplay can be blocked on Safari; the next tap retries without changing tracks.
        try {
            Promise.resolve(audio.play()).catch(() => {}).finally(() => {
                if (attempt === this.attempt) this.pending = false;
            });
        } catch {
            this.pending = false;
        }
    }
    pause() {
        this.attempt++;
        this.pending = false;
        this.audio?.pause();
    }
    setAudible(audible: boolean) {
        this.audible = audible;
        if (!audible) this.pause();
        else this.resume();
    }
    enable(active: boolean) {
        const i = eligible.indexOf(this);
        if (active && i < 0) eligible.push(this);
        else if (!active && i >= 0) eligible.splice(i, 1);
        chooseOwner();
    }
    dispose() {
        this.enable(false);
        this.pause();
        if (this.audio) {
            this.audio.removeEventListener('ended', this.ended);
            this.audio.removeEventListener('error', this.error);
            this.audio.removeAttribute('src');
            this.audio.load();
            this.audio = undefined;
        }
    }
}

export function useFifthMusic(session: string | undefined, foreground: boolean, audible: boolean) {
    const [muted, setMuted] = useState(false);
    const [visible, setVisible] = useState(() => !document.hidden);
    const current = useRef<FifthPlaylist>();
    useLayoutEffect(() => {
        const change = () => {
            if (document.hidden) current.current?.setAudible(false);
            setVisible(!document.hidden);
        };
        document.addEventListener('visibilitychange', change);
        return () => document.removeEventListener('visibilitychange', change);
    }, []);
    useLayoutEffect(() => {
        if (!session) return;
        const playlist = current.current = new FifthPlaylist();
        return () => { playlist.dispose(); if (current.current === playlist) current.current = undefined; };
    }, [session]);
    useLayoutEffect(() => {
        current.current?.setAudible(foreground && audible && visible && !muted);
        current.current?.enable(foreground);
    }, [session, foreground, audible, visible, muted]);
    return {
        muted,
        toggleMute: () => setMuted(value => !value),
        unlock: () => current.current?.resume(),
    };
}
