import { useCallback, useEffect, useRef, useState } from 'react';
import { BarPills } from './components/BarPills.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { ExportSheet } from './components/ExportSheet.tsx';
import { InstallBanner } from './components/InstallBanner.tsx';
import { LibraryPage } from './components/LibraryPage.tsx';
import { Nav, type Tab } from './components/Nav.tsx';
import { SetupPage } from './components/SetupPage.tsx';
import { TempoBlock } from './components/TempoBlock.tsx';
import { TempoPage } from './components/TempoPage.tsx';
import { Transport } from './components/Transport.tsx';
import { Waveform } from './components/Waveform.tsx';
import { useInstallPrompt } from './hooks/useInstallPrompt.ts';
import { player, useStore } from './state/store.ts';

type WakeLockLike = { release: () => Promise<void> };
type WakeLockNavigator = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockLike> };
};

export default function App() {
  const hasAudio = useStore((s) => s.channels !== null);
  const fileName = useStore((s) => s.fileName);
  const loading = useStore((s) => s.loading);
  const playing = useStore((s) => s.playing);
  const error = useStore((s) => s.error);
  const notice = useStore((s) => s.notice);
  const hydrate = useStore((s) => s.hydrate);
  const loadFile = useStore((s) => s.loadFile);
  const dismiss = useStore((s) => s.dismiss);
  const togglePlay = useStore((s) => s.togglePlay);

  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [tab, setTab] = useState<Tab>('loop');
  const [exportOpen, setExportOpen] = useState(false);
  const install = useInstallPrompt();

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const openPicker = useCallback(() => {
    setExportOpen(false);
    inputRef.current?.click();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (exportOpen) return; // the sheet owns the keyboard
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (event.code === 'Space') {
        event.preventDefault();
        togglePlay();
      } else if (event.code === 'ArrowLeft') {
        event.preventDefault();
        useStore.getState().nudge(-0.25);
      } else if (event.code === 'ArrowRight') {
        event.preventDefault();
        useStore.getState().nudge(0.25);
      } else if (event.key === '[') {
        useStore.getState().halve();
      } else if (event.key === ']') {
        useStore.getState().double();
      } else if (event.key === 'Escape' && useStore.getState().playing) {
        useStore.getState().togglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exportOpen, togglePlay]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !('MediaMetadata' in window)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: fileName ?? 'mobloop' });
      navigator.mediaSession.setActionHandler('play', () => {
        if (!useStore.getState().playing) useStore.getState().togglePlay();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (useStore.getState().playing) useStore.getState().togglePlay();
      });
    } catch {
      /* unsupported */
    }
  }, [fileName]);

  // Returning from a phone call or a locked screen can leave the context
  // suspended and a source still scheduled. Reconcile both directions.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!useStore.getState().playing) {
        player.hardStop();
        return;
      }
      if (player.context().state === 'running') return;
      void player.unlock().then(() => {
        if (player.context().state === 'running') return;
        player.stop();
        useStore.setState({ playing: false });
      });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const holder: { lock: WakeLockLike | null } = { lock: null };
    let cancelled = false;

    const acquire = async () => {
      try {
        const manager = (navigator as WakeLockNavigator).wakeLock;
        const acquired = await manager?.request('screen');
        if (cancelled) {
          void acquired?.release();
          return;
        }
        holder.lock = acquired ?? null;
      } catch {
        /* not supported or denied */
      }
    };

    void acquire();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !holder.lock) void acquire();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void holder.lock?.release();
    };
  }, [playing]);

  return (
    <div
      className={`app${hasAudio ? '' : ' app--empty'}${dragging ? ' dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) void loadFile(file);
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="audio/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadFile(file);
          event.target.value = '';
        }}
      />

      {!hasAudio ? (
        <EmptyState onPick={openPicker} busy={loading} />
      ) : (
        <>
          <header className="header">
            <div className="file-chip">
              <button type="button" className="file-open" onClick={openPicker} title={fileName ?? ''}>
                {fileName ?? 'audio'}
              </button>
              <button
                type="button"
                className="file-lib"
                onClick={() => setTab('library')}
                aria-label="Saved loops"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </div>
          </header>

          {install.visible && (
            <InstallBanner
              ios={install.ios}
              canInstall={install.canInstall}
              onInstall={() => void install.install()}
              onDismiss={install.dismiss}
            />
          )}

          {tab === 'loop' && (
            <>
              <main className="main">
                <Waveform />
                <BarPills />
              </main>
              <TempoBlock />
            </>
          )}
          {tab === 'tempo' && <TempoPage />}
          {tab === 'library' && <LibraryPage />}
          {tab === 'setup' && <SetupPage onPick={openPicker} />}

          <Transport onExport={() => setExportOpen(true)} />
          <Nav tab={tab} onChange={setTab} />
        </>
      )}

      {exportOpen && <ExportSheet onClose={() => setExportOpen(false)} />}

      {(error || notice) && (
        <button type="button" className={error ? 'toast bad' : 'toast'} onClick={dismiss}>
          {error ?? notice}
        </button>
      )}
    </div>
  );
}
