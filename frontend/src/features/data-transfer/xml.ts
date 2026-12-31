/**
 * A small forward-only XML scanner for the parts of an .xlsx we read. It runs
 * in a worker (no DOMParser there) and never expands custom entities or DTDs,
 * so XXE and "billion laughs" payloads are inert: only the five predefined
 * entities and numeric references are decoded. Namespace prefixes are dropped
 * (`x:c` → `c`), which also covers Strict OOXML and generators that prefix.
 */

export type XmlEvent =
  | { type: 'open'; name: string; attrs: Record<string, string>; selfClosing: boolean }
  | { type: 'close'; name: string }
  | { type: 'text'; text: string };

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** Decodes the predefined entities and `&#…;` references; anything else is left as written. */
export function decodeXml(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return NAMED[ref] ?? whole;
  });
}

const localName = (name: string) => {
  const colon = name.indexOf(':');
  return colon === -1 ? name : name.slice(colon + 1);
};

const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!source) return attrs;
  ATTR.lastIndex = 0;
  for (let m = ATTR.exec(source); m; m = ATTR.exec(source)) {
    attrs[localName(m[1]!)] = decodeXml(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/** Scans `xml` and yields tags and text in document order. Malformed input ends the scan. */
export function* xmlEvents(xml: string): Generator<XmlEvent> {
  let i = 0;
  const n = xml.length;
  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      if (i < n) yield { type: 'text', text: decodeXml(xml.slice(i)) };
      return;
    }
    if (lt > i) yield { type: 'text', text: decodeXml(xml.slice(i, lt)) };

    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end === -1) return;
      i = end + 2;
    } else if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end === -1) return;
      i = end + 3;
    } else if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end === -1) return;
      yield { type: 'text', text: xml.slice(lt + 9, end) };
      i = end + 3;
    } else if (xml.startsWith('<!', lt)) {
      // DOCTYPE (possibly with an internal subset): skipped, never interpreted.
      const bracket = xml.indexOf('[', lt);
      const close = xml.indexOf('>', lt);
      if (close === -1) return;
      if (bracket !== -1 && bracket < close) {
        const subsetEnd = xml.indexOf(']', bracket);
        const end = subsetEnd === -1 ? -1 : xml.indexOf('>', subsetEnd);
        if (end === -1) return;
        i = end + 1;
      } else {
        i = close + 1;
      }
    } else if (xml[lt + 1] === '/') {
      const end = xml.indexOf('>', lt + 2);
      if (end === -1) return;
      yield { type: 'close', name: localName(xml.slice(lt + 2, end).trim()) };
      i = end + 1;
    } else {
      // Find the tag's end, skipping '>' inside quoted attribute values.
      let j = lt + 1;
      let quote = '';
      for (; j < n; j++) {
        const ch = xml[j];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '>') {
          break;
        }
      }
      if (j >= n) return;
      const selfClosing = xml[j - 1] === '/';
      const body = xml.slice(lt + 1, selfClosing ? j - 1 : j);
      const space = body.search(/\s/);
      const name = localName(space === -1 ? body : body.slice(0, space));
      yield { type: 'open', name, attrs: parseAttrs(space === -1 ? '' : body.slice(space)), selfClosing };
      i = j + 1;
    }
  }
}

/** Escapes text for element content or a double-quoted attribute. */
export function escapeXml(text: string): string {
  return (
    text
      .replace(/[<>&"]/g, (ch) =>
        ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : '&quot;',
      )
      // Characters XML 1.0 can't carry at all (matching them is the point here).
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  );
}
