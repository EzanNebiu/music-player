import { useState } from 'react';
import { Music } from 'lucide-react';
import { artUrl } from '../lib/player';
import type { Track } from '../types';

// Muted gradient per album so tracks without cover art still look distinct.
function hue(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function Art({
  track,
  className = '',
  icon = 'w-1/3 h-1/3',
  size = 48,
}: {
  track: Track | null | undefined;
  className?: string;
  icon?: string;
  /** Display size in CSS px, so a small copy of the cover is loaded. */
  size?: number;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = artUrl(track, size);
  if (track && src && failed !== track.id) {
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        loading="lazy"
        onError={() => setFailed(track.id)}
        className={`object-cover bg-bg-raised ${className}`}
      />
    );
  }
  const h = track ? hue(track.album + track.artist) : 230;
  return (
    <div
      className={`flex items-center justify-center ${className}`}
      style={{ background: `linear-gradient(135deg, hsl(${h} 25% 22%), hsl(${(h + 40) % 360} 30% 14%))` }}
    >
      <Music className={`${icon} text-white/30`} />
    </div>
  );
}

/** 2x2 mosaic of the first covers in a playlist. */
export function Mosaic({ tracks, className = '', size = 48 }: { tracks: Track[]; className?: string; size?: number }) {
  const withArt = tracks.filter((t) => t.hasArt);
  const pick = (withArt.length >= 4 ? withArt : tracks).slice(0, 4);
  if (pick.length < 4) return <Art track={pick[0]} className={className} size={size} />;
  return (
    <div className={`grid grid-cols-2 grid-rows-2 overflow-hidden ${className}`}>
      {pick.map((t) => (
        <Art key={t.id} track={t} className="w-full h-full" size={size / 2} />
      ))}
    </div>
  );
}
