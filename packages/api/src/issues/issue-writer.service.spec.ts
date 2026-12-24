import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';
import { NewsletterEnum } from '@readfyi/shared';
import {
  IssueWriterMissingKeyError,
  IssueWriterService,
} from './issue-writer.service';

const articles = [1, 2, 3, 4].map((n) => ({
  title: `Article ${n}`,
  source: 'src',
  content: `content ${n}`,
  clickAppeal: n === 3 ? 90 : null,
}));
// Subject picks (0-based): 2, 0, 1 -> 1-based 3, 1, 2.

const summary = (n: number, length = 400) => ({
  index: n,
  summary: 'x'.repeat(length),
});
const goodOutput = () => ({
  subject: [
    { index: 3, text: 'Third thing done well' /* EMOJI OFF: emoji: '🤖' */ },
    { index: 1, text: 'First thing to try' /* EMOJI OFF: emoji: '📅' */ },
    { index: 2, text: 'Second thing works' /* EMOJI OFF: emoji: '✍️' */ },
  ],
  summaries: [1, 2, 3, 4].map((n) => summary(n)),
});
const ok = (parsed: unknown = goodOutput()) => ({
  stop_reason: 'end_turn',
  parsed_output: parsed,
});

interface ParseParams {
  model: string;
  system: string;
  messages: { role: string }[];
  output_config: { effort: string; format: unknown };
}

describe('IssueWriterService', () => {
  let parse: jest.Mock;
  let warn: jest.SpyInstance;
  let service: IssueWriterService;

  beforeEach(() => {
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    parse = jest.fn();
    service = new IssueWriterService({
      messages: { parse },
    } as unknown as Anthropic);
  });

  afterEach(() => jest.restoreAllMocks());

  it('returns the assembled title and summaries after one request', async () => {
    parse.mockResolvedValue(ok());

    const result = await service.write(NewsletterEnum.AI, articles);

    expect(result.title).toBe(
      'Third thing done well · First thing to try · Second thing works',
    );
    expect(result.summaries).toHaveLength(4);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sends model, medium effort, one user message and no thinking or fallbacks', async () => {
    parse.mockResolvedValue(ok());

    await service.write(NewsletterEnum.AI, articles);

    const [[params]] = parse.mock.calls as [[ParseParams]];
    expect(params.model).toBe('claude-haiku-5-5');
    expect(params.output_config.effort).toBe('medium');
    expect(params.output_config.format).toBeDefined();
    expect(params).not.toHaveProperty('thinking');
    expect(params).not.toHaveProperty('fallbacks');
    expect(params.messages).toHaveLength(1);
    expect(params.messages[0].role).toBe('user');
    expect(params.system).toContain('Subject line rules');
  });

  it('retries once after an API error', async () => {
    parse
      .mockRejectedValueOnce(new Error('overloaded'))
      .mockResolvedValueOnce(ok());

    await expect(
      service.write(NewsletterEnum.AI, articles),
    ).resolves.toBeDefined();
    expect(parse).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an API error', () => Promise.reject(new Error('boom'))],
    [
      'a refusal',
      () => Promise.resolve({ stop_reason: 'refusal', parsed_output: null }),
    ],
    [
      'max_tokens',
      () => Promise.resolve({ stop_reason: 'max_tokens', parsed_output: null }),
    ],
    ['null parsed output', () => Promise.resolve(ok(null))],
    [
      'invalid output',
      () =>
        Promise.resolve(
          ok({
            ...goodOutput(),
            summaries: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => summary(n)),
          }),
        ),
    ],
  ])('throws after exactly 2 calls on %s', async (_name, response) => {
    parse.mockImplementation(response);

    await expect(service.write(NewsletterEnum.AI, articles)).rejects.toThrow();
    expect(parse).toHaveBeenCalledTimes(2);
  });

  const withSubjectTexts = (texts: [string, string, string]) => {
    const output = goodOutput();
    output.subject.forEach((part, i) => (part.text = texts[i]));
    return output;
  };
  const tooShort = () => withSubjectTexts(['Third', 'First', 'Second']);

  it('retries once when the subject misses 60-75 characters', async () => {
    parse.mockResolvedValueOnce(ok(tooShort())).mockResolvedValueOnce(ok());

    const result = await service.write(NewsletterEnum.AI, articles);

    expect(parse).toHaveBeenCalledTimes(2);
    expect(result.title).toBe(
      'Third thing done well · First thing to try · Second thing works',
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect((warn.mock.calls[0] as [string])[0]).toMatch(
      /Subject .*"ai".*60-75/,
    );
  });

  it('keeps an off-length subject when the retry misses too', async () => {
    const long = withSubjectTexts([
      'A much longer third rewrite here',
      'A much longer first rewrite',
      'A longer second rewrite',
    ]);
    parse.mockResolvedValueOnce(ok(tooShort())).mockResolvedValueOnce(ok(long));

    const result = await service.write(NewsletterEnum.AI, articles);

    expect(parse).toHaveBeenCalledTimes(2);
    expect(result.title).toMatch(/^A much longer third rewrite here/);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('keeps the off-length subject when the retry fails', async () => {
    parse
      .mockResolvedValueOnce(ok(tooShort()))
      .mockRejectedValueOnce(new Error('overloaded'));

    const result = await service.write(NewsletterEnum.AI, articles);

    expect(parse).toHaveBeenCalledTimes(2);
    expect(result.title).toBe('Third · First · Second');
  });

  it('throws immediately without a request when the key is missing', async () => {
    service = new IssueWriterService(null);

    await expect(
      service.write(NewsletterEnum.AI, articles),
    ).rejects.toBeInstanceOf(IssueWriterMissingKeyError);
    expect(parse).not.toHaveBeenCalled();
  });

  it('accepts out-of-range summary lengths and warns once per summary', async () => {
    const output = goodOutput();
    output.summaries[0] = summary(1, 120);
    output.summaries[1] = summary(2, 620);
    parse.mockResolvedValue(ok(output));

    const result = await service.write(NewsletterEnum.AI, articles);

    expect(result.summaries[0]).toHaveLength(120);
    expect(result.summaries[1]).toHaveLength(620);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(2);
    const messages = (warn.mock.calls as [string][]).map(
      ([message]) => message,
    );
    expect(messages[0]).toMatch(/Summary 1 .*"ai".*120/);
    expect(messages[1]).toMatch(/Summary 2 .*620/);
  });
});
