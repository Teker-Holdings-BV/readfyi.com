import { issueAnalyticsScript } from "@/lib/issue-analytics";

// Required for `output: 'export'`: emits a static out/issue-analytics.js at
// build time, with the same variables as the rest of the site.
export const dynamic = "force-static";

export function GET() {
  return new Response(
    issueAnalyticsScript(
      process.env.NEXT_PUBLIC_POSTHOG_KEY,
      process.env.NEXT_PUBLIC_POSTHOG_HOST,
    ),
    { headers: { "Content-Type": "text/javascript; charset=utf-8" } },
  );
}
