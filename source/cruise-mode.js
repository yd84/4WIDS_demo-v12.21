export const idleBeforeCruise = 5 * 60 * 1000;
const idleBeforeNotice = idleBeforeCruise - 5000;

export function createCruiseMode(hint, glass, start, stop, nowMs=()=>performance.now()) {
  const count = hint.querySelector('.hint-count');
  const message = hint.querySelector('.hint-message');
  const delayMs = Number(glass.dataset.delaySeconds) * 1000;
  let screensaverAt = Infinity;
  let idleSince = nowMs();
  let interacted = false;
  let mode = '';
  let lastSeconds = 0;
  let gamepad = false;
  let presentation = '';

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
    else if (mode === 'auto' && presentation === 'approach') message.textContent = '车辆正在前往演示区域...';
    else if (mode === 'auto') message.textContent = gamepad ? '智能演示中 · 操作手柄接管' : '智能演示中 · 按任意键接管';
    else if (mode === 'ready') message.textContent = gamepad ? '左杆 ↑ 前进 ↓ 制动或倒车 · 右杆 ← → 转向' : '↑ 前进 · 拖动旋转 · 滚轮缩放';
    else message.textContent = '';
  }

  function setPage(page, quick = false) {
    if (!page && glass.hidden) return;
    glass.dataset.page = page || '';
    glass.toggleAttribute('data-quick', quick);
    glass.setAttribute('aria-hidden', String(page !== 'info'));
    glass.hidden = !page;
  }

  function reset(now = nowMs()) {
    presentation = '';
    screensaverAt = Infinity;
    setPage(null);
    if (mode === 'auto') stop();
    idleSince = now;
    show(interacted ? 'quiet' : 'ready');
  }

  function startDemo(now,request=null) {
    start(request,mode==='auto');
    // The timer only runs while the driving view is visible.
    screensaverAt = glass.hidden && !presentation ? now + delayMs : Infinity;
    show('auto',0,!!request);
  }

  function displayActivity(now) {
    if (mode !== 'auto') return reset(now);
    setPage(null);
    screensaverAt = presentation ? Infinity : now + delayMs;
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
    displayActivity,
    request(kind,now) {
      setPage(null);
      presentation='approach';
      startDemo(now,kind);
    },
    presenting(on,now) {
      presentation=on?'showing':'';
      screensaverAt=on||!glass.hidden?Infinity:now+delayMs;
      show(mode,lastSeconds,true);
    },
    togglePage(page, now) {
      if (!glass.hidden && glass.dataset.page === page) return displayActivity(now);
      // Keep the same glass mounted when moving between the two pages.
      if (mode !== 'auto') {
        if (page === 'saver') startDemo(now);
        else reset(now);
      }
      screensaverAt = Infinity;
      setPage(page, true);
    },
    activity(now = nowMs()) {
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
          setPage('saver');
          screensaverAt = Infinity;
        }
        return;
      }
      const elapsed = now - idleSince;
      if (elapsed >= idleBeforeCruise) {
        startDemo(now);
      } else if (elapsed >= idleBeforeNotice) {
        show('countdown', Math.ceil((idleBeforeCruise - elapsed) / 1000));
      }
    }
  };
}
