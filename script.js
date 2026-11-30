(function () {

  // Word data lives in words.js, loaded before this file. Destructured back
  // into locals so nothing below has to know where it came from.
  const {
    ANSWERS, EXTRA_VALID, EXTRA_4, EXTRA_5, EXTRA_6, EXTRA_7,
    THEMES, THEME_EMOJI, SEASONS, VALID_SET, ANSWER_POOLS,
  } = window.WG;

  function inSeason(key, now = new Date()) {
    const s = SEASONS[key];
    if (!s) return true;                       // not seasonal: always available
    const md = (now.getMonth() + 1) * 100 + now.getDate();
    const from = s.from[0] * 100 + s.from[1];
    const to   = s.to[0]   * 100 + s.to[1];
    return from <= to ? (md >= from && md <= to) : (md >= from || md <= to);
  }

  // Every theme, seasonal or not. Stats keep a bucket per key so a seasonal
  // record stays readable out of season; the menu only offers what is in.
  const THEME_KEYS = ['all', ...Object.keys(THEMES), 'custom'];
  const MENU_THEME_KEYS = () =>
    THEME_KEYS.filter(k => k === 'all' ? true
                         : k === 'custom' ? loadCustomWords().length > 0
                         : inSeason(k));

  // Relative frequency of each letter in English, per hundred. The project has
  // no word-frequency data and adding a corpus would dwarf the word lists, so
  // difficulty is approximated from the letters a word is built out of: a word
  // full of E, T, A and O is easier to reach for than one carrying J, Q or Z.
  // Repeated letters cost extra — they are a well-known source of wrong guesses,
  // because the feedback for a doubled letter reads as if it were single.
  const LETTER_FREQ = {
    E: 12.7, T: 9.1, A: 8.2, O: 7.5, I: 7.0, N: 6.7, S: 6.3, H: 6.1, R: 6.0,
    D: 4.3,  L: 4.0, C: 2.8, U: 2.8, M: 2.4, W: 2.4, F: 2.2, G: 2.0, Y: 2.0,
    P: 1.9,  B: 1.5, V: 1.0, K: 0.8, J: 0.15, X: 0.15, Q: 0.10, Z: 0.07,
  };

  // Higher is easier. Exported on WG for the test suite to check the ordering.
  function wordEase(word) {
    const letters = String(word).toUpperCase().split('');
    if (!letters.length) return 0;
    const mean = letters.reduce((sum, c) => sum + (LETTER_FREQ[c] ?? 1), 0) / letters.length;
    const repeats = letters.length - new Set(letters).size;
    return mean - repeats * 1.2;
  }

  // Split the candidates at their own median rather than at a fixed score. A
  // fixed threshold empties the pool for a small theme — the failure #44 was
  // about — whereas half of a pool is never empty while the pool is not.
  function narrowByDifficulty(pool, difficulty) {
    if (!difficulty || difficulty === 'any' || pool.length < 4) return pool;
    const ranked = [...pool].sort((a, b) => wordEase(b) - wordEase(a));
    const half = Math.max(1, Math.floor(ranked.length / 2));
    return difficulty === 'easier' ? ranked.slice(0, half) : ranked.slice(-half);
  }

  function pickWord(theme) {
    const settings = loadSettings();
    const len = settings.wordLength || 5;

    // Build candidate pool filtered by length
    let pool;
    if (theme === 'custom') {
      pool = loadCustomWords().filter(w => w.length === len);
    } else if (theme && theme !== 'all' && THEMES[theme]) {
      pool = THEMES[theme].filter(w => w.length === len);
    } else {
      pool = (ANSWER_POOLS[len] || ANSWERS).filter(w => w.length === len);
    }

    if (pool.length === 0) {
      // Fallback: use any word of the right length from all themes
      const allThemed = Object.values(THEMES).flat().filter(w => w.length === len);
      pool = allThemed.length > 0 ? allThemed : ANSWERS.filter(w => w.length === len);
    }

    pool = narrowByDifficulty(pool, settings.wordDifficulty);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // ── Daily challenge (date-seeded) ───────────────────────────────
  const DAILY_KEY = 'wg_daily';

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // Theme of the day — cycles through non-"all" themes
  const DAILY_THEMES = ['animals', 'countries', 'food', 'sports', 'science', 'nature', 'music', 'movies', 'tech', 'history', 'art'];

  function getDailyTheme() {
    const dateStr = todayStr();
    let hash = 0;
    for (let i = 0; i < dateStr.length; i++) {
      hash = ((hash << 5) - hash + dateStr.charCodeAt(i)) | 0;
    }
    return DAILY_THEMES[Math.abs(hash) % DAILY_THEMES.length];
  }

  // The daily is one shared puzzle: everything about it comes from the date,
  // never from the player's own settings. The theme is the same date-seeded
  // rotation the menu banner advertises, and the length is fixed — otherwise
  // two people comparing "WordGuess 3/6" solved different words.
  const DAILY_LENGTH = 5;

  function pickDailyWord() {
    const dateStr = todayStr();
    let hash = 0;
    for (let i = 0; i < dateStr.length; i++) {
      hash = ((hash << 5) - hash + dateStr.charCodeAt(i)) | 0;
    }
    const theme = getDailyTheme();

    // Each fallback still honours DAILY_LENGTH: the grid is built that wide,
    // so an answer of any other length is unreachable however the player guesses.
    let pool = THEMES[theme] ? THEMES[theme].filter(w => w.length === DAILY_LENGTH) : [];
    if (pool.length === 0) {
      pool = ANSWERS.filter(w => w.length === DAILY_LENGTH);
    }
    if (pool.length === 0) {
      pool = [...VALID_SET].filter(w => w.length === DAILY_LENGTH);
    }
    if (pool.length === 0) return ANSWERS[Math.abs(hash) % ANSWERS.length];
    return pool[Math.abs(hash) % pool.length];
  }

  function loadDaily() {
    return safeGet(DAILY_KEY);
  }

  function saveDaily(data) {
    const prev = loadDaily();
    safeSet(DAILY_KEY, data);
    // Track total daily challenges completed (only count new completions)
    if (data.done && data.date === todayStr() && !(prev && prev.done && prev.date === todayStr())) {
      const count = (safeGet('wg_daily_count') || 0) + 1;
      safeSet('wg_daily_count', count);
    }
  }

  function isDailyComplete() {
    const d = loadDaily();
    return d && d.date === todayStr() && d.done;
  }

  // ── Screen management ──────────────────────────────────────────
  const screenLang  = { en: 'en' };
  const screenLabel = { menu: 'Select game', en: 'English game' };

  let currentScreen = null;

  function showScreen(name) {
    currentScreen = name;
    document.querySelectorAll('[data-screen]').forEach(el => {
      if (el.dataset.screen === name) {
        el.hidden = false;
        el.inert = false;
        el.style.opacity = '0';
        requestAnimationFrame(() => {
          el.style.opacity = '1';
        });
      } else {
        // `inert` right away: the outgoing screen is still visible for the
        // 200ms fade, and until it is hidden its controls are tabbable.
        el.inert = true;
        el.style.opacity = '0';
        // Now that `[data-screen][hidden]` really hides, a stale timeout from a
        // fast back-and-forth would hide the screen that has since become
        // current — leaving a blank page. Only hide what is still outgoing.
        setTimeout(() => {
          if (currentScreen !== el.dataset.screen) el.hidden = true;
        }, 200);
      }
    });
    document.documentElement.lang = screenLang[name] || 'en';
    live(screenLabel[name] || '');
    if (name === 'en') {
      initGame(pendingDaily, pendingTournament, pendingPractice, pendingTimed);
      pendingDaily = false;
      pendingTournament = false;
      pendingPractice = false;
      pendingTimed = false;
    }
  }

  let pendingDaily = false;
  let pendingTournament = false;
  let pendingPractice = false;
  let pendingTimed = false;

  document.querySelectorAll('[data-target]').forEach(btn => {
    btn.addEventListener('click', () => {
      // `data-daily` and `data-tournament` are valueless attributes, so
      // dataset.daily is "" — truthiness would read every button as neither.
      pendingDaily = 'daily' in btn.dataset;
      pendingTournament = 'tournament' in btn.dataset;
      pendingPractice = 'practice' in btn.dataset;
      pendingTimed = 'timed' in btn.dataset;
      showScreen(btn.dataset.target);
    });
  });
  document.querySelectorAll('[data-back]').forEach(btn => {
    btn.addEventListener('click', () => showScreen('menu'));
  });

  // ── Challenge mode (multiplayer via URL params) ───────────────
  const PLAYABLE_LENGTHS = [4, 5, 6, 7];

  // Returns the challenge, or null if the link does not describe a game that
  // can be won. Links get truncated, hand-edited and mangled by chat apps, and
  // an unchecked one builds a board that no guess can ever match — a 6-wide
  // grid hiding a 2-letter answer, say. Anything suspect falls back to a
  // normal game rather than a dead one.
  function getChallengeParams() {
    const params = new URLSearchParams(window.location.search);
    const raw   = params.get('w');
    if (raw === null) return null;

    const word = raw.toUpperCase();
    if (!/^[A-Z]+$/.test(word)) return null;              // letters only
    if (!PLAYABLE_LENGTHS.includes(word.length)) return null;  // a length the UI can render
    if (!VALID_SET.has(word)) return null;                // must be typeable by the recipient

    // `l` is advisory: honour it only when it agrees with the word itself.
    const declared = params.get('l');
    if (declared !== null && Number(declared) !== word.length) return null;

    const theme = params.get('t');
    return {
      word,
      theme: theme === 'all' || (theme && THEMES[theme]) ? theme : 'all',
      len:   word.length,
    };
  }

  function isChallengeMode() {
    return getChallengeParams() !== null;
  }

  function generateChallengeLink(word, theme, len) {
    const base = window.location.origin + window.location.pathname;
    return `${base}?w=${word}&t=${theme || 'all'}&l=${len || 5}`;
  }

  // ── Tournament mode ───────────────────────────────────────────
  const TOURNAMENT_KEY = 'wg_tournament';

  // Weekly tournament rotates theme every 7 days
  function getTournamentTheme() {
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const dayOfYear = Math.floor((now - startOfYear) / 86400000);
    const weekNum = Math.floor(dayOfYear / 7);
    return DAILY_THEMES[weekNum % DAILY_THEMES.length];
  }

  function getTournamentWeek() {
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const dayOfYear = Math.floor((now - startOfYear) / 86400000);
    return Math.floor(dayOfYear / 7);
  }

  function loadTournament() {
    return safeGet(TOURNAMENT_KEY) || { week: null, played: 0, won: 0, streak: 0 };
  }

  function saveTournament(data) {
    safeSet(TOURNAMENT_KEY, data);
  }

  function resetTournamentIfNewWeek() {
    const current = getTournamentWeek();
    const saved = loadTournament();
    if (saved.week !== current) {
      saveTournament({ week: current, played: 0, won: 0, streak: 0 });
    }
  }

  function updateTournamentStats(won) {
    resetTournamentIfNewWeek();
    const t = loadTournament();
    t.played++;
    if (won) {
      t.won++;
      t.streak++;
    } else {
      t.streak = 0;
    }
    saveTournament(t);
    return t;
  }

  function buildTournamentShareText() {
    resetTournamentIfNewWeek();
    const data = loadTournament();
    const theme = getTournamentTheme();
    const emoji = THEME_EMOJI[theme] || '';
    const pct = data.played ? Math.round((data.won / data.played) * 100) : 0;
    return `WordGuess Tournament ${emoji} ${t('theme_' + theme)}\n📅 Week ${data.week}\n🎮 ${data.played} played · ${pct}% win · 🔥 ${data.streak} streak\n\nPlay: ${SHARE_URL}`;
  }

  // ── English game ───────────────────────────────────────────────
  let COLS = 5;
  // Flip and bounce are timed by CSS, so read the durations from the tokens
  // rather than restating them here — two copies of 250 drift the moment one
  // side is tuned. The fallbacks cover a stylesheet that has not parsed yet.
  const cssMs = (name, fallback) => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const n = parseFloat(raw);
    if (!Number.isFinite(n)) return fallback;
    return raw.endsWith('ms') ? n : n * 1000;
  };
  const FLIP_MS        = cssMs('--duration-flip', 250);
  const FLIP_STAGGER   = 50;
  const POST_FLIP_MS   = 400;
  const BOUNCE_MS      = cssMs('--duration-bounce', 500);
  const BOUNCE_STAGGER = 80;

  const KB_LAYOUT = [
    ['Q','W','E','R','T','Y','U','I','O','P'],
    ['A','S','D','F','G','H','J','K','L'],
    ['Enter','Z','X','C','V','B','N','M','⌫'],
  ];

  // ── Sound effects (Web Audio API) ─────────────────────────────
  let audioCtx = null;

  function getAudioCtx() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch { return null; }
    }
    return audioCtx;
  }

  const Sound = {
    click() {
      const ctx = getAudioCtx(); if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = 800;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.03);
    },
    buzz() {
      const ctx = getAudioCtx(); if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = 200;
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.1);
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.1);
    },
    ding() {
      const ctx = getAudioCtx(); if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.setValueAtTime(523, ctx.currentTime);       // C5
      osc.frequency.setValueAtTime(659, ctx.currentTime + 0.12); // E5
      osc.frequency.setValueAtTime(784, ctx.currentTime + 0.24); // G5
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime + 0.5);
    },
  };

  // ── Safe localStorage helpers ─────────────────────────────────
  function safeGet(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      toast(t('storage_error'));
      return false;
    }
  }

  // Declared here rather than beside toast() itself: the init block below runs
  // before that point in the file, and a `let` is not hoisted the way the
  // function is.
  let toastTimer = null;

  function safeRemove(key) {
    try { localStorage.removeItem(key); return true; } catch { return false; }
  }

  // ── Settings (localStorage) ─────────────────────────────────────
  const SETTINGS_KEY = 'wg_settings';

  function defaultSettings() {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    return { dark: prefersDark, hc: false, easy: false, hard: false, theme: 'all', wordLength: 5, wordDifficulty: 'any', sound: true, haptics: true };
  }

  function loadSettings() {
    return Object.assign(defaultSettings(), safeGet(SETTINGS_KEY));
  }

  function saveSettings(s) {
    safeSet(SETTINGS_KEY, s);
  }

  function applySettings() {
    const s = loadSettings();
    document.body.classList.toggle('dark', s.dark);
    document.body.classList.toggle('hc', s.hc);
    document.querySelectorAll('[data-setting]').forEach(el => {
      el.checked = s[el.dataset.setting] || false;
    });
  }

  function toggleSetting(key) {
    // Warn when toggling hard mode mid-game
    if (key === 'hard' && eng.currentRow > 0 && !eng.gameOver) {
      toast(t('hard_mid_game'));
      return;
    }
    const s = loadSettings();
    s[key] = !s[key];
    saveSettings(s);
    applySettings();
    updateRuleTries();
    // Show feedback toast
    const label = t(key + '_mode') || t(key);
    const state = s[key] ? t('on') : t('off');
    const icon = key === 'dark' ? (s[key] ? ' 🌙' : ' ☀️') : '';
    toast(`${label} ${state}${icon}`);
    // Update badge after toggle
    if (key === 'easy' || key === 'hard') {
      const badge = document.querySelector('[data-mode-badge]');
      const settings = loadSettings();
      if (badge) {
        if (settings.easy && !eng.daily) {
          badge.textContent = 'Easy (8/8)';
          badge.hidden = false;
        } else if (settings.hard) {
          badge.textContent = 'Hard';
          badge.hidden = false;
        } else {
          badge.hidden = true;
        }
      }
    }
  }

  // Update the tries count and word length in rule text based on current mode
  function updateRuleTries() {
    const s = loadSettings();
    const tries = (s.easy) ? 8 : 6;
    const wordLen = s.wordLength || 5;
    const lang = getLanguage();
    let base = t('htp_rule');
    if (lang === 'en') {
      // English: "Guess the hidden 5-letter word in 6 tries."
      base = base.replace(/\d+(?=-letter)/, wordLen);
      base = base.replace(/\d+(?=\s+tries)/, tries);
    } else {
      // Myanmar: replace first number (word length) and second number (tries)
      const nums = base.match(/\d+/g);
      if (nums && nums.length >= 2) {
        base = base.replace(nums[0], String(wordLen));
        base = base.replace(nums[1], String(tries));
      }
    }
    document.querySelectorAll('[data-i18n="htp_rule"]').forEach(el => {
      el.textContent = base;
    });
  }

  // ── Haptics (#11) ───────────────────────────────────────────────
  // navigator.vibrate is Android-and-Chromium only; iOS Safari has never
  // supported it. Feature-detected rather than assumed, and the settings row
  // stays hidden where it would do nothing.
  const CAN_VIBRATE = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  function buzz(pattern) {
    if (!CAN_VIBRATE || !loadSettings().haptics) return;
    try { navigator.vibrate(pattern); } catch { /* some browsers gate this */ }
  }

  (function revealHapticsSetting() {
    const row = document.querySelector('[data-haptics-row]');
    if (row) row.hidden = !CAN_VIBRATE;
  })();

  // ── Install prompt (#13) ────────────────────────────────────────
  // Chromium fires this instead of showing its own bar once the app qualifies;
  // the banner stays hidden unless it does, so browsers that never fire it
  // (Safari, Firefox) simply never see it.
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstall = e;
    const banner = document.querySelector('[data-install-banner]');
    if (banner) banner.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    const banner = document.querySelector('[data-install-banner]');
    if (banner) banner.hidden = true;
  });

  document.addEventListener('click', async e => {
    if (!e.target.closest('[data-install]')) return;
    const banner = document.querySelector('[data-install-banner]');
    if (!deferredInstall) { if (banner) banner.hidden = true; return; }
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    if (banner) banner.hidden = true;
  });

  // CLAUDE.md allows one global, `window.WG`. Exposed so the suites can check
  // the difficulty ordering directly instead of inferring it from samples.
  window.WG = Object.assign(window.WG || {}, { wordEase, narrowByDifficulty, parseCustomWords, inSeason });

  // ── Custom word lists (#27) ─────────────────────────────────────
  // #48 taught this lesson once already: a link that supplies words without
  // validation builds a board no guess can match. A whole imported list is the
  // same failure multiplied, so nothing enters the pool that the game could
  // not also accept as a guess.
  const CUSTOM_KEY = 'wg_custom_words';
  const CUSTOM_MAX = 500;   // localStorage is finite and so is the player's patience

  function parseCustomWords(text) {
    const seen = new Set();
    let skipped = 0;
    for (const raw of String(text).split(/[\s,;]+/)) {
      const w = raw.trim().toUpperCase();
      if (!w) continue;
      // A-Z only and a length the UI actually plays. Anything else would be
      // dead weight at best and an unwinnable board at worst.
      if (!/^[A-Z]+$/.test(w) || !PLAYABLE_LENGTHS.includes(w.length)) { skipped++; continue; }
      if (seen.has(w)) { skipped++; continue; }
      if (seen.size >= CUSTOM_MAX) { skipped++; continue; }
      seen.add(w);
    }
    return { words: [...seen], skipped };
  }

  function loadCustomWords() {
    const raw = safeGet(CUSTOM_KEY);
    return Array.isArray(raw) ? raw : [];
  }

  function saveCustomWords(words) {
    if (words && words.length) safeSet(CUSTOM_KEY, words);
    else safeRemove(CUSTOM_KEY);
    registerCustomWords();
  }

  // Imported answers must be guessable too, exactly as themed answers are.
  function registerCustomWords() {
    for (const w of loadCustomWords()) VALID_SET.add(w);
  }

  function customStatus() {
    const el = document.querySelector('[data-custom-status]');
    if (!el) return;
    const n = loadCustomWords().length;
    el.textContent = n ? t('custom_loaded', { n, skipped: el.dataset.skipped || 0 }) : t('custom_none');
  }

  document.addEventListener('change', e => {
    const input = e.target.closest('[data-custom-file]');
    if (!input || !input.files || !input.files[0]) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { words, skipped } = parseCustomWords(reader.result);
      const status = document.querySelector('[data-custom-status]');
      if (!words.length) {
        if (status) { status.dataset.skipped = skipped; status.textContent = t('custom_empty'); }
        return;
      }
      if (status) status.dataset.skipped = skipped;
      saveCustomWords(words);
      customStatus();
      renderThemeControls();
      syncThemeButtons();
      showThemePreview(null);
    };
    reader.readAsText(input.files[0]);
    input.value = '';   // so re-importing the same file fires again
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('[data-custom-clear]')) return;
    const settings = loadSettings();
    if (settings.theme === 'custom') { settings.theme = 'all'; saveSettings(settings); }
    saveCustomWords([]);
    const status = document.querySelector('[data-custom-status]');
    if (status) delete status.dataset.skipped;
    customStatus();
    renderThemeControls();
    syncThemeButtons();
    showThemePreview(null);
  });


  // `?list=PLUM,GRAPE,...` — the "or URL" half of #27. Same validation as the
  // file route, and it announces itself: a link should not be able to swap the
  // player's list out from under them silently. Nothing here is trusted; the
  // words are filtered exactly as an imported file would be.
  (function importListFromUrl() {
    const raw = new URLSearchParams(window.location.search).get('list');
    if (!raw) return;
    const { words, skipped } = parseCustomWords(decodeURIComponent(raw));
    if (!words.length) { toast(t('custom_empty')); return; }
    saveCustomWords(words);
    const status = document.querySelector('[data-custom-status]');
    if (status) status.dataset.skipped = skipped;
    toast(t('custom_loaded', { n: words.length, skipped }));
  })();

  // Apply on load
  registerCustomWords();
  ensureThemeAvailable();
  renderThemeControls();   // before applyTranslations, which fills the labels
  applySettings();
  applyTranslations();
  syncLangButtons();
  syncThemeButtons();
  syncWordLengthButtons();
  syncDifficultyButtons();
  customStatus();
  showThemePreview(null);
  updateDailyThemeBanner();

  // Settings overlay open/close
  let settingsOpener = null;

  document.addEventListener('click', e => {
    const overlay = document.querySelector('[data-settings-overlay]');
    if (!overlay) return;
    if (e.target.closest('[data-settings-open]')) {
      settingsOpener = e.target.closest('[data-settings-open]');
      applySettings();
      overlay.hidden = false;
      trapFocus(overlay);
    }
    if (e.target.closest('[data-settings-close]')) {
      overlay.hidden = true;
      if (settingsOpener) { settingsOpener.focus(); settingsOpener = null; }
    }
  });

  document.addEventListener('change', e => {
    if (e.target.matches('[data-setting]')) {
      toggleSetting(e.target.dataset.setting);
    }
  });

  // ── Language switcher ──────────────────────────────────────────
  function syncLangButtons() {
    const lang = getLanguage();
    document.querySelectorAll('[data-lang]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.lang === lang);
    });
    // Update how-to-play button text
    const howtoBtn = document.querySelector('[data-howto-toggle]');
    if (howtoBtn) {
      const details = document.querySelector('[data-howto-details]');
      const expanded = details && details.open;
      howtoBtn.textContent = t('how_to_play') + (expanded ? ' ▴' : ' ▾');
    }
  }

  // ── Theme selector ─────────────────────────────────────────────
  // The chips and the stats tabs are built from THEME_KEYS rather than written
  // out by hand. Twenty-four elements had to be edited in step with the data
  // before this, across index.html and two lists in script.js, and that
  // duplication is what let theme/length combos ship empty (#44).
  function renderThemeControls() {
    const menu = document.querySelector('[data-theme-selector]');
    if (menu) {
      menu.innerHTML = '';
      for (const key of MENU_THEME_KEYS()) {
        const b = document.createElement('button');
        b.className = 'theme-chip';
        b.dataset.theme = key;
        b.setAttribute('aria-pressed', 'false');
        b.setAttribute('data-i18n', 'theme_' + key);
        b.textContent = t('theme_' + key);
        menu.appendChild(b);
      }
    }

    // Every theme keeps a tab, in season or not, so a seasonal record does not
    // vanish for eleven months. Roving tabindex is set up here and maintained
    // by renderStats().
    const tabs = document.querySelector('[data-stats-tablist]');
    if (tabs) {
      tabs.innerHTML = '';
      // Seasonal themes keep a tab all year so their record stays readable;
      // "custom" only earns one once a list actually exists.
      const statsKeys = THEME_KEYS.filter(k => k !== 'custom' || loadCustomWords().length > 0);
      statsKeys.forEach((key, i) => {
        const b = document.createElement('button');
        b.className = 'stats-theme-chip' + (i === 0 ? ' active' : '');
        b.id = 'stats-tab-' + key;
        b.dataset.statsTheme = key;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
        b.setAttribute('aria-controls', 'stats-panel');
        b.tabIndex = i === 0 ? 0 : -1;
        b.setAttribute('data-i18n', 'theme_' + key);
        b.textContent = t('theme_' + key);
        tabs.appendChild(b);
      });
    }
  }

  // A theme saved while in season must not strand the player on a chip that is
  // no longer offered — fall back to "all" rather than silently playing it.
  function ensureThemeAvailable() {
    const settings = loadSettings();
    if (settings.theme === 'custom' && loadCustomWords().length === 0) {
      settings.theme = 'all';
      saveSettings(settings);
      return;
    }
    if (settings.theme && settings.theme !== 'all' && THEMES[settings.theme] && !inSeason(settings.theme)) {
      settings.theme = 'all';
      saveSettings(settings);
    }
  }

  // How many answers a theme actually offers at the length currently selected.
  // Mirrors the pool pickWord() builds, so the number shown is the number the
  // game will draw from — difficulty is left out on purpose, since it halves
  // whatever this reports rather than changing what the theme contains.
  function themeWordCount(theme) {
    const len = loadSettings().wordLength || 5;
    const pool = theme === 'custom' ? loadCustomWords()
      : (theme && theme !== 'all' && THEMES[theme]) ? THEMES[theme]
      : (ANSWER_POOLS[len] || ANSWERS);
    return pool.filter(w => w.length === len).length;
  }

  function countLabel(n) {
    return n === 0 ? t('no_words') : n === 1 ? t('one_word') : t('n_words', { n });
  }

  // The count goes into each chip's accessible name, so it reaches a screen
  // reader without a live region announcing on every hover.
  function syncThemeCounts() {
    document.querySelectorAll('[data-theme]').forEach(btn => {
      const name = t('theme_' + btn.dataset.theme);
      btn.setAttribute('aria-label', `${name}, ${countLabel(themeWordCount(btn.dataset.theme))}`);
    });
  }

  function showThemePreview(theme) {
    const el = document.querySelector('[data-theme-preview]');
    if (!el) return;
    const key = theme || loadSettings().theme || 'all';
    el.textContent = `${t('theme_' + key)} · ${countLabel(themeWordCount(key))}`;
  }

  // #7: the preview is the only theme-dependent text on the menu, so a theme
  // change fades it out and back rather than swapping the words instantly.
  function fadeThemePreview(theme) {
    const el = document.querySelector('[data-theme-preview]');
    if (!el) return showThemePreview(theme);
    // The CSS transition is neutralised by the reduced-motion block, but this
    // timeout is not — without the guard the text would still lag behind the
    // click by 120ms for someone who asked for no motion.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return showThemePreview(theme);
    }
    el.setAttribute('data-fading', '');
    setTimeout(() => {
      showThemePreview(theme);
      el.removeAttribute('data-fading');
    }, 120);
  }

  function syncThemeButtons() {
    const settings = loadSettings();
    document.querySelectorAll('[data-theme]').forEach(btn => {
      const isActive = btn.dataset.theme === settings.theme;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive);
    });
    syncThemeCounts();
  }

  // Daily theme banner
  function updateDailyThemeBanner() {
    const el = document.querySelector('[data-daily-theme-banner]');
    if (!el) return;
    const dailyTheme = getDailyTheme();
    const emoji = THEME_EMOJI[dailyTheme] || '';
    el.textContent = `${emoji} ${t('daily_theme')}: ${t('theme_' + dailyTheme)}`;
    el.hidden = false;
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-theme]');
    if (!btn) return;
    const s = loadSettings();
    s.theme = btn.dataset.theme;
    saveSettings(s);
    syncThemeButtons();
    fadeThemePreview(btn.dataset.theme);
    // Announce theme to screen readers
    const themeName = btn.dataset.theme === 'all' ? t('theme_all') : t('theme_' + btn.dataset.theme);
    live(t('theme_announce', { theme: themeName }));
  });

  // Preview whichever chip is under the pointer or holds focus, and fall back
  // to the selected theme when neither. Focus is wired as well as hover so the
  // count is not mouse-only.
  const themeSelector = document.querySelector('[data-theme-selector]');
  if (themeSelector) {
    const peek = e => {
      const btn = e.target.closest('[data-theme]');
      if (btn) showThemePreview(btn.dataset.theme);
    };
    themeSelector.addEventListener('mouseover', peek);
    themeSelector.addEventListener('focusin', peek);
    themeSelector.addEventListener('mouseleave', () => showThemePreview(null));
    themeSelector.addEventListener('focusout', () => showThemePreview(null));
  }

  // ── Word length selector ──────────────────────────────────────
  function syncWordLengthButtons() {
    const settings = loadSettings();
    document.querySelectorAll('[data-word-length]').forEach(btn => {
      const isActive = Number(btn.dataset.wordLength) === (settings.wordLength || 5);
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive);
    });
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-word-length]');
    if (!btn) return;
    const s = loadSettings();
    s.wordLength = Number(btn.dataset.wordLength);
    saveSettings(s);
    syncWordLengthButtons();
    syncThemeCounts();
    fadeThemePreview(null);
  });

  function syncDifficultyButtons() {
    const settings = loadSettings();
    document.querySelectorAll('[data-difficulty]').forEach(btn => {
      const isActive = btn.dataset.difficulty === (settings.wordDifficulty || 'any');
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive);
    });
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-difficulty]');
    if (!btn) return;
    const s = loadSettings();
    s.wordDifficulty = btn.dataset.difficulty;
    saveSettings(s);
    syncDifficultyButtons();
  });

  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-lang]');
    if (!btn) return;
    setLanguage(btn.dataset.lang);
    syncLangButtons();
    // The counts live in the chips' accessible names and in the preview text,
    // neither of which applyTranslations() touches.
    syncThemeCounts();
    showThemePreview(null);
  });

  // ── Stats (localStorage) ───────────────────────────────────────
  const STATS_KEY = 'wg_stats';

  function emptyThemeStats() {
    // solveMs/solveCount are kept as a running total rather than an average, so
    // a new result folds in without re-deriving from history the game does not
    // keep. solveCount is not `won`: a win with no reliable clock (a restored
    // daily, say) adds to one and not the other.
    return { played: 0, won: 0, currentStreak: 0, bestStreak: 0,
             distribution: [0, 0, 0, 0, 0, 0], solveMs: 0, solveCount: 0 };
  }

  function defaultStats() {
    const stats = {};
    THEME_KEYS.forEach(k => { stats[k] = emptyThemeStats(); });
    return stats;
  }

  function loadStats() {
    const raw = safeGet(STATS_KEY);
    // Migration: if old flat format, wrap as {all: oldStats}
    if (raw && typeof raw.played === 'number') {
      const migrated = defaultStats();
      migrated.all = Object.assign(emptyThemeStats(), raw);
      saveStats(migrated);
      return migrated;
    }
    // Merge per bucket, not just at the top level: a stored theme object
    // replaces the default wholesale, so records written before solveMs
    // existed would come back missing it and read as NaN.
    const merged = defaultStats();
    for (const [key, value] of Object.entries(raw || {})) {
      merged[key] = Object.assign(emptyThemeStats(), value);
    }
    return merged;
  }

  function saveStats(s) {
    safeSet(STATS_KEY, s);
  }

  let activeStatsTheme = 'all';

  function updateStats(won, solveMs) {
    const s = loadStats();
    const settings = loadSettings();
    const themeKey = settings.theme && settings.theme !== 'all' ? settings.theme : 'all';

    // Update the 'all' bucket and the theme's own. themeKey is already 'all'
    // when no theme is selected, so dedupe — otherwise the default case counts
    // every game twice: played, wins, streak and distribution all doubled.
    [...new Set(['all', themeKey])].forEach(key => {
      if (!s[key]) s[key] = emptyThemeStats();
      s[key].played++;
      if (won) {
        s[key].won++;
        s[key].currentStreak++;
        if (s[key].currentStreak > s[key].bestStreak) s[key].bestStreak = s[key].currentStreak;
        if (Number.isFinite(solveMs) && solveMs > 0) {
          s[key].solveMs += solveMs;
          s[key].solveCount++;
        }
        const guessNum = eng.history.length;
        const maxGuesses = eng.rows || 6;
        if (guessNum >= 1 && guessNum <= maxGuesses) {
          while (s[key].distribution.length < maxGuesses) s[key].distribution.push(0);
          s[key].distribution[guessNum - 1]++;
        }
      } else {
        s[key].currentStreak = 0;
      }
    });

    saveStats(s);
    return s;
  }

  // Split out of renderStats, which was doing four unrelated jobs in 92 lines.
  // This one is a cross-theme view: it reads the whole stats object, not the
  // selected theme, and so does not change as the tabs do.
  function renderPopularity(statsData) {
  // #35 — which themes get played, ranked. The per-theme counts already
  // existed; nothing had ever put them side by side.
  document.querySelectorAll('[data-popularity]').forEach(container => {
    container.innerHTML = '';
    const ranked = THEME_KEYS
      .filter(k => k !== 'all')
      .map(k => ({ key: k, played: (statsData[k] && statsData[k].played) || 0 }))
      .filter(r => r.played > 0)
      .sort((a, b) => b.played - a.played);

    const title = document.createElement('p');
    title.className = 'popularity-title';
    title.textContent = t('popularity');
    container.appendChild(title);

    if (!ranked.length) {
      const empty = document.createElement('p');
      empty.className = 'popularity-title';
      empty.textContent = t('no_games_yet');
      container.appendChild(empty);
      return;
    }

    const top = ranked[0].played;
    for (const { key, played } of ranked) {
      const row = document.createElement('div');
      row.className = 'pop-row';
      const pct = Math.round((played / top) * 100);
      const label = document.createElement('span');
      label.className = 'pop-label';
      label.textContent = t('theme_' + key);
      const wrap = document.createElement('div');
      wrap.className = 'pop-bar-wrap';
      const bar = document.createElement('div');
      bar.className = 'pop-bar';
      bar.style.width = `${pct}%`;
      wrap.appendChild(bar);
      const count = document.createElement('span');
      count.className = 'pop-count';
      count.textContent = played;
      row.append(label, wrap, count);
      container.appendChild(row);
    }
  });
  }

  // The guess-distribution chart for whichever theme is selected.
  function renderDistribution(themeStats) {
  // Distribution chart
  const maxDist = Math.max(...themeStats.distribution, 1);
  document.querySelectorAll('[data-dist]').forEach(container => {
    container.innerHTML = '';
    const distLen = themeStats.distribution.length;
    for (let i = 0; i < distLen; i++) {
      const count = themeStats.distribution[i] || 0;
      const pctBar = Math.round((count / maxDist) * 100);
      const row = document.createElement('div');
      row.className = 'dist-row';
      row.innerHTML = `<span class="dist-label">${i + 1}</span><div class="dist-bar-wrap"><div class="dist-bar" style="width:${pctBar}%"></div></div><span class="dist-count">${count}</span>`;
      container.appendChild(row);
    }
  });
  }

  function renderStats(s) {
    const statsData = s || loadStats();
    const themeStats = statsData[activeStatsTheme] || emptyThemeStats();
    const pct = themeStats.played ? Math.round((themeStats.won / themeStats.played) * 100) : 0;

    document.querySelectorAll('[data-stat="played"]').forEach(el => { el.textContent = themeStats.played; });
    document.querySelectorAll('[data-stat="win-pct"]').forEach(el => { el.textContent = pct; });
    document.querySelectorAll('[data-stat="streak"]').forEach(el => {
      el.textContent = themeStats.currentStreak > 0 ? `${themeStats.currentStreak} 🔥` : themeStats.currentStreak;
    });
    document.querySelectorAll('[data-stat="best"]').forEach(el => { el.textContent = themeStats.bestStreak; });

    // #37 — average solve time for this theme. An em dash until there is a
    // solved game with a clock behind it; an average over nothing is a lie.
    const avgSecs = themeStats.solveCount ? Math.round(themeStats.solveMs / themeStats.solveCount / 1000) : 0;
    const avgText = avgSecs
      ? `${Math.floor(avgSecs / 60)}:${String(avgSecs % 60).padStart(2, '0')}`
      : '—';
    document.querySelectorAll('[data-stat="avg-time"]').forEach(el => { el.textContent = avgText; });

    renderPopularity(statsData);
    renderDistribution(themeStats);

    // Sync theme tabs — roving tabindex: only the selected tab is in tab order
    document.querySelectorAll('[data-stats-theme]').forEach(btn => {
      const isActive = btn.dataset.statsTheme === activeStatsTheme;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive);
      btn.tabIndex = isActive ? 0 : -1;
      if (isActive) {
        const panel = document.querySelector('[data-stats-panel]');
        if (panel && btn.id) panel.setAttribute('aria-labelledby', btn.id);
      }
    });
  }

  // ── Achievement system ────────────────────────────────────────
  const ACHIEVEMENTS_KEY = 'wg_achievements';

  const ACHIEVEMENTS = [
    { id: 'first_win',    emoji: '🏆', nameKey: 'ach_first_win',    descKey: 'ach_first_win_desc' },
    { id: 'on_fire',      emoji: '🔥', nameKey: 'ach_on_fire',      descKey: 'ach_on_fire_desc' },
    { id: 'unstoppable',  emoji: '⚡', nameKey: 'ach_unstoppable',  descKey: 'ach_unstoppable_desc' },
    { id: 'perfectionist',emoji: '🎯', nameKey: 'ach_perfectionist',descKey: 'ach_perfectionist_desc' },
    { id: 'speed_demon',  emoji: '⏱️', nameKey: 'ach_speed_demon',  descKey: 'ach_speed_demon_desc' },
    { id: 'theme_master', emoji: '🎓', nameKey: 'ach_theme_master', descKey: 'ach_theme_master_desc' },
    { id: 'word_wizard',  emoji: '🧙', nameKey: 'ach_word_wizard',  descKey: 'ach_word_wizard_desc' },
    { id: 'century',      emoji: '💯', nameKey: 'ach_century',      descKey: 'ach_century_desc' },
    { id: 'all_rounder',  emoji: '🎲', nameKey: 'ach_all_rounder',  descKey: 'ach_all_rounder_desc' },
    { id: 'daily_devotee',emoji: '📅', nameKey: 'ach_daily_devotee',descKey: 'ach_daily_devotee_desc' },
    { id: 'collector',    emoji: '🏅', nameKey: 'ach_collector',    descKey: 'ach_collector_desc' },
    { id: 'completionist',emoji: '👑', nameKey: 'ach_completionist',descKey: 'ach_completionist_desc' },
  ];

  function loadAchievements() {
    return safeGet(ACHIEVEMENTS_KEY) || [];
  }

  function saveAchievements(list) {
    safeSet(ACHIEVEMENTS_KEY, list);
  }

  function hasAchievement(id) {
    return loadAchievements().includes(id);
  }

  function unlockAchievement(id) {
    if (hasAchievement(id)) return false;
    const list = loadAchievements();
    list.push(id);
    saveAchievements(list);
    const ach = ACHIEVEMENTS.find(a => a.id === id);
    if (ach) toast(`${ach.emoji} ${t(ach.nameKey)}`);
    renderAchievements();
    return true;
  }

  function checkAchievements(won) {
    if (!won) return;
    const s = loadStats();
    const allStats = s.all || { played: 0, won: 0, currentStreak: 0, bestStreak: 0 };

    // First Win
    unlockAchievement('first_win');

    // On Fire (3-game streak)
    if (allStats.currentStreak >= 3) unlockAchievement('on_fire');

    // Unstoppable (5-game streak)
    if (allStats.currentStreak >= 5) unlockAchievement('unstoppable');

    // Perfectionist (win in 1 guess)
    if (eng.history.length === 1) unlockAchievement('perfectionist');

    // Speed Demon (win in under 60 seconds)
    if (eng.startTime) {
      const elapsed = (Date.now() - eng.startTime) / 1000;
      if (elapsed < 60) unlockAchievement('speed_demon');
    }

    // Word Wizard (50 wins)
    if (allStats.won >= 50) unlockAchievement('word_wizard');

    // Century (100 wins)
    if (allStats.won >= 100) unlockAchievement('century');

    // Theme Master (win with every theme)
    const settings = loadSettings();
    if (settings.theme && settings.theme !== 'all') {
      const themeWins = safeGet('wg_theme_wins') || {};
      themeWins[settings.theme] = true;
      safeSet('wg_theme_wins', themeWins);
      const themeList = Object.keys(THEMES);
      if (themeList.every(t => themeWins[t])) unlockAchievement('theme_master');
    }

    // All-Rounder (win with 3+ word lengths)
    const lenWins = safeGet('wg_length_wins') || {};
    lenWins[settings.wordLength || 5] = true;
    safeSet('wg_length_wins', lenWins);
    if (Object.keys(lenWins).length >= 3) unlockAchievement('all_rounder');

    // Daily Devotee (play 7 daily challenges)
    const dailyCount = safeGet('wg_daily_count') || 0;
    if (dailyCount >= 7) unlockAchievement('daily_devotee');

    // Collector (5 achievements)
    if (loadAchievements().length >= 5) unlockAchievement('collector');

    // Completionist (all achievements)
    if (loadAchievements().length >= ACHIEVEMENTS.length) unlockAchievement('completionist');
  }

  function renderAchievements() {
    const container = document.querySelector('[data-achievements]');
    if (!container) return;
    container.innerHTML = '';
    const unlocked = loadAchievements();
    ACHIEVEMENTS.forEach(ach => {
      const isUnlocked = unlocked.includes(ach.id);
      const card = document.createElement('div');
      card.className = 'achievement-card' + (isUnlocked ? ' unlocked' : '');
      card.innerHTML = `
        <span class="achievement-emoji">${isUnlocked ? ach.emoji : '🔒'}</span>
        <span class="achievement-name">${isUnlocked ? t(ach.nameKey) : '???'}</span>
        <span class="achievement-desc">${isUnlocked ? t(ach.descKey) : ''}</span>
      `;
      container.appendChild(card);
    });
  }

  const SHARE_EMOJI = { correct: '🟩', present: '🟨', absent: '⬛' };
  const SHARE_URL   = 'https://nyeinchan-lwin.github.io/wordguess/';

  let eng = {};

  const TIMED_SECONDS = 300;
  const TIMED_BEST_KEY = 'wg_timed_best';

  function initGame(daily, tournament, practice, timed) {
    const isDaily = !!daily;
    const isTournament = !!tournament;
    const isTimed = !!timed && !daily && !tournament;
    // Practice is a free play: the grid grows instead of running out, and
    // nothing it does reaches the stats, streaks or achievements.
    const isPractice = !!practice && !daily && !tournament && !isTimed;
    const challenge = getChallengeParams();   // null when the link is unusable
    const isChallenge = challenge !== null;
    const alreadyDone = isDaily && isDailyComplete();
    const settings = loadSettings();
    // The daily ignores the player's length setting for the same reason it
    // ignores their theme: everyone plays the identical puzzle.
    COLS = isChallenge ? challenge.len
         : isDaily     ? DAILY_LENGTH
         : (settings.wordLength || 5);
    const rows = (isDaily || !settings.easy) ? 6 : 8;
    eng = {
      answer:       isChallenge ? challenge.word : (isDaily ? pickDailyWord() : pickWord(settings.theme)),
      daily:        isDaily,
      tournament:   isTournament,
      practice:     isPractice,
      timed:        isTimed,
      timedScore:   0,
      timedEnd:     isTimed ? Date.now() + TIMED_SECONDS * 1000 : 0,
      challenge:    isChallenge,
      rows:         rows,
      currentRow:   0,
      currentInput: '',
      gameOver:     alreadyDone,
      toastTimer:   null,
      history:      [],
      hintUsed:     false,
    };
    buildGrid();
    buildKeyboard();
    setModal(null);
    updateHintButton();
    updateGuessCounter();
    startTimer();
    // Show challenge banner if in challenge mode
    const challengeBanner = document.querySelector('[data-challenge-banner]');
    if (challengeBanner) challengeBanner.hidden = !isChallenge;
    // Show mode badge
    const badge = document.querySelector('[data-mode-badge]');
    if (badge) {
      const parts = [];
      if (isTournament) {
        const tTheme = getTournamentTheme();
        const emoji = THEME_EMOJI[tTheme] || '';
        parts.push(`🏆 ${t('tournament')} ${emoji}`);
      }
      if (isDaily && !isTournament) {
        // Name the daily's own theme — the player's setting does not apply here.
        const dTheme = getDailyTheme();
        parts.push(`${t('daily')} ${THEME_EMOJI[dTheme] || ''} ${t('theme_' + dTheme)}`.trim());
      }
      if (isTimed) parts.push(`⚡ ${t('timed_mode')}`);
      if (isPractice) parts.push(t('practice_mode'));
      if (settings.easy && !isDaily && !isPractice) parts.push('Easy (8/8)');
      if (settings.hard) parts.push('Hard');
      if (settings.wordDifficulty && settings.wordDifficulty !== 'any' && !isDaily && !isTournament) {
        parts.push(t('diff_' + settings.wordDifficulty));
      }
      if (settings.theme && settings.theme !== 'all' && !isDaily && !isTournament) {
        const emoji = THEME_EMOJI[settings.theme] || '';
        parts.push(`${emoji} ${t('theme_' + settings.theme)}`);
      }
      if (parts.length > 0) {
        badge.textContent = parts.join(' · ');
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    }

    // If daily already completed today, show result
    if (alreadyDone) {
      const saved = loadDaily();
      eng.history = saved.history || [];
      eng.currentRow = eng.history.length;
      // Replay tiles visually
      eng.history.forEach((states, r) => {
        const guess = saved.guesses[r];
        if (guess) revealRowSilent(r, guess, states);
      });
      const won = eng.history.length > 0 &&
                  eng.history[eng.history.length - 1].every(s => s === 'correct');
      if (won) {
        setTimeout(() => setModal(t('solved', { n: eng.history.length }), 'win'), 300);
      } else {
        setTimeout(() => setModal(t('answer_was'), 'lose', eng.answer), 300);
      }
    }
  }

  // Silent row reveal (no animation, used for daily replay)
  function revealRowSilent(rowIdx, guess, states) {
    for (let i = 0; i < COLS; i++) {
      const t = getTile(rowIdx, i);
      if (!t) continue;
      t.textContent = guess[i];
      t.dataset.state = states[i];
      t.setAttribute('aria-label', `${guess[i]} ${states[i]}`);
      updateKey(guess[i], states[i]);
    }
  }

  // Scoped DOM helpers
  function qs(sel)       { return document.querySelector(`[data-screen="en"] ${sel}`); }
  function getTile(r, c) { return qs(`[data-tile="${r}-${c}"]`); }
  function getRow(r)     { return qs(`[data-row="${r}"]`); }

  // One row builder, so a row grown mid-game in practice mode is identical to
  // one built up front — same roles, same aria-labels, same data attributes.
  function appendGridRow(r) {
    const grid = qs('[data-grid]');
    if (!grid) return;
    const rowEl = document.createElement('div');
    rowEl.className = 'grid-row';
    rowEl.setAttribute('role', 'row');
    rowEl.dataset.row = r;
    for (let c = 0; c < COLS; c++) {
      const t = document.createElement('div');
      t.className = 'tile';
      t.setAttribute('role', 'gridcell');
      t.setAttribute('aria-label', 'Empty');
      t.dataset.state = 'empty';
      t.dataset.tile  = `${r}-${c}`;
      rowEl.appendChild(t);
    }
    grid.appendChild(rowEl);
  }

  function buildGrid() {
    const grid = qs('[data-grid]');
    if (!grid) return;
    grid.innerHTML = '';
    const rows = eng.rows || 6;
    for (let r = 0; r < rows; r++) appendGridRow(r);
  }

  function buildKeyboard() {
    const kb = qs('[data-keyboard]');
    if (!kb) return;
    kb.innerHTML = '';
    KB_LAYOUT.forEach(keys => {
      const rowEl = document.createElement('div');
      rowEl.className = 'keyboard-row';
      keys.forEach(k => {
        const btn = document.createElement('button');
        btn.className = 'key' + (k.length > 1 ? ' key--wide' : '');
        btn.textContent = k;
        btn.dataset.key = k;
        btn.type = 'button';
        btn.addEventListener('click', () => handleKey(k));
        rowEl.appendChild(btn);
      });
      kb.appendChild(rowEl);
    });
  }

  // ── Input handling ─────────────────────────────────────────────
  let submitting = false;

  function handleKey(key) {
    if (eng.gameOver) return;
    if (key === '⌫' || key === 'Backspace') return deleteLetter();
    if (key === 'Enter')                     return submitGuess();
    if (/^[A-Za-z]$/.test(key))             addLetter(key.toUpperCase());
  }

  function addLetter(letter) {
    if (eng.currentInput.length >= COLS) return;
    const col = eng.currentInput.length;
    const t   = getTile(eng.currentRow, col);
    if (!t) return;
    eng.currentInput += letter;
    t.textContent = letter;
    t.dataset.state = 'tbd';
    t.setAttribute('aria-label', letter);
    t.classList.remove('tile--pop');
    void t.offsetWidth;          // reflow to restart animation
    t.classList.add('tile--pop');
    if (loadSettings().sound) Sound.click();
  }

  function deleteLetter() {
    if (!eng.currentInput.length) return;
    eng.currentInput = eng.currentInput.slice(0, -1);
    const t = getTile(eng.currentRow, eng.currentInput.length);
    if (!t) return;
    t.textContent = '';
    t.dataset.state = 'empty';
    t.setAttribute('aria-label', 'Empty');
  }

  // ── Hard Mode validation ───────────────────────────────────────
  function validateHardMode(guess) {
    const s = loadSettings();
    if (!s.hard) return true;

    for (let r = 0; r < eng.history.length; r++) {
      const prevGuess = getGuessText(r);
      const prevStates = eng.history[r];

      for (let c = 0; c < COLS; c++) {
        if (prevStates[c] === 'correct' && guess[c] !== prevGuess[c]) {
          toast(t('hard_green', { pos: c + 1, letter: prevGuess[c] }));
          return false;
        }
      }

      for (let c = 0; c < COLS; c++) {
        if (prevStates[c] === 'present' && !guess.includes(prevGuess[c])) {
          toast(t('hard_yellow', { letter: prevGuess[c] }));
          return false;
        }
      }

      for (let c = 0; c < COLS; c++) {
        if (prevStates[c] === 'absent') {
          const letter = prevGuess[c];
          const isHinted = eng.history.some((states, ri) =>
            ri < r && states.some((s, ci) => s !== 'absent' && getGuessText(ri)[ci] === letter)
          );
          if (!isHinted && guess.includes(letter)) {
            toast(t('hard_absent', { letter }));
            return false;
          }
        }
      }
    }
    return true;
  }

  // Refuse the current guess: shake the row, say why if there is anything to
  // say, and make the same noise every other refusal makes. `messageKey` is
  // null for hard mode, which has already toasted the specific letter it wants.
  function rejectGuess(messageKey) {
    shakeRow(eng.currentRow);
    if (messageKey) toast(t(messageKey));
    if (loadSettings().sound) Sound.buzz();
    buzz([30, 40, 30]);
  }

  function submitGuess() {
    if (submitting) return;

    // Every refusal shakes, buzzes and vibrates identically; only the message
    // differs, and hard mode raises its own before getting here. Three copies
    // of this is how the haptics in #11 had to be pasted in three times — a
    // fourth reason to refuse would be a fourth chance to miss one.
    if (eng.currentInput.length < COLS)        return rejectGuess('not_enough');
    if (!VALID_SET.has(eng.currentInput))      return rejectGuess('not_valid');
    if (!validateHardMode(eng.currentInput))   return rejectGuess(null);

    submitting = true;

    const guess   = eng.currentInput;
    const states  = evaluate(guess, eng.answer);
    buzz(20);
    eng.history.push(states);
    revealRow(eng.currentRow, guess, states);

    const won        = states.every(s => s === 'correct');
    const lastRow    = eng.currentRow === (eng.rows || 6) - 1;
    const flipDone   = (COLS - 1) * FLIP_STAGGER + FLIP_MS;
    const postReveal = flipDone + POST_FLIP_MS;

    if (won) {
      eng.gameOver = true;
      if (!eng.timed) stopTimer();
      updateHintButton();
      const scoring = eng.practice || eng.timed;
      const solveMs = eng.startTime ? Date.now() - eng.startTime : 0;
      const stats = scoring ? loadStats() : updateStats(true, solveMs);
      if (!scoring) checkAchievements(true);
      if (eng.tournament) updateTournamentStats(true);
      submitting = false;
      if (eng.daily) saveDaily({ date: todayStr(), done: true, won: true, guesses: eng.history.map((_, i) => getGuessText(i)), history: eng.history });
      setTimeout(() => { bounceRow(eng.currentRow); fireConfetti(); if (loadSettings().sound) Sound.ding(); buzz([40, 60, 120]); }, flipDone);
      const winDelay = flipDone + (COLS - 1) * BOUNCE_STAGGER + BOUNCE_MS + 200;
      if (eng.timed) {
        // The run continues: bank the word and deal another.
        eng.timedScore++;
        eng.gameOver = false;
        updateTimedBadge();
        setTimeout(nextTimedWord, winDelay);
        return;
      }
      setTimeout(() => {
        const settings = loadSettings();
        activeStatsTheme = settings.theme || 'all';
        renderStats(stats);
        setModal(t('solved', { n: eng.currentRow + 1 }), 'win');
      }, winDelay);
    } else if (lastRow && eng.practice) {
      // Unlimited guesses: append a row and carry on rather than ending.
      eng.rows++;
      appendGridRow(eng.rows - 1);
      eng.currentRow++;
      eng.currentInput = '';
      updateGuessCounter();
      submitting = false;
    } else if (lastRow && eng.timed) {
      // Out of guesses on this word only — the run keeps going.
      submitting = false;
      setTimeout(nextTimedWord, postReveal);
    } else if (lastRow) {
      eng.gameOver = true;
      stopTimer();
      updateHintButton();
      const stats = (eng.practice || eng.timed) ? loadStats() : updateStats(false);
      if (eng.tournament) updateTournamentStats(false);
      submitting = false;
      if (eng.daily) saveDaily({ date: todayStr(), done: true, won: false, guesses: eng.history.map((_, i) => getGuessText(i)), history: eng.history });
      setTimeout(() => {
        const settings = loadSettings();
        activeStatsTheme = settings.theme || 'all';
        renderStats(stats);
        setModal(t('answer_was'), 'lose', eng.answer);
      }, postReveal);
    } else {
      eng.currentRow++;
      eng.currentInput = '';
      updateGuessCounter();
      submitting = false;
    }
  }

  // ── Evaluation (standard Wordle algorithm) ─────────────────────
  function evaluate(guess, answer) {
    const result   = Array(COLS).fill('absent');
    const ansChars = answer.split('');
    const gChars   = guess.split('');

    // Pass 1 — exact matches
    for (let i = 0; i < COLS; i++) {
      if (gChars[i] === ansChars[i]) {
        result[i]   = 'correct';
        ansChars[i] = null;
        gChars[i]   = null;
      }
    }
    // Pass 2 — present but wrong position
    for (let i = 0; i < COLS; i++) {
      if (!gChars[i]) continue;
      const j = ansChars.indexOf(gChars[i]);
      if (j !== -1) {
        result[i]   = 'present';
        ansChars[j] = null;
      }
    }
    return result;
  }

  // ── Tile reveal animation ──────────────────────────────────────
  function getGuessText(rowIdx) {
    let word = '';
    for (let c = 0; c < COLS; c++) {
      const t = getTile(rowIdx, c);
      word += t ? t.textContent : '';
    }
    return word;
  }
  function revealRow(rowIdx, guess, states) {
    for (let i = 0; i < COLS; i++) {
      const t = getTile(rowIdx, i);
      const s = states[i];
      setTimeout(() => {
        t.classList.add('tile--flip');
        // Change colour at the exact midpoint (tile is edge-on, invisible)
        setTimeout(() => {
          t.dataset.state = s;
          t.setAttribute('aria-label', `${guess[i]} ${s}`);
        }, FLIP_MS / 2);
        t.addEventListener('animationend', () => t.classList.remove('tile--flip'), { once: true });
      }, i * FLIP_STAGGER);
    }

    // Update keyboard keys once all tiles have finished flipping
    const allDone = (COLS - 1) * FLIP_STAGGER + FLIP_MS;
    setTimeout(() => {
      states.forEach((s, i) => updateKey(guess[i], s));
      live(`${guess}: ${states.join(', ')}`);
    }, allDone);
  }

  const KEY_RANK = { correct: 3, present: 2, absent: 1 };

  function updateKey(letter, state) {
    const btn = qs(`[data-key="${letter}"]`);
    if (!btn) return;
    if ((KEY_RANK[state] || 0) > (KEY_RANK[btn.dataset.state] || 0)) {
      btn.dataset.state = state;
    }
  }

  // ── Win bounce ─────────────────────────────────────────────────
  function bounceRow(rowIdx) {
    for (let i = 0; i < COLS; i++) {
      const t = getTile(rowIdx, i);
      setTimeout(() => {
        t.classList.add('tile--bounce');
        t.addEventListener('animationend', () => t.classList.remove('tile--bounce'), { once: true });
      }, i * BOUNCE_STAGGER);
    }
  }

  // ── Row shake ──────────────────────────────────────────────────
  function shakeRow(r) {
    const rowEl = getRow(r);
    if (!rowEl) return;
    rowEl.classList.remove('grid-row--shake');
    void rowEl.offsetWidth;
    rowEl.classList.add('grid-row--shake');
    rowEl.addEventListener('animationend', () => rowEl.classList.remove('grid-row--shake'), { once: true });
  }

  // ── End-game modal ─────────────────────────────────────────────
  function setModal(message, result, word) {
    const overlay = qs('[data-modal]');
    const card    = qs('[data-modal] .modal-card');
    const msgEl   = qs('[data-modal-message]');
    const wordEl  = qs('[data-modal-word]');
    if (!overlay) return;
    if (message === null) {
      overlay.hidden = true;
      if (card) card.removeAttribute('data-result');
      return;
    }
    if (msgEl)  msgEl.textContent = message;
    if (wordEl) { wordEl.textContent = word || ''; wordEl.hidden = !word; }
    if (card)   card.dataset.result = result || '';

    // Sharing your tournament standing only means something in a tournament;
    // the button used to be offered after every game, including the daily.
    const tourBtn = qs('[data-tournament-share]');
    if (tourBtn) tourBtn.hidden = !eng.tournament;
    overlay.hidden = false;
    live(word ? `${message} ${word}` : message);
    trapFocus(overlay);
  }

  // ── Toast notification ─────────────────────────────────────────
  // The timer used to hang off `eng`, which is declared far below this and is
  // only populated when a game starts. Any toast raised before then — a
  // storage failure during startup, an imported `?list=` — threw
  // "Cannot access 'eng' before initialization" and took the rest of the init
  // script down with it. It owns its own handle now.
  function toast(msg) {
    const el = document.querySelector('[data-toast]');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    live(msg);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 1200);
  }

  // ── Confetti ───────────────────────────────────────────────────
  // Read from the tokens rather than restated, so a palette change carries.
  const CONFETTI_COLORS = ['--color-correct', '--color-present', '--color-accent']
    .map(v => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#4a7f46')
    .concat(['#d4a017', '#e85d3a', '#4a90d9', '#9b59b6']);

  function fireConfetti() {
    const container = document.querySelector('[data-confetti]');
    if (!container) return;
    container.hidden = false;
    container.innerHTML = '';
    for (let i = 0; i < 60; i++) {
      const piece = document.createElement('div');
      piece.className = 'confetti-piece';
      const color = CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)];
      const left = Math.random() * 100;
      const delay = Math.random() * 0.8;
      const duration = 1.5 + Math.random() * 1.5;
      const size = 6 + Math.random() * 8;
      const shape = Math.random() > 0.5 ? '50%' : '0';
      piece.style.cssText = `
        left: ${left}%;
        width: ${size}px;
        height: ${size}px;
        background: ${color};
        border-radius: ${shape};
        animation: confetti-fall ${duration}s ease-out ${delay}s forwards;
      `;
      container.appendChild(piece);
    }
    setTimeout(() => { container.hidden = true; }, 3500);
  }

  // ── Screen-reader live region ──────────────────────────────────
  function live(msg) {
    const el = document.querySelector('[data-announce]');
    if (el) el.textContent = msg;
  }

  // ── Focus trap for modals ──────────────────────────────────────
  function trapFocus(modal) {
    // Recomputed on every Tab, not cached: the stats tablist uses a roving tabindex,
    // so which elements are tabbable changes while the modal is open. Elements with
    // tabindex="-1" must be excluded or they become bogus trap boundaries.
    function tabbables() {
      return Array.from(modal.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]'
      )).filter(el => el.tabIndex >= 0 && !el.disabled && !el.hidden);
    }

    const initial = tabbables();
    if (initial.length === 0) return;

    function handler(e) {
      if (e.key !== 'Tab') return;

      const focusable = tabbables();
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    modal.addEventListener('keydown', handler);
    initial[0].focus();

    // Auto-remove trap when modal closes
    const observer = new MutationObserver(() => {
      if (modal.hidden) {
        modal.removeEventListener('keydown', handler);
        observer.disconnect();
      }
    });
    observer.observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  }

  // ── Share result ───────────────────────────────────────────────
  function buildShareText() {
    const won   = eng.history.length > 0 &&
                  eng.history[eng.history.length - 1].every(s => s === 'correct');
    const score = won ? eng.history.length : 'X';
    const grid  = eng.history
      .map(states => states.map(s => SHARE_EMOJI[s]).join(''))
      .join('\n');
    const maxG = eng.rows || 6;
    const settings = loadSettings();
    // A daily result is only comparable against the same day's daily, so label
    // it as one and name its own theme rather than the player's setting.
    const theme = eng.daily ? getDailyTheme() : settings.theme;
    let themeLine = '';
    if (theme && theme !== 'all') {
      themeLine = ` ${THEME_EMOJI[theme] || ''} ${t('theme_' + theme)}`;
    }
    const label = eng.daily ? `${t('daily')} ${todayStr()}` : 'WordGuess';
    return `${label} ${score}/${maxG}${themeLine}\n\n${grid}\n\nPlay: ${SHARE_URL}`;
  }

  function copyToClipboard(text) {
    return new Promise((resolve, reject) => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(resolve).catch(reject);
      } else {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          resolve();
        } catch (e) {
          reject(e);
        }
      }
    });
  }

  function shareResult() {
    const text = buildShareText();
    copyToClipboard(text)
      .then(() => toast(t('copied')))
      .catch(() => toast(t('copied')));
  }

  function shareChallenge() {
    if (!eng.answer) return;
    const settings = loadSettings();
    const link = generateChallengeLink(eng.answer, settings.theme, COLS);
    const text = `${t('challenge_challenge')}\n\n${link}`;
    copyToClipboard(text)
      .then(() => toast(t('copied')))
      .catch(() => toast(t('copied')));
  }

  function shareTournament() {
    const text = buildTournamentShareText();
    copyToClipboard(text)
      .then(() => toast(t('copied')))
      .catch(() => toast(t('copied')));
  }

  document.addEventListener('click', e => {
    if (e.target.closest('[data-modal-share]')) shareResult();
    if (e.target.closest('[data-challenge-share]')) shareChallenge();
    if (e.target.closest('[data-tournament-share]')) shareTournament();
  });

  // ── Game timer ──────────────────────────────────────────────────
  let timerInterval = null;

  function startTimer() {
    stopTimer();
    eng.startTime = Date.now();
    const el = document.querySelector('[data-game-timer]');
    if (!el) return;
    const paint = secs => {
      const min = Math.floor(secs / 60);
      const sec = secs % 60;
      el.textContent = `${min}:${String(sec).padStart(2, '0')}`;
    };
    if (eng.timed) paint(Math.max(0, Math.round((eng.timedEnd - Date.now()) / 1000)));
    timerInterval = setInterval(() => {
      if (eng.timed) {
        // Counts down, and the run ends when it lands on zero.
        const left = Math.max(0, Math.round((eng.timedEnd - Date.now()) / 1000));
        paint(left);
        el.toggleAttribute('data-low', left <= 30);
        if (left <= 0) endTimedRun();
        return;
      }
      paint(Math.floor((Date.now() - eng.startTime) / 1000));
    }, 1000);
  }

  function updateTimedBadge() {
    const badge = document.querySelector('[data-mode-badge]');
    if (!badge || !eng.timed) return;
    badge.textContent = `⚡ ${t('timed_mode')} · ${eng.timedScore} ${t('timed_solved')}`;
    badge.hidden = false;
  }

  // A fresh word on the same run: board and keyboard reset, timer and score kept.
  function nextTimedWord() {
    if (eng.gameOver) return;
    const settings = loadSettings();
    eng.answer       = pickWord(settings.theme);
    eng.rows         = settings.easy ? 8 : 6;
    eng.currentRow   = 0;
    eng.currentInput = '';
    eng.history      = [];
    eng.hintUsed     = false;
    buildGrid();
    buildKeyboard();
    setModal(null);
    updateGuessCounter();
    updateHintButton();
    updateTimedBadge();
  }

  function endTimedRun() {
    if (eng.gameOver) return;
    eng.gameOver = true;
    stopTimer();
    updateHintButton();
    const best = Math.max(Number(safeGet(TIMED_BEST_KEY)) || 0, eng.timedScore);
    safeSet(TIMED_BEST_KEY, best);
    setModal(`${t('timed_score', { n: eng.timedScore })} · ${t('timed_best', { n: best })}`,
             eng.timedScore > 0 ? 'win' : 'lose');
  }

  function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
  }

  // ── Guess counter ────────────────────────────────────────────────
  function updateGuessCounter() {
    const el = document.querySelector('[data-guess-counter]');
    if (!el) return;
    if (eng.practice) {
      // Nothing to count down to — show guesses taken instead.
      el.textContent = `${eng.currentRow}`;
      el.removeAttribute('data-low');
      return;
    }
    const remaining = (eng.rows || 6) - eng.currentRow;
    el.textContent = `${remaining}/${eng.rows || 6}`;
    el.toggleAttribute('data-low', remaining <= 1);
  }

  // ── Hint function ────────────────────────────────────────────────
  function updateHintButton() {
    const btn = document.querySelector('[data-hint]');
    if (!btn) return;
    if (eng.gameOver || eng.hintUsed) {
      btn.disabled = true;
      btn.innerHTML = eng.hintUsed ? '💡 ' + t('hint_used') : '💡 Hint';
    } else {
      btn.disabled = false;
      btn.innerHTML = '💡 Hint';
    }
  }

  function giveHint() {
    if (eng.gameOver || eng.hintUsed) return;

    // Find positions not yet known to be correct from past guesses
    const candidates = [];
    for (let c = 0; c < COLS; c++) {
      const alreadyCorrect = eng.history.some(states => states[c] === 'correct');
      if (!alreadyCorrect) candidates.push(c);
    }

    if (candidates.length === 0) {
      toast(t('all_revealed'));
      return;
    }

    const pickIdx = candidates[Math.floor(Math.random() * candidates.length)];
    const hintLetter = eng.answer[pickIdx];
    eng.hintUsed = true;

    toast(t('hint_letter', { letter: hintLetter, pos: pickIdx + 1 }));
    updateHintButton();
  }

  document.addEventListener('click', e => {
    if (e.target.closest('[data-hint]')) giveHint();
  });

  // ── How-to-play toggle ───────────────────────────────────────────
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-howto-toggle]');
    if (!btn) return;
    const details = document.querySelector('[data-howto-details]');
    if (!details) return;
    details.open = !details.open;
    btn.setAttribute('aria-expanded', details.open);
    btn.textContent = t('how_to_play') + (details.open ? ' ▴' : ' ▾');
  });

  // ── Stats overlay ──────────────────────────────────────────────
  let statsOpener = null;

  document.addEventListener('click', e => {
    const overlay = document.querySelector('[data-stats-overlay]');
    if (!overlay) return;
    if (e.target.closest('[data-stats-open]')) {
      statsOpener = e.target.closest('[data-stats-open]');
      activeStatsTheme = 'all';
      renderStats(loadStats());
      renderAchievements();
      overlay.hidden = false;
      trapFocus(overlay);
    }
    if (e.target.closest('[data-stats-close]')) {
      overlay.hidden = true;
      if (statsOpener) { statsOpener.focus(); statsOpener = null; }
    }
    // Stats theme tab switching
    const themeBtn = e.target.closest('[data-stats-theme]');
    if (themeBtn && !overlay.hidden) {
      activeStatsTheme = themeBtn.dataset.statsTheme;
      renderStats(loadStats());
    }
  });

  // Stats tablist keyboard navigation (WAI-ARIA tabs pattern, automatic activation)
  document.addEventListener('keydown', e => {
    const tab = e.target.closest('[data-stats-theme]');
    if (!tab) return;
    const tablist = tab.closest('[data-stats-tablist]');
    if (!tablist) return;

    const tabs = Array.from(tablist.querySelectorAll('[data-stats-theme]'));
    const i = tabs.indexOf(tab);
    let next = -1;

    if (e.key === 'ArrowRight')     next = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home')      next = 0;
    else if (e.key === 'End')       next = tabs.length - 1;
    else return;

    e.preventDefault();
    activeStatsTheme = tabs[next].dataset.statsTheme;
    renderStats(loadStats());
    tabs[next].focus();
  });

  // ── Physical keyboard ──────────────────────────────────────────
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      const settingsOverlay = document.querySelector('[data-settings-overlay]');
      if (settingsOverlay && !settingsOverlay.hidden) {
        settingsOverlay.hidden = true;
        if (settingsOpener) { settingsOpener.focus(); settingsOpener = null; }
        return;
      }
      const statsOverlay = document.querySelector('[data-stats-overlay]');
      if (statsOverlay && !statsOverlay.hidden) {
        statsOverlay.hidden = true;
        if (statsOpener) { statsOpener.focus(); statsOpener = null; }
        return;
      }
      const gameModal = qs('[data-modal]');
      if (gameModal && !gameModal.hidden) { gameModal.hidden = true; return; }
    }
    const enScreen = document.querySelector('[data-screen="en"]');
    if (!enScreen || enScreen.hidden) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    handleKey(e.key === 'Backspace' ? '⌫' : e.key);
  });

  // ── Play Again ─────────────────────────────────────────────────
  document.addEventListener('click', e => {
    if (e.target.closest('[data-modal-action]')) {
      if (eng.daily || eng.tournament) {
        showScreen('menu');
      } else {
        initGame();
      }
    }
  });

}());
