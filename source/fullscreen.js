// Fullscreen belongs to the whole document so the title, instruments,
// comparison layers and screensaver all share the same viewport.
export function bindFullscreen(button, message) {
  const root = document.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  const active = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  let busy = false, timer;

  function sync() {
    const label = active() ? '退出全屏' : '进入全屏';
    button.setAttribute('aria-label', label);
    button.title = label + '（F）';
    button.dataset.fullscreen = String(active());
    message.hidden = true;
  }

  function unavailable() {
    message.textContent = active() ? '请按 Esc 退出全屏' :
      button.hidden ? '当前窗口不支持网页全屏，请使用浏览器的全屏命令' :
      '浏览器未允许全屏，请按键盘 F 或点击标题栏的全屏按钮';
    message.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { message.hidden = true; }, 3500);
  }

  async function toggle() {
    if (busy) return;
    busy = true;
    try {
      if (active()) {
        await exit.call(document);
      } else if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' });
      } else if (request) {
        await request.call(root);
      } else {
        unavailable();
      }
    } catch {
      unavailable();
    } finally {
      busy = false;
    }
  }
  button.hidden = !(request && exit);
  button.addEventListener('click', toggle);
  for (const event of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(event,sync);
  for (const event of ['fullscreenerror','webkitfullscreenerror']) document.addEventListener(event,unavailable);
  sync();
  return toggle;
}
