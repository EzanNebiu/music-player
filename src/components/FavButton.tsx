import { Heart } from 'lucide-react';
import { toggleFavorite, useIsFavorite } from '../lib/store';

/** ♥: add the song to Favorites (or take it out). */
export function FavButton({ id, className = '', size = 'w-5 h-5' }: { id: string; className?: string; size?: string }) {
  const on = useIsFavorite(id);
  return (
    <button
      className={`flex items-center justify-center shrink-0 transition-transform active:scale-90 ${on ? 'text-accent' : 'text-ink-soft hover:text-ink'} ${className}`}
      onClick={(e) => {
        e.stopPropagation();
        toggleFavorite(id);
      }}
      aria-label={on ? 'Remove from Favorites' : 'Add to Favorites'}
      aria-pressed={on}
      title={on ? 'Remove from Favorites' : 'Add to Favorites'}
    >
      <Heart className={`${size} ${on ? 'fill-current' : ''}`} />
    </button>
  );
}
