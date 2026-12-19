import { NewsletterEnum } from '@readfyi/shared';
import {
  buildClickAppealInstructions,
  buildScoringQuestions,
  CLICK_APPEAL_LEVELS,
  clickAppealQuestionId,
  relevanceQuestionId,
  toClickAppeal,
  valueQuestionId,
} from './article-scoring';

describe('article scoring', () => {
  it('asks relevance, value and click appeal for every newsletter', () => {
    const newsletters = Object.values(NewsletterEnum);
    const questions = buildScoringQuestions(newsletters);

    expect(Object.keys(questions).sort()).toEqual(
      newsletters
        .flatMap((n) => [
          relevanceQuestionId(n),
          valueQuestionId(n),
          clickAppealQuestionId(n),
        ])
        .sort(),
    );
  });

  it('has 10 click-appeal levels and maps them to 0-100', () => {
    expect(CLICK_APPEAL_LEVELS).toHaveLength(10);
    expect(toClickAppeal(0)).toBe(0);
    expect(toClickAppeal(9)).toBe(100);
    expect(toClickAppeal(3)).toBeCloseTo(33.33, 2);
  });

  it("describes this newsletter's reader and requires an accurate title", () => {
    const instructions = buildClickAppealInstructions(NewsletterEnum.Founder);
    expect(instructions.reader.summary).toContain('founder');
    expect(instructions.accuracy).toMatch(/misleads/);
  });
});
