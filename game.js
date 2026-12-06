const game = document.querySelector('.game');
const action = document.getElementById('action');
const target = document.getElementById('target');
const needle = document.getElementById('needle');
const message = document.getElementById('dial-message');
const detail = document.getElementById('dial-detail');
const feedback = document.getElementById('feedback');
const progressValue = document.getElementById('progress-value');
const progressBar = document.getElementById('repair-progress');
const fill = document.getElementById('repair-fill');
const machineStatus = document.getElementById('machine-status');
const sceneState = document.getElementById('scene-state');
const sceneNote = document.getElementById('scene-note');
const canvas = document.getElementById('generator');
const ctx = canvas.getContext('2d');
const circumference = 2 * Math.PI * 128;
let state = 'ready';
let progress = 0;
let roundStart = 0;
let roundDuration = 2400;
let zoneStart = 100;
let zoneWidth = 45;
let feedbackUntil = 0;
let result = '';

function setAction(label) {
  action.replaceChildren(document.createTextNode(label + ' '));
  const key = document.createElement('kbd');
  key.textContent = 'Пробел';
  action.append(key);
}

function round(now) {
  state = 'running';
  result = '';
  game.dataset.result = '';
  zoneWidth = 46 - progress * 0.16;
  zoneStart = 80 + Math.random() * (240 - zoneWidth);
  roundDuration = 2550 - progress * 4 + Math.random() * 200;
  roundStart = now;
  const length = circumference * zoneWidth / 360;
  target.setAttribute('stroke-dasharray', `${length} ${circumference - length}`);
  target.setAttribute('transform', `rotate(${zoneStart - 90} 180 180)`);
  needle.setAttribute('transform', 'rotate(0 180 180)');
  needle.style.opacity = '1';
  message.textContent = 'ПОЙМАЙ МОМЕНТ';
  detail.textContent = `${progress / 10} из 10 попаданий`;
  setAction('Попасть в зону');
}

function finishRound(hit, now, timedOut = false) {
  state = 'feedback';
  result = hit ? 'hit' : 'miss';
  game.dataset.result = result;
  feedbackUntil = now + 650;
  if (hit) {
    progress += 10;
    progressValue.textContent = `${progress}%`;
    progressBar.setAttribute('aria-valuenow', progress);
    fill.style.width = `${progress}%`;
    message.textContent = 'ТОЧНО';
    detail.textContent = '+10% к ремонту';
    feedback.textContent = 'Попадание. Ремонт продвинулся.';
    sceneState.textContent = 'Идёт ремонт';
  } else {
    message.textContent = 'ПРОМАХ';
    detail.textContent = 'попробуй ещё';
    feedback.textContent = timedOut ? 'Не успели. Следующая проверка.' : 'Мимо зоны. Прогресс ремонта сохранён.';
  }
  if (progress === 100) {
    state = 'won';
    game.dataset.result = 'won';
    message.textContent = 'ПОЧИНЕН';
    detail.textContent = 'питание восстановлено';
    machineStatus.textContent = 'Работает';
    sceneState.textContent = 'Питание включено';
    sceneNote.textContent = 'Генератор запущен. Здесь снова есть электричество.';
    feedback.textContent = 'Готово. Генератор снова работает.';
    setAction('Ещё раз');
    target.setAttribute('stroke-dasharray', '0 805');
    needle.style.opacity = '0';
  }
}

function attempt() {
  const now = performance.now();
  if (state === 'ready' || state === 'won') {
    progress = 0;
    progressValue.textContent = '0%';
    progressBar.setAttribute('aria-valuenow', '0');
    fill.style.width = '0%';
    machineStatus.textContent = 'Ремонт';
    sceneState.textContent = 'Идёт ремонт';
    sceneNote.textContent = 'Десять точных попаданий — и снова будет свет.';
    feedback.textContent = 'Поймай стрелку в светлой зоне.';
    round(now);
    return;
  }
  if (state !== 'running') return;
  const angle = (now - roundStart) / roundDuration * 360;
  needle.setAttribute('transform', `rotate(${Math.min(angle, 360)} 180 180)`);
  finishRound(angle >= zoneStart && angle <= zoneStart + zoneWidth, now);
}

action.addEventListener('click', attempt);
document.getElementById('dial').addEventListener('pointerdown', attempt);
document.addEventListener('keydown', event => {
  if (event.code !== 'Space') return;
  event.preventDefault();
  if (!event.repeat) attempt();
});

