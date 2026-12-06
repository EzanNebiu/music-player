/** Which shell the app runs in: the Windows app (Electron) or the Android app (Capacitor). */
export const IS_ANDROID = !!(window as any).Capacitor?.isNativePlatform?.() && (window as any).Capacitor?.getPlatform?.() === 'android';

/**
 * Base URL for songs and pictures. Windows: the app's own mp:// protocol. Android: the same paths,
 * served by the app at https://localhost/mp/.
 */
export const MP = IS_ANDROID ? 'https://localhost/mp/' : 'mp://';
