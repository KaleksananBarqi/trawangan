<script lang="ts">
  import {
    X,
    BookOpen,
    Download,
    Copy,
    Check,
    AlertTriangle,
    Terminal,
    Wifi,
    Search,
    ShieldCheck,
  } from '@lucide/svelte';
  import { tr } from '../i18n';
  import { tooltip } from '../services/tooltipService';
  import {
    buildMt5WebRequestUrl,
    downloadMt5ExpertAdvisorFile,
    extractMt5PortFromEndpoint,
  } from '../services/brokerBridgeService';

  interface Props {
    isOpen: boolean;
    endpointUrl?: string;
    localToken?: string;
    onClose: () => void;
  }

  let {
    isOpen,
    endpointUrl = 'http://127.0.0.1:15555',
    localToken = 'trawangan-mt5-local',
    onClose,
  }: Props = $props();

  let activeSection = $state<'setup' | 'feed' | 'troubleshoot'>('setup');
  let copiedUrl = $state(false);
  let copiedSearchHint = $state(false);

  const activePort = $derived(extractMt5PortFromEndpoint(endpointUrl));
  const webRequestUrl = $derived(buildMt5WebRequestUrl(endpointUrl));
  const effectiveToken = $derived((localToken || '').trim() || 'trawangan-mt5-local');

  async function handleCopyUrl() {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(webRequestUrl);
      copiedUrl = true;
      setTimeout(() => (copiedUrl = false), 1800);
    }
  }

  async function handleCopySearchExample() {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText('MT5:');
      copiedSearchHint = true;
      setTimeout(() => (copiedSearchHint = false), 1800);
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (isOpen && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isOpen}
  <div
    class="mt5-tutorial-backdrop"
    onpointerdown={(e) => e.stopPropagation()}
    onmousedown={(e) => e.stopPropagation()}
    onclick={onClose}
    role="presentation"
  >
    <div
      class="mt5-tutorial-modal obsidian-panel"
      onclick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label={$tr('Panduan Lengkap Nyambungno MetaTrader 5', 'Panduan Lengkap Integrasi MetaTrader 5', 'Complete MetaTrader 5 Integration Guide')}
    >
      <div class="modal-hdr">
        <div class="hdr-left">
          <div class="hdr-icon">
            <BookOpen size={16} />
          </div>
          <div>
            <h3>
              {$tr(
                'Panduan Komplit Sambungan MetaTrader 5 (MT5) Lokal',
                'Tutorial Lengkap Integrasi Lokal MetaTrader 5 (MT5)',
                'Complete Local MetaTrader 5 (MT5) Setup Guide'
              )}
            </h3>
            <p class="hdr-sub">
              {$tr(
                'Gratis 100% tanpa cloud relay · Live Chart OHLCV/Tick + Eksekusi Order Manual (Opt-In)',
                '100% Gratis tanpa cloud relay · Live Chart OHLCV/Tick + Eksekusi Order Manual (Opt-In)',
                '100% Free with zero cloud relays · Live OHLCV/Tick Feed + Opt-In Manual Execution'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          class="close-btn"
          aria-label="Tutup panduan"
          use:tooltip={{ label: 'Tutup', keys: ['Esc'], placement: 'left' }}
          onclick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <!-- Quick Action Strip: URL WebRequest Dinamis & Download EA -->
      <div class="quick-strip">
        <div class="url-box">
          <span class="url-lbl">URL Allow WebRequest ({$tr('Port Sing Urip', 'Port Aktif', 'Active Port')}: {activePort})</span>
          <div class="url-copy-row">
            <code class="mono-nums">{webRequestUrl}</code>
            <button type="button" class="mini-action-btn" onclick={handleCopyUrl}>
              {#if copiedUrl}<Check size={12} />{:else}<Copy size={12} />{/if}
              <span>{copiedUrl ? $tr('Kesalin', 'Tersalin', 'Copied') : $tr('Kopi URL', 'Salin URL', 'Copy URL')}</span>
            </button>
          </div>
        </div>
        <button
          type="button"
          class="download-ea-btn"
          onclick={() => {
            void downloadMt5ExpertAdvisorFile(activePort, effectiveToken).catch((err) => {
              console.warn('[Mt5SetupTutorialModal] Gagal mengunduh file EA MT5:', err);
            });
          }}
        >
          <Download size={14} />
          <span>{$tr('Undhuh', 'Unduh', 'Download')} <code>TrawanganMT5Bridge.mq5</code> (v2.12)</span>
        </button>
      </div>
      <div class="ea-v211-summary mono-nums">
        {$tr(
          'Anyar nang EA v2.12: Pre-Setup BEP & Trailing kanggo Pending Order (ARMED), Trailing mode R-Multiple, lan Multi-Level Partial TP/SL.',
          'Baru di EA v2.12: Pre-Setup BEP & Trailing untuk Pending Order (ARMED), Trailing mode R-Multiple, serta Multi-Level Partial TP/SL.',
          'New in EA v2.12: Pre-Setup BEP & Trailing for Pending Orders (ARMED), R-Multiple Trailing mode, and Multi-Level Partial TP/SL.'
        )}
      </div>

      <!-- Sub-Nav -->
      <div class="section-tabs">
        <button
          type="button"
          class="sec-tab {activeSection === 'setup' ? 'active' : ''}"
          onclick={() => (activeSection = 'setup')}
        >
          <Terminal size={13} />
          <span>{$tr('1. Instal EA & WebRequest', '1. Instalasi EA & WebRequest', '1. EA Install & WebRequest')}</span>
        </button>
        <button
          type="button"
          class="sec-tab {activeSection === 'feed' ? 'active' : ''}"
          onclick={() => (activeSection = 'feed')}
        >
          <Search size={13} />
          <span>{$tr('2. Nggolek Simbol MT5 & Chart Live', '2. Simbol MT5: & Live Chart', '2. MT5: Search & Live Chart')}</span>
        </button>
        <button
          type="button"
          class="sec-tab {activeSection === 'troubleshoot' ? 'active' : ''}"
          onclick={() => (activeSection = 'troubleshoot')}
        >
          <AlertTriangle size={13} />
          <span>{$tr('3. Ngatasi Error MT5', '3. Troubleshooting Error MT5', '3. Error Troubleshooting')}</span>
        </button>
      </div>

      <div class="modal-body custom-scroll">
        {#if activeSection === 'setup'}
          <div class="steps-grid">
            <div class="step-card">
              <div class="step-num mono-nums">01</div>
              <div class="step-content">
                <h4>{$tr('Undhuh & Pasang File Expert Advisor (.mq5)', 'Unduh & Pasang File Expert Advisor (.mq5)', 'Download & Place Expert Advisor (.mq5)')}</h4>
                <p>
                  {$tr(
                    'Klik tombol Undhuh TrawanganMT5Bridge.mq5 nang dhuwur. Bukak aplikasi MetaTrader 5 desktop-mu (pastikno wis login akun Live utawa Demo broker CFD koyok Exness, HFM, Pepperstone, Octa, IC Markets, lsp.).',
                    'Klik tombol Unduh TrawanganMT5Bridge.mq5 di atas. Buka aplikasi desktop MetaTrader 5 Anda (pastikan sudah login ke akun Live atau Demo broker CFD Anda).',
                    'Click Download TrawanganMT5Bridge.mq5 above. Open your MetaTrader 5 desktop terminal logged into your Live or Demo CFD broker account.'
                  )}
                </p>
                <div class="os-paths">
                  <div class="os-card">
                    <span class="os-tag">Windows</span>
                    <p>
                      {$tr(
                        'Nang MT5 klik File -> Open Data Folder -> bukak folder MQL5\\Experts\\ -> tempelno file TrawanganMT5Bridge.mq5.',
                        'Di MT5 klik File -> Open Data Folder -> masuk folder MQL5\\Experts\\ -> tempel file TrawanganMT5Bridge.mq5.',
                        'In MT5 click File -> Open Data Folder -> open MQL5\\Experts\\ -> paste TrawanganMT5Bridge.mq5.'
                      )}
                    </p>
                  </div>
                  <div class="os-card">
                    <span class="os-tag">Linux / Wine / Bottles</span>
                    <p>
                      {$tr(
                        'Paling gampang tetep teko menu MT5: File -> Open Data Folder -> MQL5/Experts/ (biasane nang ~/.wine/drive_c/Program Files/MetaTrader 5/MQL5/Experts/ utawa prefix Wine-mu).',
                        'Cara termudah langsung dari menu MT5: File -> Open Data Folder -> MQL5/Experts/ (umumnya berada di prefix Wine ~/.wine/drive_c/Program Files/MetaTrader 5/MQL5/Experts/ atau direktori prefix Lutris/Bottles Anda).',
                        'Easiest via MT5 menu: File -> Open Data Folder -> MQL5/Experts/ (typically inside your Wine/Lutris/Bottles prefix under drive_c/Program Files/MetaTrader 5/MQL5/Experts/).'
                      )}
                    </p>
                    <p class="wine-tip">
                      {$tr(
                        'Catatan Linux/Wine: http://127.0.0.1 tetep nyambung langsung antar aplikasi native Linux trawangan karo MT5 nang Wine tanpa setting tambahan!',
                        'Catatan Linux/Wine: Loopback http://127.0.0.1 terhubung langsung antara trawangan native Linux dan MT5 di dalam Wine tanpa konfigurasi port forwarding tambahan.',
                        'Linux/Wine note: Loopback http://127.0.0.1 bridges directly between native Linux trawangan and MT5 running inside Wine.'
                      )}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num mono-nums">02</div>
              <div class="step-content">
                <h4>{$tr('Compile EA nang MetaEditor (Wajib 0 Errors)', 'Compile EA di MetaEditor (Wajib 0 Errors)', 'Compile EA in MetaEditor (Must Be 0 Errors)')}</h4>
                <p>
                  {$tr(
                    'Pencet F4 nang MT5 gawe mbukak MetaEditor, bukak TrawanganMT5Bridge.mq5 nang folder Experts, terus pencet F7 (Compile). Pastikno panel ngisor nulis "0 errors, 0 warnings".',
                    'Tekan F4 di MT5 untuk membuka MetaEditor, buka TrawanganMT5Bridge.mq5 di folder Experts, lalu tekan F7 (Compile). Pastikan tab Errors menampilkan "0 errors, 0 warnings".',
                    'Press F4 in MT5 to open MetaEditor, open TrawanganMT5Bridge.mq5 under Experts, and press F7 (Compile). Confirm "0 errors, 0 warnings".'
                  )}
                </p>
              </div>
            </div>

            <div class="step-card highlight">
              <div class="step-num mono-nums">03</div>
              <div class="step-content">
                <h4>{$tr('Whitelist Allow WebRequest & Aktivasi Algo Trading', 'Whitelist Allow WebRequest & Aktifkan Algo Trading', 'Whitelist Allow WebRequest & Enable Algo Trading')}</h4>
                <ol class="sub-steps">
                  <li>
                    {$tr(
                      'Bukak menu Tools -> Options -> tab Expert Advisors nang MT5.',
                      'Buka menu Tools -> Options -> tab Expert Advisors di MT5.',
                      'Open Tools -> Options -> Expert Advisors tab in MT5.'
                    )}
                  </li>
                  <li>
                    <strong>{$tr('Centangen "Allow Algorithmic Trading"', 'Centang "Allow Algorithmic Trading"', 'Check "Allow Algorithmic Trading"')}</strong>
                    {$tr(' (ojok centang opsi Disable pas ganti akun/profil).', ' (disarankan tidak membatasi saat ganti chart).', '.')}
                  </li>
                  <li>
                    <strong>{$tr('Centangen "Allow WebRequest for listed URL"', 'Centang "Allow WebRequest for listed URL"', 'Check "Allow WebRequest for listed URL"')}</strong>
                    {$tr(' banjur klik ikon + terus tempel URL iki persis:', ' lalu klik baris baru (+) dan tempel URL persis ini:', ' then double-click + to add this exact URL:')}
                    <span class="inline-copy-wrap">
                      <code class="inline-code mono-nums">{webRequestUrl}</code>
                      <button type="button" class="mini-action-btn inline-copy-btn" onclick={handleCopyUrl}>
                        {#if copiedUrl}<Check size={11} />{:else}<Copy size={11} />{/if}
                        <span>{copiedUrl ? $tr('Kesalin', 'Tersalin', 'Copied') : $tr('Salin', 'Salin', 'Copy')}</span>
                      </button>
                    </span>
                  </li>
                </ol>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num mono-nums">04</div>
              <div class="step-content">
                <h4>{$tr('Pasang EA nang Chart MT5 & Uripno Tombol Algo Trading', 'Pasang EA ke Chart MT5 & Nyalakan Tombol Algo Trading', 'Attach EA to an MT5 Chart & Turn Algo Trading Green')}</h4>
                <p>
                  {$tr(
                    'Nang panel Navigator MT5 (Ctrl+N), seret TrawanganMT5Bridge menyang salah siji chart (bebas pair opo wae). Nang tab Inputs, pastikno InpBridgeUrl podo karo URL dhuwur lan InpSecretToken podo karo token-mu:',
                    'Di panel Navigator MT5 (Ctrl+N), tarik (drag & drop) TrawanganMT5Bridge ke salah satu chart MT5. Pada tab Inputs, pastikan InpBridgeUrl sesuai port aktif dan InpSecretToken sama persis:',
                    'In MT5 Navigator (Ctrl+N), drag TrawanganMT5Bridge onto any chart. Under Inputs, ensure InpBridgeUrl matches the URL above and InpSecretToken matches:'
                  )}
                  <code class="inline-code mono-nums">{effectiveToken}</code>
                </p>
                <div class="algo-banner">
                  <Wifi size={14} class="text-bull" />
                  <span>
                    {$tr(
                      'Pastikno tombol "Algo Trading" nang toolbar dhuwur MT5 wis warna IJO lan ikon topi toga EA nang pojok tengen dhuwur chart MT5 warna BIRU/IJO!',
                      'Pastikan tombol "Algo Trading" di toolbar atas MT5 berwarna HIJAU dan ikon topi EA di pojok kanan atas chart aktif menyala!',
                      'Make sure the "Algo Trading" toolbar button in MT5 is GREEN and the EA hat icon at the top-right of the chart is active!'
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        {:else if activeSection === 'feed'}
          <div class="steps-grid">
            <div class="step-card">
              <div class="step-num mono-nums">01</div>
              <div class="step-content">
                <h4>{$tr('Sinkronisasi Simbol MarketWatch Otomatis', 'Sinkronisasi Otomatis Simbol MarketWatch MT5', 'Automatic MT5 MarketWatch Symbol Sync')}</h4>
                <p>
                  {$tr(
                    'Sakwise EA mlaku, EA otomatis ngirim kabeh daftar simbol sing mbok tampilno nang jendela MarketWatch MT5 (Ctrl+M) saben 20 detik menyang trawangan. Nek simbol broker favoritmu durung ketok, klik kanan nang MarketWatch MT5 -> Show All utawa tambahno simbol kasebut nang MT5.',
                    'Begitu EA aktif, daftar simbol di jendela MarketWatch MT5 (Ctrl+M) otomatis disinkronkan ke trawangan setiap 20 detik. Jika pair broker belum muncul, tampilkan simbol tersebut di MarketWatch MT5 (klik kanan -> Show All).',
                    'Once the EA is active, all symbols visible in your MT5 MarketWatch (Ctrl+M) sync automatically every 20 seconds. If a broker symbol is missing, show it in MT5 MarketWatch first.'
                  )}
                </p>
              </div>
            </div>

            <div class="step-card highlight">
              <div class="step-num mono-nums">02</div>
              <div class="step-content">
                <h4>{$tr('Cara Nggolek & Mbukak Chart MT5 nganggo Ctrl+K (MT5:)', 'Cara Mencari & Membuka Chart MT5 lewat Ctrl+K (MT5:)', 'How to Search & Chart MT5 Symbols with Ctrl+K (MT5:)')}</h4>
                <p>
                  {$tr(
                    'Pencet Ctrl+K nang trawangan terus ketik awalan MT5: utawa pilih filter bursa MT5. Sufiks khusus broker (koyok huruf cilik "m", "c", ".raw", ".pro") dijaga persis opo anane!',
                    'Tekan Ctrl+K di trawangan lalu ketik prefix MT5: (atau klik chip filter Bursa: MT5). Huruf besar/kecil sufiks broker seperti "m", "c", atau ".raw" dipertahankan secara utuh.',
                    'Press Ctrl+K in trawangan and type the MT5: prefix (or select the MT5 exchange chip). Broker suffixes such as lowercase "m", "c", or ".raw" preserve their exact casing.'
                  )}
                </p>
                <div class="example-row">
                  <code class="mono-nums">MT5:XAUUSDm</code>
                  <code class="mono-nums">MT5:EURUSD.raw</code>
                  <code class="mono-nums">MT5:US500c</code>
                  <button type="button" class="mini-action-btn" onclick={handleCopySearchExample}>
                    {#if copiedSearchHint}<Check size={12} />{:else}<Copy size={12} />{/if}
                    <span>{copiedSearchHint ? $tr('Kesalin', 'Tersalin', 'Copied') : $tr('Kopi MT5:', 'Salin MT5:', 'Copy MT5:')}</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="step-card">
              <div class="step-num mono-nums">03</div>
              <div class="step-content">
                <h4>{$tr('Data Historis CopyRates, Live Tick & Tab Order Terpisah', 'Data Historis CopyRates, Live Tick & Tab Order Terpisah (ADR-0031)', 'Historical CopyRates, Live Ticks & Decoupled Order Ticket')}</h4>
                <p>
                  {$tr(
                    'Pas koen mbukak simbol MT5: nang chart, trawangan njaluk lilin historis langsung teko broker-mu liwat CopyRates lan langganan tick real-time (SymbolInfoTick) ben rega chart podo persis karo terminal MT5-mu. Eksekusi order (Market, Limit, Stop, Close Parsial, Modify SL/TP) tetep Opt-In lan terpisah total teko Trade Plan.',
                    'Saat membuka simbol MT5: di grafik, trawangan mengambil bar historis via CopyRates dan menerima aliran tick real-time (SymbolInfoTick) sehingga harga grafik identik dengan terminal MT5 Anda. Eksekusi order tetap Opt-In dan terpisah mutlak dari Trade Plan.',
                    'Opening an MT5: symbol fetches historical bars via CopyRates and streams real-time SymbolInfoTick updates so chart prices match your broker terminal exactly. Order execution remains opt-in and strictly decoupled from Trade Plans.'
                  )}
                </p>
                <div class="algo-banner">
                  <ShieldCheck size={14} class="text-cyan" />
                  <span>
                    {$tr(
                      'Charting-First & Opt-In: Nggambar Trade Plan gak bakal tau nembak order nang MT5. Order mung dikirim nek koen ngisi lan konfirmasi manual nang tab Order.',
                      'Charting-First & Opt-In: Menggambar Trade Plan tidak pernah memicu order ke MT5. Order hanya dikirim saat Anda mengetik dan mengonfirmasi manual di tab Order.',
                      'Charting-First & Opt-In: Trade Plans never auto-execute orders. Orders are only transmitted when manually submitted and confirmed in the Order tab.'
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        {:else}
          <div class="trouble-list">
            <div class="trouble-card">
              <div class="err-code mono-nums">Error 4060</div>
              <div class="err-body">
                <strong>WebRequest URL Not Allowed (Diblokir MT5)</strong>
                <p>
                  {$tr(
                    'Alamat jembatan lokal durung dilebokno nang whitelist MT5. Bukak Tools -> Options -> Expert Advisors -> centang Allow WebRequest for listed URL -> tambahno URL persis:',
                    'URL jembatan lokal belum dimasukkan ke whitelist MT5. Buka Tools -> Options -> Expert Advisors -> centang Allow WebRequest for listed URL -> tambahkan URL persis:',
                    'Local bridge URL is not whitelisted in MT5. Open Tools -> Options -> Expert Advisors -> check Allow WebRequest for listed URL -> add exact URL:'
                  )}
                  <span class="inline-copy-wrap">
                    <code class="inline-code mono-nums">{webRequestUrl}</code>
                    <button type="button" class="mini-action-btn inline-copy-btn" onclick={handleCopyUrl}>
                      {#if copiedUrl}<Check size={11} />{:else}<Copy size={11} />{/if}
                      <span>{copiedUrl ? $tr('Kesalin', 'Tersalin', 'Copied') : $tr('Salin', 'Salin', 'Copy')}</span>
                    </button>
                  </span>
                </p>
              </div>
            </div>

            <div class="trouble-card">
              <div class="err-code mono-nums">Error 10018</div>
              <div class="err-body">
                <strong>Market Closed ({$tr('Pasar Tutup', 'Pasar Sedang Tutup', 'Market Closed')})</strong>
                <p>
                  {$tr(
                    'Pasar broker CFD lagi tutup (Sabtu-Minggu, jeda rollover tengah wengi, utawa libur bursa). Enteni jam pasar bukak maneh.',
                    'Pasar instrumen pada server broker sedang tutup (akhir pekan, jeda rollover harian, atau hari libur). Tunggu sesi perdagangan dibuka kembali.',
                    'The broker market for this instrument is currently closed (weekend, daily rollover break, or holiday). Wait for market open.'
                  )}
                </p>
              </div>
            </div>

            <div class="trouble-card">
              <div class="err-code mono-nums">Error 10016</div>
              <div class="err-body">
                <strong>Invalid Stops ({$tr('Jarak Harga/SL/TP Kepet', 'Jarak Harga/SL/TP Terlalu Dekat', 'Invalid Stops Distance')})</strong>
                <p>
                  {$tr(
                    'Rega Limit/Stop utawa level SL/TP kepet banget karo rega Bid/Ask saiki (nglanggar Stops Level broker), utawa arah SL/TP kebalik (mis. BUY tapi SL nang ndhuwur rega entry).',
                    'Harga Limit/Stop atau level SL/TP terlalu dekat dengan harga pasar (melanggar minimum Stops Level broker), atau arah SL/TP terbalik dari arah order.',
                    'Limit/Stop price or SL/TP levels are too close to current Bid/Ask (violating broker Stops Level) or placed on the wrong side of the order.'
                  )}
                </p>
              </div>
            </div>

            <div class="trouble-card">
              <div class="err-code mono-nums">Error 10019</div>
              <div class="err-body">
                <strong>Not Enough Money ({$tr('Margin Gak Cukup', 'Margin / Saldo Tidak Cukup', 'Insufficient Margin')})</strong>
                <p>
                  {$tr(
                    'Free Margin nang akun MT5-mu gak cukup gawe mbukak ukuran Lot sing koen lebokno. Cilikno ukuran Lot (mis. 0.01) utawa tutup posisi liyane.',
                    'Free Margin akun MT5 Anda tidak mencukupi untuk ukuran Lot yang dimasukkan. Kecilkan ukuran Lot (mis. 0.01) atau kurangi eksposur posisi lain.',
                    'Your MT5 account Free Margin is insufficient for the requested lot size. Reduce lot size (e.g. 0.01) or free up margin.'
                  )}
                </p>
              </div>
            </div>

            <div class="trouble-card">
              <div class="err-code mono-nums">Port Conflict</div>
              <div class="err-body">
                <strong>{$tr('Port Bentrok karo Aplikasi Liyane', 'Konflik Port Lokal', 'Local Port Conflict')}</strong>
                <p>
                  {$tr(
                    'Nek port 15555 wis kepake aplikasi liyo utawa koen mbukak 2 terminal MT5, ganti Endpoint dadi port anyar (mis. http://127.0.0.1:15566) nang Setelan Broker -> undhuh ulang EA -> tambahno URL port anyar iku nang Allow WebRequest MT5.',
                    'Jika port default sudah dipakai aplikasi lain, ubah Endpoint URL di Pengaturan Broker (mis. http://127.0.0.1:15566), simpan ulang, unduh ulang file EA, dan tambahkan URL baru tersebut ke Allow WebRequest MT5.',
                    'If the port is already in use, change the Endpoint URL in Broker Settings (e.g. http://127.0.0.1:15566), save, re-download the EA, and add the updated URL to MT5 Allow WebRequest.'
                  )}
                </p>
              </div>
            </div>

            <div class="trouble-card">
              <div class="err-code mono-nums">401 Token</div>
              <div class="err-body">
                <strong>Token Mismatch ({$tr('Token Gak Podo', 'Token Tidak Cocok', 'Token Mismatch')})</strong>
                <p>
                  {$tr(
                    'Nilai InpSecretToken nang jero pengaturan EA MT5 kudu persis podo karo kolom Local Security Token nang Setelan Broker trawangan (saiki:',
                    'Nilai parameter InpSecretToken pada EA di MT5 harus sama persis huruf besar/kecilnya dengan Local Security Token di trawangan (saat ini:',
                    'The InpSecretToken input in your MT5 EA must match the Local Security Token in trawangan Settings character-for-character (current:'
                  )}
                  <code class="inline-code mono-nums">{effectiveToken}</code>).
                </p>
              </div>
            </div>
          </div>
        {/if}
      </div>

      <div class="modal-ftr">
        <span class="ftr-note">
          {$tr(
            'Tip: Nek EA wis nyambung, status "STALE / DISCONNECTED" otomatis dadi "LIVE" saben 250ms.',
            'Tip: Saat EA aktif, status koneksi otomatis menjadi LIVE dan posisi diperbarui secara real-time.',
            'Tip: While the EA is running, connection status stays LIVE and positions auto-refresh.'
          )}
        </span>
        <button type="button" class="done-btn" onclick={onClose}>
          <Check size={14} />
          <span>{$tr('Paham, Gas!', 'Mengerti, Tutup', 'Got It')}</span>
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .mt5-tutorial-backdrop {
    pointer-events: auto;
    position: fixed;
    inset: 0;
    z-index: 1700;
    background: rgba(6, 8, 12, 0.78);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
  }

  .mt5-tutorial-modal {
    width: 860px;
    max-width: 96vw;
    max-height: 88vh;
    display: flex;
    flex-direction: column;
    background: var(--bg-surface);
    border-radius: var(--radius-xl, 10px);
    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.72);
    overflow: hidden;
  }

  .modal-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    background: var(--bg-panel);
  }

  .hdr-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .hdr-icon {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-lg, 8px);
    background: color-mix(in srgb, var(--brand-cyan) 15%, transparent);
    color: var(--brand-cyan);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .modal-hdr h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    color: var(--text-main);
  }

  .hdr-sub {
    margin: 2px 0 0;
    font-size: 11px;
    color: var(--text-muted);
  }

  .close-btn {
    padding: 6px;
    border-radius: var(--radius-md, 6px);
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    cursor: pointer;
  }

  .close-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }

  .quick-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 10px 18px;
    background: var(--bg-container);
  }

  .url-box {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .url-lbl {
    font-size: 10px;
    font-weight: 700;
    color: var(--text-dim);
  }

  .url-copy-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .url-copy-row code {
    padding: 4px 8px;
    border-radius: var(--radius-xs, 4px);
    background: var(--bg-panel);
    color: var(--brand-cyan);
    font-size: 12px;
    font-weight: 700;
  }

  .mini-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-radius: var(--radius-xs, 4px);
    border: none;
    background: var(--bg-elevated);
    color: var(--text-main);
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .mini-action-btn:hover {
    background: var(--bg-hover);
  }

  .download-ea-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 14px;
    border-radius: var(--radius-md, 6px);
    border: none;
    background: var(--brand-cyan);
    color: #080a0f;
    font-size: 11.5px;
    font-weight: 800;
    cursor: pointer;
  }

  .section-tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    padding: 8px 18px;
    background: var(--bg-shell);
  }

  .sec-tab {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-md, 6px);
    border: none;
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .sec-tab.active {
    background: color-mix(in srgb, var(--brand-cyan) 16%, transparent);
    color: var(--brand-cyan);
  }

  .modal-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 18px;
  }

  .steps-grid {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .step-card {
    display: flex;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-lg, 8px);
    background: var(--bg-panel);
  }

  .step-card.highlight {
    background: color-mix(in srgb, var(--brand-cyan) 7%, var(--bg-panel));
  }

  .step-num {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-md, 6px);
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    font-size: 11.5px;
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .step-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .step-content h4 {
    margin: 0;
    font-size: 12.5px;
    font-weight: 800;
    color: var(--text-main);
  }

  .step-content p {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--text-muted);
  }

  .os-paths {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-top: 4px;
  }

  .os-card {
    padding: 9px 10px;
    border-radius: var(--radius-md, 6px);
    background: var(--bg-container);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .os-tag {
    font-size: 10px;
    font-weight: 800;
    color: var(--brand-primary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .wine-tip {
    color: var(--brand-cyan) !important;
    font-size: 10.5px !important;
  }

  .sub-steps {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--text-muted);
  }

  .inline-code {
    display: inline-block;
    margin: 0 3px;
    padding: 1px 6px;
    border-radius: var(--radius-xs, 4px);
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    font-size: 11px;
  }

  .inline-copy-wrap {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    vertical-align: middle;
  }

  .inline-copy-btn {
    padding: 2px 7px;
    font-size: 10px;
  }

  .algo-banner {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 8px 10px;
    border-radius: var(--radius-md, 6px);
    background: var(--bg-container);
    font-size: 11px;
    line-height: 1.45;
    color: var(--text-main);
  }

  .example-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
  }

  .example-row code {
    padding: 4px 8px;
    border-radius: var(--radius-xs, 4px);
    background: var(--bg-container);
    color: var(--text-main);
    font-size: 11px;
  }

  .trouble-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .trouble-card {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-lg, 8px);
    background: var(--bg-panel);
  }

  .err-code {
    min-width: 86px;
    padding: 4px 7px;
    border-radius: var(--radius-xs, 4px);
    background: color-mix(in srgb, var(--status-warn) 14%, transparent);
    color: var(--status-warn);
    font-size: 10.5px;
    font-weight: 800;
    text-align: center;
    flex-shrink: 0;
  }

  .err-body {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .err-body strong {
    font-size: 12px;
    color: var(--text-main);
  }

  .err-body p {
    margin: 0;
    font-size: 11px;
    line-height: 1.5;
    color: var(--text-muted);
  }

  .modal-ftr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 18px;
    background: var(--bg-panel);
  }

  .ftr-note {
    font-size: 11px;
    color: var(--text-dim);
  }

  .done-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: var(--radius-md, 6px);
    border: none;
    background: var(--brand-primary);
    color: var(--on-brand-primary, #080a0f);
    font-size: 11.5px;
    font-weight: 800;
    cursor: pointer;
  }

  .text-bull { color: var(--bull-color); }
  .text-cyan { color: var(--brand-cyan); }
  .ea-v211-summary {
    margin: 6px 14px 0;
    padding: 5px 8px;
    border-radius: var(--radius-sm, 4px);
    background: color-mix(in srgb, var(--brand-cyan) 10%, transparent);
    color: var(--text-muted);
    font-size: var(--font-size-xs, 9.5px);
  }

  @media (max-width: 680px) {
    .os-paths {
      grid-template-columns: 1fr;
    }
    .section-tabs {
      grid-template-columns: 1fr;
    }
  }
</style>
