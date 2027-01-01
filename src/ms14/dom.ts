export type ParserConstructor = new () => { parseFromString(source: string, mimeType: string): Document };

export function decodeText(value: string | null | undefined): string {
  if (!value) return '';
  if (value.startsWith('&ASC')) return value.slice(4);
  if (value.startsWith('&UNI')) {
    return value.slice(4).replace(/_uc1([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  }
  return value;
}

export function childElements(node: Node): Element[] {
  const result: Element[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 1) result.push(child as Element);
  }
  return result;
}

export function firstChild(node: Node, tagName: string): Element | null {
  return childElements(node).find((child) => child.nodeName === tagName) ?? null;
}

export function descendants(root: Node, tagName: string): Element[] {
  if (root.nodeType === 9) return Array.from((root as Document).getElementsByTagName(tagName));
  return Array.from((root as Element).getElementsByTagName(tagName));
}

export function descendantsWithin(root: Element, tagName: string): Element[] {
  return Array.from(root.getElementsByTagName(tagName));
}

export function attribute(element: Element, name: string): string {
  return element.getAttribute(name) ?? '';
}

export function numericAttribute(element: Element, name: string, fallback = 0): number {
  const raw = element.getAttribute(name);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function cleanXmlText(text: string): string {
  return text.replace(/\u0000/g, '').trimEnd().replace(/\r?\n(?!<)/g, '&#10;');
}

export function parseDocument(xmlText: string, Parser: ParserConstructor = DOMParser): Document {
  const document = new Parser().parseFromString(cleanXmlText(xmlText), 'text/xml');
  if (document.getElementsByTagName('parsererror').length) throw new Error('Multisim XML 无法解析。');
  return document;
}
