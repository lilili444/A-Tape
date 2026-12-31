/* 本地预览用的假数据：打开 plan/?mock 时加载，不连 Supabase，刷新就恢复原样。加 &running 是正在计时的样子 */
(function () {
  const db = new Map(), now = new Date();
  const add = (days, h, m, mins, task) => {
    const a = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, h, m);
    const id = 'mock-' + db.size;
    if (a.getTime() + mins * 60000 < now) db.set(id, { id, kind: mins ? 'scroll' : 'skip', task, start: a.toISOString(), end: new Date(a.getTime() + mins * 60000).toISOString() });
  };
  add(0, 0, 10, 24, '洗澡睡觉'); add(0, 9, 5, 0, '回邮件'); add(0, 10, 20, 38, '改作品集'); add(0, 13, 2, 0, '画草图'); add(0, 15, 30, 17, '');
  add(1, 23, 30, 75, '睡觉'); add(1, 11, 0, 42, '写论文第二章'); add(1, 16, 0, 0, '洗衣服');
  add(2, 14, 0, 95, '写论文第二章'); add(3, 20, 0, 52, '收拾房间'); add(3, 21, 0, 0, '收拾房间'); add(8, 12, 0, 130, '写提案');
  if (/[?&]running\b/.test(location.search)) db.set('run', { id: 'run', kind: 'scroll', task: '写论文第二章', start: new Date(now - 754000).toISOString(), end: null });
  window.__PLAN_TEST_STORE__ = {
    ready: true, session: async () => true, login: async () => {},
    all: async () => structuredClone([...db.values()]),
    put: async (s, o) => { if (window.__FAIL__) throw new Error('Failed to fetch'); db.set(o.id, structuredClone(o)); },
    del: async (s, id) => { db.delete(id); },
    newToken: async () => '示例口令-不能用',
  };
})();
