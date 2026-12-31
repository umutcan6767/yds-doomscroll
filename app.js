(() => {
  const WORDS = window.YDS_WORDS || [];
  const STORAGE_KEY = 'yds_doomscroll_seen_counts_v1';
  const WORD_MAP = new Map(WORDS.map((w) => [w.id, w]));
  const LOOKAHEAD = 4;

  const pager = document.getElementById('pager');
  const feed = document.getElementById('feed');
  const quizFeed = document.getElementById('quizFeed');
  const cue = document.getElementById('cue');

  let mainTotal = 0;
  let quizTotal = 0;
  let activeMainSlide = null;
  let activeQuizSlide = null;
  let currentQuizVisibleSlide = null;
  let onQuizPane = false;

  let freshQueue = [];
  let slidesUntilReview = randomReviewGap();
  const recentMainIds = [];
  const recentQuizIds = [];

  function loadCounts() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  const seenCounts = loadCounts();

  function saveCounts() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seenCounts));
    } catch {
      // Ignore when storage is unavailable
    }
  }

  function isQuizPaneActive() {
    return pager.scrollLeft > (pager.clientWidth || window.innerWidth) * 0.5;
  }

  function randomReviewGap() {
    return 2 + Math.floor(Math.random() * 4);
  }

  function modeForCount(count) {
    if (count <= 1) return 'learn';
    if (count === 2) return 'synonym';
    if (count === 3) return 'write';
    return Math.random() < 0.5 ? 'synonym' : 'write';
  }

  function randomQuizMode() {
    const r = Math.random();
    if (r < 0.4) return 'synonym';
    if (r < 0.75) return 'cloze';
    return 'write';
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function matchPattern(word) {
    const root = word.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stem = root.length > 5 ? root.slice(0, -1) : root;
    return new RegExp(`\\b(${stem}[a-zA-Z-]*)`, 'i');
  }

  function highlight(sentence, word) {
    return escapeHtml(sentence).replace(matchPattern(word), '<span class="hl">$1</span>');
  }

  function blankSentence(sentence, word) {
    const escaped = escapeHtml(sentence);
    const re = matchPattern(word);
    if (!re.test(escaped)) return null;
    return escaped.replace(re, '<span class="cloze-blank" data-blank>___</span>');
  }

  function speak(word) {
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'en-US';
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore if speech synthesis is unavailable
    }
  }

  function normalizeTr(str) {
    return String(str)
      .toLocaleLowerCase('tr-TR')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[ç]/g, 'c')
      .replace(/[ğ]/g, 'g')
      .replace(/[ıİi]/g, 'i')
      .replace(/[ö]/g, 'o')
      .replace(/[ş]/g, 's')
      .replace(/[ü]/g, 'u')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripInfinitive(s) {
    return s.replace(/(mek|mak)$/, '').trim();
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j += 1) dp[0][j] = j;
    for (let i = 1; i <= m; i += 1) {
      for (let j = 1; j <= n; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[m][n];
  }

  function checkTurkishAnswer(userInput, trText) {
    const guess = normalizeTr(userInput);
    if (guess.length < 2) return false;
    const guessStem = stripInfinitive(guess);

    const targets = trText
      .replace(/\([^)]*\)/g, '')
      .split(/[,;·/]/)
      .map((t) => normalizeTr(t))
      .filter(Boolean);

    for (const target of targets) {
      const targetStem = stripInfinitive(target);
      if (guess === target || (guessStem.length >= 3 && guessStem === targetStem)) return true;
      if (guess.length >= 4 && (target.includes(guess) || guess.includes(target))) return true;
      const maxDist = target.length >= 8 ? 2 : target.length >= 5 ? 1 : 0;
      if (maxDist > 0 && (levenshtein(guess, target) <= maxDist || levenshtein(guessStem, targetStem) <= maxDist)) {
        return true;
      }
    }
    return false;
  }

  function buildSynonymChoices(target) {
    const targetSyns = target.synonyms || [];
    const correct = targetSyns[Math.floor(Math.random() * targetSyns.length)] || target.word;
    const forbidden = new Set([
      target.word.toLowerCase(),
      ...targetSyns.map((s) => s.toLowerCase()),
    ]);

    const samePos = shuffle(WORDS.filter((w) => w.id !== target.id && w.pos === target.pos));
    const otherPos = shuffle(WORDS.filter((w) => w.id !== target.id && w.pos !== target.pos));
    const distractors = [];

    for (const candidate of [...samePos, ...otherPos]) {
      if (distractors.length >= 3) break;
      const syns = shuffle(candidate.synonyms || []);
      const pick = syns.find((s) => !forbidden.has(s.toLowerCase()));
      if (pick) {
        forbidden.add(pick.toLowerCase());
        distractors.push(pick);
      }
    }

    return {
      correct,
      options: shuffle([correct, ...distractors]),
    };
  }

  function buildClozeChoices(target) {
    const samePos = shuffle(WORDS.filter((w) => w.id !== target.id && w.pos === target.pos));
    const otherPos = shuffle(WORDS.filter((w) => w.id !== target.id && w.pos !== target.pos));
    const distractors = [...samePos, ...otherPos].slice(0, 3).map((w) => w.word);
    return {
      correct: target.word,
      options: shuffle([target.word, ...distractors]),
    };
  }

  function renderSlideContent(slide, w, mode, countText) {
    const blanked = mode === 'cloze' ? blankSentence(w.example, w.word) : null;
    const actualMode = mode === 'cloze' && !blanked ? 'synonym' : mode;
    slide.dataset.mode = actualMode;

    if (actualMode === 'cloze') {
      const { correct, options } = buildClozeChoices(w);
      slide.innerHTML = `
        <article class="entry">
          <div class="meta">
            <span>${escapeHtml(w.level)} · ${escapeHtml(w.pos)}</span>
            <span class="seen-count">${escapeHtml(countText)}</span>
          </div>
          <p class="cloze-prompt">${blanked}</p>
          <div class="choices">
            ${options
              .map(
                (opt) =>
                  `<button class="choice-btn" type="button" data-choice="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`
              )
              .join('')}
          </div>
          <div class="reveal-block" aria-live="polite">
            <p class="meaning">${escapeHtml(w.tr)}</p>
            <p class="example-tr">${escapeHtml(w.exampleTr)}</p>
            <p class="synonyms">${escapeHtml((w.synonyms || []).slice(0, 3).join(' · '))}</p>
          </div>
        </article>
      `;

      let answered = false;
      slide.querySelector('.choices').addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-btn');
        if (!btn || answered) return;
        answered = true;
        const picked = btn.dataset.choice;

        slide.querySelectorAll('.choice-btn').forEach((b) => {
          b.disabled = true;
          if (b.dataset.choice === correct) {
            b.classList.add('is-correct');
          } else if (b.dataset.choice === picked) {
            b.classList.add('is-wrong');
          }
        });

        const blankEl = slide.querySelector('[data-blank]');
        if (blankEl) blankEl.textContent = correct;
        slide.querySelector('.reveal-block')?.classList.add('shown');
      });
      return;
    }

    if (actualMode === 'synonym') {
      const { correct, options } = buildSynonymChoices(w);
      slide.innerHTML = `
        <article class="entry">
          <div class="meta">
            <span>${escapeHtml(w.level)} · ${escapeHtml(w.pos)}</span>
            <span class="seen-count">${escapeHtml(countText)}</span>
          </div>
          <h1 class="word" title="Telaffuz için dokun">${escapeHtml(w.word)}</h1>
          <p class="example quiz-example">${highlight(w.example, w.word)}</p>
          <div class="choices">
            ${options
              .map(
                (opt) =>
                  `<button class="choice-btn" type="button" data-choice="${escapeHtml(opt)}">${escapeHtml(opt)}</button>`
              )
              .join('')}
          </div>
          <div class="reveal-block" aria-live="polite">
            <p class="meaning">${escapeHtml(w.tr)}</p>
            <p class="example-tr">${escapeHtml(w.exampleTr)}</p>
          </div>
        </article>
      `;

      let answered = false;
      slide.querySelector('.choices').addEventListener('click', (e) => {
        const btn = e.target.closest('.choice-btn');
        if (!btn || answered) return;
        answered = true;
        const picked = btn.dataset.choice;

        slide.querySelectorAll('.choice-btn').forEach((b) => {
          b.disabled = true;
          if (b.dataset.choice === correct) {
            b.classList.add('is-correct');
          } else if (b.dataset.choice === picked) {
            b.classList.add('is-wrong');
          }
        });

        slide.querySelector('.reveal-block')?.classList.add('shown');
      });
    } else if (actualMode === 'write') {
      slide.innerHTML = `
        <article class="entry">
          <div class="meta">
            <span>${escapeHtml(w.level)} · ${escapeHtml(w.pos)}</span>
            <span class="seen-count">${escapeHtml(countText)}</span>
          </div>
          <h1 class="word" title="Telaffuz için dokun">${escapeHtml(w.word)}</h1>
          <p class="example quiz-example">${highlight(w.example, w.word)}</p>
          <form class="write-form" autocomplete="off">
            <input class="write-input" type="text" placeholder="Türkçesi..." spellcheck="false" enterkeyhint="done" />
            <button class="write-submit" type="submit" aria-label="Kontrol et">↵</button>
          </form>
          <div class="reveal-block" aria-live="polite">
            <p class="meaning">${escapeHtml(w.tr)}</p>
            <p class="example-tr">${escapeHtml(w.exampleTr)}</p>
            <p class="synonyms">${escapeHtml((w.synonyms || []).slice(0, 3).join(' · '))}</p>
          </div>
        </article>
      `;

      const form = slide.querySelector('.write-form');
      const input = slide.querySelector('.write-input');
      const submitBtn = slide.querySelector('.write-submit');
      let answered = false;

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (answered) return;
        answered = true;
        const isCorrect = checkTurkishAnswer(input.value, w.tr);
        input.classList.add(isCorrect ? 'is-correct' : 'is-wrong');
        input.readOnly = true;
        submitBtn.disabled = true;
        slide.querySelector('.reveal-block')?.classList.add('shown');
      });
    } else {
      slide.innerHTML = `
        <article class="entry">
          <div class="meta">
            <span>${escapeHtml(w.level)} · ${escapeHtml(w.pos)}</span>
            <span class="seen-count">${escapeHtml(countText)}</span>
          </div>
          <h1 class="word" title="Telaffuz için dokun">${escapeHtml(w.word)}</h1>
          <p class="meaning">${escapeHtml(w.tr)}</p>
          <p class="example">${highlight(w.example, w.word)}</p>
          <p class="example-tr">${escapeHtml(w.exampleTr)}</p>
          <p class="synonyms">${escapeHtml((w.synonyms || []).slice(0, 3).join(' · '))}</p>
        </article>
      `;
    }

    slide.querySelector('.word')?.addEventListener('click', () => speak(w.word));
  }

  /* ---------- Main Feed Logic ---------- */
  function refillFreshQueue() {
    const unseen = shuffle(WORDS.filter((w) => !seenCounts[w.id]));
    const seen = shuffle(WORDS.filter((w) => seenCounts[w.id]));
    freshQueue = unseen.length > 0 ? unseen : seen;
  }

  function pickReviewWord() {
    const blocked = new Set(recentMainIds.slice(-4));
    const candidates = WORDS.filter((w) => (seenCounts[w.id] || 0) >= 1 && !blocked.has(w.id));
    if (candidates.length === 0) return null;

    const weighted = [];
    candidates.forEach((w) => {
      const c = seenCounts[w.id] || 1;
      const weight = c === 1 ? 4 : c === 2 ? 3 : 1;
      for (let i = 0; i < weight; i += 1) weighted.push(w);
    });
    return weighted[Math.floor(Math.random() * weighted.length)];
  }

  function pickNextMainWord() {
    if (slidesUntilReview <= 0) {
      const reviewWord = pickReviewWord();
      if (reviewWord) {
        slidesUntilReview = randomReviewGap();
        return reviewWord;
      }
    }

    if (freshQueue.length === 0) refillFreshQueue();
    const blocked = new Set(recentMainIds.slice(-3));
    let idx = freshQueue.findIndex((w) => !blocked.has(w.id));
    if (idx === -1) idx = 0;
    const [picked] = freshQueue.splice(idx, 1);
    slidesUntilReview -= 1;
    return picked;
  }

  function appendNextMainSlide() {
    const w = pickNextMainWord();
    if (!w) return;

    recentMainIds.push(w.id);
    if (recentMainIds.length > 12) recentMainIds.shift();

    const slide = document.createElement('section');
    slide.className = 'slide';
    slide.dataset.wordId = w.id;

    const prevCount = seenCounts[w.id] || 0;
    const mode = modeForCount(prevCount + 1);
    const existing = prevCount ? String(prevCount) : '';

    renderSlideContent(slide, w, mode, existing);
    mainObserver.observe(slide);
    feed.appendChild(slide);
    mainTotal += 1;
  }

  function ensureMainLookahead(currentIndex) {
    while (mainTotal - 1 - currentIndex < LOOKAHEAD) {
      appendNextMainSlide();
    }
  }

  const mainObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || isQuizPaneActive() || entry.target === activeMainSlide) return;
        activeMainSlide = entry.target;
        const id = activeMainSlide.dataset.wordId;
        const w = WORD_MAP.get(id);
        if (!id || !w) return;

        seenCounts[id] = (seenCounts[id] || 0) + 1;
        saveCounts();

        const count = seenCounts[id];
        const neededMode = modeForCount(count);
        if (count <= 3 && activeMainSlide.dataset.mode !== neededMode) {
          renderSlideContent(activeMainSlide, w, neededMode, String(count));
        } else if (count >= 4 && activeMainSlide.dataset.mode === 'learn') {
          renderSlideContent(activeMainSlide, w, neededMode, String(count));
        } else {
          const countEl = activeMainSlide.querySelector('.seen-count');
          if (countEl) countEl.textContent = String(count);
        }

        const currentIdx = Array.prototype.indexOf.call(feed.children, activeMainSlide);
        ensureMainLookahead(currentIdx);

        const nextMode = modeForCount(count + 1);
        for (let i = currentIdx + 1; i < feed.children.length; i += 1) {
          const other = feed.children[i];
          if (other.dataset.wordId === id && other.dataset.mode !== nextMode) {
            renderSlideContent(other, w, nextMode, '');
          }
        }
      });
    },
    { root: feed, threshold: 0.7 }
  );

  /* ---------- Swipe-Left Quiz-Only Feed Logic ---------- */
  function pickNextQuizWord() {
    const blocked = new Set(recentQuizIds.slice(-4));
    const seenPool = WORDS.filter((w) => (seenCounts[w.id] || 0) >= 1 && !blocked.has(w.id));
    const allPool = WORDS.filter((w) => !blocked.has(w.id));

    // Strongly favor words the user has already encountered, blending in the full deck seamlessly
    const useSeen = seenPool.length >= 2 && Math.random() < 0.75;
    const pool = useSeen ? seenPool : allPool.length > 0 ? allPool : WORDS;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function appendNextQuizSlide() {
    const w = pickNextQuizWord();
    if (!w) return;

    recentQuizIds.push(w.id);
    if (recentQuizIds.length > 12) recentQuizIds.shift();

    const slide = document.createElement('section');
    slide.className = 'slide';
    slide.dataset.wordId = w.id;

    const prevCount = seenCounts[w.id] || 0;
    const existing = prevCount ? String(prevCount) : '';

    renderSlideContent(slide, w, randomQuizMode(), existing);
    quizObserver.observe(slide);
    quizFeed.appendChild(slide);
    quizTotal += 1;
  }

  function ensureQuizLookahead(currentIndex) {
    while (quizTotal - 1 - currentIndex < LOOKAHEAD) {
      appendNextQuizSlide();
    }
  }

  function recordQuizSlideView(slide) {
    if (!slide || slide === activeQuizSlide) return;
    activeQuizSlide = slide;
    const id = slide.dataset.wordId;
    if (!id) return;

    seenCounts[id] = (seenCounts[id] || 0) + 1;
    saveCounts();

    const countEl = slide.querySelector('.seen-count');
    if (countEl) countEl.textContent = String(seenCounts[id]);

    const curIdx = Array.prototype.indexOf.call(quizFeed.children, slide);
    ensureQuizLookahead(curIdx);
  }

  const quizObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        currentQuizVisibleSlide = entry.target;
        if (!isQuizPaneActive()) return;
        recordQuizSlideView(entry.target);
      });
    },
    { root: quizFeed, threshold: 0.7 }
  );

  /* ---------- Scroll & Keyboard Wiring ---------- */
  feed.addEventListener('scroll', () => {
    const h = feed.clientHeight || 1;
    const idx = Math.round(feed.scrollTop / h);
    if (idx > 0) cue.classList.add('hidden');
    ensureMainLookahead(idx);
  });

  quizFeed.addEventListener('scroll', () => {
    const h = quizFeed.clientHeight || 1;
    const idx = Math.round(quizFeed.scrollTop / h);
    ensureQuizLookahead(idx);
  });

  pager.addEventListener('scroll', () => {
    if (pager.scrollLeft > 12) {
      cue.classList.add('hidden');
      if (quizTotal === 0) ensureQuizLookahead(0);
    }

    const nowQuiz = isQuizPaneActive();
    if (nowQuiz && !onQuizPane) {
      onQuizPane = true;
      ensureQuizLookahead(0);
      const h = quizFeed.clientHeight || 1;
      const idx = Math.round(quizFeed.scrollTop / h);
      recordQuizSlideView(currentQuizVisibleSlide || quizFeed.children[idx]);
    } else if (!nowQuiz && onQuizPane) {
      onQuizPane = false;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

    if (e.key === 'ArrowRight' || e.key === 'l') {
      e.preventDefault();
      if (quizTotal === 0) ensureQuizLookahead(0);
      pager.scrollTo({ left: pager.clientWidth, behavior: 'smooth' });
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'h') {
      e.preventDefault();
      pager.scrollTo({ left: 0, behavior: 'smooth' });
      return;
    }

    const activePane = isQuizPaneActive() ? quizFeed : feed;
    const h = activePane.clientHeight || 1;
    const idx = Math.round(activePane.scrollTop / h);

    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === ' ') {
      e.preventDefault();
      if (activePane === quizFeed) ensureQuizLookahead(idx + 1);
      else ensureMainLookahead(idx + 1);
      activePane.children[Math.min(activePane.children.length - 1, idx + 1)]?.scrollIntoView({ behavior: 'smooth' });
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      activePane.children[Math.max(0, idx - 1)]?.scrollIntoView({ behavior: 'smooth' });
    }
  });

  ensureMainLookahead(0);
  appendNextQuizSlide(); // Pre-warm 1st quiz slide so right edge is never blank mid-swipe
})();
