import { FolderOpen, Heart, ImageMinus, ImagePlus, ListEnd, ListPlus, ListStart, Play, Plus, Trash2 } from 'lucide-react';
import { player } from './player';
import { addToPlaylist, createPlaylist, deleteSongs, getData, isFavorite, removeFromPlaylist, toggleFavorite } from './store';
import { prompt, type MenuItem } from './ui';
import { toast } from './toast';
import { IS_ANDROID } from './platform';

async function changeCover(ids: string[]) {
  const lib = await window.music.setCover(ids);
  if (lib) toast(ids.length === 1 ? 'Cover changed' : `Cover changed for ${ids.length} songs`);
}

export function playlistSubmenu(ids: string[], excludeId?: string): MenuItem[] {
  const lists = getData().playlists.filter((p) => p.id !== excludeId);
  return [
    {
      label: 'New playlist...',
      icon: <Plus />,
      onClick: async () => {
        const name = await prompt('New playlist', '', 'Create');
        if (name) createPlaylist(name, ids);
      },
    },
    ...(lists.length ? [{ separator: true } as MenuItem] : []),
    ...lists.map((p) => ({ label: p.name, onClick: () => addToPlaylist(p.id, ids) })),
  ];
}

export function trackMenu(ids: string[], opts: { playAll?: () => void; playlistId?: string }): MenuItem[] {
  const one = ids.length === 1;
  const items: MenuItem[] = [
    { label: one ? 'Play' : `Play ${ids.length} songs`, icon: <Play />, onClick: opts.playAll ?? (() => player.playList(ids)) },
    { label: 'Play next', icon: <ListStart />, onClick: () => player.playNext(ids) },
    { label: 'Add to queue', icon: <ListEnd />, onClick: () => player.addToQueue(ids) },
    { separator: true },
    { label: 'Add to playlist', icon: <ListPlus />, submenu: playlistSubmenu(ids, opts.playlistId) },
  ];
  if (one) {
    const fav = isFavorite(ids[0]);
    items.splice(4, 0, { label: fav ? 'Remove from Favorites' : 'Add to Favorites', icon: <Heart />, onClick: () => toggleFavorite(ids[0]) });
  } else items.splice(4, 0, { label: 'Add to Favorites', icon: <Heart />, onClick: () => ids.filter((id) => !isFavorite(id)).forEach((id) => toggleFavorite(id, true)) });
  if (opts.playlistId) {
    const pid = opts.playlistId;
    items.push({ label: 'Remove from this playlist', icon: <Trash2 />, danger: true, onClick: () => removeFromPlaylist(pid, ids) });
  }
  items.push({ separator: true });
  items.push({ label: one ? 'Change cover...' : `Change cover of ${ids.length} songs...`, icon: <ImagePlus />, onClick: () => void changeCover(ids) });
  const byId = getData().byId;
  if (ids.some((id) => byId.get(id)?.customArt)) {
    items.push({ label: 'Restore original cover', icon: <ImageMinus />, onClick: () => void window.music.resetCover(ids).then(() => toast('Original cover restored')) });
  }
  if (one && !IS_ANDROID) items.push({ label: 'Show in folder', icon: <FolderOpen />, onClick: () => void window.music.showInFolder(ids[0]) });
  items.push({ label: one ? 'Delete song' : `Delete ${ids.length} songs`, icon: <Trash2 />, danger: true, hint: opts.playlistId || IS_ANDROID ? '' : 'Del', onClick: () => void deleteSongs(ids) });
  return items;
}
