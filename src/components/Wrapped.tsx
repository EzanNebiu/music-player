import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ListPlus, Pause, Play, Sparkles, X } from 'lucide-react';
import { artUrl, player } from '../lib/player';
import { createPlaylist } from '../lib/store';
import { toast } from '../lib/toast';
import { closeWrapped, computeWrapped, DAYS, monthName, openWrapped, useWrappedOpen, wrappedYears, type Ranked, type WrappedStats } from '../lib/wrapped';
import { IS_ANDROID } from '../lib/platform';
import { useBack } from '../mobile/back';

const SLIDE_MS = 7000;

/** Mounted once in the app; shows Wrapped when it's opened from anywhere. */
export function WrappedHost() {
  const year = useWrappedOpen();
  if (year == null) return null;
  return <Wrapped key={year} year={year} />;
}

function Cover({ r, className = '' }: { r: Ranked | null | undefined; className?: string }) {
  const src = r?.track ? artUrl(r.track as any, 640) : null;
  const [bad, setBad] = useState(false);
  if (src && !bad) return <img src={src} alt="" draggable={false} onError={() => setBad(true)} className={`object-cover ${className}`} />;
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-white/25 to-white/5 ${className}`}>
      <Sparkles className="w-1/3 h-1/3 opacity-70" />
    </div>
  );
}

function CountUp({ to, ms = 1600 }: { to: number; ms?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return <>{v.toLocaleString()}</>;
}

const hourLabel = (h: number) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`);

interface Slide {
  key: string;
  bg: string;
  body: React.ReactNode;
}

function Bars({ values, labels, highlight }: { values: number[]; labels: string[]; highlight: number }) {
  const max = Math.max(1, ...values);
  return (
    <div className="flex items-end gap-1.5 h-40 w-full">
      {values.map((v, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
          <div
            className={`w-full rounded-t-md wr-grow ${i === highlight ? 'bg-white' : 'bg-white/35'}`}
            style={{ height: `${Math.max(3, (v / max) * 100)}%`, animationDelay: `${i * 40}ms` }}
          />
          <div className={`text-[10px] font-semibold ${i === highlight ? 'opacity-100' : 'opacity-60'}`}>{labels[i]}</div>
        </div>
      ))}
    </div>
  );
}

