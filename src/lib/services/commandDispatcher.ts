// Deep Command Dispatcher & Unified Shortcut Registry Module
// Menyediakan satu sumber kebenaran (Single Source of Truth) untuk definisi perintah,
// normalisasi keystroke fisik OS Windows/macOS, input suppression, dan eksekusi shortcut.

import { replaySession } from './replay';

function replayShortcutMatch(
  keyOrCode: string | string[],
  shift = false
): (e: KeyboardEvent) => boolean {
  const targets = Array.isArray(keyOrCode) ? keyOrCode : [keyOrCode];
  return (e: KeyboardEvent) =>
    replaySession.getSnapshot().active &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    Boolean(e.shiftKey) === shift &&
    targets.some((t) => e.key === t || e.code === t);
}

export type CommandCategory =
  | 'Navigasi & Simbol'
  | 'Alat Gambar (Drawing Tools)'
  | 'Alat Gambar & Anotasi'
  | 'Bar Replay (Simulasi)'
  | 'Analisis & Indikator'
  | 'Skala & Tampilan Grafik'
  | 'Timeframe Cepat'
  | 'Broker & Eksekusi'
  | 'Sistem & Bantuan';

export interface KeyMatcher {
  ctrlOrMeta?: boolean;
  ctrlOnly?: boolean;
  metaOnly?: boolean;
  alt?: boolean;
  shift?: boolean;
  exactModifiers?: boolean;
  key?: string | string[];
  code?: string | string[];
  customMatch?: (e: KeyboardEvent) => boolean;
}

export type CommandHandler = (e: KeyboardEvent) => boolean | void;

export interface CommandDefinition {
  id: string;
  category: CommandCategory;
  keys: string[];
  desc: string;
  context?: string;
  allowInInput?: boolean;
  match?: KeyMatcher;
  handler?: CommandHandler;
}

/**
 * Memeriksa apakah elemen yang sedang menerima fokus adalah input teks yang dapat diedit
 */
