// Timezone and language come straight from the signup request body, so they
// are checked here before they are stored.

const MAX_LENGTH = 64;

/** Returns the IANA timezone if the runtime knows it, else undefined. */
export const parseTimezone = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value || value.length > MAX_LENGTH) {
    return undefined;
  }
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value })
      .resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

/** Returns the canonical BCP 47 language tag (e.g. "en-US"), else undefined. */
export const parseLanguage = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value || value.length > MAX_LENGTH) {
    return undefined;
  }
  try {
    return Intl.getCanonicalLocales(value)[0];
  } catch {
    return undefined;
  }
};
