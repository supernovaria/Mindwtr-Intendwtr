import { describe, expect, it } from 'vitest';
import { linkParts, linksIn } from './LinkedText';

describe('linkParts', () => {
  it('finds bare URLs and leaves sentence punctuation as text', () => {
    expect(linkParts('See https://example.com/a. Then go.')).toEqual([
      { text: 'See ' },
      { text: 'https://example.com/a', url: 'https://example.com/a' },
      { text: '. Then go.' },
    ]);
  });
  it('reads markdown links', () => {
    expect(linkParts('Read [the doc](https://x.org/d) first')).toEqual([
      { text: 'Read ' },
      { text: 'the doc', url: 'https://x.org/d' },
      { text: ' first' },
    ]);
  });
  it('keeps balanced brackets, drops an unopened closing one', () => {
    expect(linksIn('(https://en.wikipedia.org/wiki/Foo_(bar))')).toEqual(['https://en.wikipedia.org/wiki/Foo_(bar)']);
    expect(linksIn('(see https://a.com/x)')).toEqual(['https://a.com/x']);
  });
  it('adds https to www. links', () => {
    expect(linksIn('www.a.com')).toEqual(['https://www.a.com']);
  });
  it('plain text stays one part', () => {
    expect(linkParts('no links here')).toEqual([{ text: 'no links here' }]);
  });
});