export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof (target as any).tagName !== 'string') return false;
  const el = target as HTMLElement;

  if (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.isContentEditable
  ) {
    return true;
  }

  if (typeof el.closest === 'function') {
    if (
      el.closest('input') ||
      el.closest('textarea') ||
      el.closest('.cm-editor') ||
      el.closest('.monaco-editor') ||
      el.closest('[contenteditable="true"]')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Deep Command Dispatcher Engine
 */
export class CommandDispatcher {
  private commands = new Map<string, CommandDefinition>();
  private handlers = new Map<string, CommandHandler>();

  /**
   * Daftarkan perintah ke dalam registry
   */
  register(cmd: CommandDefinition): () => void {
    this.commands.set(cmd.id, cmd);
    if (cmd.handler) {
      this.handlers.set(cmd.id, cmd.handler);
    }
    return () => {
      this.commands.delete(cmd.id);
      this.handlers.delete(cmd.id);
    };
  }

  /**
   * Mengambil definisi perintah berdasarkan ID
   */
  get(id: string): CommandDefinition | undefined {
    return this.commands.get(id);
  }

  /**
   * Daftarkan handler dinamis untuk perintah tertentu
   */
  bindHandler(id: string, handler: CommandHandler): () => void {
    this.handlers.set(id, handler);
    return () => {
      if (this.handlers.get(id) === handler) {
        this.handlers.delete(id);
      }
    };
  }

  /**
   * Memeriksa apakah handler untuk suatu command ID sudah terdaftar
   */
  hasHandler(id: string): boolean {
    return this.handlers.has(id);
  }

  /**
   * Eksekusi event keyboard
   * Mengembalikan true jika event cocok dengan perintah dan berhasil ditangani
   */
  dispatch(e: KeyboardEvent): boolean {
    const isInput = isEditableElement(e.target);
    const key = (e.key || '').toLowerCase();
    const code = e.code || '';
    const ctrlOrMeta = Boolean(e.ctrlKey || e.metaKey);

    for (const cmd of this.commands.values()) {
      // 1. Cek suppress input element jika allowInInput bernilai false (default)
      if (isInput && !cmd.allowInInput) {
        continue;
      }

      // Jika perintah adalah copy-selected-drawing dan pengguna sedang menyeleksi teks pada dokumen,
      // jangan cegat agar penyalinan teks normal tetap berfungsi.
      if (cmd.id === 'copy-selected-drawing') {
        if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
          const sel = window.getSelection();
          if (sel && sel.toString().trim().length > 0) {
            continue;
          }
        }
      }

      const match = cmd.match;
      if (!match) continue;

      // 2. Cek custom matcher jika didefinisikan
      if (typeof match.customMatch === 'function') {
        if (!match.customMatch(e)) continue;
      } else {
        // 3. Evaluasi modifier keys
        if (match.ctrlOrMeta !== undefined && match.ctrlOrMeta !== ctrlOrMeta) {
          continue;
        }
        if (match.ctrlOnly !== undefined && match.ctrlOnly !== Boolean(e.ctrlKey)) {
          continue;
        }
        if (match.metaOnly !== undefined && match.metaOnly !== Boolean(e.metaKey)) {
          continue;
        }
        if (match.alt !== undefined && match.alt !== Boolean(e.altKey)) {
          continue;
        }
        if (match.shift !== undefined && match.shift !== Boolean(e.shiftKey)) {
          continue;
        }

        // Cek exact modifiers jika diinginkan
        if (match.exactModifiers) {
          const expectCtrl = Boolean(match.ctrlOrMeta || match.ctrlOnly || match.metaOnly);
          if (ctrlOrMeta !== expectCtrl) continue;
          if (Boolean(e.altKey) !== Boolean(match.alt)) continue;
          if (Boolean(e.shiftKey) !== Boolean(match.shift)) continue;
        }

        // 4. Evaluasi Key / Code
        let keyMatched = false;
        if (match.key !== undefined) {
          const keys = Array.isArray(match.key) ? match.key : [match.key];
          keyMatched = keys.some((k) => k.toLowerCase() === key);
        }

        let codeMatched = false;
        if (match.code !== undefined) {
          const codes = Array.isArray(match.code) ? match.code : [match.code];
          codeMatched = codes.includes(code);
        }

        // Jika salah satu key atau code ditentukan, minimal satu harus cocok
        if (match.key !== undefined || match.code !== undefined) {
          if (!keyMatched && !codeMatched) {
            continue;
          }
        }
      }

      // Handler eksekusi
      const handler = this.handlers.get(cmd.id) || cmd.handler;
      if (handler) {
        try {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          if (typeof e.stopPropagation === 'function') e.stopPropagation();
        } catch (_) {}

        handler(e);
        return true;
      }
    }

    return false;
  }

  /**
   * Ambil seluruh perintah yang terdaftar
   */
  getCommands(): CommandDefinition[] {
    return Array.from(this.commands.values());
  }

  /**
   * Kelompokkan perintah berdasarkan kategori
   */
  getCommandsByCategory(): Record<string, CommandDefinition[]> {
    const result: Record<string, CommandDefinition[]> = {};
    for (const cmd of this.commands.values()) {
      if (!result[cmd.category]) {
        result[cmd.category] = [];
      }
      result[cmd.category].push(cmd);
    }
    return result;
  }

  /**
   * Cari perintah berdasarkan teks pencarian
   */
  filterCommands(query: string): CommandDefinition[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.getCommands();

    return this.getCommands().filter((item) => {
      const descMatch = item.desc.toLowerCase().includes(q);
      const categoryMatch = item.category.toLowerCase().includes(q);
      const keyMatch = item.keys.some((k) => k.toLowerCase().includes(q));
      const comboMatch = item.keys.join('+').toLowerCase().includes(q);
      return descMatch || categoryMatch || keyMatch || comboMatch;
    });
  }

  private typeToSearchHandler: ((char: string) => void) | null = null;
  private typeTimeframeHandler: ((digit: string) => void) | null = null;

  /**
   * Daftarkan handler Type-to-Search saat pengguna mengetik huruf langsung di kanvas grafik
   */
  onTypeToSearch(handler: (char: string) => void): () => void {
    this.typeToSearchHandler = handler;
    return () => {
      if (this.typeToSearchHandler === handler) {
        this.typeToSearchHandler = null;
      }
    };
  }

  /**
   * Daftarkan handler Type-Timeframe saat pengguna mengetik digit angka langsung di kanvas grafik
   */
  onTypeTimeframe(handler: (digit: string) => void): () => void {
    this.typeTimeframeHandler = handler;
    return () => {
      if (this.typeTimeframeHandler === handler) {
        this.typeTimeframeHandler = null;
      }
    };
  }

  /**
   * Pasang event listener global di capture-phase pada window
   */
  attachGlobalListener(targetWindow: Window = window): () => void {
    if (!targetWindow || typeof targetWindow.addEventListener !== 'function') {
      return () => {};
    }

    const handler = (e: KeyboardEvent) => {
      const isInput = isEditableElement(e.target);

      // Jika fokus berada pada input teks atau editor yang dapat diedit,
      // jangan mengintersepsi ketikan kanvas; teruskan langsung ke dispatch
      if (isInput) {
        this.dispatch(e);
        return;
      }

      // Saat fokus berada di kanvas grafik (bukan elemen teks) dan tanpa modifier Ctrl/Meta/Alt:
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const key = e.key;

        // 1. Timeframe Quick Input Guard:
        // Pengetikan digit angka (0-9) di kanvas membuka bilah TimeframeQuickBar,
        // dan TIDAK PERNAH memicu Type-to-Search (pencarian simbol).
        if (key && key.length === 1 && /^[0-9]$/.test(key)) {
          try {
            if (typeof e.preventDefault === 'function') e.preventDefault();
            if (typeof e.stopPropagation === 'function') e.stopPropagation();
          } catch (_) {}

          if (this.typeTimeframeHandler) {
            this.typeTimeframeHandler(key);
          }
          return;
        }

        // 2. Evaluasi perintah shortcut aktif di kanvas terlebih dahulu
        // (misalnya: 'Shift+H' untuk Hand-Pull, 'F' untuk Fit-Chart, dsb.)
        if (this.dispatch(e)) {
          return;
        }

        // 3. Type-to-Search Canvas Guard:
        // Pengetikan huruf alfabet (a-zA-Z) tunggal yang tidak dipetakan sebagai aksi kanvas aktif
        // langsung membuka modal pencarian simbol instrumen.
        if (key && key.length === 1 && /^[a-zA-Z]$/.test(key)) {
          if (this.typeToSearchHandler) {
            try {
              if (typeof e.preventDefault === 'function') e.preventDefault();
              if (typeof e.stopPropagation === 'function') e.stopPropagation();
            } catch (_) {}
            this.typeToSearchHandler(key.toUpperCase());
            return;
          }
        }

        return;
      }

      this.dispatch(e);
    };

    targetWindow.addEventListener('keydown', handler, true);
    return () => {
      targetWindow.removeEventListener('keydown', handler, true);
    };
  }
}

