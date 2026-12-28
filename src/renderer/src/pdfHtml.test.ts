import { describe, expect, it } from 'vitest'
import type { Entry } from '../../shared/types'
import { buildMarkdownExport, buildPdfHtml, markdownToHtml } from './pdfHtml'

const e = (o: Partial<Entry>): Entry => ({
  id: '1', title: 't', body: 'b', format: 'rich', entryDate: '2026-01-02',
  scope: 'day', periodKey: null, createdAt: 0, updatedAt: 0,
  deletedAt: null, tags: [], ...o
})

describe('buildPdfHtml', () => {
  it('escapes title, tags and raw HTML inside markdown bodies', () => {
    const h = buildPdfHtml([e({ title: '<script>x</script>', format: 'markdown', body: '<img src=x onerror=1>', tags: ['<b>'] })], (d) => d)
    expect(h).not.toContain('<script>')
    expect(h).not.toContain('<img')
    expect(h).toContain('&lt;img')
    expect(h).toContain('#&lt;b&gt;')
  })

  it('keeps rich HTML and orders oldest first', () => {
    const h = buildPdfHtml([e({ title: 'B', entryDate: '2026-02-01', body: '<p>x</p>' }), e({ title: 'A', entryDate: '2026-01-01' })], (d) => d)
    expect(h.indexOf('A')).toBeLessThan(h.indexOf('B'))
    expect(h).toContain('<p>x</p>')
  })

  it('renders markdown headings, formatting, lists, quotes, code blocks and safe attachment images', () => {
    const id = '11111111-2222-3333-4444-555555555555'
    const md = [
      '# سرتیتر',
      'متن **پررنگ** و *کج* و `کد`',
      '> نقل قول',
      '- یک\n- دو',
      '1. اول\n2. دوم',
      `![عکس](mll://a/${id})`,
      '![بد](javascript:alert(1))',
      '```\nconst x = 1\n```'
    ].join('\n\n')
    const h = markdownToHtml(md)
    expect(h).toContain('<h2>سرتیتر</h2>')
    expect(h).toContain('<strong>پررنگ</strong>')
    expect(h).toContain('<em>کج</em>')
    expect(h).toContain('<code>کد</code>')
    expect(h).toContain('<blockquote>نقل قول</blockquote>')
    expect(h).toContain('<ul><li>یک</li><li>دو</li></ul>')
    expect(h).toContain('<ol><li>اول</li><li>دوم</li></ol>')
    expect(h).toContain(`<img src="mll://a/${id}" alt="عکس" />`)
    expect(h).not.toContain('src="javascript:')
    expect(h).toContain('<pre><code>const x = 1</code></pre>')
  })
})

describe('buildMarkdownExport', () => {
  it('exports both rich and markdown entries in chronological order', () => {
    const out = buildMarkdownExport([
      e({ title: 'دوم', entryDate: '2026-02-01', format: 'markdown', body: '**متن دوم**' }),
      e({ title: 'اول', entryDate: '2026-01-01', format: 'rich', body: '<p>سلام &amp; درود</p><ul><li>مورد</li></ul>', tags: ['روزانه'] })
    ], (d) => d)
    expect(out.indexOf('اول')).toBeLessThan(out.indexOf('دوم'))
    expect(out).toContain('# اول')
    expect(out).toContain('#روزانه')
    expect(out).toContain('سلام & درود')
    expect(out).toContain('- مورد')
    expect(out).toContain('**متن دوم**')
  })

  it('groups yearly, monthly, and daily reflections separately in PDF and Markdown', () => {
    const sample = [
      e({ id: 'd1', title: 'روزانه', entryDate: '2026-12-28', body: 'متن روز' }),
      e({ id: 'm1', title: 'جمع‌بندی دی', scope: 'month', periodKey: 'jalali:1405-10', entryDate: '2026-12-22', body: 'متن ماه' }),
      e({ id: 'y1', title: 'جمع‌بندی سال', scope: 'year', periodKey: 'jalali:1405', entryDate: '2026-03-21', body: 'متن سال' })
    ]
    const pdf = buildPdfHtml(sample, (d) => d)
    expect(pdf.indexOf('مرور سالانه')).toBeLessThan(pdf.indexOf('مرور ماهانه'))
    expect(pdf.indexOf('مرور ماهانه')).toBeLessThan(pdf.indexOf('خاطره‌های روزانه'))
    expect(pdf).toContain('دی')
    expect(pdf).toContain('۱۴۰۵')

    const md = buildMarkdownExport(sample, (d) => d)
    expect(md.indexOf('# مرور سالانه')).toBeLessThan(md.indexOf('# مرور ماهانه'))
    expect(md.indexOf('# مرور ماهانه')).toBeLessThan(md.indexOf('# خاطره‌های روزانه'))
  })
})
