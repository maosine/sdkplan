import test from 'node:test'
import assert from 'node:assert/strict'
import { plot } from '../dashboard/clock.js'
import { draft, report } from '../lib/engine.js'

test('甘特图单组和批量折叠保留阶段跨度、时间轴、图例与缩放', () => {
  const p = draft('feature', 'L2')
  const timing = report(p).timing
  const draw = (...hidden) =>
    plot(
      p.tasks,
      timing,
      2,
      String,
      { Backlog: '待办' },
      1100,
      p.phases.map((phase) => ({ ...phase, collapsed: hidden.includes(phase.id) })),
    )
  const expanded = draw()
  const partial = draw('P0')
  const collapsed = draw('P0', 'P1')
  assert.match(expanded, /data-fold-all="expand" disabled/)
  assert.match(partial, /data-fold-phase="P0"\s+aria-expanded="false"/)
  assert.doesNotMatch(partial, /data-id="T0"/)
  assert.match(partial, /data-id="T1"/)
  assert.doesNotMatch(collapsed, /plot child/)
  assert.match(collapsed, /data-fold-all="collapse" disabled/)
  for (const html of [partial, collapsed]) {
    const axis = (s) => s.slice(s.indexOf('class="legend"'), s.indexOf('class="plot group"'))
    assert.equal(axis(html), axis(expanded))
    assert.deepEqual(html.match(/class="phase-span"[^>]+/g), expanded.match(/class="phase-span"[^>]+/g))
  }
})