/**
 * Inisialisasi daftar perintah bawaan terminal Trawangan (30+ perintah terstandarisasi)
 */
export const DEFAULT_COMMANDS: CommandDefinition[] = [
    // --- Navigasi & Simbol ---
    {
      id: 'search-symbol',
      category: 'Navigasi & Simbol',
      keys: ['Ctrl', 'K'],
      desc: 'Buka modal pencarian simbol instrumen atau ketik langsung di keyboard',
      allowInInput: true,
      match: { ctrlOrMeta: true, key: 'k', code: 'KeyK' },
    },
    {
      id: 'toggle-watchlist',
      category: 'Navigasi & Simbol',
      keys: ['Alt', 'W'],
      desc: 'Buka atau sembunyikan panel daftar pantau (Watchlist)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'w', code: 'KeyW' },
    },
    {
      id: 'toggle-objects-tree',
      category: 'Navigasi & Simbol',
      keys: ['Alt', 'O'],
      desc: 'Buka atau sembunyikan panel Object Tree & Lapisan Indikator',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'o', code: 'KeyO' },
    },
    {
      id: 'toggle-alerts-dock',
      category: 'Navigasi & Simbol',
      keys: ['Alt', 'Shift', 'A'],
      desc: 'Buka atau sembunyikan tab Price Alerts di Right Dock',
      allowInInput: false,
      match: { alt: true, shift: true, ctrlOrMeta: false, key: 'a', code: 'KeyA' },
    },
    {
      id: 'toggle-datawindow-dock',
      category: 'Navigasi & Simbol',
      keys: ['Alt', 'D'],
      desc: 'Buka atau sembunyikan tab Data Window Inspector di Right Dock',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'd', code: 'KeyD' },
    },
    {
      id: 'toggle-events-dock',
      category: 'Navigasi & Simbol',
      keys: ['Alt', 'C'],
      desc: 'Buka atau sembunyikan tab Events & Kalender Makroekonomi di Right Dock',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'c', code: 'KeyC' },
    },
    {
      id: 'toggle-right-dock-hider',
      category: 'Navigasi & Simbol',
      keys: ['Alt', '\\'],
      desc: 'Sembunyikan atau tampilkan panel Right Dock secara keseluruhan',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: '\\', code: 'Backslash' },
    },
    {
      id: 'new-chart-tab',
      category: 'Navigasi & Simbol',
      keys: ['Ctrl', 'T'],
      desc: 'Tambah Chart Tab baru dan buka pencarian simbol',
      allowInInput: false,
      match: { ctrlOrMeta: true, alt: false, shift: false, key: 't', code: 'KeyT' },
    },
    {
      id: 'close-chart-tab',
      category: 'Navigasi & Simbol',
      keys: ['Ctrl', 'W'],
      desc: 'Tutup Chart Tab aktif (minimal 1 tab tetap terbuka)',
      allowInInput: false,
      match: { ctrlOrMeta: true, alt: false, shift: false, key: 'w', code: 'KeyW' },
    },
    {
      id: 'next-chart-tab',
      category: 'Navigasi & Simbol',
      keys: ['Ctrl', 'Tab'],
      desc: 'Pindah ke Chart Tab berikutnya (Ctrl+Tab atau Ctrl+PageDown)',
      allowInInput: true,
      match: {
        customMatch: (e) =>
          Boolean(
            (e.ctrlKey || e.metaKey) &&
              !e.altKey &&
              !e.shiftKey &&
              (e.key === 'Tab' || e.code === 'Tab' || e.key === 'PageDown' || e.code === 'PageDown')
          ),
      },
    },
    {
      id: 'prev-chart-tab',
      category: 'Navigasi & Simbol',
      keys: ['Ctrl', 'Shift', 'Tab'],
      desc: 'Pindah ke Chart Tab sebelumnya (Ctrl+Shift+Tab atau Ctrl+PageUp)',
      allowInInput: true,
      match: {
        customMatch: (e) =>
          Boolean(
            (e.ctrlKey || e.metaKey) &&
              !e.altKey &&
              ((e.shiftKey && (e.key === 'Tab' || e.code === 'Tab')) ||
                (!e.shiftKey && (e.key === 'PageUp' || e.code === 'PageUp')))
          ),
      },
    },
    ...([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) => ({
      id: `jump-chart-tab-${n}`,
      category: 'Navigasi & Simbol' as CommandCategory,
      keys: ['Alt', String(n)],
      desc: n === 9 ? 'Lompat ke Chart Tab terakhir' : `Lompat langsung ke Chart Tab ke-${n}`,
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: String(n), code: `Digit${n}` },
    })),
    {
      id: 'prev-chart-cell',
      category: 'Navigasi & Simbol',
      keys: ['Alt', '['],
      desc: 'Pindah fokus ke sel grafik sebelumnya di mode Multi-Chart',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: '[', code: 'BracketLeft' },
    },
    {
      id: 'next-chart-cell',
      category: 'Navigasi & Simbol',
      keys: ['Alt', ']'],
      desc: 'Pindah fokus ke sel grafik berikutnya di mode Multi-Chart',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: ']', code: 'BracketRight' },
    },
    {
      id: 'next-symbol',
      category: 'Navigasi & Simbol',
      keys: ['Alt', '↓'],
      desc: 'Beralih ke simbol berikutnya pada daftar pantau',
      match: { alt: true, ctrlOrMeta: false, key: 'arrowdown', code: 'ArrowDown' },
    },
    {
      id: 'prev-symbol',
      category: 'Navigasi & Simbol',
      keys: ['Alt', '↑'],
      desc: 'Beralih ke simbol sebelumnya pada daftar pantau',
      match: { alt: true, ctrlOrMeta: false, key: 'arrowup', code: 'ArrowUp' },
    },
    {
      id: 'nav-watchlist-space',
      category: 'Navigasi & Simbol',
      keys: ['Space'],
      desc: 'Koin berikutnya (Space) atau koin sebelumnya (Shift+Space)',
      match: {
        customMatch: (e) =>
          !replaySession.getSnapshot().active &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          (e.code === 'Space' || e.key === ' '),
      },
    },
    {
      id: 'cancel-action',
      category: 'Navigasi & Simbol',
      keys: ['Esc'],
      desc: 'Batalkan alat gambar aktif, hilangkan seleksi, atau tutup jendela modal',
      match: { key: 'escape', code: 'Escape' },
    },

    // --- Alat Gambar (Drawing Tools) ---
    {
      id: 'toggle-gesture-mode',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Shift', 'D'],
      desc: 'Beralih antara Mode Gambar Gestur (Gesture Draw Mode) dan Kursor',
      match: {
        shift: true,
        ctrlOrMeta: false,
        alt: false,
        key: ['d', 'D'],
        code: 'KeyD',
      },
    },
    {
      id: 'transient-gesture-hold',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['~'],
      desc: 'Tahan tombol ~ sambil menggores mouse untuk menggambar gestur secara instan (Transient Hold)',
      match: {
        customMatch: (e) =>
          !isEditableElement(e.target) &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          (e.key === '`' || e.code === 'Backquote' || e.key === '~'),
      },
    },
    {
      id: 'toggle-left-toolbar',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'T'],
      desc: 'Buka atau sembunyikan bilah alat gambar kiri (Left Drawing Toolbar)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 't', code: 'KeyT' },
    },
    {
      id: 'toggle-favorites-bar',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'Shift', 'F'],
      desc: 'Tampilkan atau sembunyikan Bilah Alat Favorit melayang (Floating Favorites Bar)',
      match: { alt: true, shift: true, ctrlOrMeta: false, exactModifiers: true, key: 'f', code: 'KeyF' },
    },
    {
      id: 'draw-handpull',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Shift', 'H'],
      desc: 'Beralih antara Mode Hand-Pull (Tangan Geser Grafik) dan Kursor',
      match: {
        // Shift+H dipilih agar tombol H tunggal tetap memicu Type-to-Search simbol
        customMatch: (e) =>
          !isEditableElement(e.target) &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          e.shiftKey &&
          (e.key === 'h' || e.key === 'H' || e.code === 'KeyH'),
      },
    },
    {
      id: 'draw-hline',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'H'],
      desc: 'Aktifkan alat Garis Horizontal (Horizontal Line)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'h', code: 'KeyH' },
    },
    {
      id: 'draw-vline',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'V'],
      desc: 'Aktifkan alat Garis Vertikal (Vertical Line)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'v', code: 'KeyV' },
    },
    {
      id: 'draw-position',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'R'],
      desc: 'Aktifkan alat Kalkulasi Posisi Long / Short (Risk / Reward)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'r', code: 'KeyR' },
    },
    {
      id: 'open-import-plan',
      category: 'Alat Gambar & Anotasi',
      keys: ['Ctrl', 'Shift', 'P'],
      desc: 'Buka tab Trade Plan di panel kanan (Form, Teks & Riwayat)',
      allowInInput: false,
      match: { ctrlOrMeta: true, shift: true, key: 'p', code: 'KeyP' },
    },
    {
      id: 'commit-trade-plan',
      category: 'Alat Gambar & Anotasi',
      keys: ['Ctrl', 'Enter'],
      desc: 'Terapkan perubahan atau proyeksikan Trade Plan aktif',
      allowInInput: true,
      match: {
        customMatch: (e) =>
          Boolean(
            (e.ctrlKey || e.metaKey) &&
              !e.altKey &&
              !e.shiftKey &&
              (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
          ),
      },
    },
    {
      id: 'draw-fibonacci',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'F'],
      desc: 'Aktifkan alat Retracement Fibonacci',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'f', code: 'KeyF' },
    },
    {
      id: 'draw-measure',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'M'],
      desc: 'Aktifkan alat Penggaris / Jarak Bar (Measure Tool)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'm', code: 'KeyM' },
    },
    {
      id: 'draw-box',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'B'],
      desc: 'Aktifkan alat Kotak Area (Box / Rectangle Area)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'b', code: 'KeyB' },
    },
    {
      id: 'create-alert-cursor',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'A'],
      desc: 'Buat Price Alert pada harga posisi kursor saat ini',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'a', code: 'KeyA' },
    },
    {
      id: 'draw-undo',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Ctrl', 'Z'],
      desc: 'Urungkan (Undo) perubahan gambar terakhir',
      allowInInput: false,
      match: { ctrlOrMeta: true, shift: false, key: 'z', code: 'KeyZ' },
    },
    {
      id: 'draw-redo',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Ctrl', 'Y'],
      desc: 'Ulangi (Redo) perubahan gambar yang diurungkan',
      allowInInput: false,
      match: {
        customMatch: (e) =>
          Boolean((e.ctrlKey || e.metaKey) && (e.key?.toLowerCase() === 'y' || (e.shiftKey && e.key?.toLowerCase() === 'z'))),
      },
    },
    {
      id: 'draw-delete',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Del', 'Backspace'],
      desc: 'Hapus objek gambar yang sedang dipilih',
      allowInInput: false,
      match: {
        customMatch: (e) =>
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          (e.key === 'Delete' || e.key === 'Backspace' || e.code === 'Delete' || e.code === 'Backspace'),
      },
    },
    {
      id: 'copy-selected-drawing',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Ctrl', 'C'],
      desc: 'Salin objek gambar yang sedang dipilih ke clipboard (Copy)',
      allowInInput: false,
      match: { ctrlOrMeta: true, alt: false, shift: false, key: 'c', code: 'KeyC' },
    },
    {
      id: 'paste-drawing',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Ctrl', 'V'],
      desc: 'Tempel objek gambar dari clipboard ke grafik (Paste)',
      allowInInput: false,
      match: { ctrlOrMeta: true, alt: false, shift: false, key: 'v', code: 'KeyV' },
    },
    {
      id: 'duplicate-selected-drawing',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Ctrl', 'D'],
      desc: 'Duplikasi objek gambar yang sedang dipilih (Clone / Duplicate)',
      allowInInput: false,
      match: { ctrlOrMeta: true, alt: false, shift: false, key: 'd', code: 'KeyD' },
    },
    {
      id: 'toggle-hide-drawings',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'K'],
      desc: 'Sembunyikan atau tampilkan seluruh objek gambar pada chart',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'k', code: 'KeyK' },
    },
    {
      id: 'toggle-lock-drawings',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Alt', 'L'],
      desc: 'Kunci atau buka kunci seluruh objek gambar untuk mencegah pergeseran tidak sengaja',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'l', code: 'KeyL' },
    },
    {
      id: 'clear-all-drawings',
      category: 'Alat Gambar (Drawing Tools)',
      keys: ['Ctrl', 'Del'],
      desc: 'Hapus seluruh objek gambar pada simbol aktif',
      allowInInput: false,
      match: {
        customMatch: (e) =>
          Boolean((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'Delete' || e.code === 'Delete' || e.key === 'Backspace')),
      },
    },

    // --- Bar Replay (Simulasi) ---
    {
      id: 'replay-toggle',
      category: 'Bar Replay (Simulasi)',
      keys: ['Shift', 'R'],
      desc: 'Aktifkan atau keluar dari mode simulasi Bar Replay',
      match: { shift: true, ctrlOrMeta: false, alt: false, key: 'r', code: 'KeyR' },
    },
    {
      id: 'replay-play-pause',
      category: 'Bar Replay (Simulasi)',
      keys: ['Space'],
      desc: 'Mulai atau jeda putaran otomatis simulasi lilin harga (saat Replay aktif)',
      allowInInput: false,
      match: { customMatch: replayShortcutMatch(['Space', ' '], false) },
    },
    {
      id: 'replay-step-forward',
      category: 'Bar Replay (Simulasi)',
      keys: ['→'],
      desc: 'Maju 1 bar simulasi ke depan',
      allowInInput: false,
      match: { customMatch: replayShortcutMatch('ArrowRight', false) },
    },
    {
      id: 'replay-step-backward',
      category: 'Bar Replay (Simulasi)',
      keys: ['←'],
      desc: 'Mundur 1 bar simulasi ke belakang (potong ulang 1 lilin)',
      allowInInput: false,
      match: { customMatch: replayShortcutMatch('ArrowLeft', false) },
    },
    {
      id: 'replay-fast-forward',
      category: 'Bar Replay (Simulasi)',
      keys: ['Shift', '→'],
      desc: 'Lompat maju 10 bar simulasi ke depan',
      allowInInput: false,
      match: { customMatch: replayShortcutMatch('ArrowRight', true) },
    },
    {
      id: 'replay-fast-backward',
      category: 'Bar Replay (Simulasi)',
      keys: ['Shift', '←'],
      desc: 'Lompat mundur 10 bar simulasi ke belakang',
      allowInInput: false,
      match: { customMatch: replayShortcutMatch('ArrowLeft', true) },
    },

    // --- Analisis & Indikator ---
    {
      id: 'open-indicators',
      category: 'Analisis & Indikator',
      keys: ['/'],
      desc: 'Buka modal katalog indikator teknikal & strategi',
      match: {
        customMatch: (e) =>
          !isEditableElement(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '/' || e.code === 'Slash'),
      },
    },
    {
      id: 'open-indicators-ctrl-i',
      category: 'Analisis & Indikator',
      keys: ['Ctrl', 'I'],
      desc: 'Pintasan alternatif untuk membuka katalog indikator',
      allowInInput: true,
      match: { ctrlOrMeta: true, key: 'i', code: 'KeyI' },
    },
    {
      id: 'toggle-pine-editor',
      category: 'Analisis & Indikator',
      keys: ['Alt', 'E'],
      desc: 'Buka atau tutup Pine Script IDE / Editor Strategi',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'e', code: 'KeyE' },
    },
    {
      id: 'toggle-hide-indicators',
      category: 'Analisis & Indikator',
      keys: ['Alt', 'J'],
      desc: 'Sembunyikan atau tampilkan kembali seluruh indikator pada chart aktif',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'j', code: 'KeyJ' },
    },

    // --- Skala & Tampilan Grafik ---
    {
      id: 'fit-chart-z',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'Z'],
      desc: 'Reset skala & pas kanvas grafik (Auto Fit)',
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'z', code: 'KeyZ' },
    },
    {
      id: 'fit-chart-f',
      category: 'Skala & Tampilan Grafik',
      keys: ['F'],
      desc: 'Pintasan cepat fit grafik ke viewport',
      match: { ctrlOrMeta: false, alt: false, shift: false, key: 'f', code: 'KeyF' },
    },
    {
      id: 'toggle-scale-price-only',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'P'],
      desc: 'Aktifkan/matikan mode Skala Harga Saja (anti-gepeng indikator)',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'p', code: 'KeyP' },
    },
    {
      id: 'invert-price-scale',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'I'],
      desc: 'Balikkan orientasi skala harga vertikal (Invert Scale)',
      allowInInput: false,
      match: { alt: true, shift: false, ctrlOrMeta: false, key: 'i', code: 'KeyI' },
    },
    {
      id: 'cycle-price-style',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'Y'],
      desc: 'Siklus gaya lilin grafik (Candles -> Heikin-Ashi -> Bars -> Line -> Area -> Baseline)',
      allowInInput: false,
      match: {
        alt: true,
        shift: false,
        ctrlOrMeta: false,
        key: ['y', 's'],
        code: ['KeyY', 'KeyS'],
      },
    },
    {
      id: 'cycle-range-preset',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'G'],
      desc: 'Siklus rentang waktu terlihat grafik (1D -> 5D -> 1M -> 3M -> 6M -> YTD -> 1Y -> ALL)',
      allowInInput: false,
      match: {
        alt: true,
        shift: false,
        ctrlOrMeta: false,
        key: ['g', 'G'],
        code: ['KeyG'],
      },
    },
    {
      id: 'scroll-to-realtime',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'Shift', '→'],
      desc: 'Gulir grafik langsung ke lilin terbaru (Realtime)',
      allowInInput: false,
      match: { alt: true, shift: true, ctrlOrMeta: false, key: 'arrowright', code: 'ArrowRight' },
    },
    {
      id: 'toggle-alert-lines',
      category: 'Skala & Tampilan Grafik',
      keys: ['Alt', 'Shift', 'H'],
      desc: 'Tampilkan atau sembunyikan garis Price Alert di grafik (notifikasi tetap aktif)',
      allowInInput: false,
      match: { alt: true, shift: true, ctrlOrMeta: false, key: 'h', code: 'KeyH' },
    },

    // --- Timeframe Cepat ---
    {
      id: 'prev-favorite-timeframe',
      category: 'Timeframe Cepat',
      keys: ['['],
      desc: 'Beralih ke timeframe favorit sebelumnya',
      allowInInput: false,
      match: { ctrlOrMeta: false, alt: false, shift: false, key: '[', code: 'BracketLeft' },
    },
    {
      id: 'next-favorite-timeframe',
      category: 'Timeframe Cepat',
      keys: [']'],
      desc: 'Beralih ke timeframe favorit berikutnya',
      allowInInput: false,
      match: { ctrlOrMeta: false, alt: false, shift: false, key: ']', code: 'BracketRight' },
    },
    {
      id: 'tf-quick',
      category: 'Timeframe Cepat',
      keys: ['0-9'],
      desc: 'Buka bilah Timeframe Cepat dengan mengetik angka di kanvas (contoh: 15, 60, 1D)',
    },

    // --- Sistem & Bantuan ---
    {
      id: 'toggle-console',
      category: 'Sistem & Bantuan',
      keys: ['Ctrl', '`'],
      desc: 'Buka atau tutup laci Terminal Diagnostics & Log Sistem',
      allowInInput: true,
      match: { ctrlOrMeta: true, key: '`', code: 'Backquote' },
    },
    {
      id: 'open-settings',
      category: 'Sistem & Bantuan',
      keys: ['Ctrl', ','],
      desc: 'Buka jendela pengaturan aplikasi dan preferensi visual',
      allowInInput: true,
      match: { ctrlOrMeta: true, key: ',', code: 'Comma' },
    },
    {
      id: 'help-cheatsheet-f1',
      category: 'Sistem & Bantuan',
      keys: ['F1'],
      desc: 'Buka panduan glosarium lengkap pintasan keyboard',
      allowInInput: true,
      match: { key: 'f1', code: 'F1' },
    },
    {
      id: 'help-cheatsheet-question',
      category: 'Sistem & Bantuan',
      keys: ['?'],
      desc: 'Buka panduan glosarium keyboard saat tidak berada di input',
      match: {
        customMatch: (e) =>
          !isEditableElement(e.target) && (e.key === '?' || (e.shiftKey && e.code === 'Slash')),
      },
    },
    {
      id: 'fullscreen-toggle',
      category: 'Sistem & Bantuan',
      keys: ['F11'],
      desc: 'Beralih ke mode layar penuh (Full Screen)',
      allowInInput: true,
      match: {
        customMatch: (e) =>
          e.code === 'F11' ||
          e.key?.toLowerCase() === 'f11' ||
          (!isEditableElement(e.target) && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key?.toLowerCase() === 'f'),
      },
    },
    {
      id: 'quick-snapshot-copy',
      category: 'Sistem & Bantuan',
      keys: ['Ctrl', 'Shift', 'S'],
      desc: 'Salin snapshot grafik bermerek ke clipboard',
      allowInInput: false,
      match: {
        ctrlOrMeta: true,
        shift: true,
        key: 's',
        code: 'KeyS',
      },
    },
    // ─── Broker & Eksekusi (Opt-In Execution Bridge) ───
    {
      id: 'toggle-order-tab',
      category: 'Broker & Eksekusi',
      keys: ['Alt', 'Shift', 'O'],
      desc: 'Buka atau tutup tab Order Manual di panel kanan (saat Execution Bridge aktif)',
      allowInInput: true,
      match: { alt: true, shift: true, exactModifiers: true, key: 'o', code: 'KeyO' },
    },
    {
      id: 'toggle-bottom-trading-drawer',
      category: 'Broker & Eksekusi',
      keys: ['Alt', 'Shift', 'P'],
      desc: 'Buka atau lipat Bottom Trading Drawer (Posisi, Pending Order, Riwayat)',
      allowInInput: true,
      match: { alt: true, shift: true, exactModifiers: true, key: 'p', code: 'KeyP' },
    },
    {
      id: 'toggle-broker-chart-lines',
      category: 'Broker & Eksekusi',
      keys: ['Alt', 'Shift', 'L'],
      desc: 'Tampilkan atau sembunyikan Garis Trading (Entry, SL, TP, Pending) di grafik',
      allowInInput: true,
      match: { alt: true, shift: true, exactModifiers: true, key: 'l', code: 'KeyL' },
    },
    {
      id: 'toggle-floating-quick-trade',
      category: 'Broker & Eksekusi',
      keys: ['Alt', 'Shift', 'Q'],
      desc: 'Tampilkan atau sembunyikan Floating Quick Buy/Sell Bar di grafik',
      allowInInput: true,
      match: { alt: true, shift: true, exactModifiers: true, key: 'q', code: 'KeyQ' },
    },
    {
      id: 'open-broker-settings',
      category: 'Broker & Eksekusi',
      keys: ['Alt', 'Shift', 'B'],
      desc: 'Buka Pengaturan Broker & Execution Bridge',
      allowInInput: true,
      match: { alt: true, shift: true, exactModifiers: true, key: 'b', code: 'KeyB' },
    },
  ];

