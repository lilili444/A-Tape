/* 本地预览用的假数据：打开 index.html?mock 时加载。
   用内存代替 Supabase，不需要登录，也不会读写任何真实数据。刷新页面就恢复原样。 */
(function () {
  const db = { entries: new Map(), tags: new Map(), notebooks: new Map(), meta: new Map(), anniversaries: new Map(), shows: new Map() };
  const files = new Map();
  const key = (s, o) => s === 'meta' ? o.key : o.id;
  const pad = n => String(n).padStart(2, '0');
  const day = (offset, h = 21, m = 0) => {
    const d = new Date(); d.setDate(d.getDate() - offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(h)}:${pad(m)}`;
  };

  // 一张纯色“照片”，用来测试照片布局
  function fakePhoto(color) {
    const c = document.createElement('canvas'); c.width = 800; c.height = 600;
    const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 800, 600);
    g.fillStyle = 'rgba(255,255,255,.5)'; g.font = '48px serif'; g.fillText('示例照片', 300, 320);
    return c.toDataURL('image/jpeg', 0.8);
  }

  [['nb-a', '日记', 1], ['nb-b', '旅行', 2]].forEach(([id, name, order]) => db.notebooks.set(id, { id, name, order, createdAt: '2026-01-01T00:00:00Z' }));
  [['t1', '散步'], ['t2', '看展'], ['t3', '读书']].forEach(([id, name]) => db.tags.set(id, { id, name }));

  const samples = [
    [0, '', '示例：今天的日记。这里的内容都是假的，只用来预览界面。\n**粗体**、*斜体*、++下划线++、~~删除线~~\n> 这是一行引用，会显示成灰色。\n> 第二行引用。\n引用后面的普通文字 #散步', ['t1']],
    [1, '沿着运河走了一圈', '下午四点天就开始暗了。\n\n回来的路上想到一个作品的点子。', ['t1'], { photos: 1 }],
    [3, '看展笔记', '最后一间展厅几乎全黑，只有声音在房间里慢慢移动。', ['t2', 't3'], { link: true }],
    [7, '', '一篇没有标题的短日记。写在正文里的 #生活 标签会被自动识别。', []],
    [10, '一篇很长的日记', Array.from({ length: 40 }, (_, k) => `第 ${k + 1} 段：用来测试长日记在编辑页里能不能上下滑动。`).join('\n\n'), ['t3']],
    [365, '去年的今天', '用来测试三年 / 五年日记。', ['t3'], { nb: 'nb-b' }],
    [365 * 2 + 1, '', '两年前的这一天（示例）。', []],
    [40, '一个月前', '用来测试时间线的月份分组。', ['t2'], { photos: 3 }],
  ];
  samples.forEach(([offset, title, body, tags, opt = {}], i) => {
    const photos = [];
    for (let k = 0; k < (opt.photos || 0); k++) {
      const id = `mock-p${i}-${k}`;
      files.set('p:' + id, fakePhoto(['#8c9a8a', '#a8907a', '#7d8aa3'][k % 3]));
      photos.push(id);
    }
    const id = 'mock-' + i;
    db.entries.set(id, {
      id, date: day(offset, 21, i), title, body, tags, photos, audios: [],
      links: opt.link ? [{ url: 'https://example.com/song', title: '一首歌（示例链接）' }] : [],
      bookmarked: i === 1, notebookId: opt.nb || 'nb-a', createdAt: '2026-01-01T00:00:00Z', updatedAt: null,
    });
  });

  // 纪念日示例（都是假的）
  const dk = offset => day(offset).slice(0, 10);
  db.meta.set('life', { key: 'life', birth: '2000-06-15', lifespan: 88 });
  [
    ['🧗', '示例：第一次攀岩', 107, '爱好', { life: true, note: '示例：以前写的备注。\n第二行 #攀岩' }],
    ['🎵', '示例：开始学钢琴', 56, '爱好'],
    ['🏠', '示例：搬进新家', 300, '生活', { life: true }],
    ['🎓', '示例：毕业', 900, '', { life: true}],
    ['✈️', '示例：第一次出国', 1500, '', { life: true }],
    ['❤️', '示例：认识好朋友', 1100, '', { repeat: 'yearly' }],
    ['💼', '示例：作品集截止', -18, 'DDL',],
    ['🎉', '示例：旅行出发', -45, '生活'],
    ['', '示例：没有图标的日子', 6, ''],
    ['📚', '示例：读完一本书', 20, '爱好'],
    ['', '示例：和朋友吃饭，聊了很久。\n回来的路上下雨了。\n又摆烂一天。', 3, '生活', { remind: 1 }],
    ['🧗', '示例：又去攀岩。有进步！', 3, '爱好'],
    ['', '示例：万圣节，最终放弃了去拍照。好忙。', 2, ''],
    ['📮', '示例：寄出申请（会在打开时提醒）', -2, 'DDL', { remind: 3, countdown: true }],
  ].forEach(([emoji, title, offset, group, opt = {}], i) => {
    const id = 'mock-a' + i;
    db.anniversaries.set(id, { id, title, emoji, date: dk(offset), group, repeat: 'none', countMode: 'next', life: false, note: '', createdAt: day(Math.max(offset, 30)).slice(0, 10) + 'T00:00:00Z', updatedAt: null, ...opt });
  });

  // 时间轴上的一句话（v0.18，都是假的）：[内容, 几天前, 分类, 关联的手记]
  [
    ['示例：游泳 1000 米 #散步 #健身', 0, '运动'], ['示例：做了番茄牛腩，盐放多了', 0, '美食'], ['示例：有点焦虑，但说不清为什么', 0, '精神'],
    ['示例：沿着运河走了一圈', 1, '生活', ['mock-1']], ['示例：重看了一部老电影', 1, '影视'], ['示例：下了今年第一场雪', 4, '天气'],
    ['示例：拍了一卷雪', 4, '摄影'], ['示例：终于通关了', 5, '游戏'], ['示例：交了拖了两周的方案', 5, '工作'], ['示例：读完一本很薄的小说', 8, '阅读'], ['示例：去年的今天', 365, '生活'], ['示例：前年的今天', 730, '游戏'],
  ].forEach(([title, offset, group, entries = []], i) => {
    const id = 'mock-l' + i;
    db.anniversaries.set(id, { id, title, emoji: '', date: dk(offset), group, repeat: 'none', countdown: false, memorial: false, life: false, remind: null, remindSeen: '', note: '', entries, ...(i === 4 || i === 5 ? { notebookId: 'nb-b' } : {}), createdAt: day(offset, 9, i) + ':00.000Z', updatedAt: null });
  });

  // 现场示例（都是假的）
  const at = (offset, time) => dk(offset) + 'T' + time;
  [
    ['🎭', '示例音乐剧 2026 巡演', '示例音乐剧', '音乐剧', 40, '19:30', '伦敦', '示例剧院', { bg: '#3d2a4f', cast: ['演员甲', '演员乙', '演员丙'], tags: ['英文原版'], rating: 5, price: 65, paid: 65, currency: 'GBP', channel: '官网', duration: 165, friends: ['朋友A'], entries: ['mock-7'] }],
    ['🎸', '示例乐队 巡演 · 广州站', '示例乐队', '乐队', 105, '20:00', '广州', '示例 Livehouse', { cast: ['示例乐队'], rating: 4.5, price: 280, paid: 300, other: 20, channel: '大麦', setlist: '第一首歌\n第二首歌\n安可曲' }],
    ['🎤', '示例音乐会', '示例音乐会', '音乐会', 220, '15:00', '深圳', '示例音乐厅', { cast: ['演员甲', '歌手丁'], guests: ['嘉宾戊'], tags: ['音乐剧 Con/Gala'], rating: 4, price: 480, paid: 450, channel: '闲鱼', seat: '1楼 8排 12座' }],
    ['🎭', '示例音乐剧（中文版）', '示例音乐剧', '音乐剧', 400, '19:30', '上海', '示例大剧院', { cast: ['演员乙'], tags: ['英文原版'], rating: 3.5, price: 380, paid: 380 }],
    ['🎶', '示例音乐节 · 跨年', '', '音乐节', 380, '20:00', '佛山', '示例公园', { brands: ['示例厂牌'], price: 399, paid: 399, friends: ['朋友A', '朋友B'] }],
    ['🎸', '以后的演出（示例）', '示例乐队', '乐队', -25, '20:00', '广州', '示例 Livehouse', { price: 300 }],
    ['🎸', '取消了的演出（示例）', '示例乐队', '乐队', 160, '20:00', '广州', '示例 Livehouse', { price: 180, paid: 180, status: 'cancelled' }],
    ['🎭', '没去成的演出（示例）', '示例音乐剧', '音乐剧', 300, '19:30', '上海', '示例大剧院', { price: 280, paid: 280, status: 'missed', note: '票转给朋友了' }],
  ].forEach(([emoji, name, work, category, offset, time, city, venue, opt], i) => {
    const id = 'mock-s' + i;
    db.shows.set(id, { id, emoji, name, work, category, date: at(offset, time), city, venue, createdAt: '2026-01-01T00:00:00Z', updatedAt: null, ...opt });
  });

  window.__TEST_STORE__ = {
    ready: true,
    client: { auth: {
      getSession: async () => ({ data: { session: { user: { id: 'mock-user', email: '本地预览（假数据）' } } } }),
      signOut: async () => ({}),
      signInWithPassword: async () => ({ error: { message: '本地预览不需要登录' } }),
    } },
    setUser() {},
    all: async s => [...db[s].values()],
    get: async (s, k) => db[s].get(k) || null,
    put: async (s, o) => { db[s].set(key(s, o), o); },
    putMany: async (s, l) => { l.forEach(o => db[s].set(key(s, o), o)); },
    del: async (s, k) => { db[s].delete(k); },
    putPhoto: async (id, d) => { files.set('p:' + id, d); },
    photoURL: async id => files.get('p:' + id) || '',
    delPhoto: async id => { files.delete('p:' + id); },
    photoData: async id => files.get('p:' + id),
    putMedia: async (id, d) => { files.set('m:' + id, typeof d === 'string' ? d : URL.createObjectURL(d)); },
    mediaURL: async id => files.get('m:' + id) || '',
    delMedia: async id => { files.delete('m:' + id); },
    mediaData: async id => files.get('m:' + id),
  };
})();
