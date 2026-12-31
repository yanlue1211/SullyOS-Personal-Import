import React from 'react';
import type { PersonalTheme } from './appearance';
import moon from './art/moon.svg';
import ring from './art/ring.svg';
import wand from './art/wand.svg';
import bow from './art/bow.svg';
import boat from './art/boat.svg';
import sleep from './art/sleep.svg';

const pictures = {
  primary: { green: moon, blue: ring, yellow: wand },
  alternate: { green: bow, blue: boat, yellow: sleep },
};

export function StoryArt({ theme, className, variant = 'primary' }: {
  theme: PersonalTheme;
  className?: string;
  variant?: keyof typeof pictures;
}) {
  return <img src={pictures[variant][theme]} alt="" draggable={false} className={className}
    width={320} height={320} style={{ objectFit: 'contain', pointerEvents: 'none' }} />;
}
