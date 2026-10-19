import { Fragment } from 'react';
import { Link } from 'react-router';

// A small, safe Markdown renderer for the client's page text. Supports:
//   ## Heading, ### Subheading, paragraphs, "- " lists, **bold**,
//   [link text](/path or https://… or mailto:… or tel:…).
// Everything becomes React elements, so no HTML in the text is ever run.
// <!-- comments --> are ignored.

const SAFE_URL = /^(\/(?!\/)|https:\/\/|mailto:|tel:)/;

function inline(text) {
  const parts = [];
  const pattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text))) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    if (match[1]) {
      parts.push(<strong key={parts.length}>{match[1]}</strong>);
    } else {
      const [, , label, url] = match;
      if (!SAFE_URL.test(url)) parts.push(label);
      else if (url.startsWith('/')) parts.push(<Link key={parts.length} to={url}>{label}</Link>);
      else parts.push(<a key={parts.length} href={url} {...(url.startsWith('https') && { target: '_blank', rel: 'noreferrer' })}>{label}</a>);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function stripComments(source) {
  return source.replace(/<!--[\s\S]*?-->/g, '').trim();
}

export default function Markdown({ source }) {
  const blocks = stripComments(source).split(/\n\s*\n/);
  return blocks.map((block, i) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return null;
    if (lines[0].startsWith('### ')) return <h3 key={i}>{inline(lines[0].slice(4))}</h3>;
    if (lines[0].startsWith('## ')) {
      return (
        <Fragment key={i}>
          <h2>{inline(lines[0].slice(3))}</h2>
          {lines.length > 1 && <p>{inline(lines.slice(1).join(' '))}</p>}
        </Fragment>
      );
    }
    if (lines.every((l) => l.startsWith('- '))) {
      return (
        <ul key={i}>
          {lines.map((l, j) => (
            <li key={j}>{inline(l.slice(2))}</li>
          ))}
        </ul>
      );
    }
    return <p key={i}>{inline(lines.join(' '))}</p>;
  });
}
