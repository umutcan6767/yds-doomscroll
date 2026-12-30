(() => {
  const WORDS = window.YDS_WORDS || [];
  const feed = document.getElementById('feed');
  const cue = document.getElementById('cue');
  let totalCount = 0;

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

  function appendWave() {
    const frag = document.createDocumentFragment();
    shuffle(WORDS).forEach((w) => {
      const slide = document.createElement('section');
      slide.className = 'slide';
      slide.innerHTML = `
        <article class="entry">
          <p class="meta">${escapeHtml(w.level)} · ${escapeHtml(w.pos)}</p>
          <h1 class="word" title="Telaffuz için dokun">${escapeHtml(w.word)}</h1>
          <p class="meaning">${escapeHtml(w.tr)}</p>
          <p class="example">${highlight(w.example, w.word)}</p>
          <p class="example-tr">${escapeHtml(w.exampleTr)}</p>
          <p class="synonyms">${escapeHtml((w.synonyms || []).slice(0, 3).join(' · '))}</p>
        </article>
      `;
      slide.querySelector('.word').addEventListener('click', () => speak(w.word));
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
