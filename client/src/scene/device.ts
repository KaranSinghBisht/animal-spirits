/**
 * Phones and tablets share one small pool of memory between the page and its graphics, and the browser closes a page
 * that takes too much. They get textures at half the width, which on their screens look the same.
 */
export function pocket(): boolean {
  if (typeof matchMedia === 'undefined') return false;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? Infinity;
  return matchMedia('(pointer: coarse)').matches || memory <= 4;
}

/** The bar needs WebGL 2. Some browsers lack it or have it switched off. */
export function canDraw(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}