export function createDefaultCommandDispatcher(): CommandDispatcher {
  const dispatcher = new CommandDispatcher();

  for (const cmd of DEFAULT_COMMANDS) {
    dispatcher.register(cmd);
  }

  return dispatcher;
}

/**
 * Singleton default command dispatcher
 */
export const commandDispatcher = createDefaultCommandDispatcher();

/**
 * Mengambil kombinasi tombol shortcut dari registry berdasarkan ID perintah.
 * Mengembalikan undefined jika perintah tidak ditemukan atau tidak memiliki shortcut.
 */
export function getCommandKeys(commandId: string): string[] | undefined {
  const keys = commandDispatcher.get(commandId)?.keys;
  return keys && keys.length > 0 ? [...keys] : undefined;
}

export type ShortcutItem = CommandDefinition;

/**
 * Glosarium lengkap pintasan keyboard terminal Trawangan.
 * Terikat langsung ke singleton commandDispatcher.
 */
export const SHORTCUT_GLOSSARY: ShortcutItem[] = commandDispatcher.getCommands();

/**
 * Filter shortcut berdasarkan query pencarian (mencocokkan keys, deskripsi, atau kategori).
 */
export function filterShortcuts(query: string): ShortcutItem[] {
  return commandDispatcher.filterCommands(query);
}

/**
 * Mengelompokkan item shortcut berdasarkan nama kategori.
 */
export function getShortcutsByCategory(): Record<string, ShortcutItem[]> {
  return commandDispatcher.getCommandsByCategory();
}

