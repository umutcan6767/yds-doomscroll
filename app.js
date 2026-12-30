(() => {
  const WORDS = window.YDS_WORDS || [];
  const STORAGE_KEY = 'yds_doomscroll_seen_counts_v1';
  const WORD_MAP = new Map(WORDS.map((w) => [w.id, w]));
  const LOOKAHEAD = 4;

  const feed = document.getElementById('feed');
  const cue = document.getElementById('cue');
  let totalCount = 0;
  let activeSlide = null;
  let freshQueue = [];
  let slidesUntilReview = randomReviewGap();
  const recentWordIds = [];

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

  function randomReviewGap() {
    return 2 + Math.floor(Math.random() * 4); // every 2–5 fresh words
  }

  function modeForCount(count) {
    if (count <= 1) return 'learn';
    if (count === 2) return 'synonym';
    if (count === 3) return 'write';
    return Math.random() < 0.5 ? 'synonym' : 'write';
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

  function highlight(sentence, word) {
    const root = word.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stem = root.length > 5 ? root.slice(0, -1) : root;
    return escapeHtml(sentence).replace(
      new RegExp(`\\b(${stem}[a-zA-Z-]*)`, 'i'),
      '<span class="hl">$1</span>'
    );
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

  function renderSlideContent(slide, w, mode, countText) {
    slide.dataset.mode = mode;

    if (mode === 'synonym') {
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
    } else if (mode === 'write') {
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

    slide.querySelector('.word').addEventListener('click', () => speak(w.word));
  }

  function refillFreshQueue() {
    const unseen = shuffle(WORDS.filter((w) => !seenCounts[w.id]));
    const seen = shuffle(WORDS.filter((w) => seenCounts[w.id]));
    freshQueue = unseen.length > 0 ? unseen : seen;
  }

  function pickReviewWord() {
    const blocked = new Set(recentWordIds.slice(-4));
    const candidates = WORDS.filter((w) => (seenCounts[w.id] || 0) >= 1 && !blocked.has(w.id));
    if (candidates.length === 0) return null;

    // Weight words seen 1–2 times higher so they progress smoothly through synonym -> write recall
    const weighted = [];
    candidates.forEach((w) => {
      const c = seenCounts[w.id] || 1;
      const weight = c === 1 ? 4 : c === 2 ? 3 : 1;
      for (let i = 0; i < weight; i += 1) weighted.push(w);
    });
    return weighted[Math.floor(Math.random() * weighted.length)];
  }

  function pickNextWord() {
    if (slidesUntilReview <= 0) {
      const reviewWord = pickReviewWord();
      if (reviewWord) {
        slidesUntilReview = randomReviewGap();
        return reviewWord;
      }
    }

    if (freshQueue.length === 0) refillFreshQueue();
    const blocked = new Set(recentWordIds.slice(-3));
    let idx = freshQueue.findIndex((w) => !blocked.has(w.id));
    if (idx === -1) idx = 0;
    const [picked] = freshQueue.splice(idx, 1);
    slidesUntilReview -= 1;
    return picked;
  }

  function appendNextSlide() {
    const w = pickNextWord();
    if (!w) return;

    recentWordIds.push(w.id);
    if (recentWordIds.length > 12) recentWordIds.shift();

    const slide = document.createElement('section');
    slide.className = 'slide';
    slide.dataset.wordId = w.id;

    const prevCount = seenCounts[w.id] || 0;
    const mode = modeForCount(prevCount + 1);
    const existing = prevCount ? String(prevCount) : '';

    renderSlideContent(slide, w, mode, existing);
    observer.observe(slide);
    feed.appendChild(slide);
    totalCount += 1;
  }

  function ensureLookahead(currentIndex) {
    while (totalCount - 1 - currentIndex < LOOKAHEAD) {
      appendNextSlide();
    }
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || entry.target === activeSlide) return;
        activeSlide = entry.target;
        const id = activeSlide.dataset.wordId;
        const w = WORD_MAP.get(id);
        if (!id || !w) return;

        seenCounts[id] = (seenCounts[id] || 0) + 1;
        saveCounts();

        const count = seenCounts[id];
        const neededMode = modeForCount(count);
        if (count <= 3 && activeSlide.dataset.mode !== neededMode) {
          renderSlideContent(activeSlide, w, neededMode, String(count));
        } else if (count >= 4 && activeSlide.dataset.mode === 'learn') {
          renderSlideContent(activeSlide, w, neededMode, String(count));
        } else {
          const countEl = activeSlide.querySelector('.seen-count');
          if (countEl) countEl.textContent = String(count);
        }

        const currentIdx = Array.prototype.indexOf.call(feed.children, activeSlide);
        ensureLookahead(currentIdx);

        // Pre-prepare any upcoming waiting slides of this word for its next view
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

  feed.addEventListener('scroll', () => {
    const h = feed.clientHeight || 1;
    const idx = Math.round(feed.scrollTop / h);
    if (idx > 0) cue.classList.add('hidden');
    ensureLookahead(idx);
  });

  document.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    const h = feed.clientHeight || 1;
    const idx = Math.round(feed.scrollTop / h);
    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === ' ') {
      e.preventDefault();
      ensureLookahead(idx + 1);
      feed.children[Math.min(totalCount - 1, idx + 1)]?.scrollIntoView({ behavior: 'smooth' });
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      feed.children[Math.max(0, idx - 1)]?.scrollIntoView({ behavior: 'smooth' });
    }
  });

  ensureLookahead(0);
})();
