import { readFileSync } from 'fs';
import { join } from 'path';
import { SourceConfig } from './sources';

/** Columns of src/assets/sources.csv, in this exact order. */
export const SOURCES_CSV_COLUMNS = [
  'name',
  'feedUrl',
  'homepageUrl',
  'paywall',
  'cadence',
  'enabled',
] as const;

export type CatalogSource = Pick<
  SourceConfig,
  'name' | 'feedUrl' | 'homepageUrl' | 'paywall' | 'cadence' | 'enabled'
>;

const PAYWALLS = ['none', 'partial'];
const CADENCES = ['daily', 'weekly', 'monthly', 'irregular'];

/**
 * Minimal RFC 4180 parser: quoted fields, "" escapes, commas and line breaks
 * inside quotes, CRLF or LF row ends. A trailing empty line is ignored.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  const endField = () => {
    row.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else {
      field += char;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new Error('CSV has an unterminated quoted field');
  // A last row without a line break; an empty trailing line adds nothing.
  if (fieldStarted || field !== '' || row.length > 0) endRow();
  return rows;
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Loads and validates the runtime source list. Resolves to src/assets under
 * ts-node/jest and to dist/assets after `nest build`.
 */
export function loadSourceCatalog(
  csvPath = join(__dirname, '..', 'assets', 'sources.csv'),
): CatalogSource[] {
  const rows = parseCsv(readFileSync(csvPath, 'utf-8'));
  const [header, ...data] = rows;
  if (
    !header ||
    header.length !== SOURCES_CSV_COLUMNS.length ||
    header.some((column, i) => column !== SOURCES_CSV_COLUMNS[i])
  ) {
    throw new Error(
      `${csvPath}: header must be "${SOURCES_CSV_COLUMNS.join(',')}"`,
    );
  }

  return data.map((fields, i) => {
    const line = i + 2;
    const fail = (message: string): never => {
      throw new Error(`${csvPath}, line ${line}: ${message}`);
    };
    if (fields.length !== SOURCES_CSV_COLUMNS.length) {
      fail(
        `expected ${SOURCES_CSV_COLUMNS.length} fields, got ${fields.length}`,
      );
    }
    const [name, feedUrl, homepageUrl, paywall, cadence, enabled] = fields;
    if (!name.trim()) fail('name is empty');
    if (!isHttpUrl(feedUrl)) fail(`feedUrl is not an http(s) URL: ${feedUrl}`);
    if (!PAYWALLS.includes(paywall)) fail(`invalid paywall: ${paywall}`);
    if (!CADENCES.includes(cadence)) fail(`invalid cadence: ${cadence}`);
    if (enabled !== 'true' && enabled !== 'false') {
      fail(`enabled must be true or false: ${enabled}`);
    }
    return {
      name,
      feedUrl,
      homepageUrl,
      paywall: paywall as CatalogSource['paywall'],
      cadence: cadence as CatalogSource['cadence'],
      enabled: enabled === 'true',
    };
  });
}
