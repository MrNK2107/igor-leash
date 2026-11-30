/* global console */
// Shared CDP helpers for the shoot-*.mjs scripts: real key presses and the reduced-motion audit.
// `send(method, params)` and `evalJs(expression)` are the callers' CDP wrappers.

const KEYS = {
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
};

export async function pressKey(send, name) {
  const k = KEYS[name];
  const base = {
    key: k.key,
    code: k.code,
    windowsVirtualKeyCode: k.vk,
    nativeVirtualKeyCode: k.vk,
  };
  await send('Input.dispatchKeyEvent', {
    type: k.text ? 'keyDown' : 'rawKeyDown',
    ...base,
    text: k.text,
  });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}

/** Describes the focused element: tag, visible label and whether it shows a focus ring. */
export const describeFocus = (evalJs) =>
  evalJs(`(() => {
    const e = document.activeElement;
    if (!e || e === document.body) return 'body';
    const cs = getComputedStyle(e);
    const ring = e.matches(':focus-visible') && (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 || cs.boxShadow !== 'none');
    return e.tagName.toLowerCase() + '|' + (e.textContent || e.getAttribute('aria-label') || e.type || '').trim().slice(0, 50) + '|ring:' + ring;
  })()`);

/** Presses Tab until `matcher` (JS expression on `document.activeElement` as `e`) is true. */
export async function tabTo(send, evalJs, matcher, max = 60) {
  for (let i = 1; i <= max; i++) {
    await pressKey(send, 'Tab');
    const hit = await evalJs(
      `(() => { const e = document.activeElement; return !!(${matcher}); })()`,
    );
    if (hit) return i;
  }
  return -1;
}

/** Emulates prefers-reduced-motion and reports panels whose computed transition/animation > 0s. */
export async function auditReducedMotion(send, evalJs, label) {
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const result = await evalJs(`(() => {
    const secs = (v) => v.split(',').map((x) => parseFloat(x) * (x.trim().endsWith('ms') ? 0.001 : 1));
    const bad = [];
    let n = 0;
    for (const el of document.querySelectorAll('body, body *')) {
      if (el.closest('canvas')) continue;
      const cs = getComputedStyle(el);
      n++;
      const d = [...secs(cs.transitionDuration), ...secs(cs.animationDuration)];
      if (d.some((x) => x > 0)) bad.push(el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 30));
    }
    return JSON.stringify({ checked: n, offenders: bad.slice(0, 10), media: matchMedia('(prefers-reduced-motion: reduce)').matches });
  })()`);
  console.log(`reduced-motion audit (${label}):`, result);
  const parsed = JSON.parse(result);
  if (!parsed.media || parsed.offenders.length > 0) {
    throw new Error(`reduced-motion audit failed (${label}): ${result}`);
  }
}
