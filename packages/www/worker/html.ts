/** Escaping and the shared page layout. */

export const SITE_URL = "https://readfyi.com";

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * JSON for a <script> element: nothing in a value can end the element, because
 * the characters that could are written as \u escapes, which parse back.
 */
export const serializeJsonLd = (data: unknown): string =>
  JSON.stringify(data).replace(
    /[<>&\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

// Matches globals.css and ClientLayout. The fallback face has the metrics that
// next/font generates, so the text does not move when the font arrives.
const STYLE = `
@font-face{font-family:"Roboto Condensed";font-style:normal;font-weight:100 900;font-display:swap;src:url(/fonts/roboto-condensed-latin.woff2) format("woff2")}
@font-face{font-family:"Roboto Condensed Fallback";src:local("Arial");ascent-override:104.44%;descent-override:27.48%;line-gap-override:0%;size-adjust:88.83%}
*{box-sizing:border-box;margin:0;padding:0}
html{color-scheme:dark}
body{background:#000;color:#ededed;font-family:"Roboto Condensed","Roboto Condensed Fallback",sans-serif;overflow-wrap:break-word;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
a{color:#ffeb3b;text-decoration:none}
.page{display:flex;flex-direction:column;align-items:center;justify-content:space-between;min-height:100vh;padding:1.5rem}
.main{width:100%;max-width:50rem;margin:4rem 0}
h1{font-size:2.5rem;margin:1rem 0 .75rem}
h2{font-size:1.5rem;margin:1.75rem 0 .5rem}
h3,h4,h5,h6{margin:1rem 0 .5rem}
p{margin:0 0 .75rem}
ul,ol{margin:0 0 1rem;padding-left:1.5rem;list-style-position:inside}
li{margin-bottom:.5rem}
pre,table{display:block;overflow-x:auto;margin:0 0 .75rem}
.muted{color:#999}
.button{display:inline-block;background:#ffeb3b;color:#000;font-size:1.1rem;font-weight:700;padding:.75rem 1rem;border-radius:.25rem}
.actions{margin:2rem 0}
.actions p{margin:1rem 0 0}
.share a{margin-left:.75rem}
.pager{display:flex;flex-direction:column;gap:.75rem;border-top:1px solid #1a1a1a;padding-top:1.5rem}
.archive{list-style:none;padding:0;margin:2rem 0 0}
.archive li{margin-bottom:1rem}
footer{display:flex;gap:.75rem;font-size:.9rem}
@media (max-width:600px){h1{font-size:2rem}}
`.trim();

export const renderDocument = ({
  head,
  main,
}: {
  head: string;
  main: string;
}): string => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${head}
<link rel="icon" href="/favicon.ico">
<link rel="preload" href="/fonts/roboto-condensed-latin.woff2" as="font" type="font/woff2" crossorigin>
<style>${STYLE}</style>
</head>
<body>
<div class="page">
<header><a href="/"><img src="/img/fyi-logo-dark-mode.svg" alt="FYI Logo" width="108" height="32"></a></header>
<main class="main">
${main}
</main>
<footer><a href="/privacy-policy">Privacy policy</a><a href="/advertise">Advertise</a></footer>
</div>
</body>
</html>
`;
