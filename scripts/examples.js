import { draft, validate } from '../lib/engine.js'
import fs from 'node:fs'
const samples = {
  new: [
    '预约服务上线',
    '访客只可预约空闲时段',
    '重复提交返回冲突，原预约保留',
    '并发提交同一时段两次，检查唯一预约和冲突响应',
    '支付',
  ],
  existing: [
    '订单存量迁移',
    '旧订单读取不受表结构升级影响',
    '迁移前后订单数与逐笔金额相等',
    '导入含退款的快照，对比迁移和回滚后的数据',
    '变更计费规则',
  ],
  feature: [
    '工单导出',
    '管理员按筛选条件导出 CSV',
    '普通成员被拒绝，导出仅含筛选行',
    '分别以两类账号请求并核对 CSV 行数和转义',
    '邮件发送',
  ],
  global: [
    '统一键盘导航',
    '所有弹窗关闭后焦点回到触发按钮',
    '两处入口均通过键盘操作和焦点断言',
    '逐个打开设置与分享弹窗，按 Esc 后检查 activeElement',
    '改动视觉样式',
  ],
  fix: [
    '修复空搜索崩溃',
    '空白输入不触发请求',
    '仅空格时请求次数为零，普通词请求一次',
    '输入三个空格后再搜索书名，记录请求次数',
    '更换搜索引擎',
  ],
}
fs.mkdirSync('examples', { recursive: true })
for (const [scene, [title, goal, acceptance, test, nonGoals]] of Object.entries(samples)) {
  const p = draft(scene, undefined, title)
  Object.assign(p, { goal, scope: goal, nonGoals, risks: ['样本遗漏边界，发布前复查 ' + test] })
  p.requirements[0].source = '模拟需求单 / ' + scene
  p.modules[0].title = title
  p.tasks.forEach((t, i) => {
    const discovery = i === 0 && p.level !== 'L1'
    const date = '2026-01-0' + (i + 1)
    Object.assign(t, {
      title: title + ' · ' + t.title,
      owner: i === 1 ? '开发' : '项目组',
      start: date,
      end: date,
      uncertainty: '模拟排期，待按环境复核',
      acceptance: discovery ? '评审用例覆盖以下条件：' + acceptance : acceptance,
      tests: [discovery ? '评审测试设计：' + test : test],
    })
    if (discovery)
      Object.assign(t, {
        status: 'Verified',
        actualStart: date,
        actualEnd: date,
        evidence: ['模拟评审记录 · 已核对用例：' + test],
      })
    else if (i <= 1) t.status = 'Ready'
  })
  if (scene === 'global') {
    p.inventory = [
      { id: 'I0', title: '设置弹窗', state: '符合', evidence: '模拟走查：Esc 返回设置按钮' },
      { id: 'I1', title: '分享弹窗', state: '不符合', evidence: '模拟走查：关闭后焦点丢失' },
      { id: 'I2', title: '全屏页面', state: '不适用', evidence: '无弹窗' },
      { id: 'I3', title: '嵌入页面', state: '未知' },
    ]
  }
  p.milestones[0].due = p.tasks.at(-1).end
  fs.writeFileSync('examples/' + scene + '.json', JSON.stringify(validate(p), null, 2) + '\n')
}
