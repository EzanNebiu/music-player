import { useEffect, useState } from 'react';
import { Check, Download, FolderOpen, FolderPlus, ImagePlus, Loader2, RefreshCw, Trash2, X } from 'lucide-react';
import { ACCENTS, LYRIC_ANIMS, THEMES, updateSettings, useSettings, type Settings } from '../lib/settings';
import { addFolder, removeFolder, rescan, useData } from '../lib/store';
import { confirmDialog } from '../lib/ui';
import { IS_ANDROID, MP } from '../lib/platform';
import { LyricDemo } from './LyricsView';
import { useBackgroundStatus } from '../lib/background';
import { checkForUpdates, installUpdate, useUpdates } from '../lib/updates';

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="shrink-0">
      <span className={`block w-10 h-[22px] rounded-full relative transition-colors ${on ? 'bg-accent' : 'bg-bg-active'}`}>
        <span className={`absolute top-[3px] w-4 h-4 rounded-full bg-white shadow transition-all ${on ? 'left-[21px]' : 'left-[3px]'}`} />
      </span>
    </button>
  );
}

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-bg-panel border border-line p-4 sm:p-6">
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {desc && <p className="text-ink-soft mt-0.5 mb-4">{desc}</p>}
      {!desc && <div className="h-4" />}
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 border-t border-line first:border-t-0 first:pt-0">
      <div className="flex-1 min-w-[140px]">
        <div className="font-medium">{label}</div>
        {hint && <div className="text-ink-faint text-[12.5px]">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Slider({ value, min, max, step, onChange, format }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; format: (v: number) => string }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="flex items-center gap-3 w-full sm:w-64">
      <input
        type="range"
        className="range flex-1"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--p' as any]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="w-10 text-right tabular-nums text-ink-soft text-[12.5px]">{format(value)}</span>
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex p-1 rounded-full bg-bg-raised">
      {options.map(([v, label]) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          className={`h-8 px-4 rounded-full font-medium transition-colors ${value === v ? 'bg-accent text-white' : 'text-ink-soft hover:text-ink'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SettingsView() {
  const s = useSettings();
  const folders = useData((d) => d.library.folders);
  const scanning = useData((d) => d.scanning);
  const [backgrounds, setBackgrounds] = useState<string[]>([]);
  const set = (p: Partial<Settings>) => updateSettings(p);

  useEffect(() => {
    void window.music.listBackgrounds().then(setBackgrounds);
  }, [s.background]);

  async function chooseBackground() {
    const name = await window.music.pickBackground();
    if (name) set({ background: name, bgMode: 'image' });
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-6 sm:pt-8 pb-12 space-y-4 sm:space-y-5">
        <h1 className="font-display text-[28px] sm:text-[34px] font-bold">Settings</h1>

        <Section title="Theme" desc="Colors for the whole app.">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {THEMES.map((t) => {
              const active = s.theme === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => set({ theme: t.id })}
                  className={`rounded-xl overflow-hidden text-left border-2 transition-colors ${active ? 'border-accent' : 'border-transparent hover:border-line'}`}
                >
                  <div className="h-20 flex" style={{ background: t.bg }}>
                    <div className="w-1/4 h-full" style={{ background: t.panel }} />
                    <div className="flex-1 p-3 flex flex-col gap-1.5">
                      <div className="h-2 w-3/4 rounded-full" style={{ background: t.ink, opacity: 0.85 }} />
                      <div className="h-2 w-1/2 rounded-full" style={{ background: t.soft, opacity: 0.6 }} />
                      <div className="mt-auto h-4 w-12 rounded-full" style={{ background: s.accent || t.accent }} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between px-3 h-9 bg-bg-raised">
                    <span className="font-medium">{t.name}</span>
                    {active && <Check className="w-4 h-4 text-accent" />}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="mt-5">
            <div className="font-medium mb-2">Accent color</div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={() => set({ accent: '' })}
                className={`h-8 px-3 rounded-full text-[12.5px] font-medium border ${!s.accent ? 'border-accent text-ink' : 'border-line text-ink-soft hover:text-ink'}`}
              >
                Theme default
              </button>
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  onClick={() => set({ accent: c })}
                  aria-label={`Accent ${c}`}
                  className={`w-8 h-8 rounded-full flex items-center justify-center ring-offset-2 ring-offset-bg-panel transition-transform hover:scale-110 ${s.accent === c ? 'ring-2 ring-ink' : ''}`}
                  style={{ background: c }}
                >
                  {s.accent === c && <Check className="w-4 h-4 text-white" />}
                </button>
              ))}
            </div>
          </div>
        </Section>

        <Section title="Background" desc="A picture behind the app, part of your theme.">
          <Row label="Background" hint={s.bgMode === 'cover' ? "Changes to each song's album cover as it plays" : undefined}>
            <Segmented
              value={s.bgMode}
              onChange={(v) => set({ bgMode: v })}
              options={[
                ['off', 'Off'],
                ['image', 'My image'],
                ['cover', 'Song cover'],
              ]}
            />
          </Row>
          {s.bgMode === 'image' && (
          <div className="flex flex-col sm:flex-row gap-4 items-start mt-3">
            <div className="w-full sm:w-56 aspect-video rounded-xl overflow-hidden bg-bg-raised border border-line shrink-0 relative">
              {s.background ? (
                <>
                  <img src={`${MP}bg/${s.background}?s=640`} alt="" className="w-full h-full object-cover" style={{ filter: `blur(${s.bgBlur / 4}px)` }} />
                  <div className="absolute inset-0 bg-bg-solid" style={{ opacity: s.bgDim }} />
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center text-ink-faint text-[12.5px]">No background</div>
              )}
            </div>
            <div className="flex sm:flex-col gap-2">
              <button className="btn-accent" onClick={chooseBackground}>
                <ImagePlus className="w-4 h-4" /> Choose image...
              </button>
              {s.background && (
                <button className="btn-ghost" onClick={() => set({ background: '', bgMode: 'off' })}>
                  <X className="w-4 h-4" /> Remove
                </button>
              )}
            </div>
          </div>
          )}
          {s.bgMode === 'image' && backgrounds.length > 1 && (
            <div className="mt-4">
              <div className="text-ink-faint text-[12.5px] mb-2">Recent</div>
              <div className="flex gap-2 flex-wrap">
                {backgrounds.map((b) => (
                  <button
                    key={b}
                    onClick={() => set({ background: b, bgMode: 'image' })}
                    className={`w-24 aspect-video rounded-lg overflow-hidden border-2 ${s.background === b ? 'border-accent' : 'border-transparent hover:border-line'}`}
                  >
                    <img src={`${MP}bg/${b}?s=256`} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {s.bgMode !== 'off' && (
            <div className="mt-4">
              <Row label="Blur">
                <Slider value={s.bgBlur} min={0} max={40} step={1} onChange={(v) => set({ bgBlur: v })} format={(v) => `${v}px`} />
              </Row>
              <Row label="Darken" hint="Higher keeps text easy to read">
                <Slider value={s.bgDim} min={0} max={0.9} step={0.05} onChange={(v) => set({ bgDim: v })} format={(v) => `${Math.round(v * 100)}%`} />
              </Row>
            </div>
          )}
        </Section>

        <Section title="Sound visualizer" desc={IS_ANDROID ? "The progress line on the Now Playing screen becomes a row of bars that dance to the music." : "The progress line in the play bar becomes a row of bars that dance to the music."}>
          <Row label="Show visualizer" hint={IS_ANDROID ? "You can also toggle it on the Now Playing screen" : "You can also toggle it from the play bar"}>
            <Switch on={s.visualizer} onChange={(v) => set({ visualizer: v })} label="Show visualizer" />
          </Row>
          <Row label="Style">
            <Segmented
              value={s.vizStyle}
              onChange={(v) => set({ vizStyle: v })}
              options={[
                ['bars', 'Reflection'],
                ['mirror', 'Full mirror'],
              ]}
            />
          </Row>
        </Section>

        <Section title="Lyrics" desc="How the line being sung is highlighted.">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {LYRIC_ANIMS.map((a) => {
              const active = s.lyricAnim === a.id;
              return (
                <button
                  key={a.id}
                  onClick={() => set({ lyricAnim: a.id })}
                  className={`rounded-xl px-3 py-2.5 text-left border-2 transition-colors bg-bg-raised ${active ? 'border-accent' : 'border-transparent hover:border-line'}`}
                >
                  <div className="flex items-center justify-between font-medium">
                    {a.name}
                    {active && <Check className="w-4 h-4 text-accent" />}
                  </div>
                  <div className="text-ink-faint text-[12px] leading-snug mt-0.5">{a.desc}</div>
                </button>
              );
            })}
          </div>
          <div className="mt-3">
            <LyricDemo anim={s.lyricAnim} />
          </div>
          <div className="mt-4">
            <OfflineLyricsRow />
            <Row
              label="Deep sync every song"
              hint={`The on-device AI listens to each song you play and times the lyrics to the singer's words. The first time it downloads its model (about 80 MB).${IS_ANDROID ? ' Uses some battery while it works.' : ''}`}
            >
              <Switch on={s.autoDeepSync} onChange={(v) => set({ autoDeepSync: v })} label="Deep sync every song" />
            </Row>
          </div>
          {IS_ANDROID && (
            <div>
              <Row label="Live lyrics on the lock screen" hint="The line being sung shows in the lock-screen player, the notification and the home-screen widgets">
                <Switch on={s.liveLyrics} onChange={(v) => set({ liveLyrics: v })} label="Live lyrics on the lock screen" />
              </Row>
              <Row label="Full lyrics over the lock screen" hint="Lock the phone while Now Playing or the lyrics are open, and they stay there when you wake it, without unlocking">
                <Switch on={s.lockScreen} onChange={(v) => set({ lockScreen: v })} label="Full lyrics over the lock screen" />
              </Row>
            </div>
          )}
        </Section>

        {IS_ANDROID ? (
          <>
            <BackgroundSection />
            <Section title="Music library" desc="All the music on this phone is in your library. New songs show up when you open the app; downloads are saved to Music/Music Player.">
              <button className="btn-ghost" onClick={() => void rescan()} disabled={scanning}>
                <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} /> Look for new songs
              </button>
            </Section>
          </>
        ) : (
        <>
        <Section title="Music folders" desc="Folders the library reads from. New files are picked up every time the app starts.">
          {folders.length === 0 && <div className="text-ink-faint mb-3">No folders yet.</div>}
          {folders.map((f) => (
            <div key={f} className="flex items-center gap-3 py-2 border-t border-line first:border-t-0">
              <FolderOpen className="w-4 h-4 text-ink-soft shrink-0" />
              <span className="flex-1 truncate select-text" title={f}>
                {f}
              </span>
              <button
                className="icon-btn"
                aria-label="Remove folder"
                title="Remove from library"
                onClick={async () => {
                  if (await confirmDialog('Remove folder?', `Songs from "${f}" will be removed from your library. The files on disk aren't touched.`, 'Remove', true))
                    void removeFolder(f);
                }}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          <div className="flex gap-2 mt-3">
            <button className="btn-ghost" onClick={() => void addFolder()} disabled={scanning}>
              <FolderPlus className="w-4 h-4" /> Add folder
            </button>
            <button className="btn-ghost" onClick={() => void rescan()} disabled={scanning || !folders.length}>
              <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} /> Rescan
            </button>
          </div>
        </Section>

        <Section title="Keyboard shortcuts">
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-[13px]">
            {[
              ['Play / pause', 'Space'],
              ['Next / previous', 'Ctrl + → / ←'],
              ['Volume up / down', 'Ctrl + ↑ / ↓'],
              ['Skip 10 seconds', 'Alt + → / ←'],
              ['Shuffle', 'Ctrl + S'],
              ['Repeat', 'Ctrl + R'],
              ['Search', 'Ctrl + F'],
              ['Remove from playlist', 'Delete'],
            ].map(([a, k]) => (
              <div key={a} className="flex justify-between">
                <span className="text-ink-soft">{a}</span>
                <kbd className="px-2 rounded-md bg-bg-raised text-ink font-sans">{k}</kbd>
              </div>
            ))}
          </div>
          <p className="text-ink-faint text-[12.5px] mt-3">Keyboard media keys and Bluetooth headphone buttons work too.</p>
        </Section>
        </>
        )}

        <UpdatesSection />
      </div>
    </div>
  );
}

/** Phone: notifications + running in the background, for downloads and synced playlists. */
function BackgroundSection() {
  const st = useBackgroundStatus();
  if (!st) return null;
  return (
    <Section
      title="Background downloads"
      desc="Downloads keep going when you leave the app, synced playlists are checked every few hours even when it's closed, and you get a notification when new songs arrive."
    >
      <Row label="Notifications" hint="Download progress and new songs, in your notification shade">
        {st.notifications ? (
          <span className="flex items-center gap-1.5 text-accent font-medium">
            <Check className="w-4 h-4" /> Allowed
          </span>
        ) : (
          <button className="btn-accent" onClick={() => void window.music.requestNotifications?.()}>
            Allow
          </button>
        )}
      </Row>
      <Row label="Run in the background" hint="Lets Android keep the app working while you use other apps or the screen is off">
        {st.background ? (
          <span className="flex items-center gap-1.5 text-accent font-medium">
            <Check className="w-4 h-4" /> Allowed
          </span>
        ) : (
          <button className="btn-accent" onClick={() => void window.music.requestBackground?.()}>
            Allow
          </button>
        )}
      </Row>
    </Section>
  );
}

/** How many songs have their lyrics saved on this device, and a button to save the rest now. */
function OfflineLyricsRow() {
  const [st, setSt] = useState<{ saved: number; total: number; running: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => void window.music.lyricsOffline().then((v) => alive && setSt(v));
    tick();
    const id = window.setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  const all = !!st && st.total > 0 && st.saved >= st.total;
  return (
    <Row
      label="Lyrics for offline"
      hint={
        st
          ? `${st.saved} of ${st.total} songs have their lyrics saved on this ${IS_ANDROID ? 'phone' : 'PC'}. Saved lyrics, the highlight and Deep sync all work without internet.`
          : 'Checking...'
      }
    >
      <button
        className="btn-ghost"
        disabled={!st || all || st.running}
        onClick={() => {
          void window.music.lyricsSaveAll();
          setSt((v) => (v ? { ...v, running: true } : v));
        }}
      >
        {st?.running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        {all ? 'All saved' : st?.running ? 'Saving...' : 'Save all now'}
      </button>
    </Row>
  );
}

function UpdatesSection() {
  const u = useUpdates();
  const [auto, setAuto] = useState(localStorage.getItem('autoUpdates') !== 'off');
  useEffect(() => {
    if (!u.current) void window.music.appVersion().then(() => checkForUpdates(true));
  }, []);
  const busy = u.status === 'checking' || u.status === 'downloading' || u.status === 'installing';
  let line = '';
  if (u.status === 'checking') line = 'Checking...';
  else if (u.status === 'none') line = "You're on the newest version";
  else if (u.status === 'available') line = `Version ${u.version} is available`;
  else if (u.status === 'downloading') line = `Downloading version ${u.version}... ${Math.round(u.percent ?? 0)}%`;
  else if (u.status === 'installing') line = 'Installing, the app will reopen in a moment...';
  else if (u.status === 'error') line = u.error ?? 'Something went wrong';
  return (
    <Section title="Updates" desc={u.current ? `Music Player ${u.current}` : undefined}>
      <div className="flex flex-wrap items-center gap-3">
        <div className={`flex-1 min-w-[180px] ${u.status === 'available' ? 'text-accent font-medium' : u.status === 'error' ? 'text-ink-soft' : 'text-ink-soft'}`}>{line}</div>
        {u.status === 'available' ? (
          <button className="btn-accent" onClick={() => void installUpdate()}>
            <Download className="w-4 h-4" /> Update now
          </button>
        ) : (
          <button className="btn-ghost" onClick={() => void checkForUpdates()} disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Check for updates
          </button>
        )}
      </div>
      {u.status === 'downloading' && (
        <div className="mt-3 h-1.5 rounded-full bg-bg-raised overflow-hidden">
          <div className="h-full bg-accent transition-[width]" style={{ width: `${u.percent ?? 0}%` }} />
        </div>
      )}
      {u.status === 'available' && u.notes && <div className="mt-3 text-[12.5px] text-ink-soft whitespace-pre-wrap max-h-40 overflow-y-auto">{u.notes}</div>}
      <div className="mt-4">
        <Row label="Check automatically" hint="Looks for a new version when the app starts and asks before installing">
          <Switch
            on={auto}
            onChange={(v) => {
              localStorage.setItem('autoUpdates', v ? 'on' : 'off');
              setAuto(v);
            }}
            label="Check for updates automatically"
          />
        </Row>
        {!IS_ANDROID && window.music.uninstall && (
          <Row label="Uninstall Music Player" hint="Removes the app. Your music files stay where they are.">
            <button
              className="btn-ghost"
              onClick={async () => {
                if (await confirmDialog('Uninstall Music Player?', 'The app closes and is removed from this PC. Your music files are not deleted.', 'Uninstall', true))
                  void window.music.uninstall!();
              }}
            >
              <Trash2 className="w-4 h-4" /> Uninstall
            </button>
          </Row>
        )}
      </div>
    </Section>
  );
}
