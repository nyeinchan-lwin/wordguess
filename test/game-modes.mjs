// Practice (#25) and Timed (#22): the two modes that deliberately do not touch
// the player's record.
//
// Both are easy to get subtly wrong in the same way — a mode that "does not
// count" still calling updateStats, or an end-of-board branch ending the run
// when it should only end the word. Every assertion here is about the boundary
// between the mode and the stats, or about the board advancing rather than the
// game finishing.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] || 'http://localhost:8080';
const SRC = readFileSync(fileURLToPath(new URL('../words.js', import.meta.url)), 'utf8');

const listOf = name => [...SRC.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\s*\\];`))[1]
  .matchAll(/'([^']*)'/g)].map(x => x[1]);
const ANSWERS = listOf('ANSWERS');       // valid 5-letter guesses
const GOOD6   = listOf('EXTRA_6')[0];    // a real 6-letter word, for challenge links

const results = [];
const check = (name, pass, detail = '') => results.push({ name, pass, detail });

// A record that must survive every mode below untouched.
const SEED = { all: { played: 9, won: 6, currentStreak: 3, bestStreak: 4, distribution: [0, 1, 2, 3, 0, 0] } };

const browser = await chromium.launch();

const seed = async page => page.evaluate(s => {
  localStorage.setItem('wg_stats', JSON.stringify(s));
  localStorage.removeItem('wg_achievements');
  localStorage.removeItem('wg_timed_best');
}, SEED);

const statsNow = page => page.evaluate(() => localStorage.getItem('wg_stats'));
const filled = page => page.$$eval('[data-grid] .tile:not([data-state="empty"])', t => t.length);
const rows = page => page.$$eval('[data-grid] .grid-row', r => r.length);
const modalOpen = page => page.$eval('[data-modal]', el => !el.hidden);

// ── Practice: the grid grows, nothing is recorded ────────────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await seed(page);
  await page.reload({ waitUntil: 'networkidle' });

  await page.click('[data-practice]');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.waitForTimeout(400);

  const badge = await page.$eval('[data-mode-badge]', el => el.hidden ? '' : el.textContent.trim());
  check('practice: mode badge names the mode', /practice|လေ့ကျင့်/i.test(badge), `badge "${badge}"`);
  check('practice: starts at six rows', await rows(page) === 6, `${await rows(page)}`);

  // eight guesses — two past where a normal game would be lost
  for (let i = 0; i < 8; i++) {
    for (const ch of ANSWERS[i]) await page.keyboard.press(ch);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1350);
  }
  const grown = await rows(page);
  check('practice: the grid grew past six rows', grown > 6, `${grown} rows`);
  check('practice: no modal after running past six guesses', await modalOpen(page) === false);
  check('practice: the record is untouched', await statsNow(page) === JSON.stringify(SEED));
  check('practice: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ── Practice: winning is not recorded either ─────────────────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await seed(page);
  // a challenge link fixes the answer, so the win is deliberate rather than lucky
  await page.goto(`${base}/?w=${GOOD6}&t=all&l=${GOOD6.length}`, { waitUntil: 'networkidle' });
  await page.click('[data-practice]');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.waitForTimeout(400);
  for (const ch of GOOD6) await page.keyboard.press(ch);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3200);

  const result = await page.$eval('[data-modal] .modal-card', el => el.dataset.result).catch(() => '');
  check('practice: a win still shows the win modal', result === 'win', `result "${result}"`);
  check('practice: a win does not touch the record', await statsNow(page) === JSON.stringify(SEED));
  check('practice: a win does not unlock achievements',
    await page.evaluate(() => localStorage.getItem('wg_achievements')) === null);
  await ctx.close();
}

// ── Timed: counts down, recycles words, ends on the clock ────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.install();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await seed(page);
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.click('[data-timed]');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.clock.runFor(600);

  const timer = () => page.$eval('[data-game-timer]', el => el.textContent.trim());
  check('timed: starts at five minutes', await timer() === '5:00', await timer());
  await page.clock.runFor(65000);
  check('timed: the clock counts down', await timer() === '3:55', await timer());

  // exhaust one word: six valid guesses
  for (let i = 0; i < 6; i++) {
    for (const ch of ANSWERS[i]) await page.keyboard.press(ch);
    await page.keyboard.press('Enter');
    await page.clock.runFor(3000);
  }
  check('timed: a lost word clears the board instead of ending the run',
    await filled(page) === 0, `${await filled(page)} tiles still filled`);
  check('timed: the run is still going after a lost word', await modalOpen(page) === false);
  check('timed: still six rows after recycling', await rows(page) === 6, `${await rows(page)}`);

  await page.clock.runFor(300000);
  check('timed: the clock ending closes the run', await modalOpen(page) === true);
  const msg = await page.$eval('[data-modal]', el =>
    (el.querySelector('.modal-message, .modal-title') || {}).textContent || '');
  check('timed: the result reports a score', /0/.test(msg), `"${msg.trim()}"`);
  check('timed: the record is untouched', await statsNow(page) === JSON.stringify(SEED));
  check('timed: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ── Timed: solving banks a word and keeps going ──────────────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.clock.install();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await seed(page);
  await page.goto(`${base}/?w=${GOOD6}&t=all&l=${GOOD6.length}`, { waitUntil: 'networkidle' });
  await page.click('[data-timed]');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.clock.runFor(600);

  for (const ch of GOOD6) await page.keyboard.press(ch);
  await page.keyboard.press('Enter');
  await page.clock.runFor(6000);

  const badge = await page.$eval('[data-mode-badge]', el => el.textContent.trim());
  check('timed: the score goes up on a solve', /\b1\b/.test(badge), `badge "${badge}"`);
  check('timed: the board is dealt again after a solve', await filled(page) === 0);
  check('timed: a solve does not end the run', await modalOpen(page) === false);

  await page.clock.runFor(300000);
  const best = await page.evaluate(() => localStorage.getItem('wg_timed_best'));
  check('timed: the best score is kept', best === '1', `best "${best}"`);
  check('timed: solving still does not touch the record', await statsNow(page) === JSON.stringify(SEED));
  await ctx.close();
}

// ── Letter difficulty (#30) ──────────────────────────────────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/', { waitUntil: 'networkidle' });

  // the score has to rank the obvious cases the obvious way
  const eases = await page.evaluate(() =>
    ['STARE', 'AROSE', 'SLATE', 'QUIRK', 'JAZZY', 'FUZZY']
      .map(w => [w, window.WG.wordEase(w)]));
  const byWord = Object.fromEntries(eases);
  check('difficulty: common-letter words score above rare-letter ones',
    Math.min(byWord.STARE, byWord.AROSE, byWord.SLATE) > Math.max(byWord.QUIRK, byWord.JAZZY, byWord.FUZZY),
    JSON.stringify(eases));
  const doubled = await page.evaluate(() => [window.WG.wordEase('LEVER'), window.WG.wordEase('LEVEL')]);
  check('difficulty: a repeated letter costs something', doubled[0] > doubled[1], doubled.join(' vs '));

  const split = await page.evaluate(() => {
    const pool = ['STARE', 'AROSE', 'SLATE', 'RAISE', 'JAZZY', 'QUIRK', 'FUZZY', 'WALTZ'];
    return { easier: window.WG.narrowByDifficulty(pool, 'easier'),
             trickier: window.WG.narrowByDifficulty(pool, 'trickier'),
             any: window.WG.narrowByDifficulty(pool, 'any').length };
  });
  check('difficulty: "easier" keeps the common-letter half',
    split.easier.every(w => ['STARE', 'AROSE', 'SLATE', 'RAISE'].includes(w)), split.easier.join(','));
  check('difficulty: "trickier" keeps the rare-letter half',
    split.trickier.every(w => ['JAZZY', 'QUIRK', 'FUZZY', 'WALTZ'].includes(w)), split.trickier.join(','));
  check('difficulty: "any" narrows nothing', split.any === 8, `${split.any}`);

  // The reason this splits at the median rather than a fixed score: a fixed
  // threshold empties the pool for a small theme, which is the failure #44 was.
  const empties = await page.evaluate(() => {
    const out = [];
    for (const n of [1, 2, 3, 4, 5, 8, 15]) {
      const pool = Array.from({ length: n }, (_, i) => 'WORD' + i);
      for (const d of ['easier', 'trickier', 'any']) {
        if (window.WG.narrowByDifficulty(pool, d).length === 0) out.push(`${n}/${d}`);
      }
    }
    return out;
  });
  check('difficulty: never narrows a pool to nothing', empties.length === 0, empties.join(','));

  // and it has to reach the game, not just sit in settings
  await page.evaluate(() => localStorage.setItem('wg_settings', JSON.stringify(
    { theme: 'all', wordLength: 5, wordDifficulty: 'trickier', dark: false, hc: false, easy: false, hard: false, sound: false })));
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  const pressed = await page.$eval('[data-difficulty="trickier"]', el =>
    el.getAttribute('aria-pressed') + '/' + el.classList.contains('active'));
  check('difficulty: the saved choice is reflected on the chip', pressed === 'true/true', pressed);

  await page.click('button[data-target="en"]:not([data-daily]):not([data-tournament]):not([data-practice]):not([data-timed])');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.waitForTimeout(300);
  const badge = await page.$eval('[data-mode-badge]', el => el.hidden ? '' : el.textContent.trim());
  check('difficulty: the game badge names it', /trickier|ခက်သော/i.test(badge), `badge "${badge}"`);
  // The difficulty chips first shipped reusing `.word-length-chip`, which broke
  // the a11y suite's "exactly one pressed chip per group" assertion. Separate
  // classes, separate groups.
  const groups = await page.evaluate(() => ({
    lengthPressed: [...document.querySelectorAll('.word-length-chip')].filter(e => e.getAttribute('aria-pressed') === 'true').length,
    diffPressed: [...document.querySelectorAll('.difficulty-chip')].filter(e => e.getAttribute('aria-pressed') === 'true').length,
    overlap: [...document.querySelectorAll('.word-length-chip')].filter(e => e.dataset.difficulty).length,
  }));
  check('difficulty: exactly one length chip is pressed', groups.lengthPressed === 1, `${groups.lengthPressed}`);
  check('difficulty: exactly one difficulty chip is pressed', groups.diffPressed === 1, `${groups.diffPressed}`);
  check('difficulty: the two chip groups do not share a class', groups.overlap === 0, `${groups.overlap} shared`);
  check('difficulty: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ── Theme preview and counts (#6, #7) ────────────────────────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/', { waitUntil: 'networkidle' });

  const preview = () => page.$eval('[data-theme-preview]', el => el.textContent.trim());
  check('preview: shows the selected theme on load', /\d/.test(await preview()), await preview());

  // the count has to match the pool the game will actually draw from
  const agree = await page.evaluate(() => {
    const shown = document.querySelector('[data-theme-preview]').textContent.match(/\d+/);
    return { shown: shown ? Number(shown[0]) : -1 };
  });
  check('preview: reports a real number', agree.shown > 0, JSON.stringify(agree));

  await page.hover('[data-theme="countries"]');
  await page.waitForTimeout(200);
  const hovered = await preview();
  check('preview: hovering a chip previews that theme', /countries|နိုင်ငံ/i.test(hovered), hovered);

  await page.hover('.site-title');
  await page.waitForTimeout(200);
  check('preview: leaving the chips returns to the selected theme',
    !/countries/i.test(await preview()), await preview());

  // focus, not just hover — the count must not be mouse-only
  await page.focus('[data-theme="food"]');
  await page.waitForTimeout(200);
  const focused = await preview();
  check('preview: focusing a chip previews it too', /food|အစား/i.test(focused), focused);

  // and it must reach a screen reader without a live region
  const label = await page.$eval('[data-theme="animals"]', el => el.getAttribute('aria-label'));
  check('preview: the count is in the chip accessible name', /\d/.test(label || ''), `"${label}"`);

  // the count depends on the chosen length
  const before = await page.$eval('[data-theme="animals"]', el => el.getAttribute('aria-label'));
  await page.click('[data-word-length="7"]');
  await page.waitForTimeout(250);
  const after = await page.$eval('[data-theme="animals"]', el => el.getAttribute('aria-label'));
  check('preview: the count follows the word length', before !== after, `${before} -> ${after}`);

  check('preview: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// reduced motion must skip the fade delay, not just the CSS transition
{
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  await page.click('[data-theme="music"]');
  await page.waitForTimeout(30);   // shorter than the 120ms fade
  const txt = await page.$eval('[data-theme-preview]', el => el.textContent.trim());
  check('preview: reduced motion updates the text immediately', /music|ဂီတ/i.test(txt), txt);
  await ctx.close();
}

// ── Shake (#9) ───────────────────────────────────────────────────
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  const shake = await page.evaluate(() => {
    let frames = null, timing = null;
    for (const sheet of document.styleSheets) {
      let rules = []; try { rules = [...sheet.cssRules]; } catch { continue; }
      for (const r of rules) {
        if (r.name === 'row-shake') frames = [...r.cssRules].map(k => k.keyText);
        if (r.selectorText === '.grid-row--shake') timing = r.style.animationTimingFunction || r.style.animation;
      }
    }
    return { frames, timing };
  });
  check('shake: decays over more than the original five stops',
    (shake.frames || []).length > 5, JSON.stringify(shake.frames));
  check('shake: is eased rather than linear',
    !!shake.timing && !/\blinear\b/.test(shake.timing), `"${shake.timing}"`);
  await ctx.close();
}

// ── Analytics: popularity ranking (#35) and average time (#37) ───
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/', { waitUntil: 'networkidle' });

  // `all` is written the way records looked before solveMs existed, so this
  // exercises the per-bucket migration as well as the rendering.
  await page.evaluate(() => localStorage.setItem('wg_stats', JSON.stringify({
    all:       { played: 12, won: 9, currentStreak: 2, bestStreak: 5, distribution: [0,1,3,3,2,0] },
    animals:   { played: 7, won: 6, currentStreak: 3, bestStreak: 3, distribution: [0,1,2,2,1,0], solveMs: 420000, solveCount: 6 },
    food:      { played: 3, won: 1, currentStreak: 0, bestStreak: 1, distribution: [0,0,1,0,0,0], solveMs: 300000, solveCount: 1 },
    countries: { played: 9, won: 5, currentStreak: 1, bestStreak: 2, distribution: [0,0,2,2,1,0], solveMs: 540000, solveCount: 5 },
  })));
  await page.reload({ waitUntil: 'networkidle' });
  await page.click('[data-stats-open]');
  await page.waitForTimeout(400);

  const ranking = () => page.$$eval('[data-popularity] .pop-row',
    rows => rows.map(r => [r.querySelector('.pop-label').textContent.trim(),
                           Number(r.querySelector('.pop-count').textContent)]));
  const avg = () => page.$eval('[data-stat="avg-time"]', el => el.textContent.trim());

  const rank = await ranking();
  check('popularity: ranks themes by games played',
    JSON.stringify(rank.map(r => r[1])) === JSON.stringify([9, 7, 3]), JSON.stringify(rank));
  check('popularity: leaves out themes never played',
    rank.length === 3, `${rank.length} rows`);
  check('popularity: excludes the "all" aggregate', !rank.some(r => /^all$/i.test(r[0])), JSON.stringify(rank));

  check('avg time: an em dash where nothing has been timed', await avg() === '—', await avg());

  await page.click('[data-stats-theme="animals"]');
  await page.waitForTimeout(250);
  check('avg time: 420s over 6 solves reads 1:10', await avg() === '1:10', await avg());

  await page.click('[data-stats-theme="food"]');
  await page.waitForTimeout(250);
  check('avg time: 300s over 1 solve reads 5:00', await avg() === '5:00', await avg());

  await page.click('[data-stats-theme="sports"]');
  await page.waitForTimeout(250);
  check('avg time: an unplayed theme shows no average', await avg() === '—', await avg());

  // the ranking is a cross-theme view; it must not follow the selected tab
  check('popularity: the ranking does not change with the tab',
    JSON.stringify(await ranking()) === JSON.stringify(rank));

  // the card outgrew the viewport once it carried all this
  const fits = await page.evaluate(() => {
    const card = document.querySelector('[data-stats-overlay] .modal-card');
    const tab = document.querySelector('[data-stats-theme="animals"]').getBoundingClientRect();
    return { overflow: getComputedStyle(card).overflowY,
             cardH: Math.round(card.getBoundingClientRect().height), vh: window.innerHeight,
             tabOnScreen: tab.top >= 0 && tab.bottom <= window.innerHeight };
  });
  check('stats card: never taller than the viewport', fits.cardH <= fits.vh, `${fits.cardH} vs ${fits.vh}`);
  check('stats card: scrolls rather than clipping', fits.overflow === 'auto', fits.overflow);
  check('stats card: the theme tabs stay reachable', fits.tabOnScreen);
  check('analytics: no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// a real win records its own duration; practice does not
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/?w=${GOOD6}&t=all&l=${GOOD6.length}`, { waitUntil: 'networkidle' });
  await page.click('button[data-target="en"]:not([data-daily]):not([data-tournament]):not([data-practice]):not([data-timed])');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.waitForTimeout(2200);
  for (const ch of GOOD6) await page.keyboard.press(ch);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3400);

  const bucket = await page.evaluate(() => JSON.parse(localStorage.getItem('wg_stats')).all);
  check('avg time: a win records one solve', bucket.solveCount === 1, JSON.stringify(bucket));
  check('avg time: the duration recorded is the real one',
    bucket.solveMs > 1500 && bucket.solveMs < 20000, `${bucket.solveMs}ms`);

  const before = JSON.stringify(bucket);
  await page.goto(`${base}/?w=${GOOD6}&t=all&l=${GOOD6.length}`, { waitUntil: 'networkidle' });
  await page.click('[data-practice]');
  await page.waitForSelector('[data-screen="en"]:not([hidden])');
  await page.waitForTimeout(1200);
  for (const ch of GOOD6) await page.keyboard.press(ch);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3400);
  check('avg time: practice contributes no time',
    JSON.stringify(await page.evaluate(() => JSON.parse(localStorage.getItem('wg_stats')).all)) === before);
  await ctx.close();
}

