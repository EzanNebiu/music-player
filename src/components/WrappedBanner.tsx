import { Sparkles } from 'lucide-react';
import { latestWrappedYear, openWrapped, wrappedShowing } from '../lib/wrapped';

/** "Your <year> Wrapped": opens the year's Wrapped (available from December 1st). */
export function WrappedBanner({ compact = false }: { compact?: boolean }) {
  const year = latestWrappedYear();
  if (!wrappedShowing()) return null;
  if (compact)
    return (
      <button
        onClick={() => openWrapped(year)}
        className="w-full flex items-center gap-3 h-10 px-3 rounded-lg font-semibold text-white bg-gradient-to-r from-[#ff5d7a] via-[#c2307f] to-[#7c3aed] hover:brightness-110 transition"
      >
        <Sparkles className="w-[18px] h-[18px]" /> Wrapped {year}
      </button>
    );
  return (
    <button
      onClick={() => openWrapped(year)}
      className="press mx-4 mb-3 flex items-center gap-3 px-4 py-3.5 rounded-2xl text-left text-white bg-gradient-to-r from-[#ff5d7a] via-[#c2307f] to-[#7c3aed]"
      style={{ width: 'calc(100% - 32px)' }}
    >
      <Sparkles className="w-7 h-7 shrink-0" />
      <div className="min-w-0">
        <div className="font-display font-black text-lg leading-tight">Your {year} Wrapped</div>
        <div className="text-[12.5px] opacity-90">Your year in music: top songs, artists and more</div>
      </div>
    </button>
  );
}
