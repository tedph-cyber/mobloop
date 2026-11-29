import { useCallback, useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'mobloop:install-dismissed';

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
}

function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return true;
  // iPadOS 13+ reports a desktop UA, but still has a touch screen
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
}

export interface InstallPrompt {
  visible: boolean;
  ios: boolean;
  canInstall: boolean;
  install: () => Promise<void>;
  dismiss: () => void;
}

/**
 * Listens once, app-wide: `beforeinstallprompt` fires early, so the listener has
 * to exist before the banner is on screen. iOS never fires it, so there we show
 * the Share-sheet hint instead.
 */
export function useInstallPrompt(): InstallPrompt {
  const [event, setEvent] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      /* storage blocked: show it anyway */
    }

    if (isIOS()) {
      setIos(true);
      setVisible(true);
    }

    const onPrompt = (incoming: Event) => {
      incoming.preventDefault();
      setEvent(incoming as InstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => {
      setVisible(false);
      try {
        window.localStorage.setItem(DISMISS_KEY, '1');
      } catch {
        /* ignore */
      }
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const remember = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  }, []);

  const dismiss = useCallback(() => {
    setVisible(false);
    remember();
  }, [remember]);

  const install = useCallback(async () => {
    if (!event) return;
    try {
      await event.prompt();
      await event.userChoice;
    } catch {
      /* the browser declined; nothing to report */
    }
    dismiss();
  }, [event, dismiss]);

  return { visible, ios, canInstall: event !== null, install, dismiss };
}
