// Small helper for building page elements without innerHTML, so poem text
// and titles are always shown as text and never interpreted as HTML.

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'value' || key === 'checked') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

// Text for screen readers only.
export const srOnly = (text) => el('span', { class: 'sr-only' }, text);

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
