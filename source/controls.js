// A direction stays held until its last owner lets go, including mixed keyboard,
// pointer and assistive input. Browsers can cancel a pointer without pointerup.
export function createPresses(onTransition) {
  const owners = new Map();
  const held = key => {
    for (const value of owners.values()) if (value === key) return true;
    return false;
  };
  function release(owner) {
    const key = owners.get(owner);
    if (!owners.delete(owner)) return false;
    if (!held(key)) onTransition(key, false);
    return true;
  }
  return {
    press(owner, key) {
      if (owners.has(owner)) return;
      if (!held(key)) onTransition(key, true);
      owners.set(owner, key);
    },
    release,
    clear() { for (const owner of owners.keys()) release(owner); }
  };
}

export function bindControls({input, cruise, enabled, resetView, fullscreenButton, toggleFullscreen}) {
  const keyboard = new Set(), pointers = new Set(), captures = new Map();
  const buttons = new Map([...document.querySelectorAll('#legend button')].map(button =>
    [button.querySelector('kbd').dataset.key, button]));
  const presses = createPresses((key, on) => {
    input.setKey(key, on);
    const button = buttons.get(key);
    button.querySelector('kbd').classList.toggle('on', on);
    button.classList.toggle('pressed', on);
  });
  const modified = e => e.altKey || e.ctrlKey || e.metaKey;
  // Capture before shortcuts (including P and F). Driving keys continue
  // through the usual handler so the very first press can steer or brake.
  window.addEventListener('keydown', e => {
    if (!enabled() || e.repeat || e.isComposing || buttons.has(e.key)) return;
    if (!cruise.wakeSaver()) return;
    keyboard.add(e.code || e.key);
    if (!modified(e)) e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('keydown', e => {
    if (!enabled() || e.isComposing) return;
    const code = e.code || e.key;
    // Display-only gestures must not cancel a demonstration or a held turn.
    if (!modified(e) && !e.shiftKey && (code === 'KeyF' || e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      if (!e.repeat) toggleFullscreen();
      return;
    }
    if (e.target === fullscreenButton && (e.key === ' ' || e.key === 'Enter')) return;
    if (e.repeat && !keyboard.has(code)) return;
    keyboard.add(code);
    if (!e.repeat) cruise.activity();
    if (modified(e)) return;
    if (e.key === 'Home') {
      e.preventDefault();
      if (!e.repeat) resetView();
      return;
    }
    const button = e.key === ' ' || e.key === 'Enter' ? e.target.closest?.('#legend button') : null;
    const key = button ? button.querySelector('kbd').dataset.key : e.key;
    if (!buttons.has(key)) return;
    e.preventDefault();
    if (!e.repeat) presses.press(code, key);
  });
  window.addEventListener('keyup', e => {
    const code = e.code || e.key;
    if (!keyboard.delete(code)) return;
    if (presses.release(code)) e.preventDefault();
    if (enabled()) cruise.activity();
  });
  window.addEventListener('pointerdown', e => {
    if (!enabled() || e.composedPath().includes(fullscreenButton)) return;
    pointers.add(e.pointerId);
    cruise.activity();
  }, true);
  for (const [key, button] of buttons) {
    button.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !enabled()) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      captures.set(e.pointerId, button);
      presses.press(e.pointerId, key);
    });
    button.addEventListener('contextmenu', e => e.preventDefault());
    // AT-generated click events have no pointer or keydown.
    button.addEventListener('click', e => {
      if (!enabled() || e.detail !== 0 || e.pointerType) return;
      const id = Symbol();
      cruise.activity();
      presses.press(id, key);
      setTimeout(() => presses.release(id), 200);
    });
  }
  function end(e) {
    const id = e.pointerId;
    if (!pointers.delete(id)) return;
    captures.delete(id);
    presses.release(id);
    if (enabled()) cruise.activity();
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) window.addEventListener(type, end, true);
  // A release outside the window or a native context menu can swallow pointerup.
  window.addEventListener('pointermove', e => { if (!e.buttons && e.pointerType === 'mouse') end(e); }, true);
  window.addEventListener('wheel', e => {
    if (enabled() && !modified(e)) cruise.activity();
  }, {capture:true, passive:true});
  return {
    get held() { return keyboard.size > 0 || pointers.size > 0; },
    clear() {
      keyboard.clear();
      pointers.clear();
      presses.clear();
      for (const [id, button] of captures) {
        if (button.hasPointerCapture(id)) button.releasePointerCapture(id);
      }
      captures.clear();
    }
  };
}
