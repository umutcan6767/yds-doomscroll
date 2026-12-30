(() => {
  const WORDS = window.YDS_WORDS || [];
  const STORAGE_KEY = 'yds_doomscroll_seen_counts_v1';
  const feed = document.getElementById('feed');
  const cue = document.getElementById('cue');
  let totalCount = 0;
  let activeSlide = null;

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
      .replace(/>/g, '&gt;');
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

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || entry.target === activeSlide) return;
        activeSlide = entry.target;
        const id = activeSlide.dataset.wordId;
        if (!id) return;
        seenCounts[id] = (seenCounts[id] || 0) + 1;
        saveCounts();
        const countEl = activeSlide.querySelector('.seen-count');
        if (countEl) countEl.textContent = String(seenCounts[id]);
      });
    },
    { root: feed, threshold: 0.7 }
  );

  function appendWave() {
    const frag = document.createDocumentFragment();
    shuffle(WORDS).forEach((w) => {
      const slide = document.createElement('section');
      slide.className = 'slide';
      slide.dataset.wordId = w.id;
      const existing = seenCounts[w.id] ? String(seenCounts[w.id]) : '';
      slide.innerHTML = `
        <article class="entry">
          <div class="meta">
            <span>${escapeHtml(w.level)} · ${escapeHtml(w.pos)}</span>
            <span class="seen-count">${existing}</span>
          </div>
          <h1 class="word" title="Telaffuz için dokun">${escapeHtml(w.word)}</h1>
          <p class="meaning">${escapeHtml(w.tr)}</p>
          <p class="example">${highlight(w.example, w.word)}</p>
          <p class="example-tr">${escapeHtml(w.exampleTr)}</p>
          <p class="synonyms">${escapeHtml((w.synonyms || []).slice(0, 3).join(' · '))}</p>
        </article>
      `;
      slide.querySelector('.word').addEventListener('click', () => speak(w.word));
      observer.observe(slide);
      frag.appendChild(slide);
      totalCount += 1;
    });
    feed.appendChild(frag);
  }

  feed.addEventListener('scroll', () => {
    const h = feed.clientHeight || 1;
    const idx = Math.round(feed.scrollTop / h);
    if (idx > 0) cue.classList.add('hidden');
    if (totalCount - idx <= 6) appendWave();
  });

  document.addEventListener('keydown', (e) => {
    const h = feed.clientHeight || 1;
    const idx = Math.round(feed.scrollTop / h);
    if (e.key === 'ArrowDown' || e.key === 'j' || e.key === ' ') {
      e.preventDefault();
      feed.children[Math.min(totalCount - 1, idx + 1)]?.scrollIntoView({ behavior: 'smooth' });
    } else if (e.key === 'ArrowUp' || e.key === 'k') {
      e.preventDefault();
      feed.children[Math.max(0, idx - 1)]?.scrollIntoView({ behavior: 'smooth' });
    }
  });

  appendWave();
})();
