import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsletterEnum } from '@readfyi/shared';
import {
  buildWriterSystemPrompt,
  buildWriterUserMessage,
  ISSUE_WRITER_EFFORT,
  ISSUE_WRITER_MAX_TOKENS,
  ISSUE_WRITER_MODEL,
  ISSUE_WRITER_SCHEMA,
  pickSubjectArticles,
  SUBJECT_MAX_CHARS,
  SUBJECT_MIN_CHARS,
  subjectLength,
  SUMMARY_MAX_CHARS,
  SUMMARY_MIN_CHARS,
  validateWriterOutput,
  WriterArticle,
  WrittenIssue,
} from './issue-writer';

/** Injection token for the Anthropic client; null when no API key is set. */
export const ANTHROPIC_CLIENT = 'ANTHROPIC_CLIENT';

/** Reads ANTHROPIC_API_KEY through ConfigService. The key is never logged. */
export const anthropicClientProvider = {
  provide: ANTHROPIC_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService): Anthropic | null => {
    const apiKey = config.get<string>('ANTHROPIC_API_KEY');
    return apiKey ? new Anthropic({ apiKey }) : null;
  },
};

export class IssueWriterMissingKeyError extends Error {
  constructor() {
    super('ANTHROPIC_API_KEY is not set');
    this.name = 'IssueWriterMissingKeyError';
  }
}

/** Attempts per issue: the first request plus one retry. */
const MAX_ATTEMPTS = 2;

@Injectable()
export class IssueWriterService {
  private readonly logger = new Logger(IssueWriterService.name);

  constructor(
    @Inject(ANTHROPIC_CLIENT) private readonly client: Anthropic | null,
  ) {}

  /**
   * Writes the subject line and one summary per article with ONE Claude
   * request (retried once on any failure, on top of the SDK's own retries).
   * Throws when both attempts fail or when no API key is configured (no
   * request, no retry); the caller then falls back to a plain issue.
   */
  async write(
    newsletter: NewsletterEnum,
    articles: readonly WriterArticle[],
  ): Promise<WrittenIssue> {
    if (!this.client) throw new IssueWriterMissingKeyError();

    let lastError: unknown;
    // A valid issue whose subject missed the length range: retried once, and
    // used anyway (with a warning) if the retry does no better.
    let offLength: WrittenIssue | undefined;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const written = await this.requestOnce(
          this.client,
          newsletter,
          articles,
        );
        const length = subjectLength(written.title);
        if (length < SUBJECT_MIN_CHARS || length > SUBJECT_MAX_CHARS) {
          offLength = written;
          this.logger.warn(
            `Subject for "${newsletter}" is ${length} characters (target ${SUBJECT_MIN_CHARS}-${SUBJECT_MAX_CHARS}) on attempt ${attempt}/${MAX_ATTEMPTS}: ${written.title}`,
          );
          if (attempt < MAX_ATTEMPTS) continue;
          this.warnAboutSummaryLengths(newsletter, written.summaries);
          return written;
        }
        this.warnAboutSummaryLengths(newsletter, written.summaries);
        return written;
      } catch (error) {
        lastError = error;
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Writing "${newsletter}" failed on attempt ${attempt}/${MAX_ATTEMPTS}: ${reason}`,
        );
      }
    }
    if (offLength) {
      this.warnAboutSummaryLengths(newsletter, offLength.summaries);
      return offLength;
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async requestOnce(
    client: Anthropic,
    newsletter: NewsletterEnum,
    articles: readonly WriterArticle[],
  ): Promise<WrittenIssue> {
    const subjectIndices = pickSubjectArticles(articles);
    const response = await client.messages.parse({
      model: ISSUE_WRITER_MODEL,
      max_tokens: ISSUE_WRITER_MAX_TOKENS,
      system: buildWriterSystemPrompt(newsletter),
      messages: [
        {
          role: 'user',
          content: buildWriterUserMessage(articles, subjectIndices),
        },
      ],
      output_config: {
        effort: ISSUE_WRITER_EFFORT,
        format: jsonSchemaOutputFormat(ISSUE_WRITER_SCHEMA),
      },
    });

    if (response.stop_reason === 'refusal') {
      throw new Error('Claude refused the request');
    }
    if (response.stop_reason === 'max_tokens') {
      throw new Error('Claude hit max_tokens before finishing');
    }
    if (!response.parsed_output) {
      throw new Error('Claude returned no parseable JSON');
    }
    return validateWriterOutput(
      response.parsed_output,
      articles.length,
      subjectIndices,
    );
  }

  private warnAboutSummaryLengths(
    newsletter: NewsletterEnum,
    summaries: readonly string[],
  ): void {
    summaries.forEach((summary, i) => {
      if (
        summary.length < SUMMARY_MIN_CHARS ||
        summary.length > SUMMARY_MAX_CHARS
      ) {
        this.logger.warn(
          `Summary ${i + 1} for "${newsletter}" is ${summary.length} characters (target ${SUMMARY_MIN_CHARS}-${SUMMARY_MAX_CHARS}).`,
        );
      }
    });
  }
}
