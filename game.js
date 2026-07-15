'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#64b5f6', // J - light blue
  '#ffb74d', // L - orange
  '#f06292', // Tuerca - rosa
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // Tuerca (hueco central)
];

const LINE_SCORES = [0, 100, 300, 500, 800];
const HS_KEY = 'tetris-highscores';
const HS_MAX = 5;

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const bestScoreEl = document.getElementById('best-score');
const overlay = document.getElementById('overlay');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const saveBtn = document.getElementById('save-btn');
const playBtn = document.getElementById('play-btn');
const resetScoresBtn = document.getElementById('reset-scores-btn');
const resumeBtn = document.getElementById('resume-btn');
const playerNameInput = document.getElementById('player-name');
const nameInputWrap = document.getElementById('name-input-wrap');
const hsBodyStart = document.getElementById('hs-body-start');
const hsBodyGameover = document.getElementById('hs-body-gameover');
const hsEmptyStart = document.getElementById('hs-empty-start');
const hsEmptyGameover = document.getElementById('hs-empty-gameover');
const themeBtn = document.getElementById('theme-btn');
const themeIcon = document.getElementById('theme-icon');
const themeLabel = document.getElementById('theme-label');

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;
let maxCombo = 0;
let scoreSaved = false;

// ---- High scores ----

function loadHighScores() {
  try {
    return JSON.parse(localStorage.getItem(HS_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function saveHighScores(scores) {
  localStorage.setItem(HS_KEY, JSON.stringify(scores));
}

function isTopScore(s) {
  const scores = loadHighScores();
  return scores.length < HS_MAX || s > (scores[scores.length - 1]?.score ?? 0);
}

function insertHighScore(entry) {
  const scores = loadHighScores();
  entry.id = Date.now() + Math.random();
  scores.push(entry);
  scores.sort((a, b) => b.score - a.score);
  scores.splice(HS_MAX);
  saveHighScores(scores);
  return entry.id;
}

function renderHighScoresTable(tbody, emptyEl, highlightId) {
  const scores = loadHighScores();
  tbody.innerHTML = '';
  if (scores.length === 0) {
    emptyEl.style.display = '';
    tbody.closest('table').style.display = 'none';
    return;
  }
  emptyEl.style.display = 'none';
  tbody.closest('table').style.display = '';
  scores.forEach((entry, i) => {
    const tr = document.createElement('tr');
    if (highlightId !== undefined && entry.id === highlightId) {
      tr.classList.add('highlight');
    }
    tr.innerHTML = `<td>${i + 1}</td><td>${escapeHtml(entry.name || '—')}</td><td>${entry.score.toLocaleString()}</td><td>${entry.lines}</td><td>${entry.maxCombo}</td>`;
    tbody.appendChild(tr);
  });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function updateBestScore() {
  const scores = loadHighScores();
  if (scores.length > 0) {
    bestScoreEl.textContent = scores[0].score.toLocaleString();
  } else {
    bestScoreEl.textContent = '—';
  }
}

// ---- Overlay state management ----

function showOverlay(state) {
  overlay.dataset.state = state;
  overlay.classList.remove('hidden');
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

// ---- Board & pieces ----

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 8) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    if (cleared > maxCombo) maxCombo = cleared;
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function getCSSVar(name) {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

function drawGrid() {
  ctx.strokeStyle = getCSSVar('--grid-line');
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  scoreSaved = false;
  cancelAnimationFrame(animId);
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;

  const qualifies = isTopScore(score);
  nameInputWrap.style.display = qualifies ? '' : 'none';
  playerNameInput.value = '';

  renderHighScoresTable(hsBodyGameover, hsEmptyGameover, undefined);
  showOverlay('gameover');

  if (qualifies) {
    playerNameInput.focus();
  }
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    hideOverlay();
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    showOverlay('pause');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  if (!gameOver) animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  maxCombo = 0;
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  hideOverlay();
  cancelAnimationFrame(animId);
  spawn();
  updateHUD();
  animId = requestAnimationFrame(loop);
}

function showStartScreen() {
  renderHighScoresTable(hsBodyStart, hsEmptyStart, undefined);
  updateBestScore();
  showOverlay('start');
}

function applyTheme(isLight) {
  if (isLight) {
    document.body.classList.add('light-mode');
    themeIcon.textContent = '☀️';
    themeLabel.textContent = 'Modo oscuro';
  } else {
    document.body.classList.remove('light-mode');
    themeIcon.textContent = '🌙';
    themeLabel.textContent = 'Modo claro';
  }
}

function toggleTheme() {
  const isLight = document.body.classList.toggle('light-mode');
  applyTheme(isLight);
  localStorage.setItem('tetris-theme', isLight ? 'light' : 'dark');
}

// Apply saved or default theme before first render
(function initTheme() {
  const saved = localStorage.getItem('tetris-theme');
  applyTheme(saved === 'light');
})();

themeBtn.addEventListener('click', toggleTheme);

// Play button (start screen)
playBtn.addEventListener('click', () => {
  init();
});

// Reset scores button (start screen)
resetScoresBtn.addEventListener('click', () => {
  localStorage.removeItem(HS_KEY);
  renderHighScoresTable(hsBodyStart, hsEmptyStart, undefined);
  updateBestScore();
});

// Resume button (pause screen)
resumeBtn.addEventListener('click', () => {
  togglePause();
});

// Save & continue button (gameover screen)
saveBtn.addEventListener('click', () => {
  if (!scoreSaved && isTopScore(score)) {
    scoreSaved = true;
    const name = playerNameInput.value.trim() || 'Anónimo';
    insertHighScore({ name, score, lines, maxCombo });
    updateBestScore();
    nameInputWrap.style.display = 'none';
  }
  // After saving, show start screen
  showStartScreen();
});

// Restart button (gameover screen)
restartBtn.addEventListener('click', () => {
  init();
});

document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); return; }
  if (!current || paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

// Show start screen on load instead of auto-starting
showStartScreen();
