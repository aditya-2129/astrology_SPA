// One report on A4 pages. Everything about the report comes in as data. Nothing of it is ever read
// as Typst code, and this file names no other file, package or address.
#let d = json(bytes(sys.inputs.data))
#let w = d.words
#let view = d.view
#let hi = view.language == "hi"
#let plum = rgb(d.colours.accent)
#let ink = rgb(d.colours.ink)
#let soft = rgb(d.colours.soft)
#let line-c = rgb(d.colours.line)
#let surface = rgb(d.colours.surface)
#let size-of(name) = d.sizes.at(name) * 1pt
// Hindi headings in the serif font are read back with doubled syllables.
#let serif = if hi { ("Noto Sans", "Noto Sans Devanagari") } else { "Noto Serif" }
#let sans = ("Noto Sans", "Noto Sans Devanagari")
#let small(body) = text(size: size-of("small"), fill: soft, body)

#set document(title: view.title, author: "ArthaVeda", date: datetime(year: d.madeOn.at(0), month: d.madeOn.at(1), day: d.madeOn.at(2)))
#set text(font: sans, size: size-of("body"), fill: ink, lang: view.language, region: "IN", hyphenate: false, fallback: false, dir: ltr)
// A word longer than a line may break anywhere.
#show regex("\S{32,}"): it => it.text.clusters().join("\u{200b}")
#set par(leading: if hi { 0.86em } else { 0.72em }, spacing: if hi { 1.15em } else { 1.05em }, justify: false)
#set page(paper: "a4", margin: (x: 22mm, top: 24mm, bottom: 25mm))
#show heading: set text(font: serif, weight: 600, fill: plum)
#show heading: set par(leading: 0.55em)
#show heading.where(level: 1): set text(size: 22pt)
#show heading.where(level: 1): it => block(sticky: true, above: 0pt, below: 1em, width: 100%, it.body)
#show heading.where(level: 2): set text(size: 14.5pt)
#show heading.where(level: 2): it => block(sticky: true, above: 1.6em, below: 0.8em, it.body)

// The lines of a North Indian chart. Houses are fixed, house 1 is the upper middle.
#let lines(s, stroke) = {
  place(rect(width: s, height: s, stroke: stroke))
  place(line(start: (0pt, 0pt), end: (s, s), stroke: stroke))
  place(line(start: (s, 0pt), end: (0pt, s), stroke: stroke))
  place(polygon(stroke: stroke, (s / 2, 0pt), (0pt, s / 2), (s / 2, s), (s, s / 2)))
}
#let spots = (
  ((.5, .22), (.5, .435)), ((.25, .085), (.25, .205)), ((.09, .25), (.205, .25)),
  ((.22, .5), (.435, .5)), ((.09, .75), (.205, .75)), ((.25, .915), (.25, .795)),
  ((.5, .78), (.5, .565)), ((.75, .915), (.75, .795)), ((.91, .75), (.795, .75)),
  ((.78, .5), (.565, .5)), ((.91, .25), (.795, .25)), ((.75, .085), (.75, .205)),
)
#let at(s, (x, y), body) = place(dx: x * s - 25mm, dy: y * s - 10mm, box(width: 50mm, height: 20mm, align(center + horizon, body)))
#let chart(s) = figure(alt: w.chartAlt, box(width: s, height: s, {
  lines(s, 0.9pt + plum)
  for (i, spot) in spots.enumerate() {
    let sign = calc.rem(d.chart.firstSign - 1 + i, 12) + 1
    let here = d.chart.houses.at(i)
    let side = i in (2, 4, 8, 10)
    let most = if side { if here.len() > 4 { 2 } else { 1 } } else if i in (0, 3, 6, 9) { 3 } else { 4 }
    let size = if here.len() > most * 3 { 8pt } else if here.len() > most * 2 { 9pt } else { 11pt }
    at(s, spot.at(1), text(size: 9pt, fill: soft, str(sign)))
    at(s, spot.at(0), text(size: size, weight: 600, { set par(leading: if hi { 0.8em } else { 0.45em }); here.chunks(most).map(r => r.join(" ")).join(linebreak()) }))
  }
}))

