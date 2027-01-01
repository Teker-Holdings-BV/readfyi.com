import { NewsletterEnum } from '@readfyi/shared';
import { escapeHtml } from '../issues/issue-content';

/**
 * Invisible characters after the preview text. Without them, inboxes fill the
 * rest of the preview line with the next text: the header links.
 */
const PREVIEW_PADDING = '&#847;&zwnj;&nbsp;'.repeat(100);

const LINK_STYLE = 'color:#666';

/**
 * The top of an issue email: "Subscribe | Advertise | View online". Subscribe is
 * for people the email was forwarded to. Only for the email, not for the issue's web page.
 */
export function buildIssueEmailHeader(
  newsletter: NewsletterEnum,
  issueDate: string,
  previewText: string | undefined,
  wwwHost: string,
): { html: string; text: string } {
  const subscribeUrl = `${wwwHost}/newsletters/${newsletter}`;
  const advertiseUrl = `${wwwHost}/advertise`;
  const onlineUrl = `${subscribeUrl}/issues/${issueDate}`;

  const tracked = (url: string, content: string) =>
    escapeHtml(
      `${url}?${new URLSearchParams({
        utm_source: 'newsletter',
        utm_medium: 'email',
        utm_campaign: `${newsletter}-${issueDate}`,
        utm_content: content,
      }).toString()}`,
    );

  // Hidden in the email, but shown by inboxes as the preview.
  const preview = previewText
    ? `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(previewText)}${PREVIEW_PADDING}</div>`
    : '';

  return {
    html: [
      preview,
      '<p style="text-align:center;color:#666">',
      `<a href="${tracked(subscribeUrl, 'header-subscribe')}" style="${LINK_STYLE}">Subscribe</a>`,
      ' | ',
      `<a href="${tracked(advertiseUrl, 'header-advertise')}" style="${LINK_STYLE}">Advertise</a>`,
      ' | ',
      `<a href="${tracked(onlineUrl, 'header-view-online')}" style="${LINK_STYLE}">View online</a>`,
      '</p>\n',
    ].join(''),
    // Clean URLs: in plain text, readers see them in full.
    text: `Subscribe: ${subscribeUrl}\nAdvertise: ${advertiseUrl}\nView online: ${onlineUrl}\n\n`,
  };
}
