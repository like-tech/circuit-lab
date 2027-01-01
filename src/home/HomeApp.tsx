import { useEffect, useRef, useState } from 'react';
import { appUrl } from '../lib/base';
import { bytesToBase64, setOpenHandoff } from '../lib/handoff';
import {
  addRecentFile,
  clearRecentFiles,
  loadRecentFiles,
  recentToHandoff,
  removeRecentFile,
  type RecentFile,
  type RecentKind,
} from '../lib/history';

const KIND_LABEL: Record<RecentKind, string> = {
  project: '工程',
  asc: 'LTspice .asc',
  ms14: 'Multisim .ms14',
  cir: 'SPICE 网表',
};

function formatTime(value: number): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value));
  } catch {
    return '';
  }
}

function extension(name: string): string {
  return name.toLowerCase().slice(name.lastIndexOf('.'));
}

export default function HomeApp() {
  const [history, setHistory] = useState<RecentFile[]>(() => loadRecentFiles());
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  function showNotice(text: string) {
    setNotice(text);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 4800);
  }

  function remember(entry: Omit<RecentFile, 'id' | 'savedAt'>) {
    setHistory(addRecentFile(entry));
  }

  async function openFile(file: File) {
    const ext = extension(file.name);
    try {
      if (ext === '.ms14' || ext === '.ms13' || ext === '.ms12') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const base64 = bytesToBase64(bytes);
        remember({ name: file.name, kind: 'ms14', payload: base64 });
        setOpenHandoff({ kind: 'ms14', name: file.name, base64 });
        window.location.href = appUrl('schematic.html');
        return;
      }
      if (ext === '.asc') {
        const text = await file.text();
        remember({ name: file.name, kind: 'asc', payload: text });
        setOpenHandoff({ kind: 'asc', name: file.name, text });
        window.location.href = appUrl('schematic.html');
        return;
      }
      if (ext === '.cjsim' || ext === '.json') {
        const text = await file.text();
        remember({ name: file.name, kind: 'project', payload: text });
        setOpenHandoff({ kind: 'project', name: file.name, text });
        window.location.href = appUrl('schematic.html');
        return;
      }
      if (ext === '.cir' || ext === '.sp' || ext === '.net') {
        const text = await file.text();
        remember({ name: file.name, kind: 'cir', payload: text });
        setOpenHandoff({ kind: 'cir', name: file.name, text });
        window.location.href = appUrl('lab.html');
        return;
      }
      showNotice('支持 .ms14、.asc、.cjsim 和 .cir 文件。');
    } catch (error) {
      showNotice(error instanceof Error ? error.message : String(error));
    }
  }

  function openRecent(entry: RecentFile) {
    setOpenHandoff(recentToHandoff(entry));
    window.location.href = appUrl(entry.kind === 'cir' ? 'lab.html' : 'schematic.html');
  }

  function newSchematic() {
    setOpenHandoff({ kind: 'new' });
    window.location.href = appUrl('schematic.html');
  }

  return (
    <div className="home-shell">
      <header className="home-header">
        <div className="home-brand">
          <img src={appUrl('icon.svg')} alt="" />
          <span>Circuit Lab</span>
        </div>
        <span className="home-local">本地运行 · 文件不上传</span>
      </header>

      <main>
        <section className="home-hero">
          <div className="home-kicker">BROWSER CIRCUIT WORKBENCH</div>
          <h1>画电路，直接开始。</h1>
          <p>导入原理图或新建空白工程，在浏览器里编辑、仿真和查看波形。</p>
          <div className="home-actions">
            <button className="home-primary" type="button" onClick={() => fileInput.current?.click()}>
              导入文件
            </button>
            <button className="home-secondary" type="button" onClick={newSchematic}>
              新建原理图
            </button>
          </div>
        </section>

        <section
          className={`home-dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files[0];
            if (file) void openFile(file);
          }}
          onClick={() => fileInput.current?.click()}
        >
          <div className="home-drop-icon">↓</div>
          <div>
            <strong>拖入文件，或点击选择</strong>
            <span>支持 .ms14 / .ms13 / .ms12、LTspice .asc、Circuit Lab .cjsim、SPICE .cir</span>
          </div>
        </section>

        <section className="home-history">
          <div className="home-section-head">
            <div>
              <div className="home-kicker">RECENT</div>
              <h2>历史文件</h2>
            </div>
            {history.length ? (
              <button
                className="home-text-button"
                type="button"
                onClick={() => {
                  clearRecentFiles();
                  setHistory([]);
                }}
              >
                清空
              </button>
            ) : null}
          </div>
          {history.length ? (
            <div className="recent-list">
              {history.map((entry) => (
                <div className="recent-item" key={entry.id}>
                  <button className="recent-open" type="button" onClick={() => openRecent(entry)}>
                    <span className="recent-kind">{KIND_LABEL[entry.kind]}</span>
                    <span className="recent-name">{entry.name}</span>
                    <span className="recent-time">{formatTime(entry.savedAt)}</span>
                  </button>
                  <button
                    className="recent-delete"
                    type="button"
                    title="从历史中移除"
                    onClick={() => setHistory(removeRecentFile(entry.id))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="home-empty">
              <strong>还没有历史文件</strong>
              <span>导入或保存一个工程后，它会出现在这里。</span>
            </div>
          )}
        </section>
      </main>

      <footer className="home-footer">
        <span>Circuit Lab</span>
        <span>ngspice WASM · React · PWA</span>
      </footer>

      {notice ? <div className="home-toast">{notice}</div> : null}
      <input
        ref={fileInput}
        type="file"
        accept=".ms14,.ms13,.ms12,.asc,.cjsim,.json,.cir,.sp,.net"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void openFile(file);
        }}
      />
    </div>
  );
}
