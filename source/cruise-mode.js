const idleBeforeNotice = 5000;
const idleBeforeCruise = 10000;

export function createCruiseMode(hint, glass, start, stop) {
  const count = hint.querySelector('.hint-count');
  const message = hint.querySelector('.hint-message');
  const delayMs = Number(glass.dataset.delaySeconds) * 1000;
  let screensaverAt = Infinity;
  let idleSince = performance.now();
  let interacted = false;
  let mode = '';
  let lastSeconds = 0;
  let gamepad = false;

  function show(next, seconds = 0, refresh = false) {
    if (!refresh && mode === next && lastSeconds === seconds) return;
    mode = next;
    lastSeconds = seconds;
    hint.dataset.mode = mode;
    hint.classList.toggle('gone', mode === 'quiet');
    count.hidden = mode !== 'countdown';
    count.textContent = seconds ? String(seconds) : '';
    if (mode === 'countdown') message.textContent = ' 秒后进入智能演示';
    else if (gamepad==='unmapped' && (mode==='auto'||mode==='ready'))
      message.textContent='手柄待校准 · 按 P 设置 · 方向键可用';
    else if (mode === 'auto') message.textContent = gamepad ? '智能演示中 · 操作手柄接管' : '智能演示中 · 按任意键接管';
    else if (mode === 'ready') message.textContent = gamepad ? '左杆 ↑ 前进 ↓ 制动或倒车 · 右杆 ← → 转向' : '↑ 前进 · 拖动旋转 · 滚轮缩放';
    else message.textContent = '';
  }

  function reset(now = performance.now()) {
    if (mode === 'auto') {
      screensaverAt = Infinity;
      glass.hidden = true;
      stop();
    }
    idleSince = now;
    show(interacted ? 'quiet' : 'ready');
  }

  return {
    gamepadConnected(connected) {
      if(gamepad===connected)return;
      gamepad=connected;
      show(mode,lastSeconds,true);
    },
    get active() { return mode === 'auto'; },
    get untouched() { return !interacted && mode !== 'auto'; },
    reset,
    displayActivity(now) {
      // A change of view wakes the display without cancelling the ongoing run.
      if (mode !== 'auto') return reset(now);
      glass.hidden = true;
      screensaverAt = now + delayMs;
    },
    activity(now = performance.now()) {
      interacted = true;
      reset(now);
    },
    update(now, held) {
      if (held) {
        idleSince = now;
        return;
      }
      if (mode === 'auto') {
        if (now >= screensaverAt) {
          glass.hidden = false;
          screensaverAt = Infinity;
        }
        return;
      }
      const elapsed = now - idleSince;
      if (elapsed >= idleBeforeCruise) {
        start();
        // Count only time spent in the running demo, even after a late frame.
        screensaverAt = now + delayMs;
        show('auto');
      } else if (elapsed >= idleBeforeNotice) {
        show('countdown', Math.ceil((idleBeforeCruise - elapsed) / 1000));
      }
    }
  };
}