function RankList({ items, kind }: { items: Ranked[]; kind: 'song' | 'artist' }) {
  return (
    <div className="w-full space-y-2.5">
      {items.map((r, i) => (
        <div key={r.id} className="flex items-center gap-3 wr-rise" style={{ animationDelay: `${200 + i * 140}ms` }}>
          <div className="w-7 text-right font-display font-black text-2xl opacity-80">{i + 1}</div>
          <Cover r={r} className={`w-12 h-12 shrink-0 ${kind === 'artist' ? 'rounded-full' : 'rounded-md'}`} />
          <div className="min-w-0 flex-1">
            <div className="font-bold truncate">{r.name}</div>
            <div className="text-[12.5px] opacity-75 truncate">
              {kind === 'song' ? `${r.sub} · ${r.plays} plays` : `${Math.round(r.minutes).toLocaleString()} minutes`}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function buildSlides(s: WrappedStats): Slide[] {
  const out: Slide[] = [];
  const since = s.since ? new Date(s.since * 1000) : null;
  const partial = since && (since.getMonth() > 0 || since.getDate() > 7);
  out.push({
    key: 'intro',
    bg: 'from-[#ff5d7a] via-[#c2307f] to-[#3b1d7a]',
    body: (
      <div className="flex flex-col items-center text-center gap-5">
        <Sparkles className="w-12 h-12 wr-pop" />
        <div className="font-display font-black text-6xl leading-none wr-rise">{s.year}</div>
        <div className="font-display font-black text-4xl leading-tight wr-rise" style={{ animationDelay: '150ms' }}>
          Your year
          <br />
          in music
        </div>
        <div className="opacity-80 wr-rise" style={{ animationDelay: '350ms' }}>
          {partial && since ? `Counted since ${since.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}` : 'Tap to begin'}
        </div>
      </div>
    ),
  });
  out.push({
    key: 'minutes',
    bg: 'from-[#1db954] via-[#0f7a5a] to-[#0b2e3a]',
    body: (
      <div className="flex flex-col gap-4">
        <div className="text-xl font-bold wr-rise">This year you listened for</div>
        <div className="font-display font-black text-7xl leading-none wr-pop">
          <CountUp to={s.minutes} />
        </div>
        <div className="text-2xl font-bold wr-rise" style={{ animationDelay: '300ms' }}>
          minutes
        </div>
        <div className="opacity-85 wr-rise" style={{ animationDelay: '600ms' }}>
          That's {Math.round(s.minutes / 60).toLocaleString()} hours across {s.plays.toLocaleString()} plays of {s.songs.toLocaleString()} different songs.
        </div>
      </div>
    ),
  });
  const ta = s.topArtists[0];
  if (ta)
    out.push({
      key: 'artist',
      bg: 'from-[#ff9a3c] via-[#e8355a] to-[#5b1a4a]',
      body: (
        <div className="flex flex-col items-center text-center gap-4">
          <div className="text-xl font-bold wr-rise">Your top artist was</div>
          <Cover r={ta} className="w-48 h-48 rounded-full shadow-2xl wr-pop" />
          <div className="font-display font-black text-4xl leading-tight wr-rise" style={{ animationDelay: '250ms' }}>
            {ta.name}
          </div>
          <div className="opacity-85 wr-rise" style={{ animationDelay: '450ms' }}>
            {Math.round(ta.minutes).toLocaleString()} minutes together
            {s.topArtistSong ? `, most of all "${s.topArtistSong.name}"` : ''}
          </div>
        </div>
      ),
    });
  if (s.topArtists.length > 1)
    out.push({
      key: 'artists',
      bg: 'from-[#7c3aed] via-[#4f46e5] to-[#0e1a4a]',
      body: (
        <div className="flex flex-col gap-5">
          <div className="font-display font-black text-3xl wr-rise">Your top artists</div>
          <RankList items={s.topArtists} kind="artist" />
        </div>
      ),
    });
  const ts = s.topSongs[0];
  if (ts)
    out.push({
      key: 'song',
      bg: 'from-[#38bdf8] via-[#2563eb] to-[#1e1b4b]',
      body: (
        <div className="flex flex-col items-center text-center gap-4">
          <div className="text-xl font-bold wr-rise">Your song of the year</div>
          <Cover r={ts} className="w-56 h-56 rounded-xl shadow-2xl wr-pop" />
          <div className="font-display font-black text-3xl leading-tight wr-rise" style={{ animationDelay: '250ms' }}>
            {ts.name}
          </div>
          <div className="opacity-85 wr-rise" style={{ animationDelay: '450ms' }}>
            {ts.sub} · you played it {ts.plays} times
          </div>
        </div>
      ),
    });
  if (s.topSongs.length > 1)
    out.push({
      key: 'songs',
      bg: 'from-[#f472b6] via-[#db2777] to-[#3b0a2a]',
      body: (
        <div className="flex flex-col gap-5">
          <div className="font-display font-black text-3xl wr-rise">Your top songs</div>
          <RankList items={s.topSongs} kind="song" />
        </div>
      ),
    });
  if (s.repeat)
    out.push({
      key: 'repeat',
      bg: 'from-[#facc15] via-[#f97316] to-[#7c2d12]',
      body: (
        <div className="flex flex-col gap-4">
          <div className="text-xl font-bold wr-rise">On {s.repeat.date} you couldn't stop playing</div>
          <div className="font-display font-black text-4xl leading-tight wr-pop">{s.repeat.song.name}</div>
          <div className="font-display font-black text-7xl wr-rise" style={{ animationDelay: '300ms' }}>
            {s.repeat.plays}×
          </div>
          <div className="opacity-85 wr-rise" style={{ animationDelay: '500ms' }}>
            in a single day. We get it.
          </div>
        </div>
      ),
    });
  out.push({
    key: 'clock',
    bg: 'from-[#0ea5e9] via-[#312e81] to-[#020617]',
    body: (
      <div className="flex flex-col gap-4">
        <div className="text-xl font-bold wr-rise">Your listening personality</div>
        <div className="font-display font-black text-5xl leading-none wr-pop">{s.persona.name}</div>
        <div className="opacity-85 wr-rise" style={{ animationDelay: '250ms' }}>
          {s.persona.line} Your peak hour was {hourLabel(s.peakHour)}.
        </div>
        <div className="mt-4 wr-rise" style={{ animationDelay: '400ms' }}>
          <Bars values={s.weekdays} labels={DAYS} highlight={s.weekdays.indexOf(Math.max(...s.weekdays))} />
        </div>
      </div>
    ),
  });
  if (s.months.filter((m) => m > 0).length > 1)
    out.push({
      key: 'months',
      bg: 'from-[#22c55e] via-[#15803d] to-[#052e16]',
      body: (
        <div className="flex flex-col gap-4">
          <div className="text-xl font-bold wr-rise">Your biggest month was</div>
          <div className="font-display font-black text-6xl leading-none wr-pop">{monthName(s.topMonth)}</div>
          <div className="mt-4 wr-rise" style={{ animationDelay: '300ms' }}>
            <Bars values={s.months} labels={['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']} highlight={s.topMonth} />
          </div>
        </div>
      ),
    });
  out.push({
    key: 'streak',
    bg: 'from-[#a78bfa] via-[#6d28d9] to-[#1e0b3a]',
    body: (
      <div className="flex flex-col gap-6">
        <div className="wr-rise">
          <div className="text-xl font-bold">Longest streak</div>
          <div className="font-display font-black text-6xl leading-none mt-1">
            <CountUp to={s.streak} ms={900} /> day{s.streak === 1 ? '' : 's'}
          </div>
          <div className="opacity-80 mt-1">in a row with music</div>
        </div>
        {s.bestDay && (
          <div className="wr-rise" style={{ animationDelay: '350ms' }}>
            <div className="text-xl font-bold">Biggest day</div>
            <div className="font-display font-black text-4xl leading-tight mt-1">{s.bestDay.date}</div>
            <div className="opacity-80 mt-1">{s.bestDay.minutes.toLocaleString()} minutes of music</div>
          </div>
        )}
        {s.firstSong && (
          <div className="wr-rise" style={{ animationDelay: '650ms' }}>
            <div className="text-xl font-bold">First song of the year</div>
            <div className="font-display font-black text-2xl leading-tight mt-1">{s.firstSong.name}</div>
            <div className="opacity-80">{s.firstSong.sub}</div>
          </div>
        )}
      </div>
    ),
  });
  out.push({
    key: 'explorer',
    bg: 'from-[#2dd4bf] via-[#0d9488] to-[#042f2e]',
    body: (
      <div className="flex flex-col gap-4">
        <div className="text-xl font-bold wr-rise">You were</div>
        <div className="font-display font-black text-5xl leading-none wr-pop">{s.explorer.name}</div>
        <div className="opacity-85 wr-rise" style={{ animationDelay: '250ms' }}>
          {s.explorer.line}
        </div>
        <div className="grid grid-cols-2 gap-3 mt-4">
          {[
            [s.songs, 'different songs'],
            [s.artists, 'artists'],
            [s.newSongs, 'songs added to your library'],
            [s.plays, 'plays'],
          ].map(([n, label], i) => (
            <div key={i} className="rounded-2xl bg-white/15 p-4 wr-rise" style={{ animationDelay: `${400 + i * 120}ms` }}>
              <div className="font-display font-black text-3xl">{Number(n).toLocaleString()}</div>
              <div className="text-[12.5px] opacity-85">{label as string}</div>
            </div>
          ))}
        </div>
      </div>
    ),
  });
  out.push({
    key: 'summary',
    bg: 'from-[#ff5d7a] via-[#7c3aed] to-[#0e0f13]',
    body: <Summary s={s} />,
  });
  return out;
}

function Summary({ s }: { s: WrappedStats }) {
  return (
    <div className="flex flex-col gap-4 w-full">
      <div className="flex items-center gap-3 wr-rise">
        <Cover r={s.topArtists[0] ?? s.topSongs[0]} className="w-20 h-20 rounded-xl shadow-xl" />
        <div>
          <div className="text-[12.5px] uppercase tracking-widest opacity-80">Wrapped</div>
          <div className="font-display font-black text-4xl leading-none">{s.year}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 wr-rise" style={{ animationDelay: '200ms' }}>
        <div>
          <div className="text-[12px] font-bold opacity-75 mb-1">Top artists</div>
          {s.topArtists.map((a, i) => (
            <div key={a.id} className="truncate font-bold text-[14px]">
              {i + 1} {a.name}
            </div>
          ))}
        </div>
        <div>
          <div className="text-[12px] font-bold opacity-75 mb-1">Top songs</div>
          {s.topSongs.map((t, i) => (
            <div key={t.id} className="truncate font-bold text-[14px]">
              {i + 1} {t.name}
            </div>
          ))}
        </div>
        <div>
          <div className="text-[12px] font-bold opacity-75">Minutes listened</div>
          <div className="font-display font-black text-3xl">{s.minutes.toLocaleString()}</div>
        </div>
        <div>
          <div className="text-[12px] font-bold opacity-75">You were</div>
          <div className="font-display font-black text-2xl leading-tight">{s.persona.name}</div>
        </div>
      </div>
      <div className="flex gap-2 mt-2 wr-rise" style={{ animationDelay: '400ms' }}>
        <button
          className="flex-1 h-11 rounded-full bg-white text-black font-bold flex items-center justify-center gap-2"
          onClick={(e) => {
            e.stopPropagation();
            const ids = s.topSongs.map((t) => t.id).filter((id) => player.has(id));
            if (ids.length) player.playList(ids);
          }}
        >
          <Play className="w-4 h-4" /> Play top songs
        </button>
        <button
          className="flex-1 h-11 rounded-full bg-white/20 font-bold flex items-center justify-center gap-2"
          onClick={(e) => {
            e.stopPropagation();
            const ids = s.topSongs.map((t) => t.id).filter((id) => player.has(id));
            if (!ids.length) return;
            createPlaylist(`Your Top Songs ${s.year}`, ids);
            toast(`Saved "Your Top Songs ${s.year}"`);
          }}
        >
          <ListPlus className="w-4 h-4" /> Save playlist
        </button>
      </div>
    </div>
  );
}

function Wrapped({ year }: { year: number }) {
  const [stats, setStats] = useState<WrappedStats | null>(null);
  const [years, setYears] = useState<number[]>([]);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const started = useRef(0);
  const [, force] = useState(0);
  useBack(true, closeWrapped);

  useEffect(() => {
    void computeWrapped(year).then(setStats);
    void wrappedYears().then(setYears);
  }, [year]);

  const slides = useMemo(() => (stats && stats.plays >= 5 ? buildSlides(stats) : []), [stats]);
  const last = slides.length - 1;
  const go = (n: number) => {
    setI(Math.max(0, Math.min(last, n)));
    started.current = performance.now();
  };

  // Auto-advance (not past the summary).
  useEffect(() => {
    if (!slides.length) return;
    started.current = performance.now();
    let raf = 0;
    let pausedAt = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (paused) {
        if (!pausedAt) pausedAt = performance.now();
        return;
      }
      if (pausedAt) {
        started.current += performance.now() - pausedAt;
        pausedAt = 0;
      }
      force((x) => (x + 1) % 1e6);
      if (performance.now() - started.current >= SLIDE_MS) {
        setI((cur) => {
          if (cur >= last) return cur;
          started.current = performance.now();
          return cur + 1;
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [slides.length, paused, last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeWrapped();
      else if (e.key === 'ArrowRight') go(i + 1);
      else if (e.key === 'ArrowLeft') go(i - 1);
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const progress = Math.min(1, (performance.now() - started.current) / SLIDE_MS);
  const slide = slides[i];

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center sheet-up" onClick={(e) => e.target === e.currentTarget && closeWrapped()}>
      <div
        className={`relative w-full h-full ${IS_ANDROID ? '' : 'sm:w-[420px] sm:h-[min(860px,96vh)] sm:rounded-3xl'} overflow-hidden text-white bg-gradient-to-br ${slide?.bg ?? 'from-[#ff5d7a] via-[#c2307f] to-[#3b1d7a]'} transition-colors duration-500 select-none`}
      >
        {/* progress */}
        <div className="absolute top-0 left-0 right-0 z-20 safe-top">
          <div className="flex gap-1 px-3 pt-3">
            {slides.map((_, k) => (
              <div key={k} className="flex-1 h-[3px] rounded-full bg-white/30 overflow-hidden">
                <div className="h-full bg-white" style={{ width: `${k < i ? 100 : k === i ? progress * 100 : 0}%` }} />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-1 px-2 pt-2">
            {years.length > 1 ? (
              <div className="flex gap-1">
                {years.map((y) => (
                  <button
                    key={y}
                    onClick={() => openWrapped(y)}
                    className={`h-7 px-3 rounded-full text-[12.5px] font-bold ${y === year ? 'bg-white text-black' : 'bg-white/15'}`}
                  >
                    {y}
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-[12.5px] font-bold opacity-90 pl-2">Wrapped {year}</div>
            )}
            <div className="flex-1" />
            {slides.length > 0 && (
              <button className="w-10 h-10 flex items-center justify-center" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'}>
                {paused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
              </button>
            )}
            <button className="w-10 h-10 flex items-center justify-center" onClick={closeWrapped} aria-label="Close Wrapped">
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {!stats ? (
          <div className="h-full flex items-center justify-center">
            <Sparkles className="w-10 h-10 animate-pulse" />
          </div>
        ) : !slides.length ? (
          <div className="h-full flex flex-col justify-center px-8 gap-4">
            <Sparkles className="w-12 h-12" />
            <div className="font-display font-black text-4xl leading-tight">Your {year} Wrapped is warming up</div>
            <div className="opacity-90">
              {stats.plays
                ? `${stats.plays} play${stats.plays === 1 ? '' : 's'} so far. Keep listening: every song you play for 30 seconds or more counts, and your Wrapped fills up as you go.`
                : 'Every song you play for 30 seconds or more counts. Your listening is kept on this device only.'}
            </div>
            <div className="opacity-75 text-[13px]">A new Wrapped unlocks every year on December 1st.</div>
          </div>
        ) : (
          <>
            {/* tap zones: left = back, right = next, hold = pause */}
            <div
              className="absolute inset-0 z-10 flex"
              onPointerDown={() => setPaused(true)}
              onPointerUp={() => setPaused(false)}
              onPointerLeave={() => setPaused(false)}
            >
              <div className="w-1/3 h-full" onClick={() => go(i - 1)} />
              <div className="w-2/3 h-full" onClick={() => go(i + 1)} />
            </div>
            <div key={slide.key} className={`relative h-full flex flex-col justify-center ${IS_ANDROID ? "px-7" : "px-12"} pt-20 pb-10 ${slide.key === 'summary' ? 'z-20' : 'pointer-events-none'}`}>
              {slide.body}
            </div>
            {!IS_ANDROID && (
              <>
                {i > 0 && (
                  <button className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/25 flex items-center justify-center" onClick={() => go(i - 1)} aria-label="Previous">
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                {i < last && (
                  <button className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/25 flex items-center justify-center" onClick={() => go(i + 1)} aria-label="Next">
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