// ── Hard mode, and the three ways a guess is refused ─────────────
// Hard mode shipped in slice 7 and had no test of any kind — it appeared in
// the suites only as `hard: false` in settings fixtures. It is also the reason
// `rejectGuess(null)` exists: hard mode raises its own specific message, so the
// shared helper must not overwrite it with a generic one.
//
// The obvious trap, which caught an earlier ad-hoc check of mine: a word that
// breaks hard mode but is not in VALID_SET gets refused one guard earlier, so
// the test passes while proving nothing. SCRUB below is a real word.
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  const toast = () => page.$eval('[data-toast]', e => e.hidden ? '' : e.textContent.trim()).catch(() => '');
  // typed tiles are "tbd"; only a submitted row has evaluated states
  const evaluated = () => page.$$eval('[data-grid] .tile',
    t => t.filter(x => ['correct', 'present', 'absent'].includes(x.dataset.state)).length);
  const clear = async n => { for (let i = 0; i < n; i++) await page.keyboard.press('Backspace'); };
  const type = async w => { for (const c of w) await page.keyboard.press(c); };

  const start = async hard => {
    await page.goto(`${base}/?w=CRANE&t=all&l=5`, { waitUntil: 'networkidle' });
    await page.evaluate(h => localStorage.setItem('wg_settings', JSON.stringify(
      { dark: false, hc: false, easy: false, hard: h, theme: 'all',
        wordLength: 5, wordDifficulty: 'any', sound: false, haptics: false })), hard);
    await page.goto(`${base}/?w=CRANE&t=all&l=5`, { waitUntil: 'networkidle' });
    await page.click('button[data-target="en"]:not([data-daily]):not([data-tournament]):not([data-practice]):not([data-timed])');
    await page.waitForSelector('[data-screen="en"]:not([hidden])');
    await page.waitForTimeout(350);
  };

  await start(true);

  // each guard keeps its own message after being collapsed into rejectGuess()
  await type('CRA'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('refusal: a short guess says so', /enough/i.test(await toast()), await toast());
  check('refusal: a short guess is not evaluated', await evaluated() === 0, `${await evaluated()}`);
  await clear(3);

  await type('ZZZZZ'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  check('refusal: a non-word says so', /valid/i.test(await toast()), await toast());
  check('refusal: a non-word is not evaluated', await evaluated() === 0, `${await evaluated()}`);
  await clear(5);

  // CRATE against CRANE reveals C, R, A and E in place
  await type('CRATE'); await page.keyboard.press('Enter'); await page.waitForTimeout(2400);
  const afterFirst = await evaluated();
  check('hard mode: a legal guess is accepted', afterFirst === 5, `${afterFirst} evaluated`);

  await type('SCRUB'); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  const msg = await toast();
  check('hard mode: a valid word dropping a revealed letter is refused',
    await evaluated() === afterFirst, `evaluated went to ${await evaluated()}`);
  check('hard mode: it names the letter it wants, not a generic message',
    /position/i.test(msg) && !/valid|enough/i.test(msg), `toast "${msg}"`);
  check('hard mode: no page errors', errors.length === 0, errors.join(' | '));

  // and the same word is fine with hard mode off — proving it was hard mode
  await start(false);
  await type('CRATE'); await page.keyboard.press('Enter'); await page.waitForTimeout(2400);
  const base2 = await evaluated();
  await type('SCRUB'); await page.keyboard.press('Enter'); await page.waitForTimeout(2400);
  check('hard mode off: the same word is accepted', await evaluated() > base2,
    `${base2} -> ${await evaluated()}`);
  await ctx.close();
}

await browser.close();

let failed = 0;
for (const { name, pass, detail } of results) {
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail && !pass ? '  → ' + detail : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
