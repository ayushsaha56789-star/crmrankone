import { describe, expect, it } from 'vitest';
import { normaliseLink, sanitizeNoteHtml } from './sanitize';

const parse = (html: string) => {
  const el = document.createElement('div');
  el.innerHTML = sanitizeNoteHtml(html);
  return el;
};

describe('sanitizeNoteHtml', () => {
  it('keeps the formatting a note may contain', () => {
    const html =
      '<h2>Call recap</h2><p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s> <code>x</code></p>' +
      '<ul><li>one</li></ul><ol><li>two</li></ol><blockquote>q</blockquote><pre><code>c</code></pre><hr>';
    const el = parse(html);
    for (const tag of ['h2', 'strong', 'em', 'u', 's', 'code', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr']) {
      expect(el.querySelector(tag), tag).not.toBeNull();
    }
    expect(el.textContent).toContain('Call recap');
  });

  it('strips scripts, event handlers, styles and unknown tags', () => {
    const el = parse(
      '<p onclick="alert(1)" style="color:red" class="x" data-x="1">hi</p>' +
        '<script>alert(1)</script><img src=x onerror="alert(1)"><iframe srcdoc="<b>x</b>"></iframe>' +
        '<svg><a xlink:href="javascript:alert(1)">x</a></svg><style>p{}</style>',
    );
    expect(el.querySelector('script, img, iframe, svg, style')).toBeNull();
    const p = el.querySelector('p')!;
    expect(p.getAttributeNames()).toEqual([]);
    expect(el.innerHTML).not.toMatch(/alert|onerror|onclick|javascript/i);
  });

  it('drops dangerous link schemes but keeps the text', () => {
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:text/html,hi',
      'vbscript:x',
      '/relative',
    ]) {
      const a = parse(`<a href="${href}">click</a>`).querySelector('a');
      expect(a?.hasAttribute('href'), href).toBe(false);
      expect(a?.textContent).toBe('click');
    }
  });

  it('forces safe target and rel on allowed links', () => {
    for (const href of ['https://acme.test/x', 'http://acme.test', 'mailto:ada@acme.test']) {
      const a = parse(`<a href="${href}" target="_self" rel="opener">x</a>`).querySelector('a')!;
      expect(a.getAttribute('href')).toBe(href);
      expect(a.getAttribute('target')).toBe('_blank');
      expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow');
    }
  });
});

describe('normaliseLink', () => {
  it('adds https to bare domains and mailto to emails', () => {
    expect(normaliseLink('acme.com/pricing')).toBe('https://acme.com/pricing');
    expect(normaliseLink('ada@acme.com')).toBe('mailto:ada@acme.com');
    expect(normaliseLink('https://acme.com')).toBe('https://acme.com');
  });

  it('refuses other schemes and empty input', () => {
    expect(normaliseLink('javascript:alert(1)')).toBeNull();
    expect(normaliseLink('data:text/html,x')).toBeNull();
    expect(normaliseLink('   ')).toBeNull();
  });
});
