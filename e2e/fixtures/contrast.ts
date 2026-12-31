import { expect, type Locator } from '@playwright/test';

export async function expectThemeRoles(elements: Locator, surface: string | null, text = '--text-primary'): Promise<void> {
  expect(await elements.count()).toBeGreaterThan(0);
  const values = await elements.evaluateAll((nodes, { surface, text }) => nodes.map(element => {
    const style = getComputedStyle(element);
    const probe = document.createElement('span'); document.body.append(probe);
    probe.style.color = surface ? style.getPropertyValue(surface) : 'transparent'; const background = getComputedStyle(probe).color;
    probe.style.color = style.getPropertyValue(text); const foreground = getComputedStyle(probe).color;
    probe.remove();
    return { selector: element.className || element.tagName, background: style.backgroundColor === background, foreground: style.color === foreground };
  }), { surface, text });
  for (const value of values) expect(value, String(elements)).toMatchObject({ background: true, foreground: true });
}

type ContrastProperty = 'color' | 'borderTopColor' | 'borderBottomColor' | 'borderLeftColor' | 'outlineColor' | 'accentColor' | 'boxShadow';

// Solid surfaces only. Sample the full-coverage glyph (not its antialiased edge)
// and composite each alpha/opacity layer over its actual backdrop in sRGB.
export function measureContrast(nodes: Element[], property: ContrastProperty) {
  type Pixel = [number, number, number, number];
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  const transparent: Pixel = [0, 0, 0, 0];
  const color = (value: string): Pixel => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = 'transparent'; context.fillStyle = value; context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
  };
  const over = (front: Pixel, back: Pixel): Pixel => {
    const behind = back[3] * (1 - front[3]), alpha = front[3] + behind;
    if (!alpha) return transparent;
    const channel = (i: 0 | 1 | 2) => (front[i] * front[3] + back[i] * behind) / alpha;
    return [channel(0), channel(1), channel(2), alpha];
  };
  const luminance = (pixel: Pixel) => pixel.slice(0, 3).map(value => value / 255)
    .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, index) => sum + v * [.2126, .7152, .0722][index]!, 0);
  return nodes.map(node => {
    const foreground = getComputedStyle(node)[property];
    const ink = property === 'boxShadow' ? foreground.match(/^rgba?\([^)]+\)/)?.[0] : foreground;
    let text = ink ? color(ink) : transparent, surface = transparent;
    const absent = () => ({ selector: node.className, foreground, ratio: null });
    if (!node.isConnected || !text[3]) return absent();
    for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.backgroundImage !== 'none') return absent();
      const fill = color(style.backgroundColor), opacity = Number(style.opacity);
      text = over(text, fill); surface = over(surface, fill);
      text = [text[0], text[1], text[2], text[3] * opacity];
      surface = [surface[0], surface[1], surface[2], surface[3] * opacity];
    }
    // The test document's CSS canvas is opaque. Don't guess a platform color
    // for a sample whose backdrop cannot be resolved from its ancestors.
    if (surface[3] < 1) return absent();
    const [low, high] = [luminance(text), luminance(surface)].sort((a, b) => a - b);
    return { selector: node.className, foreground, text, surface, ratio: (high! + .05) / (low! + .05) };
  });
}

export async function expectContrast(elements: Locator, property: ContrastProperty = 'color', minimum = 4.5): Promise<void> {
  await expect.poll(async () => {
    const results = await elements.evaluateAll(measureContrast, property);
    return { hasTargets: results.length > 0, failures: results.filter(result => result.ratio === null || !(result.ratio >= minimum)) };
  }, { message: `${String(elements)} ${property} contrast >= ${minimum}` }).toEqual({ hasTargets: true, failures: [] });
}
