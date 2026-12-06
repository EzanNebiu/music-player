import { useEffect, useMemo, useRef, useState } from 'react';
import { Info, Loader2, MicVocal, Minus, Plus, RefreshCw, Search, Sparkles, X } from 'lucide-react';
import { cancelDeepSync, clearDeepSync, loadDeepSync, startDeepSync, useDeepSync } from '../lib/deepsync';
import { openMenu } from '../lib/ui';
import { getNudge, setNudge } from '../lib/align';
import { activeIndex, buildLines, lineProgress, type Line } from '../lib/lyricLines';
import { player, useCurrentTrack } from '../lib/player';
import { useSettings, type LyricAnim } from '../lib/settings';
import type { LyricsResult } from '../types';
import { IS_ANDROID } from '../lib/platform';
import { ChevronDown } from 'lucide-react';

/** Mark the words sung so far (word-by-word style). */
function markWords(el: HTMLElement, k: number) {
  const spans = el.querySelectorAll<HTMLElement>('.w');
  spans.forEach((s, j) => {
    s.classList.toggle('on', j <= k);
    s.classList.toggle('cur', j === k);
  });
}

const cache = new Map<string, LyricsResult>();

export function LyricsView({ onClose }: { onClose: () => void }) {
  const track = useCurrentTrack();
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<{ artist: string; title: string } | null>(null);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const userScrollUntil = useRef(0);
  const [nudge, setNudgeState] = useState(0);

  async function load(opts?: { force?: boolean; override?: { artist: string; title: string } }) {
    if (!track) return;
    const id = track.id;
    if (!opts && cache.has(id)) {
      setResult(cache.get(id)!);
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const r = await window.music.lyrics(id, opts);
      cache.set(id, r);
      if (player.current?.id === id) setResult(r);
    } finally {
      if (player.current?.id === id) setLoading(false);
    }
  }

  useEffect(() => {
    setEditing(null);
    setActive(-1);
    setNudgeState(track ? getNudge(track.id) : 0);
    lineRefs.current = [];
    listRef.current?.scrollTo({ top: 0 });
    void load();
    if (track) void loadDeepSync(track.id);
  }, [track?.id]);
  const deep = useDeepSync(track?.id);

  const built = useMemo(() => buildLines(result, track?.duration || 0, deep.result), [result, track?.duration, deep.result]);
  const { rawLines, hasWordTiming, aligned, lines, plainOnly } = built;
  // What Deep sync listens for: the synced lines, or the plain lyrics.
  const deepText = plainOnly ? result?.plain || '' : rawLines.map((l) => l.text).join('\n');
  const canDeep = !!result?.found && !hasWordTiming && (plainOnly ? !!result.plain && !result.instrumental : rawLines.length > 0);
  const anim = useSettings().lyricAnim;
  const synced = lines.length > 0;
  const nudgeRef = useRef(0);
  nudgeRef.current = nudge;

  function changeNudge(d: number) {
    if (!track) return;
    const v = Math.round((nudge + d) * 100) / 100;
    setNudge(track.id, v);
    setNudgeState(v);
  }

  // Follow the song: highlight the current line and sweep across it (word-accurate when the lyrics have word timing).
  useEffect(() => {
    if (!synced) return;
    let raf = 0;
    let last = -2;
    let lastWord = -2;
    let lastFrame = 0;
    const tick = (frameTime: number) => {
      raf = requestAnimationFrame(tick);
      // ~30 fps is smooth for a text sweep and half the work; nothing to do while paused.
      if (frameTime - lastFrame < 32 || (player.audio.paused && last !== -2)) return;
      lastFrame = frameTime;
      // + nudge = lyrics later. A tiny lead so a line lights up right as it's sung.
      const now = player.audio.currentTime - nudgeRef.current + 0.05;
      const i = activeIndex(lines, now);
      if (i !== last) {
        last = i;
        lastWord = -2;
        setActive(i);
      }
      const el = i >= 0 ? lineRefs.current[i] : null;
      if (el) {
        const { p, word } = lineProgress(lines, i, now);
        el.style.setProperty('--sweep', `${p * 100}%`);
        if (word !== lastWord && el.firstElementChild?.classList.contains('words')) {
          lastWord = word;
          markWords(el, word);
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [synced, lines, anim]);

  // Keep the current line in view (unless you scrolled recently).
  useEffect(() => {
    if (active < 0 || Date.now() < userScrollUntil.current) return;
    const el = lineRefs.current[active];
    const box = listRef.current;
    if (!el || !box) return;
    const target = el.offsetTop - box.clientHeight * 0.38 + el.clientHeight / 2;
    box.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
  }, [active]);

  if (!track) {
    return (
      <Shell onClose={onClose}>
        <Empty icon={<MicVocal className="w-12 h-12" />} title="Play a song to see its lyrics" />
      </Shell>
    );
  }

  return (
    <Shell
      onClose={onClose}
      title={track.title}
      subtitle={track.artist}
      actions={
        result && !loading ? (
          <>
          {result.found && synced && track && !aligned && <VersionHint lyricsDuration={result.duration} fileDuration={track.duration} />}
          {canDeep && track && (
            <DeepSyncButton
              job={deep.job}
              stats={aligned ? { matched: aligned.matched, total: aligned.total } : null}
              onStart={() => startDeepSync(track.id, deepText)}
              onCancel={() => cancelDeepSync(track.id)}
              onClear={() => void clearDeepSync(track.id)}
            />
          )}
          {synced && (
            <div className="flex items-center rounded-full bg-bg-raised h-8 px-1" title="Lyrics too early or late? Nudge them (saved for this song)">
              <button className="icon-btn w-6 h-6" onClick={() => changeNudge(-0.25)} aria-label="Lyrics earlier">
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button className="text-[12px] tabular-nums w-12 text-center text-ink-soft hover:text-ink" onClick={() => changeNudge(-nudge)} title="Reset">
                {nudge === 0 ? '±0.0s' : `${nudge > 0 ? '+' : ''}${nudge.toFixed(2)}s`}
              </button>
              <button className="icon-btn w-6 h-6" onClick={() => changeNudge(0.25)} aria-label="Lyrics later">
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <button
            className="icon-btn"
            title="Search again"
            onClick={() => setEditing(result.query || { artist: track.artist, title: track.title })}
          >
            <Search className="w-4 h-4" />
          </button>
          </>
        ) : null
      }
    >
      {editing ? (
        <form
          className="max-w-md mx-auto mt-16 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void load({ override: editing });
            setEditing(null);
          }}
        >
          <div className="font-display text-xl font-semibold mb-2">Search lyrics</div>
          <input className="field h-11" placeholder="Song title" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus />
          <input className="field h-11" placeholder="Artist" value={editing.artist} onChange={(e) => setEditing({ ...editing, artist: e.target.value })} />
          <div className="flex gap-2 justify-end pt-1">
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-accent" disabled={!editing.title.trim()}>
              <Search className="w-4 h-4" /> Search
            </button>
          </div>
        </form>
      ) : loading || !result ? (
        <Empty icon={<Loader2 className="w-10 h-10 animate-spin" />} title="Looking for lyrics..." />
      ) : !result.found ? (
        <Empty
          icon={<MicVocal className="w-12 h-12" />}
          title={result.error ? (navigator.onLine ? "Couldn't reach the lyrics service" : "You're offline") : "Couldn't find lyrics for this song"}
          body={
            result.error
              ? navigator.onLine
                ? 'Check your internet connection and try again.'
                : "This song's lyrics haven't been saved yet. They download by themselves when you're back online; songs with saved lyrics work offline."
              : 'Song names from downloads are sometimes messy. Try searching with the real title and artist.'
          }
        >
          <div className="flex gap-2 justify-center mt-5">
            <button className="btn-ghost" onClick={() => void load({ force: true })}>
              <RefreshCw className="w-4 h-4" /> Try again
            </button>
            <button className="btn-accent" onClick={() => setEditing(result.query || { artist: track.artist, title: track.title })}>
              <Search className="w-4 h-4" /> Search by name
            </button>
          </div>
        </Empty>
      ) : result.instrumental && !result.synced && !result.plain ? (
        <Empty icon={<span className="text-5xl">♪</span>} title="Instrumental" body="This song has no lyrics." />
      ) : (
        <div
          ref={listRef}
          className={`h-full overflow-y-auto px-6 sm:px-10 lyrics-mask la-${anim}`}
          onWheel={() => (userScrollUntil.current = Date.now() + 3500)}
        >
          <div className="max-w-3xl mx-auto pt-[30vh] pb-[45vh]">
            {synced ? (
              lines.map((l, i) => {
                const state = i === active ? 'now' : i < active ? 'past' : 'next';
                return (
                  <button
                    key={i}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    onClick={() => {
                      player.seek(l.t);
                      if (!player.state.isPlaying) player.play();
                      userScrollUntil.current = 0;
                    }}
                    className={`lyric-line ${state} block w-full text-left font-display font-bold leading-snug py-2.5 transition-[opacity,transform,filter] duration-300 origin-left`}
                  >
                    <LineText line={l} words={anim === 'words' && state === 'now'} />
                  </button>
                );
              })
            ) : (
              <>
                <div className="text-ink-faint text-[12.5px] mb-6 uppercase tracking-widest">
                  {deep.job
                    ? 'Deep sync is timing these lyrics...'
                    : deep.result?.words.length
                      ? "Deep sync couldn't follow these lyrics well enough to time them"
                      : "These lyrics aren't time-synced. Deep sync can time them"}
                </div>
                <div className="font-display text-[26px] font-bold leading-relaxed whitespace-pre-wrap text-ink/90 select-text">{result.plain}</div>
              </>
            )}
            <div className="text-ink-faint text-[12px] mt-12">Lyrics from LRCLIB</div>
          </div>
        </div>
      )}
    </Shell>
  );
}

function LineText({ line, words }: { line: Line; words: boolean }) {
  if (!line.text) return <span className="opacity-60">♪</span>;
  if (words && line.words?.length)
    return (
      <span className="words">
        {line.words.map((w, j) => (
          <span key={j} className="w">
            {w.text}
          </span>
        ))}
      </span>
    );
  return <span>{line.text}</span>;
}

const DEMO: Line[] = [
  { t: 0, end: 2.4, text: 'Every word lights up', words: ['Every ', 'word ', 'lights ', 'up'].map((text, i) => ({ t: i * 0.6, text })) },
  { t: 3, end: 5.4, text: 'right as it is sung', words: ['right ', 'as ', 'it ', 'is ', 'sung'].map((text, i) => ({ t: 3 + i * 0.48, text })) },
];

/** A small looping preview of a highlight style (Settings). */
export function LyricDemo({ anim }: { anim: LyricAnim }) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const start = performance.now();
    let last = -1;
    let lastWord = -2;
    const id = window.setInterval(() => {
      const now = ((performance.now() - start) / 1000) % 6;
      const i = Math.max(0, activeIndex(DEMO, now));
      if (i !== last) {
        last = i;
        lastWord = -2;
        setActive(i);
      }
      const el = refs.current[i];
      if (!el) return;
      const { p, word } = lineProgress(DEMO, i, now);
      el.style.setProperty('--sweep', `${p * 100}%`);
      if (word !== lastWord && el.firstElementChild?.classList.contains('words')) {
        lastWord = word;
        markWords(el, word);
      }
    }, 40);
    return () => clearInterval(id);
  }, [anim]);
  return (
    <div className={`la-${anim} lyric-demo rounded-xl bg-bg-raised px-5 py-4 overflow-hidden`}>
      {DEMO.map((l, i) => (
        <div
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className={`lyric-line ${i === active ? 'now' : i < active ? 'past' : 'next'} font-display font-bold leading-snug py-1 transition-[opacity,transform,filter] duration-300 origin-left`}
        >
          <LineText line={l} words={anim === 'words' && i === active} />
        </div>
      ))}
    </div>
  );
}

function Shell({
  onClose,
  title,
  subtitle,
  actions,
  children,
}: {
  onClose: () => void;
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex-1 min-h-0 flex flex-col relative lyrics-bg">
      {IS_ANDROID ? (
        // Phone: close + title on top, the lyric tools in their own row underneath.
        <div className="shrink-0 px-3 pt-2 pb-1">
          <div className="flex items-center gap-2 h-12">
            <button className="icon-btn w-10 h-10" onClick={onClose} aria-label="Close lyrics">
              <ChevronDown className="w-6 h-6" />
            </button>
            <div className="min-w-0 flex-1">
              {title && <div className="truncate font-semibold leading-tight">{title}</div>}
              {subtitle && <div className="truncate text-[12px] text-ink-soft leading-tight">{subtitle}</div>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 px-1 pb-1">{actions}</div>}
        </div>
      ) : (
      <div className="flex items-center gap-3 px-8 h-14 shrink-0">
        <MicVocal className="w-4 h-4 text-accent" />
        <div className="min-w-0 flex-1">
          {title && <div className="truncate font-semibold leading-tight">{title}</div>}
          {subtitle && <div className="truncate text-[12px] text-ink-soft leading-tight">{subtitle}</div>}
        </div>
        {actions}
        <button className="icon-btn" onClick={onClose} title="Close lyrics (Ctrl+L)" aria-label="Close lyrics">
          <X className="w-4 h-4" />
        </button>
      </div>
      )}
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  );
}

function Empty({ icon, title, body, children }: { icon: React.ReactNode; title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div className="h-full flex flex-col items-center justify-center text-center px-8">
      <div className="text-ink-faint mb-4">{icon}</div>
      <div className="font-display text-xl font-semibold">{title}</div>
      {body && <div className="text-ink-soft mt-1 max-w-md">{body}</div>}
      {children}
    </div>
  );
}

/** The lyric timings belong to one version of the song; music-video downloads can be longer or shorter. */
function VersionHint({ lyricsDuration, fileDuration }: { lyricsDuration?: number; fileDuration: number }) {
  if (!lyricsDuration || !fileDuration) return null;
  const diff = fileDuration - lyricsDuration;
  if (Math.abs(diff) < 2.5) return null;
  return (
    <span
      className="flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-bg-raised text-ink-soft"
      title={`These lyrics are timed for a version that's ${Math.abs(diff).toFixed(0)}s ${diff > 0 ? 'shorter' : 'longer'} than your file (often a music-video intro). If the words come early or late, use - / +.`}
    >
      <Info className="w-3.5 h-3.5" /> Different version?
    </span>
  );
}

function DeepSyncButton({
  job,
  stats,
  onStart,
  onCancel,
  onClear,
}: {
  job?: { stage: string; percent: number };
  stats: { matched: number; total: number } | null;
  onStart: () => void;
  onCancel: () => void;
  onClear: () => void;
}) {
  if (job) {
    const label = job.stage === 'download' ? `Getting AI model ${Math.round(job.percent)}%` : job.stage === 'listen' ? `Listening ${Math.round(job.percent)}%` : 'Preparing...';
    return (
      <button
        className="flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-accent-soft text-accent"
        title="Deep sync is listening to the song on your PC. Click to stop."
        onClick={onCancel}
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> {label}
      </button>
    );
  }
  if (stats) {
    const pct = stats.total ? Math.round((stats.matched / stats.total) * 100) : 0;
    return (
      <button
        className="flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-accent-soft text-accent"
        title={`The AI clearly heard ${stats.matched} of ${stats.total} words; those words are timed to the singer, the rest are spread between them.`}
        onClick={(e) =>
          openMenu(e.currentTarget.getBoundingClientRect(), [
            { label: 'Run Deep sync again', icon: <RefreshCw />, onClick: () => { onClear(); setTimeout(onStart, 50); } },
            { label: 'Turn off for this song', icon: <X />, onClick: onClear },
          ])
        }
      >
        <Sparkles className="w-3.5 h-3.5" /> Deep synced · {pct}% heard
      </button>
    );
  }
  return (
    <button
      className="flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium bg-bg-raised text-ink-soft hover:text-ink"
      title="Let an on-device AI listen to the song and time each word to the singer. Takes a few minutes the first time (and an ~80 MB one-time download). Your audio stays on your PC."
      onClick={onStart}
    >
      <Sparkles className="w-3.5 h-3.5" /> Deep sync
    </button>
  );
}
