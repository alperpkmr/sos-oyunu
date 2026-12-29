(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     SABİTLER VE TAHTA BOYUTLARI
     ------------------------------------------------------------------------ */
  const BOARD_PRESETS = {
    '8x12': { rows: 8, cols: 12, cellDesktop: 44, cellMobile: 36 },
    '10x14': { rows: 10, cols: 14, cellDesktop: 42, cellMobile: 34 },
    '12x16': { rows: 12, cols: 16, cellDesktop: 39, cellMobile: 32 },
    '14x20': { rows: 14, cols: 20, cellDesktop: 35, cellMobile: 30 },
  };

  // Yatay, dikey, ana çapraz, ters çapraz
  const AXES = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  const SVG_NS = 'http://www.w3.org/2000/svg';

  /* ------------------------------------------------------------------------
     OYUN DURUMU
     ------------------------------------------------------------------------ */
  const state = {
    mode: 'bot',           // 'bot' | 'pvp'
    difficulty: 'medium',  // 'easy' | 'medium' | 'hard'
    sizeKey: '10x14',
    rows: 10,
    cols: 14,
    board: [],             // '' | 'S' | 'O'
    owners: [],            // 0 | 1 | 2
    currentPlayer: 1,      // 1 | 2
    selectedLetter: 'S',   // 'S' | 'O'
    scores: { 1: 0, 2: 0 },
    lines: [],             // { r1, c1, r2, c2, player, moveIndex }
    history: [],           // Geri alma kayıtları
    filledCount: 0,
    gameOver: false,
    botThinking: false,
    botTimer: null,
    lastMove: null,        // { r, c, moveIndex }
  };

  /* ------------------------------------------------------------------------
     DOM REFERANSLARI
     ------------------------------------------------------------------------ */
  const dom = {
    boardMeta: document.getElementById('board-meta'),
    boardStage: document.getElementById('board-stage'),
    boardGrid: document.getElementById('board-grid'),
    boardLines: document.getElementById('board-lines'),
    cardP1: document.getElementById('card-p1'),
    cardP2: document.getElementById('card-p2'),
    nameP1: document.getElementById('name-p1'),
    nameP2: document.getElementById('name-p2'),
    scoreP1: document.getElementById('score-p1'),
    scoreP2: document.getElementById('score-p2'),
    statusText: document.getElementById('status-text'),
    remainingText: document.getElementById('remaining-text'),
    resultBanner: document.getElementById('result-banner'),
    resultTitle: document.getElementById('result-title'),
    resultDetail: document.getElementById('result-detail'),
    difficultyGroup: document.getElementById('difficulty-group'),
    undoBtn: document.getElementById('undo-btn'),
    resetBtn: document.getElementById('reset-btn'),
    playAgainBtn: document.getElementById('play-again-btn'),
    themeToggle: document.getElementById('theme-toggle'),
    themeLabel: document.getElementById('theme-label'),
    letterS: document.getElementById('btn-letter-s'),
    letterO: document.getElementById('btn-letter-o'),
    modeButtons: document.querySelectorAll('[data-mode]'),
    difficultyButtons: document.querySelectorAll('[data-difficulty]'),
    sizeButtons: document.querySelectorAll('[data-size]'),
  };

  let cellElements = [];

  /* ------------------------------------------------------------------------
     SAF OYUN MANTIĞI (SOS TESPİTİ & BOT)
     ------------------------------------------------------------------------ */
  function inBounds(r, c, rows, cols) {
    return r >= 0 && r < rows && c >= 0 && c < cols;
  }

  // (r, c) hücresine `letter` yerleştirildiğinde oluşan tüm yeni SOS üçlülerini döndürür
  function findFormedSOS(board, rows, cols, r, c, letter) {
    const found = [];

    if (letter === 'O') {
      for (let i = 0; i < AXES.length; i++) {
        const [dr, dc] = AXES[i];
        const r1 = r - dr;
        const c1 = c - dc;
        const r2 = r + dr;
        const c2 = c + dc;
        if (
          inBounds(r1, c1, rows, cols) &&
          inBounds(r2, c2, rows, cols) &&
          board[r1][c1] === 'S' &&
          board[r2][c2] === 'S'
        ) {
          found.push({ r1, c1, r2, c2 });
        }
      }
      return found;
    }

    // letter === 'S'
    for (let i = 0; i < AXES.length; i++) {
      const [dr, dc] = AXES[i];
      for (let sign = -1; sign <= 1; sign += 2) {
        const rm = r + sign * dr;
        const cm = c + sign * dc;
        const re = r + 2 * sign * dr;
        const ce = c + 2 * sign * dc;
        if (
          inBounds(re, ce, rows, cols) &&
          board[rm][cm] === 'O' &&
          board[re][ce] === 'S'
        ) {
          found.push({ r1: r, c1: c, r2: re, c2: ce });
        }
      }
    }
    return found;
  }

  // (r, c) hamlesinin yakın çevresinde rakibe açtığı tehditleri O(1) sürede ölçer
  function evaluateOpponentRisk(board, rows, cols, r, c, letter) {
    board[r][c] = letter;
    let maxOppGain = 0;
    let threatCount = 0;

    for (let i = 0; i < AXES.length; i++) {
      const [dr, dc] = AXES[i];
      for (let step = -2; step <= 2; step++) {
        if (step === 0) continue;
        const nr = r + step * dr;
        const nc = c + step * dc;
        if (!inBounds(nr, nc, rows, cols) || board[nr][nc] !== '') continue;

        const gainS = findFormedSOS(board, rows, cols, nr, nc, 'S').length;
        const gainO = findFormedSOS(board, rows, cols, nr, nc, 'O').length;
        const bestHere = gainS > gainO ? gainS : gainO;

        if (bestHere > 0) {
          threatCount += 1;
          if (bestHere > maxOppGain) maxOppGain = bestHere;
        }
      }
    }

    board[r][c] = '';
    return { maxOppGain, threatCount };
  }

  function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function chooseBotMove(board, rows, cols, difficulty) {
    const emptyCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (board[r][c] === '') emptyCells.push({ r, c });
      }
    }
    if (emptyCells.length === 0) return null;

    const scoringMoves = [];
    for (let i = 0; i < emptyCells.length; i++) {
      const { r, c } = emptyCells[i];
      const sCount = findFormedSOS(board, rows, cols, r, c, 'S').length;
      if (sCount > 0) scoringMoves.push({ r, c, letter: 'S', score: sCount });
      const oCount = findFormedSOS(board, rows, cols, r, c, 'O').length;
      if (oCount > 0) scoringMoves.push({ r, c, letter: 'O', score: oCount });
    }

    // 1. Puan getiren hamle varsa
    if (scoringMoves.length > 0) {
      if (difficulty === 'easy') {
        if (Math.random() < 0.6) {
          return pickRandom(scoringMoves);
        }
      } else {
        let bestScore = 0;
        for (let i = 0; i < scoringMoves.length; i++) {
          if (scoringMoves[i].score > bestScore) bestScore = scoringMoves[i].score;
        }
        const topMoves = scoringMoves.filter((m) => m.score === bestScore);

        if (difficulty === 'hard' && topMoves.length > 1) {
          // Puan alınca sıra tekrar botta kalacağı için zincir devamı açan hamleyi tercih et
          let bestFollowUp = -1;
          let preferred = [];
          for (let i = 0; i < topMoves.length; i++) {
            const m = topMoves[i];
            const follow = evaluateOpponentRisk(board, rows, cols, m.r, m.c, m.letter);
            if (follow.maxOppGain > bestFollowUp) {
              bestFollowUp = follow.maxOppGain;
              preferred = [m];
            } else if (follow.maxOppGain === bestFollowUp) {
              preferred.push(m);
            }
          }
          return pickRandom(preferred);
        }

        return pickRandom(topMoves);
      }
    }

    // 2. Kolay modda rastgele hamle
    if (difficulty === 'easy') {
      const cell = pickRandom(emptyCells);
      return { r: cell.r, c: cell.c, letter: Math.random() < 0.5 ? 'S' : 'O' };
    }

    // 3. Orta ve Zor modlarda rakibe puan açmayan güvenli hamleleri ara
    const safeMoves = [];
    let bestRiskMoves = [];
    let minOppGain = Infinity;
    let minThreatCount = Infinity;

    for (let i = 0; i < emptyCells.length; i++) {
      const { r, c } = emptyCells[i];
      for (let li = 0; li < 2; li++) {
        const letter = li === 0 ? 'S' : 'O';
        const { maxOppGain, threatCount } = evaluateOpponentRisk(board, rows, cols, r, c, letter);

        if (maxOppGain === 0) {
          safeMoves.push({ r, c, letter });
        } else if (
          maxOppGain < minOppGain ||
          (maxOppGain === minOppGain && threatCount < minThreatCount)
        ) {
          minOppGain = maxOppGain;
          minThreatCount = threatCount;
          bestRiskMoves = [{ r, c, letter }];
        } else if (maxOppGain === minOppGain && threatCount === minThreatCount) {
          bestRiskMoves.push({ r, c, letter });
        }
      }
    }

    if (difficulty === 'medium' && safeMoves.length > 0 && Math.random() < 0.78) {
      return pickRandom(safeMoves);
    }

    if (safeMoves.length > 0) {
      return pickRandom(safeMoves);
    }

    if (bestRiskMoves.length > 0) {
      return pickRandom(bestRiskMoves);
    }

    const fallback = pickRandom(emptyCells);
    return { r: fallback.r, c: fallback.c, letter: Math.random() < 0.5 ? 'S' : 'O' };
  }

  /* ------------------------------------------------------------------------
     TEMA (SİYAH / BEYAZ MOD)
     ------------------------------------------------------------------------ */
  function syncThemeUI(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f6f7' : '#0d0d0f');
    if (dom.themeLabel) {
      dom.themeLabel.textContent = theme === 'light' ? 'Siyah Mod' : 'Beyaz Mod';
    }
  }

  function initTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    syncThemeUI(current);

    if (dom.themeToggle) {
      dom.themeToggle.addEventListener('click', () => {
        const now = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        syncThemeUI(now);
        try {
          localStorage.setItem('sos-theme', now);
        } catch (_) {}
      });
    }
  }

  /* ------------------------------------------------------------------------
     TAHTA OLUŞTURMA VE ÇİZİM
     ------------------------------------------------------------------------ */
  function updateCellSizing() {
    const preset = BOARD_PRESETS[state.sizeKey] || BOARD_PRESETS['10x14'];
    const isNarrow = window.innerWidth <= 760;
    const cellPx = isNarrow ? preset.cellMobile : preset.cellDesktop;
    const root = document.documentElement;
    root.style.setProperty('--rows', String(state.rows));
    root.style.setProperty('--cols', String(state.cols));
    root.style.setProperty('--cell-size', `${cellPx}px`);
  }

  function buildBoardDOM() {
    dom.boardGrid.innerHTML = '';
    cellElements = Array.from({ length: state.rows }, () => new Array(state.cols));

    const frag = document.createDocumentFragment();
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cell';
        btn.dataset.row = String(r);
        btn.dataset.col = String(c);
        btn.setAttribute('role', 'gridcell');
        btn.setAttribute('aria-label', `Satır ${r + 1}, Sütun ${c + 1}, boş`);
        cellElements[r][c] = btn;
        frag.appendChild(btn);
      }
    }
    dom.boardGrid.appendChild(frag);

    dom.boardLines.setAttribute('viewBox', `0 0 ${state.cols * 100} ${state.rows * 100}`);
    dom.boardLines.innerHTML = '';
  }

  function renderLines() {
    dom.boardLines.innerHTML = '';
    const lastIdx = state.lastMove ? state.lastMove.moveIndex : -1;
    const frag = document.createDocumentFragment();

    for (let i = 0; i < state.lines.length; i++) {
      const seg = state.lines[i];
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(seg.c1 * 100 + 50));
      line.setAttribute('y1', String(seg.r1 * 100 + 50));
      line.setAttribute('x2', String(seg.c2 * 100 + 50));
      line.setAttribute('y2', String(seg.r2 * 100 + 50));

      let cls = `sos-line ${seg.player === 1 ? 'is-p1' : 'is-p2'}`;
      if (seg.moveIndex === lastIdx) cls += ' is-recent';
      line.setAttribute('class', cls);
      frag.appendChild(line);
    }

    dom.boardLines.appendChild(frag);
  }

  function renderCells() {
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const btn = cellElements[r][c];
        const val = state.board[r][c];
        const owner = state.owners[r][c];
        const isLast = state.lastMove && state.lastMove.r === r && state.lastMove.c === c;

        btn.textContent = val;
        btn.disabled = val !== '' || state.gameOver;
        btn.classList.toggle('is-last', Boolean(isLast));
        btn.classList.toggle('is-p2', owner === 2);
        btn.setAttribute(
          'aria-label',
          `Satır ${r + 1}, Sütun ${c + 1}, ${val ? val : 'boş'}`
        );
      }
    }
  }

  function getPlayerLabel(player) {
    if (state.mode === 'bot') {
      return player === 1 ? 'Sen' : 'Bot';
    }
    return player === 1 ? 'Oyuncu 1' : 'Oyuncu 2';
  }

  function renderHUD(customStatus) {
    const total = state.rows * state.cols;
    const remaining = total - state.filledCount;

    dom.boardMeta.textContent = `${state.rows} × ${state.cols} · ${total} kare`;
    dom.nameP1.textContent = getPlayerLabel(1);
    dom.nameP2.textContent = getPlayerLabel(2);
    dom.scoreP1.textContent = String(state.scores[1]);
    dom.scoreP2.textContent = String(state.scores[2]);
    dom.remainingText.textContent = `Kalan: ${remaining}`;

    dom.cardP1.classList.toggle('is-turn', !state.gameOver && state.currentPlayer === 1);
    dom.cardP2.classList.toggle('is-turn', !state.gameOver && state.currentPlayer === 2);
    dom.boardStage.classList.toggle('is-locked', state.botThinking);

    dom.undoBtn.disabled = state.history.length === 0;
    dom.difficultyGroup.hidden = state.mode !== 'bot';

    if (customStatus) {
      dom.statusText.textContent = customStatus;
    } else if (state.gameOver) {
      dom.statusText.textContent = 'Oyun tamamlandı';
    } else if (state.botThinking) {
      dom.statusText.textContent = 'Bot düşünüyor…';
    } else {
      dom.statusText.textContent = `Sıra: ${getPlayerLabel(state.currentPlayer)}`;
    }

    if (state.gameOver) {
      const s1 = state.scores[1];
      const s2 = state.scores[2];
      let title = 'Berabere!';
      if (s1 > s2) {
        title = state.mode === 'bot' ? 'Kazandın!' : 'Oyuncu 1 Kazandı!';
      } else if (s2 > s1) {
        title = state.mode === 'bot' ? 'Bot Kazandı!' : 'Oyuncu 2 Kazandı!';
      }
      dom.resultTitle.textContent = title;
      dom.resultDetail.textContent = `${getPlayerLabel(1)} ${s1} – ${s2} ${getPlayerLabel(2)} · Toplam ${state.lines.length} SOS`;
      dom.resultBanner.hidden = false;
    } else {
      dom.resultBanner.hidden = true;
    }
  }

  /* ------------------------------------------------------------------------
     OYUN AKIŞI VE HAMLE İŞLEME
     ------------------------------------------------------------------------ */
  function cancelBotTimer() {
    if (state.botTimer !== null) {
      clearTimeout(state.botTimer);
      state.botTimer = null;
    }
    state.botThinking = false;
  }

  function startNewGame() {
    cancelBotTimer();
    const preset = BOARD_PRESETS[state.sizeKey] || BOARD_PRESETS['10x14'];
    state.rows = preset.rows;
    state.cols = preset.cols;
    state.board = Array.from({ length: state.rows }, () => new Array(state.cols).fill(''));
    state.owners = Array.from({ length: state.rows }, () => new Array(state.cols).fill(0));
    state.currentPlayer = 1;
    state.scores = { 1: 0, 2: 0 };
    state.lines = [];
    state.history = [];
    state.filledCount = 0;
    state.gameOver = false;
    state.lastMove = null;

    updateCellSizing();
    buildBoardDOM();
    renderCells();
    renderLines();
    renderHUD();
  }

  function setSelectedLetter(letter) {
    state.selectedLetter = letter === 'O' ? 'O' : 'S';
    dom.letterS.classList.toggle('is-active', state.selectedLetter === 'S');
    dom.letterO.classList.toggle('is-active', state.selectedLetter === 'O');
    dom.letterS.setAttribute('aria-pressed', String(state.selectedLetter === 'S'));
    dom.letterO.setAttribute('aria-pressed', String(state.selectedLetter === 'O'));
  }

  function scheduleBotTurn(statusOverride) {
    state.botThinking = true;
    renderHUD(statusOverride || 'Bot düşünüyor…');
    state.botTimer = setTimeout(() => {
      state.botTimer = null;
      state.botThinking = false;
      if (state.gameOver || state.mode !== 'bot' || state.currentPlayer !== 2) return;

      const move = chooseBotMove(state.board, state.rows, state.cols, state.difficulty);
      if (move) {
        applyMove(move.r, move.c, move.letter);
      }
    }, 340);
  }

  function applyMove(r, c, letter) {
    if (state.gameOver || state.board[r][c] !== '') return;

    const player = state.currentPlayer;
    const moveIndex = state.history.length;
    const formed = findFormedSOS(state.board, state.rows, state.cols, r, c, letter);

    state.board[r][c] = letter;
    state.owners[r][c] = player;
    state.filledCount += 1;

    const prevLastMove = state.lastMove;
    state.lastMove = { r, c, moveIndex };

    for (let i = 0; i < formed.length; i++) {
      state.lines.push({
        r1: formed[i].r1,
        c1: formed[i].c1,
        r2: formed[i].r2,
        c2: formed[i].c2,
        player,
        moveIndex,
      });
    }

    state.scores[player] += formed.length;

    state.history.push({
      r,
      c,
      player,
      gained: formed.length,
      prevLastMove,
    });

    const total = state.rows * state.cols;
    if (state.filledCount >= total) {
      state.gameOver = true;
      renderCells();
      renderLines();
      renderHUD();
      return;
    }

    let statusMsg = null;
    if (formed.length > 0) {
      statusMsg = `${getPlayerLabel(player)} +${formed.length} SOS · Tekrar oynuyor`;
    } else {
      state.currentPlayer = player === 1 ? 2 : 1;
    }

    renderCells();
    renderLines();

    if (state.mode === 'bot' && state.currentPlayer === 2) {
      scheduleBotTurn(formed.length > 0 ? `Bot +${formed.length} SOS · Devam ediyor…` : 'Bot düşünüyor…');
    } else {
      renderHUD(statusMsg);
    }
  }

  function undoMove() {
    if (state.history.length === 0) return;
    cancelBotTimer();

    // Bot modunda insanın son hamlesine kadar geri sar (botun ardışık hamlelerini de geri al)
    const popOne = () => {
      const entry = state.history.pop();
      if (!entry) return null;
      state.board[entry.r][entry.c] = '';
      state.owners[entry.r][entry.c] = 0;
      state.filledCount -= 1;
      state.scores[entry.player] -= entry.gained;
      if (entry.gained > 0) {
        state.lines.splice(state.lines.length - entry.gained, entry.gained);
      }
      state.currentPlayer = entry.player;
      state.lastMove = entry.prevLastMove;
      state.gameOver = false;
      return entry;
    };

    const first = popOne();
    if (state.mode === 'bot' && first && first.player === 2) {
      while (state.history.length > 0) {
        const popped = popOne();
        if (popped && popped.player === 1) break;
      }
    }

    renderCells();
    renderLines();
    renderHUD();
  }

  /* ------------------------------------------------------------------------
     ETKİLEŞİM VE OLAY DİNLEYİCİLERİ
     ------------------------------------------------------------------------ */
  function handleBoardClick(e, useOpposite) {
    const cell = e.target.closest('.cell');
    if (!cell || state.gameOver || state.botThinking) return;
    if (state.mode === 'bot' && state.currentPlayer === 2) return;

    const r = Number(cell.dataset.row);
    const c = Number(cell.dataset.col);
    if (Number.isNaN(r) || Number.isNaN(c) || state.board[r][c] !== '') return;

    const letter = useOpposite
      ? (state.selectedLetter === 'S' ? 'O' : 'S')
      : state.selectedLetter;
    applyMove(r, c, letter);
  }

  function bindEvents() {
    dom.boardGrid.addEventListener('click', (e) => {
      handleBoardClick(e, e.shiftKey);
    });

    dom.boardGrid.addEventListener('contextmenu', (e) => {
      const cell = e.target.closest('.cell');
      if (!cell) return;
      e.preventDefault();
      handleBoardClick(e, true);
    });

    dom.letterS.addEventListener('click', () => setSelectedLetter('S'));
    dom.letterO.addEventListener('click', () => setSelectedLetter('O'));
    dom.undoBtn.addEventListener('click', undoMove);
    dom.resetBtn.addEventListener('click', startNewGame);
    dom.playAgainBtn.addEventListener('click', startNewGame);

    dom.modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.mode;
        if (!nextMode || nextMode === state.mode) return;
        state.mode = nextMode;
        dom.modeButtons.forEach((b) => {
          const active = b.dataset.mode === nextMode;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        startNewGame();
      });
    });

    dom.difficultyButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextDiff = btn.dataset.difficulty;
        if (!nextDiff || nextDiff === state.difficulty) return;
        state.difficulty = nextDiff;
        dom.difficultyButtons.forEach((b) => {
          const active = b.dataset.difficulty === nextDiff;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        startNewGame();
      });
    });

    dom.sizeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSize = btn.dataset.size;
        if (!nextSize || nextSize === state.sizeKey || !BOARD_PRESETS[nextSize]) return;
        state.sizeKey = nextSize;
        dom.sizeButtons.forEach((b) => {
          const active = b.dataset.size === nextSize;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        startNewGame();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.metaKey || e.altKey) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoMove();
        return;
      }
      if (e.ctrlKey) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        setSelectedLetter('S');
      } else if (key === 'o') {
        setSelectedLetter('O');
      }
    });

    window.addEventListener('resize', updateCellSizing, { passive: true });
  }

  /* ------------------------------------------------------------------------
     BAŞLATICI
     ------------------------------------------------------------------------ */
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    bindEvents();
    startNewGame();
  });
})();