function pixel(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawMachine(now) {
  ctx.clearRect(0, 0, 360, 240);
  pixel(0, 0, 360, 240, '#111a20');
  for (let x = 0; x < 360; x += 36) {
    pixel(x, 0, 1, 200, '#1b2930');
    pixel(x, 198, 36, 1, '#3c494b');
  }
  pixel(0, 200, 360, 40, '#1e2b30');
  for (let x = 0; x < 360; x += 24) pixel(x, 219, 12, 1, '#2b3940');
  pixel(31, 191, 302, 8, '#090e12');
  pixel(50, 180, 22, 16, '#566165');
  pixel(276, 180, 22, 16, '#566165');
  pixel(44, 94, 262, 90, '#333e3e');
  pixel(44, 94, 262, 6, '#758079');
  pixel(44, 100, 8, 77, '#596660');
  pixel(52, 177, 254, 7, '#202a2d');
  pixel(305, 101, 11, 76, '#1f292d');
  pixel(60, 110, 142, 56, '#202a2e');
  for (let x = 66; x < 198; x += 12) {
    pixel(x, 114, 5, 48, '#485853');
    pixel(x, 114, 2, 48, '#657368');
  }
  pixel(64, 77, 134, 15, '#768074');
  pixel(68, 69, 125, 10, '#8a8e7b');
  pixel(73, 72, 22, 4, '#a6a18b');
  pixel(171, 49, 18, 22, '#455650');
  pixel(174, 45, 28, 8, '#7b8376');
  pixel(195, 33, 7, 18, '#7b8376');
  pixel(62, 83, 140, 3, '#364744');
  pixel(215, 83, 78, 91, '#647363');
  pixel(218, 86, 73, 3, '#929987');
  pixel(222, 97, 60, 36, '#17282b');
  pixel(225, 101, 54, 28, '#223a37');
  const running = progress === 100;
  const lamp = running ? '#b9e99c' : progress > 0 ? '#e2c47e' : '#746c4e';
  pixel(230, 107, 9, 15, lamp);
  for (let i = 0; i < 5; i++) pixel(243 + i * 6, 116 - i * 2, 3, 5 + i * 2, i < progress / 20 ? lamp : '#3a5148');
  pixel(229, 145, 12, 12, running ? '#b0d98f' : '#9a6652');
  pixel(253, 144, 18, 15, '#26352f');
  pixel(258, 143, 8, 17, '#bd9e65');
  pixel(24, 132, 20, 7, '#8d714c');
  pixel(23, 132, 7, 45, '#8d714c');
  pixel(24, 171, 21, 6, '#8d714c');
  pixel(310, 144, 19, 7, '#707b70');
  pixel(325, 128, 7, 23, '#707b70');
  pixel(324, 122, 10, 7, '#bda26f');
  pixel(85, 178, 122, 5, '#a18952');
  for (let x = 89; x < 204; x += 16) pixel(x, 178, 6, 5, '#303b35');
  const fanX = 129;
  const fanY = 138;
  ctx.fillStyle = '#172226';
  ctx.beginPath(); ctx.arc(fanX, fanY, 20, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(fanX, fanY);
  ctx.rotate(running ? now / 125 : progress > 0 ? now / 800 : 0);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    pixel(-3, -17, 7, 14, '#6d7f73');
  }
  pixel(-4, -4, 8, 8, '#a7ad8b');
  ctx.restore();
  if (running) {
    ctx.fillStyle = '#c9e8a718';
    ctx.fillRect(0, 0, 360, 200);
    pixel(20, 24, 57, 4, '#a7bb91');
    pixel(30, 28, 38, 3, '#e4e6af');
  } else {
    pixel(20, 24, 57, 4, '#394746');
  }
  if (state === 'feedback' && result === 'miss') {
    const offset = Math.floor(now / 70) % 3;
    pixel(197 + offset * 3, 62 - offset * 4, 3, 3, '#e8b565');
    pixel(207 - offset * 2, 72, 2, 5, '#da8d62');
  }
}

function frame(now) {
  if (state === 'running') {
    const angle = (now - roundStart) / roundDuration * 360;
    needle.setAttribute('transform', `rotate(${Math.min(angle, 360)} 180 180)`);
    if (angle >= 360) finishRound(false, now, true);
  } else if (state === 'feedback' && now >= feedbackUntil) {
    round(now);
  }
  drawMachine(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
