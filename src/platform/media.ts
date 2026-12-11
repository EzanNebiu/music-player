// Connects the player to Android's playback notification, lock screen, Bluetooth / headset buttons and
// pausing when headphones disconnect (through PlaybackService). The sound plays in the page; this keeps both sides in step.
import { player } from '../lib/player';
import { toast } from '../lib/toast';
import { isFavorite, subscribeData, toggleFavorite } from '../lib/store';
import { Native } from './android';

let sent = '';

function push(force = false) {
  const t = player.current;
  const s = player.state;
  if (!t) return;
  const msg = {
    id: t.id,
    title: t.title,
    artist: t.artist === 'Unknown Artist' ? '' : t.artist,
    album: t.album === 'Unknown Album' ? '' : t.album,
    hasArt: !!t.hasArt,
    favorite: isFavorite(t.id),
    artV: String(t.artV ?? ''),
    playing: s.isPlaying,
    position: player.audio.currentTime || s.position || 0,
    duration: s.duration || t.duration || 0,
  };
  // Position is only sent on play / pause / seek; Android moves the notification's progress bar itself.
  const key = JSON.stringify({ ...msg, position: 0 });
  if (!force && key === sent) return;
  sent = key;
  void Native.nowPlaying(msg);
}

export function installMediaBridge() {
  player.subscribe(() => push());
  // ♥ changed in the app: update the notification's heart.
  subscribeData(() => push());
  player.audio.addEventListener('seeked', () => push(true));
  player.audio.addEventListener('loadedmetadata', () => push(true));
  player.audio.addEventListener('playing', () => push(true));

  void Native.addListener('media', (e) => {
    switch (e.action) {
      case 'play':
        player.play();
        break;
      case 'pause':
        if (player.state.isPlaying) {
          player.pause();
          if (e.reason === 'noisy') toast('Headphones disconnected — paused');
        }
        break;
      case 'next':
        player.next();
        break;
      case 'previous':
        player.previous();
        break;
      case 'favorite': {
        const id = player.current?.id;
        if (id) toggleFavorite(id);
        push(true);
        break;
      }
      case 'seek':
        if (e.position != null) player.seek(e.position);
        break;
      case 'forward':
        player.seek(player.audio.currentTime + 10);
        break;
      case 'rewind':
        player.seek(player.audio.currentTime - 10);
        break;
    }
  });
}
