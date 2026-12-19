import { contentCharsLength } from './articles.entity';

describe('contentCharsLength', () => {
  it('counts characters, with an emoji or accented letter as one', () => {
    expect(contentCharsLength('')).toBe(0);
    expect(contentCharsLength('Hello')).toBe(5);
    expect(contentCharsLength('Café 🚀')).toBe(6);
  });
});
