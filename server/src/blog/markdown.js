// Server version of the site's small, safe Markdown (client/src/components/
// Markdown.jsx): ## Heading, ### Subheading, paragraphs, "- " lists,
// **bold**, [link text](/path or https://… or mailto:… or tel:…).
// Everything is escaped first, so no HTML in a post is ever run.
const SAFE_URL = /^(\/(?!\/)|https:\/\/|mailto:|tel:)/;

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function inline(text) {
  let out = '';
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    out += escapeHtml(text.slice(last, match.index));
    if (match[1]) out += `<strong>${escapeHtml(match[1])}</strong>`;
    else {
      const [, , label, url] = match;
      if (!SAFE_URL.test(url)) out += escapeHtml(label);
      else out += `<a href="${escapeHtml(url)}"${url.startsWith('https') ? ' rel="noreferrer"' : ''}>${escapeHtml(label)}</a>`;
    }
    last = pattern.lastIndex;
  }
  return out + escapeHtml(text.slice(last));
}

export const stripComments = (source) => String(source ?? '').replace(/<!--[\s\S]*?-->/g, '').trim();

export function renderMarkdown(source) {
  return stripComments(source)
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return '';
      if (lines[0].startsWith('### ')) return `<h3>${inline(lines[0].slice(4))}</h3>`;
      if (lines[0].startsWith('## ')) return `<h2>${inline(lines[0].slice(3))}</h2>${lines.length > 1 ? `<p>${inline(lines.slice(1).join(' '))}</p>` : ''}`;
      if (lines.every((l) => l.startsWith('- '))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
      return `<p>${inline(lines.join(' '))}</p>`;
    })
    .join('\n');
}

// Plain text of a post (for descriptions): Markdown marks removed.
export function plainText(source, max = 160) {
  const text = stripComments(source)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*]+/g, '')
    .replace(/^- /gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
