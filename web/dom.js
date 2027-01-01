// Small helpers that every page uses.

export const $ = (id) => document.getElementById(id);

export async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

export function make(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export const link = (text, href) => make("a", { textContent: text, href });

// Adds links to a line of text, and shows the line if there are any.
export function listLinks(line, links) {
  links.forEach((each, i) => line.append(i ? ", " : "", each));
  line.hidden = !links.length;
}
