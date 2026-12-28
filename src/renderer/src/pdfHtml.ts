import type { Entry } from '../../shared/types'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const SAFE_IMG = /^mll:\/\/a\/[0-9a-f-]{36}$/i

function inlineMd(escaped: string): string {
  const codeSpans: string[] = []
  let out = escaped.replace(/`([^`]+)`/g, (_m, c: string) => {
    codeSpans.push(`<code>${c}</code>`)
    return `\u0000${codeSpans.length - 1}\u0000`
  })
  // Only inline internal attachment images (mll://a/<uuid>); never emit untrusted URLs.
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (m, alt: string, src: string) =>
    SAFE_IMG.test(src) ? `<img src="${src}" alt="${alt}" />` : m)
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  out = out.replace(/_([^_\n]+)_/g, '<em>$1</em>')
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => codeSpans[Number(i)])
}

/** Converts escaped Markdown into safe HTML for offline PDF rendering. */
export function markdownToHtml(md: string): string {
  const lines = esc(md.replace(/\r\n?/g, '\n')).split('\n')
  const out: string[] = []
  let i = 0
  let inCode = false
  let codeBuf: string[] = []

  while (i < lines.length) {
    const line = lines[i]
    if (/^```/.test(line.trim())) {
      if (inCode) {
        out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`)
        codeBuf = []
        inCode = false
      } else {
        inCode = true
      }
      i++
      continue
    }
    if (inCode) {
      codeBuf.push(line)
      i++
      continue
    }
    if (!line.trim()) { i++; continue }
    if (/^(?:---|\*\*\*|___)\s*$/.test(line.trim())) { out.push('<hr>'); i++; continue }
    const h = line.match(/^(#{1,3})\s+(.*)$/)
    if (h) {
      const level = h[1].length + 1 // entry title is h1, so headings start at h2
      out.push(`<h${level}>${inlineMd(h[2])}</h${level}>`)
      i++
      continue
    }
    if (/^&gt;\s?/.test(line)) {
      const q: string[] = []
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) {
        q.push(inlineMd(lines[i].replace(/^&gt;\s?/, '')))
        i++
      }
      out.push(`<blockquote>${q.join('<br>')}</blockquote>`)
      continue
    }
    if (/^[-*+]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i])) {
        items.push(`<li>${inlineMd(lines[i].replace(/^[-*+]\s+/, ''))}</li>`)
        i++
      }
      out.push(`<ul>${items.join('')}</ul>`)
      continue
    }
    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${inlineMd(lines[i].replace(/^\d+\.\s+/, ''))}</li>`)
        i++
      }
      out.push(`<ol>${items.join('')}</ol>`)
      continue
    }
    const para: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(?:```|#{1,3}\s|&gt;\s?|[-*+]\s+|\d+\.\s+|(?:---|\*\*\*|___)\s*$)/.test(lines[i].trim())
    ) {
      para.push(inlineMd(lines[i]))
      i++
    }
    out.push(`<p>${para.join('<br>')}</p>`)
  }
  if (inCode && codeBuf.length > 0) out.push(`<pre><code>${codeBuf.join('\n')}</code></pre>`)
  return out.join('')
}

/** HTML for the PDF. Markdown entries are safely rendered to HTML; rich entries keep their HTML. */
export function buildPdfHtml(entries: Entry[], dateLabel: (iso: string) => string): string {
  return [...entries].sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.createdAt - b.createdAt)
    .map((e) => {
      const body = e.format === 'rich' ? e.body : markdownToHtml(e.body)
      const tags = e.tags.length ? ` · ${e.tags.map((t) => '#' + esc(t)).join(' ')}` : ''
      return `<article><h1>${esc(e.title || 'بدون عنوان')}</h1><small>${esc(dateLabel(e.entryDate))}${tags}</small>${body}</article>`
    }).join('')
}

function richToPlain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<hr\s*\/?>/gi, '\n---\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Readable single-file Markdown export of all entries ordered oldest-first. */
export function buildMarkdownExport(entries: Entry[], dateLabel: (iso: string) => string): string {
  return [...entries]
    .sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.createdAt - b.createdAt)
    .map((e) => {
      const title = e.title || 'بدون عنوان'
      const tags = e.tags.length ? ` · ${e.tags.map((t) => '#' + t).join(' ')}` : ''
      const body = e.format === 'rich' ? richToPlain(e.body) : e.body.trim()
      return `# ${title}\n\n_${dateLabel(e.entryDate)}${tags}_\n\n${body}`.trimEnd()
    })
    .join('\n\n---\n\n') + '\n'
}
