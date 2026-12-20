import { fetchFeed, fetchFeedText, MAX_FEED_BYTES } from './feed-fetcher';

const MB = 1024 * 1024;

const rss = (items: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Test feed</title>
    <link>https://example.com</link>
    <description>Test</description>
    ${items}
  </channel>
</rss>`;

const source = { name: 'Example', feedUrl: 'https://example.com/feed.xml' };

describe('feed-fetcher', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => jest.restoreAllMocks());

  describe('fetchFeed', () => {
    it('parses a small RSS body into feed items', async () => {
      fetchSpy.mockResolvedValue(
        new Response(
          rss(`
          <item>
            <title>  Hello &amp;#x27;world&amp;#x27;
              again </title>
            <link>https://example.com/a</link>
            <pubDate>Mon, 14 Dec 2026 10:00:00 GMT</pubDate>
            <dc:creator xmlns:dc="http://purl.org/dc/elements/1.1/">Ada</dc:creator>
            <content:encoded><![CDATA[<p>First paragraph.</p><p>Second &amp; last.</p>]]></content:encoded>
          </item>
          <item>
            <title>Bad date</title>
            <link>https://example.com/b</link>
            <pubDate>not a date</pubDate>
            <description>Just a snippet</description>
          </item>
          <item>
            <title></title>
            <link>https://example.com/no-title</link>
          </item>
          <item>
            <title>Not http</title>
            <link>ftp://example.com/c</link>
          </item>
          <item>
            <title>No link</title>
          </item>`),
          { headers: { 'content-type': 'application/rss+xml' } },
        ),
      );

      const items = await fetchFeed(source);

      expect(items).toHaveLength(2);
      expect(items[0]).toEqual({
        source: 'Example',
        feedUrl: source.feedUrl,
        author: 'Ada',
        title: "Hello 'world' again",
        url: 'https://example.com/a',
        publishedAt: new Date('2026-12-14T10:00:00.000Z'),
        content: 'First paragraph.\nSecond & last.',
      });
      expect(items[1]).toMatchObject({
        title: 'Bad date',
        url: 'https://example.com/b',
        publishedAt: undefined,
        content: 'Just a snippet',
      });

      const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(source.feedUrl);
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.headers).toMatchObject({
        'User-Agent': expect.stringContaining('Mozilla/5.0') as string,
        Accept: expect.stringContaining('application/rss+xml') as string,
      });
    });

    it('rejects a 404 with the status code', async () => {
      fetchSpy.mockResolvedValue(new Response('nope', { status: 404 }));

      await expect(fetchFeed(source)).rejects.toThrow('Status code 404');
    });
  });

  describe('fetchFeedText', () => {
    it('is capped at 5 MB', () => {
      expect(MAX_FEED_BYTES).toBe(5 * MB);
    });

    it('stops reading a streamed body that grows past the limit', async () => {
      let pulls = 0;
      let cancelled = false;
      const totalChunks = 50;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls++;
          controller.enqueue(new Uint8Array(MB));
          if (pulls >= totalChunks) controller.close();
        },
        cancel() {
          cancelled = true;
        },
      });
      fetchSpy.mockResolvedValue(new Response(stream));

      await expect(fetchFeedText(source.feedUrl)).rejects.toThrow(/5 MB limit/);

      expect(cancelled).toBe(true);
      expect(pulls).toBeLessThan(totalChunks / 2);
    });

    it('rejects a Content-Length above the limit before reading the body', async () => {
      let pulls = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls++;
          controller.enqueue(new Uint8Array(10));
        },
      });
      fetchSpy.mockResolvedValue(
        new Response(stream, {
          headers: { 'content-length': String(MAX_FEED_BYTES + 1) },
        }),
      );

      await expect(fetchFeedText(source.feedUrl)).rejects.toThrow(/5 MB limit/);

      expect(pulls).toBeLessThanOrEqual(1);
    });

    it('decodes the body with the charset of the Content-Type header', async () => {
      // "é" is 0xE9 in latin1 and would be invalid UTF-8.
      fetchSpy.mockResolvedValue(
        new Response(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), {
          headers: { 'content-type': 'text/xml; charset=iso-8859-1' },
        }),
      );

      await expect(fetchFeedText(source.feedUrl)).resolves.toBe('café');
    });

    it('falls back to UTF-8 for an unknown charset', async () => {
      fetchSpy.mockResolvedValue(
        new Response('café', {
          headers: { 'content-type': 'text/xml; charset=nonsense-9' },
        }),
      );

      await expect(fetchFeedText(source.feedUrl)).resolves.toBe('café');
    });
  });
});