#let tone = (helps: (white, plum, plum), limits: (plum, white, plum), neutral: (ink, rgb("#eeecf0"), rgb("#eeecf0")))
#let tag(s) = {
  let (fg, bg, edge) = tone.at(s.tone)
  box(fill: bg, stroke: 0.8pt + edge, radius: 2.5pt, inset: (x: 6pt), outset: (y: 3.5pt), text(size: 10pt, weight: 600, fill: fg, s.tag))
}
// Kept in one piece, unless it is too tall for that.
#let together(body) = layout(size => {
  let tall = measure(width: size.width, body).height > 120mm
  block(breakable: tall, width: 100%, body)
})
#let statement(s) = together({
  v(1em, weak: false)
  tag(s)
  par(s.text)
  if s.note != none { block(stroke: (left: 2.5pt + plum), inset: (left: 8pt, y: 3pt), s.note) }
  par(small({
    if s.inChart != none [#view.labels.inChart: #s.inChart · ]
    [#view.labels.source: #s.source]
    if s.sourcesDiffer != none [ · #s.sourcesDiffer]
  }))
  v(0.3em)
})
#let data-table(t, widths: auto) = {
  if t.title != none { heading(level: 2, t.title) }
  set text(size: size-of("table"))
  set par(leading: 0.55em)
  show table.cell.where(y: 0): set text(weight: 600, fill: plum)
  show table: it => block(breakable: t.rows.len() > 12, it)
  table(
    columns: if widths == auto { t.head.map(_ => auto) } else { widths },
    inset: (x: 5pt, y: 6.5pt), align: left + top,
    stroke: (x, y) => (bottom: if y == 0 { 1pt + plum } else { 0.5pt + line-c }),
    table.header(..t.head.map(h => [#h])),
    ..t.rows.flatten().map(c => [#c]),
  )
}

// ---------- Cover
#page(margin: (x: 22mm, top: 26mm, bottom: 22mm), footer: none, {
  text(font: "Noto Serif", size: 15pt, weight: 600, fill: plum, "ArthaVeda")
  v(1fr)
  align(center, box(width: 58mm, height: 58mm, { place(dx: -4mm, dy: -4mm, rect(width: 66mm, height: 66mm, stroke: 0.6pt + plum)); place(rect(width: 58mm, height: 58mm, fill: plum)); lines(58mm, 1.2pt + white) }))
  v(1fr)
  block({ set par(leading: 0.5em); title(text(font: serif, size: 32pt, weight: 600, fill: plum, view.title)) })
  v(0.2em)
  par(text(size: 14pt, view.opening))
  v(1em)
  grid(columns: (auto, 1fr), column-gutter: 8mm, row-gutter: 0.95em, ..d.subject.map(((k, x)) => (text(fill: soft, k), text(weight: 600, x))).flatten())
  if d.isMadeUp { v(1em); block(stroke: 1pt + plum, radius: 3pt, inset: 9pt, width: 100%, text(size: 11.5pt, weight: 600, w.madeUp)) }
})
#set page(footer: context {
  set text(size: size-of("foot"), fill: soft)
  line(length: 100%, stroke: 0.5pt + line-c)
  v(-0.5em)
  grid(columns: (1fr, auto), d.foot, [#counter(page).display() / #counter(page).final().first()])
})

// ---------- Contents
#heading(level: 1, outlined: false, w.contents)
#context {
  let all = query(heading.where(level: 1, outlined: true))
  for h in all {
    block(above: 0pt, below: 0pt, inset: (y: 8pt), width: 100%, stroke: (bottom: 0.5pt + line-c),
      link(h.location(), grid(columns: (1fr, auto), column-gutter: 5mm, h.body, text(weight: 600, str(counter(page).at(h.location()).first())))))
  }
}

// ---------- Chapters
#let part(c, first) = {
  if first { pagebreak() } else { v(2.2em, weak: true) }
  [#heading(level: 1, c.title) #label("ch-" + c.key)]
  // The introduction stays with what follows it.
  for n in c.notes { block(sticky: c.blocks.len() > 0, par(n)) }
  if c.summary != none {
    show heading.where(level: 2): it => block(sticky: true, above: 0.95em, below: 0.6em, it.body)
    let s = c.summary
    // This chapter should fit on one page.
    set text(size: size-of("summary"))
    set par(leading: if hi { 0.8em } else { 0.62em }, spacing: 0.85em)
    block(fill: surface, stroke: (left: 3pt + plum), inset: (x: 12pt, y: 10pt), width: 100%, text(size: 15pt, weight: 600, s.says))
    for a in s.areas {
      together({
        // The space above a heading ends at the edge of its block.
        v(if hi { 0.35em } else { 0.2em })
        heading(level: 2, a.name)
        par(text(weight: 600, a.says))
        if a.common != none { par(a.common) }
        par(small({
          [#view.labels.helps #a.helps · #view.labels.limits #a.limits]
          if a.chapters.len() > 0 {
            [ · #view.labels.readMore: ]
            a.chapters.map(x => link(label("ch-" + x.key), underline(offset: 0.2em, evade: false, x.title))).join(", ")
          }
        }))
      })
    }
    if s.combinations != none { heading(level: 2, s.combinations.label); par(s.combinations.says) }
    if s.now != none and s.now.says.len() > 0 { heading(level: 2, s.now.label); for t in s.now.says { par(t) } }
    block(breakable: false, par(text(size: 10.5pt, fill: soft, s.how)))
  }
  if c.key == "chart_overview" and d.chart != none {
    grid(columns: (84mm, 1fr), column-gutter: 7mm, chart(84mm), data-table(c.tables.at(0), widths: (1.25fr, 1.35fr, auto)))
    par(small(w.chartHelp))
    for t in c.tables.slice(1) { data-table(t, widths: (auto, 1fr, 1fr, 1fr, auto)) }
  } else { for t in c.tables { data-table(t, widths: (if hi { 0.75fr } else { 1.15fr }, 1fr, 1fr)) } }
  for b in c.blocks {
    if b.headings.len() > 0 {
      heading(level: 2, b.headings.map(h => h.name).join(" · "))
      for h in b.headings { block(sticky: true, above: 0.5em, below: 0.7em, small(if b.headings.len() > 1 [#h.name: #h.when] else { h.when })) }
    }
    for s in b.statements { statement(s) }
  }
  for a in c.after { par(a) }
  if c.practices.len() > 0 { list(spacing: 1.1em, marker: text(fill: plum, "•"), ..c.practices.map(p => [#par(p.text) #par(small[#view.labels.source: #p.source])])) }
  if c.terms != none {
    heading(level: 2, c.terms.title)
    for t in c.terms.texts { par(t) }
  }
}
#for (i, c) in view.chapters.enumerate() { part(c, c.key in ("summary", "chart_overview", "wealth_combinations")) }
