/* ============================================================
   一卷磁带 · 程序逻辑（手记 + 时间轴 + 现场）
   ------------------------------------------------------------
   存储层 Store：唯一和 Supabase 打交道的地方。
     records 表 → 日记 / 标签 / 日记本 / 纪念日 / 演出 / 设置（每条一行，内容是 JSON）
     photos 桶  → 照片，路径 “用户ID/照片ID.jpg”
     media 桶   → 录音，路径 “用户ID/文件ID”
   以后换存储，只改这一块。
   还没发布的草稿不在这里，在本机：见下面的 Drafts（草稿箱）。
   ============================================================ */
const Store = window.__TEST_STORE__ || (() => {
  const cfg = window.JOURNAL_CONFIG || {};
  const sb = window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey) : null;
  const PAGE = 1000;
  const TTL = 60 * 60 * 24; // 文件临时链接有效 24 小时
  let userId = null;
  const keyOf = (store, obj) => store === 'meta' ? obj.key : obj.id;
  const check = ({ data, error }) => { if (error) throw error; return data; };
  const photoPath = id => `${userId}/${id}.jpg`;
  const mediaPath = id => `${userId}/${id}`;

  function dataURLToBlob(url) {
    const [head, b64] = url.split(',');
    const mime = (head.match(/data:(.*?);/) || [])[1] || 'application/octet-stream';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
  const toBlob = (data, mime) => typeof data === 'string' ? dataURLToBlob(data) : (mime && data.type !== mime ? new Blob([data], { type: mime }) : data);
  const blobToDataURL = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  const signed = async (bucket, path) => check(await sb.storage.from(bucket).createSignedUrl(path, TTL)).signedUrl;
  const upload = async (bucket, path, blob, contentType) => check(await sb.storage.from(bucket).upload(path, blob, { contentType, upsert: true }));
  const remove = async (bucket, path) => check(await sb.storage.from(bucket).remove([path]));
  const download = async (bucket, path) => blobToDataURL(check(await sb.storage.from(bucket).download(path)));
  const row = (store, obj) => ({ user_id: userId, store, id: keyOf(store, obj), data: obj, updated_at: new Date().toISOString() });

  return {
    client: sb,
    ready: !!sb,
    setUser(id) { userId = id; },

    async all(store) {
      const out = [];
      for (let from = 0; ; from += PAGE) {
        const rows = check(await sb.from('records').select('data').eq('store', store).order('id').range(from, from + PAGE - 1));
        out.push(...rows.map(r => r.data));
        if (rows.length < PAGE) break;
      }
      return out;
    },
    // 只读一条；没有就是 null（发布草稿前，看云端有没有被别的设备改过）
    async get(store, key) { const rows = check(await sb.from('records').select('data').eq('store', store).eq('id', key).limit(1)); return rows.length ? rows[0].data : null; },
    async put(store, obj) { check(await sb.from('records').upsert(row(store, obj), { onConflict: 'user_id,store,id' })); },
    async putMany(store, list) {
      for (let i = 0; i < list.length; i += 300) {
        check(await sb.from('records').upsert(list.slice(i, i + 300).map(o => row(store, o)), { onConflict: 'user_id,store,id' }));
      }
    },
    async del(store, key) { check(await sb.from('records').delete().eq('store', store).eq('id', key)); },

    putPhoto: (id, data) => upload('photos', photoPath(id), toBlob(data, 'image/jpeg'), 'image/jpeg'),
    photoURL: id => signed('photos', photoPath(id)),
    delPhoto: id => remove('photos', photoPath(id)),
    photoData: id => download('photos', photoPath(id)),

    putMedia: (id, data, mime) => upload('media', mediaPath(id), toBlob(data, mime), mime),
    mediaURL: id => signed('media', mediaPath(id)),
    delMedia: id => remove('media', mediaPath(id)),
    mediaData: id => download('media', mediaPath(id)),
  };
})();

/* ---------- 小工具 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const localISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayKey = () => dayKey(new Date());
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const MONTH_CN = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
// 版本号：和 index.html 里三处 ?v= 保持一致。规则见 docs/开发记录.md
const APP_VERSION = '1.2.1';
const VIEWS = [
  { id: 'timeline', label: '时间线' },
  { id: 'y3', label: '三年日记', years: 3, name: '三年' },
  { id: 'y5', label: '五年日记', years: 5, name: '五年' },
];
const MAX_AUDIO = 50 * 1024 * 1024; // Supabase 免费版单个文件上限
const AUDIO_EXT = { m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', webm: 'audio/webm', caf: 'audio/x-caf' };

// 日期计算一律用 UTC 的“日”，避免夏令时把一天算成 23 或 25 小时
const keyToUTC = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const utcToKey = t => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const addDays = (k, n) => utcToKey(keyToUTC(k) + n * 86400000);
const weekStart = k => { const t = keyToUTC(k); const wd = (new Date(t).getUTCDay() + 6) % 7; return utcToKey(t - wd * 86400000); };
const shortDate = k => { const [y, m, d] = k.split('-').map(Number); return `${y}年${m}月${d}日`; };

function countWords(text) {
  const cjk = (text.match(/[㐀-鿿豈-﫿]/g) || []).length;
  const latin = (text.replace(/[㐀-鿿豈-﫿]/g, ' ').match(/[A-Za-z0-9À-ɏ']+/g) || []).length;
  return cjk + latin;
}
function normalizeURL(input) {
  let u = (input || '').trim();
  if (!u) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  try { const url = new URL(u); return /^https?:$/.test(url.protocol) ? url.href : null; } catch (e) { return null; }
}
const domainOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const fmtSize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

/* ---------- #标签：直接写在正文里，保存时自动识别 ----------
   标签名遇到空格、换行、# 或标点就结束（#生活 很开心 → “生活”）。
   # 前面紧挨着英文字母、数字或 / & 时不算标签（比如网址里的 #、C#）；纯数字（#1）也不算。 */
const TAG_STOP = '\\s#.,;:!?，。、；：！？…“”‘’"\'()（）【】\\[\\]{}<>《》「」『』/\\\\|';
const TAG_CHARS = `[^${TAG_STOP}]`;
const TAG_BEFORE = '(^|[^A-Za-z0-9_&#/])';
const TAG_FIND = new RegExp(`${TAG_BEFORE}#(${TAG_CHARS}+)`, 'g');
const escRE = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isNumberTag = n => /^\d+$/.test(n);
const validTagName = n => !!n && new RegExp(`^${TAG_CHARS}+$`).test(n) && !isNumberTag(n);
// 正文里某一个标签（不分大小写），用来改名和删除
const oneTagRE = name => new RegExp(`${TAG_BEFORE}#${escRE(name)}(?!${TAG_CHARS})`, 'gi');
function tagsInText(text) {
  const out = [], seen = new Set();
  for (const m of (text || '').matchAll(TAG_FIND)) {
    const key = m[2].toLowerCase();
    if (isNumberTag(m[2]) || seen.has(key)) continue;
    seen.add(key); out.push(m[2]);
  }
  return out;
}
// 显示正文：转义，并把 #标签 包起来上色
function tagText(text) {
  let out = '', last = 0;
  for (const m of (text || '').matchAll(TAG_FIND)) {
    if (isNumberTag(m[2])) continue;
    const start = m.index + m[1].length;
    out += esc(text.slice(last, start)) + `<span class="htag">#${esc(m[2])}</span>`;
    last = start + 1 + m[2].length;
  }
  return out + esc((text || '').slice(last));
}
/* 正文格式：正文里存的仍是纯文字，用符号标记（v0.8 起），显示时才变成格式。
     **粗体**   *斜体*   ++下划线++   ~~删除线~~   一行开头写 “> ” 是引用（灰色）
   符号必须成对、在同一行里，里面的文字两头不能是空格；不成对的符号照原样显示。 */
const FMT = [
  { mark: '**', tag: 'strong', re: /\*\*(?=\S)(.+?)(?<=\S)\*\*/g },
  { mark: '~~', tag: 's', re: /~~(?=\S)(.+?)(?<=\S)~~/g },
  { mark: '++', tag: 'u', re: /\+\+(?=\S)(.+?)(?<=\S)\+\+/g },
  { mark: '*', tag: 'em', re: /(?<![*\w])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![*\w])/g },
];
const QUOTE_RE = /^>\s?/;
const inlineFmt = html => FMT.reduce((h, f) => h.replace(f.re, `<${f.tag}>$1</${f.tag}>`), html);
// block：阅读页里引用单独成块；列表预览里只变灰
function richText(text, block = false) {
  const lines = (text || '').split('\n');
  return lines.map((line, i) => {
    const last = i === lines.length - 1;
    if (QUOTE_RE.test(line)) {
      const inner = inlineFmt(tagText(line.replace(QUOTE_RE, '')));
      return block ? `<span class="quote">${inner || ' '}</span>` : `<span class="quote-inline">${inner}</span>${last ? '' : '\n'}`;
    }
    return inlineFmt(tagText(line)) + (last ? '' : '\n');
  }).join('');
}
// 去掉格式符号的纯文字（用在标题提示、字数之外的地方）
const plainText = text => (text || '').split('\n').map(l => l.replace(QUOTE_RE, '')).join('\n').replace(/\*\*|~~|\+\+/g, '');

/* 只存在这台设备浏览器里的小偏好（比如侧栏收起了哪几块）。读不到也没关系 */
function readPref(key, fallback) {
  try { const v = localStorage.getItem('journal:' + key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}
/* ----- 配色主题：记在这台设备的浏览器里（index.html 开头有一小段先套上，避免闪一下） ----- */
// 内部名字不要改（已经选过的设备记的是它），只改后面的显示名
const THEMES = [['paper', '手帐'], ['white', '试卷'], ['sepia', '杂志'], ['night', '暗黑']];
function applyTheme() {
  let t = readPref('theme', 'paper');
  if (!THEMES.some(([id]) => id === t)) t = 'paper';   // 以前选过的“跟随系统”（auto）回到默认
  document.documentElement.dataset.theme = t;
  const row = document.getElementById('theme-row');
  if (row) row.innerHTML = THEMES.map(([id, name]) => `<button type="button" data-theme-pick="${id}" aria-pressed="${id === t}">${name}</button>`).join('');
}
applyTheme();
function writePref(key, value) {
  try { localStorage.setItem('journal:' + key, JSON.stringify(value)); } catch (e) { /* 无痕模式等情况下存不了，忽略 */ }
}

/* ---------- 状态 ---------- */
const state = {
  entries: [], tags: [], notebooks: [],
  section: 'days',             // journal | days（时间轴板块）| live（现场板块）
  page: 'journal',             // journal | stats | drafts（草稿箱）
  drafts: [],                  // 草稿箱（本机的，v0.17）
  loaded: false,               // 云端的数据读完了没有；没读完不能发布，也不能改设置
  offline: false,              // 正显示着断网页面
  view: 'timeline',            // timeline | y3 | y5
  notebook: null, tagSel: [], query: '',   // tagSel：选中的标签（可以多选，要同时有这些标签）
  day: null,                   // 时间线里只看某一天
  anchor: todayKey(),          // 三年/五年日记看的那一天
  calMonth: todayKey().slice(0, 7),
  statsYear: String(new Date().getFullYear()),
  editing: null,
  reading: null,               // 正在阅读的日记 id
  collapsed: new Set(readPref('collapsed', [])),   // 电脑侧栏收起的部分；默认收起的（data-collapse-default="shut"，比如配色）记的是“展开了”
  editTags: false,             // 打开着的编辑窗口：'tag' 手记标签 / 'lcat' 现场分类 / 'ltag' 现场标签
  editNotebooks: false, addingNotebook: false,
  tagQuery: '',                // 侧栏标签搜索
  tgShut: new Set(readPref('tagGroupsShut', [])),   // 侧栏里收起的标签分组
  mpanel: null,
  shown: 'days', scrolls: {},   // 手机：现在画面上是哪个板块、每个板块离开时翻到哪里（renderMain 里记）
  urls: new Map(),
  // 纪念日板块
  prefs: { key: 'prefs' },     // 跟着账号走的设置（存在 meta）：默认日记本、标签分组、时间轴分类顺序
  days: [], life: { key: 'life', birth: '', lifespan: 88 },
  dview: 'list',               // today | list | life
  dgroups: [],                 // 时间轴只看这些分类（可以多选，空 = 全部）
  dsel: null,                  // 选中的日子（电脑上显示在右边）
  dopen: false,                // 手机上是否打开了详情页
  dbook: null,                 // 时间轴只看这个日记本（阶段），null = 全部；和手记选中的 notebook 分开记
  dfuture: false,              // 时间轴最上面的“以后”：是否全部展开（平时只放最近 3 个）
  dyears: 0,                   // 时间轴的看法：0 按天往下排 / 3 三年 / 5 五年（每年的同一天，看 anchor 那天）
  dtags: [],                   // 时间轴只看这些标签（可以多选，要同时有；和手记选中的 tagSel 分开记）
  dline: null,                 // 手机：时间轴上在原地展开的那一条（一句话 / 手记 / 演出）
  dscroll: 0,                  // 手机：打开详情页之前翻到哪里
  axisNotes: readPref('axisNotes', true),   // 时间轴上显示没有对应事件的手记（✎）
  say: { text: '', group: '', date: '', ...readPref('say', {}) },   // “记一句”里还没记下的内容（存在本机，关掉也不丢）
  pick: null,                  // 正在从哪篇手记的正文里挑句子
  axOpen: null,                // 手记阅读页“在时间轴上”点开的那一条
  dAllMarks: false,            // 时间节点显示全部
  lifeAge: null,               // 人生页看的是哪一岁
  dcalMonth: todayKey().slice(0, 7),   // 日历页看的月份
  dcalDay: null,               // 日历页选中的一天
  calEmoji: readPref('calEmoji', false),   // 手记的小日历里显示时间轴 emoji
  dEditing: null,              // 正在编辑的日子 / 出生日期 / 演出
  // 现场板块
  shows: [],
  lview: 'list',               // list | stats
  lsel: null,                  // 选中的演出（电脑上显示在右边）
  lopen: false,                // 手机上是否打开了详情页
  lcats: [],                   // 只看这些分类（可以多选，有其中一个就算）
  ltags: [],                   // 只看这些标签（可以多选，要同时有）
  lquery: '',                  // 搜索
  lstatsYear: 'all',           // 统计看哪一年
  lmode: ['card', 'poster'].includes(readPref('liveMode', 'list')) ? readPref('liveMode', 'list') : 'list',   // 现场列表：list 列表 / card 卡片（v0.13）/ poster 海报（v0.15），每台设备各自记
};
const tagById = id => state.tags.find(t => t.id === id);
const tagName = id => (tagById(id) || {}).name || '';
const tagByName = name => state.tags.find(t => t.name.toLowerCase() === name.toLowerCase());
function tagCounts() {
  const counts = new Map();
  state.entries.forEach(e => e.tags.forEach(t => counts.set(t, (counts.get(t) || 0) + 1)));
  return counts;
}
const nbById = id => state.notebooks.find(n => n.id === id);
const sortedNotebooks = () => [...state.notebooks].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
// 新日记默认放进“设为默认”的日记本；没设就放进最近一篇日记所在的日记本
function defaultNotebookId() {
  if (nbById(state.prefs.defaultNotebook)) return state.prefs.defaultNotebook;
  const newest = [...state.entries].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (newest && nbById(newest.notebookId)) return newest.notebookId;
  return (sortedNotebooks()[0] || {}).id;
}

/* 标签：手动排序 + 分组。分组列表存在 prefs.tagGroups：[{ id, name }]（顺序就是显示顺序），
   标签自己记着 groupId 和 order。没排过序的标签排在后面，按篇数多少。 */
const tagGroups = () => state.prefs.tagGroups || [];
function sortedTags() {
  const counts = tagCounts();
  const o = t => typeof t.order === 'number' ? t.order : Infinity;
  return [...state.tags].sort((a, b) => o(a) - o(b) || (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || a.name.localeCompare(b.name, 'zh'));
}
const groupOfTag = t => tagGroups().some(g => g.id === t.groupId) ? t.groupId : '';
async function savePrefs(patch) {
  const next = { ...state.prefs, ...patch };
  await Store.put('meta', next);
  state.prefs = next;
}

/* ---------- 拖动排序（电脑用鼠标拖，手机长按后拖） ----------
   可以拖的东西：data-sort-kind="种类" data-sort-id="id"；放的地方：data-sort-zone="种类" data-zone-id="…"。
   带 .drag-handle 的把手按下就能拖。松手后把每个区域里的新顺序交给 onSortDone(种类, { 区域id: [id…] })。 */
const drag = { el: null, kind: '', timer: 0, x: 0, y: 0, moved: false, pid: null, justDropped: false };
function dragStart() {
  drag.el.classList.add('dragging');
  document.body.classList.add('is-dragging');
  if (navigator.vibrate) try { navigator.vibrate(10); } catch (e) { /* 不支持就算了 */ }
}
document.addEventListener('pointerdown', ev => {
  if (ev.button > 0) return;
  const el = ev.target.closest('[data-sort-id]');
  if (!el || (ev.target.closest('input, textarea, select') && !ev.target.closest('.drag-handle'))) return;
  Object.assign(drag, { el, kind: el.dataset.sortKind, x: ev.clientX, y: ev.clientY, moved: false, pid: ev.pointerId, started: false });
  const handle = !!ev.target.closest('.drag-handle');
  if (ev.pointerType === 'touch' && !handle) {
    drag.timer = setTimeout(() => { drag.started = true; dragStart(); }, 380);   // 手机：长按才开始拖，不影响滑动
  } else drag.immediate = true;
  drag.handle = handle;
});
document.addEventListener('pointermove', ev => {
  if (!drag.el || ev.pointerId !== drag.pid) return;
  const dist = Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y);
  if (!drag.started) {
    if (ev.pointerType === 'touch' && !drag.handle) { if (dist > 8) { clearTimeout(drag.timer); drag.el = null; } return; }
    if (dist < 5) return;
    drag.started = true; dragStart();
  }
  ev.preventDefault();
  const hit = document.elementFromPoint(ev.clientX, ev.clientY);
  if (!hit) return;
  const over = hit.closest(`[data-sort-kind="${drag.kind}"]`);
  if (over && over !== drag.el && !over.contains(drag.el) && !drag.el.contains(over)) {
    const r = over.getBoundingClientRect();
    const zone = over.parentElement;
    const horizontal = getComputedStyle(zone).flexDirection === 'row';
    const after = horizontal ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2;
    zone.insertBefore(drag.el, after ? over.nextSibling : over);
    drag.moved = true;
    return;
  }
  const zone = hit.closest(`[data-sort-zone="${drag.kind}"]`);
  if (zone && !zone.contains(drag.el) && !drag.el.contains(zone)) {
    const tail = zone.querySelector(':scope > .sort-tail');
    zone.insertBefore(drag.el, tail);
    drag.moved = true;
  }
}, { passive: false });
// 手机：开始拖之后不让页面跟着滑
document.addEventListener('touchmove', ev => { if (drag.el && drag.started) ev.preventDefault(); }, { passive: false });
function dragEnd(ev) {
  if (!drag.el || (ev && ev.pointerId !== drag.pid)) return;
  clearTimeout(drag.timer);
  const { el, kind, started, moved } = drag;
  drag.el = null;
  el.classList.remove('dragging');
  document.body.classList.remove('is-dragging');
  if (!started) return;
  drag.justDropped = true;                 // 拖完松手不算“点一下”
  setTimeout(() => { drag.justDropped = false; }, 0);
  if (!moved) return;
  const zones = {};
  document.querySelectorAll(`[data-sort-zone="${kind}"]`).forEach(z => {
    zones[z.dataset.zoneId || ''] = [...z.querySelectorAll(`:scope > [data-sort-kind="${kind}"]`)].map(x => x.dataset.sortId);
  });
  onSortDone(kind, zones);
}
document.addEventListener('pointerup', dragEnd);
document.addEventListener('pointercancel', dragEnd);
document.addEventListener('click', ev => { if (drag.justDropped) { ev.stopPropagation(); ev.preventDefault(); } }, true);
document.addEventListener('contextmenu', ev => { if (drag.el) ev.preventDefault(); });

async function onSortDone(kind, zones) {
  if (kind.startsWith('tk-')) { if (zones[''] && state.dEditing && state.dEditing.lists) state.dEditing.lists[kind.slice(3)] = zones['']; return; }   // 编辑演出里的名字：点“保存”才写入
  try {
    if (kind === 'nb') {
      const ids = zones[''] || [];
      const changed = ids.map((id, i) => ({ ...nbById(id), order: i })).filter(n => n.id);
      await Store.putMany('notebooks', changed);
      changed.forEach(n => Object.assign(nbById(n.id), n));
    } else if (kind === 'tag') {
      const changed = [];
      let i = 0;
      for (const [gid, ids] of Object.entries(zones)) for (const id of ids) {
        const t = tagById(id);
        if (t) changed.push({ ...t, groupId: gid, order: i++ });
      }
      await Store.putMany('tags', changed);
      changed.forEach(t => Object.assign(tagById(t.id), t));
    } else if (kind === 'tgroup') {
      const ids = zones[''] || [];
      await savePrefs({ tagGroups: ids.map(id => tagGroups().find(g => g.id === id)).filter(Boolean) });
    } else if (kind === 'dgroup') {
      const order = zones[''] || [], cats = dayCats(), at = c => { const i = order.indexOf(c.name); return i < 0 ? Infinity : i; };
      await savePrefs({ dayCats: cats.sort((a, b) => at(a) - at(b)) });
    } else if (LIVE_EDIT[kind]) {
      await savePrefs({ [LIVE_EDIT[kind].order]: zones[''] || [] });
    }
  } catch (err) { toast('没能保存新的顺序，可能是网络断了'); }
  render();
}

/* 照片、录音的临时链接（缓存 20 小时） */
async function fileURL(kind, id) {
  const key = kind + ':' + id;
  const hit = state.urls.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  let url = '';
  if (kind === 'p' && Drafts.local.has(id)) { try { url = await Drafts.getFile(id); } catch (err) { /* 再去云端找 */ } }   // 草稿里的照片：本机有就用本机的
  if (!url) try { url = await (kind === 'p' ? Store.photoURL(id) : Store.mediaURL(id)); }
  catch (err) { console.warn('文件读取失败', key, err); }
  if (url) state.urls.set(key, { url, until: Date.now() + 20 * 3600 * 1000 });
  return url;
}
function hydrate(root) {
  root.querySelectorAll('img[data-photo]').forEach(async el => { el.src = await fileURL('p', el.dataset.photo); });
  root.querySelectorAll('audio[data-media]').forEach(async el => { el.src = await fileURL('m', el.dataset.media); });
}

/* 照片：长边缩到 1600px、JPEG 压缩，一张通常 200–400KB */
function compressImage(file, max = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * s), h = Math.round(img.height * s);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`读不了“${file.name}”。如果是 iPhone 的 HEIC 照片，请用 Safari 打开，或者先导出成 JPG。`)); };
    img.src = url;
  });
}

/* ---------- 筛选：日记本 × 标签 × 搜索（× 某一天） ---------- */
function baseFiltered() {
  const q = state.query.trim().toLowerCase().replace(/^#/, '');
  return state.entries.filter(e => {
    if (state.notebook && e.notebookId !== state.notebook) return false;
    if (state.tagSel.length && !state.tagSel.every(t => e.tags.includes(t))) return false;
    if (q) {
      const hay = (e.title + '\n' + e.body + '\n' + e.tags.map(tagName).join(' ') + '\n' + e.links.map(l => l.title + ' ' + l.url).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
function filtered() {
  const list = baseFiltered();
  return state.view === 'timeline' && state.day ? list.filter(e => e.date.slice(0, 10) === state.day) : list;
}

/* ---------- 统计 ---------- */
function runsOf(keys, step) {
  const runs = [];
  for (const k of keys) {
    const last = runs[runs.length - 1];
    if (last && keyToUTC(k) - keyToUTC(last.end) === step * 86400000) { last.end = k; last.len++; }
    else runs.push({ start: k, end: k, len: 1 });
  }
  return runs;
}
function computeStats() {
  const all = state.entries;
  const days = [...new Set(all.map(e => e.date.slice(0, 10)))].sort();
  const weeks = [...new Set(days.map(weekStart))].sort();
  const dayRuns = runsOf(days, 1), weekRuns = runsOf(weeks, 7);
  const today = todayKey(), thisWeek = weekStart(today);
  const lastDay = dayRuns[dayRuns.length - 1], lastWeek = weekRuns[weekRuns.length - 1];
  const longest = runs => runs.reduce((b, r) => (!b || r.len > b.len ? r : b), null);
  return {
    current: lastDay && (lastDay.end === today || lastDay.end === addDays(today, -1)) ? lastDay : null,
    longestDay: longest(dayRuns),
    currentWeek: lastWeek && (lastWeek.end === thisWeek || lastWeek.end === addDays(thisWeek, -7)) ? lastWeek : null,
    longestWeek: longest(weekRuns),
    years: [...new Set(all.map(e => e.date.slice(0, 4)))].sort().reverse(),
  };
}
function periodStats(year) {
  const list = year === 'all' ? state.entries : state.entries.filter(e => e.date.startsWith(year));
  const monthKey = todayKey().slice(0, 7);
  return {
    count: list.length,
    days: new Set(list.map(e => e.date.slice(0, 10))).size,
    words: list.reduce((s, e) => s + countWords(e.title + ' ' + e.body), 0),
    photos: list.reduce((s, e) => s + e.photos.length, 0),
    audios: list.reduce((s, e) => s + e.audios.length, 0),
    links: list.reduce((s, e) => s + e.links.length, 0),
    thisMonth: state.entries.filter(e => e.date.startsWith(monthKey)).length,
    list,
  };
}
const fmtWords = n => n >= 10000 ? (n / 10000).toFixed(1) + '万' : String(n);

/* ---------- 渲染：侧栏 ---------- */
function renderCalendar() {
  const [y, m] = state.calMonth.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const daysIn = new Date(y, m, 0).getDate();
  const has = new Set(baseFiltered().map(e => e.date.slice(0, 10)));
  const today = todayKey();
  const sel = state.page !== 'journal' ? null : state.view === 'timeline' ? state.day : state.anchor;
  const emo = state.calEmoji ? eventsInMonth(state.calMonth) : new Map();   // 打开时，有时间轴日子的那天显示 emoji
  let cells = ['一', '二', '三', '四', '五', '六', '日'].map(w => `<span class="wd" aria-hidden="true">${w}</span>`).join('');
  cells += '<span></span>'.repeat(lead);
  for (let d = 1; d <= daysIn; d++) {
    const k = `${y}-${pad(m)}-${pad(d)}`;
    const cls = ['cal-day', has.has(k) && 'has', k === today && 'is-today', k === sel && 'sel', k > today && 'dim'].filter(Boolean).join(' ');
    const ev = (emo.get(k) || []).find(a => a.emoji);
    cells += `<button type="button" class="${cls}${ev ? ' emo' : ''}" data-day="${k}" aria-label="${m}月${d}日${has.has(k) ? '，有日记' : ''}${ev ? '，' + esc(annName(ev)) : ''}"${ev ? ` title="${esc(annName(ev))}"` : ''}>${ev ? esc(ev.emoji) : d}</button>`;
  }
  $('#mini-cal').innerHTML = `<div class="cal-head"><button type="button" data-cal="-1" aria-label="上个月">‹</button><span>${y} · ${MONTH_CN[m - 1]}</span><button type="button" data-cal="1" aria-label="下个月">›</button></div><div class="cal-grid">${cells}</div><button type="button" class="link-btn cal-emoji-toggle" id="cal-emoji">${state.calEmoji ? '隐藏' : '显示'} emoji</button>`;
}

const annTagIds = a => annTags(a).map(t => t.id);
// 标签列表：editing = false 是侧栏（可以搜索、分组可以收起），true 是“编辑标签”窗口（可以拖动、点了改名）
function tagListHTML(editing) {
  const days = !editing && state.section === 'days', sel = days ? state.dtags : state.tagSel;   // 手记和时间轴共用一套标签，各数各的、各选各的
  const counts = days ? axisTagCounts() : tagCounts();
  if (editing) state.days.forEach(a => annTagIds(a).forEach(id => counts.set(id, (counts.get(id) || 0) + 1)));
  const tags = sortedTags();
  if (!tags.length) return '<li><p class="muted">在正文里写 #标签，就会出现在这里。</p></li>';
  const q = editing ? '' : state.tagQuery.trim().toLowerCase();
  let shown = editing ? tags : tags.filter(t => counts.get(t.id) || sel.includes(t.id));
  if (q) shown = shown.filter(t => t.name.toLowerCase().includes(q));
  if (q && !shown.length) return '<li><p class="muted">没有找到这个标签。</p></li>';
  const tagBtn = t => {
    if (editing) return `<li data-sort-kind="tag" data-sort-id="${t.id}"><button type="button" data-tagedit="${t.id}" title="点一下改名、删除或换分组；按住拖动排序">${esc(t.name)}<span class="n">（${counts.get(t.id) || 0}）</span></button></li>`;
    const on = sel.includes(t.id);
    return `<li><button type="button" data-tag="${t.id}" aria-pressed="${on}" title="${on ? '再点一次取消' : days ? '只看有这个标签的记录' : '只看有这个标签的日记'}">${esc(t.name)}<span class="n">（${counts.get(t.id) || 0}）</span></button></li>`;
  };
  const cloud = (gid, items) => `<ul class="nav cloud"${editing ? ` data-sort-zone="tag" data-zone-id="${gid}"` : ''}>${items.map(tagBtn).join('')}${editing && !items.length ? '<li class="sort-tail"><span class="muted">拖标签到这里</span></li>' : ''}</ul>`;
  const loose = shown.filter(t => !groupOfTag(t));
  let html = loose.length || editing ? `<li class="tg-block tg-loose">${cloud('', loose)}</li>` : '';
  const groupsHTML = tagGroups().map(g => {
    const items = shown.filter(t => groupOfTag(t) === g.id);
    if (!items.length && !editing) return '';
    if (editing) return `<li class="tg-block" data-sort-kind="tgroup" data-sort-id="${g.id}"><p class="tg-name"><span class="drag-handle" title="拖动给分组排序" aria-hidden="true">⠿</span><button type="button" data-tgedit="${g.id}" title="改名或删除分组">${esc(g.name)}</button></p>${cloud(g.id, items)}</li>`;
    const shut = !q && state.tgShut.has(g.id);   // 搜索时全部展开
    return `<li class="tg-block${shut ? ' shut' : ''}"><p class="tg-name"><button type="button" class="tg-toggle" data-tgtoggle="${g.id}" aria-expanded="${!shut}" title="${shut ? '展开' : '收起'}">${esc(g.name)}</button></p>${shut ? '' : cloud(g.id, items)}</li>`;
  }).join('');
  html += editing ? `<li><ul class="nav tg-list" data-sort-zone="tgroup" data-zone-id="">${groupsHTML}</ul></li>` : groupsHTML;
  if (editing) html += '<li class="hint"><button type="button" class="link-btn" id="add-tgroup">＋ 新建分组</button></li>';
  return html;
}
// “编辑标签”窗口：像写日记一样浮在上面，空间大一点
// kind：'tag' 手记的标签；'lcat' / 'ltag' 现场的分类 / 标签（没有分组）
function openTagEditor(kind = 'tag') {
  closeMPanel();
  state.editTags = kind;
  const live = LIVE_EDIT[kind];
  $('#editor').innerHTML = `<div class="sheet tag-sheet" role="dialog" aria-modal="true" aria-labelledby="te-h">
    <div class="te-bar"><h3 id="te-h">编辑${kind === 'dcat' ? '时间轴的分类' : live ? '现场的' + live.label : '标签'}</h3><button type="button" class="btn" id="te-done" title="Esc">完成</button></div>
    <p class="muted">${kind === 'dcat' ? '点分类可以改名、换颜色、删除，改成已有的名字就是合并；按住拖动可以排序。' : live ? `点${live.label}可以改名、删除，改成已有的名字就是合并；按住拖动可以排序。`
      : '点标签可以改名、删除或换分组；按住标签拖动可以排序，拖进别的分组；拖分组名前的 ⠿ 给分组排序。'}</p>
    <ul class="nav tag-groups editing" id="tag-edit-list"></ul>
  </div>`;
  $('#editor').hidden = false;
  renderSide();
}
function closeTagEditor() {
  state.editTags = false;
  $('#editor').hidden = true;
  $('#editor').innerHTML = '';
  renderSide();
}
function renderSide() {
  bookDays = null;
  $('#side').classList.toggle('days-mode', state.section === 'days');
  $('#side').classList.toggle('live-mode', state.section === 'live');
  document.querySelectorAll('[data-section]').forEach(b => b.setAttribute('aria-current', String(b.dataset.section === state.section)));
  renderCalendar();

  // 电脑侧栏：点“视图 / 日记本 / 标签”收起或展开（手机面板里始终展开）
  document.querySelectorAll('[data-collapse]').forEach(b => {
    const shut = state.collapsed.has(b.dataset.collapse) !== (b.dataset.collapseDefault === 'shut');
    document.getElementById(b.dataset.collapse).classList.toggle('collapsed', shut);
    b.setAttribute('aria-expanded', String(!shut));
    b.title = shut ? '展开' : '收起';
  });

  const nDays = axisItems().length;   // 和时间轴列表一致：只数已经过去的
  $('#dview-list').innerHTML = DVIEWS.filter(v => v.id !== 'cal').map(v =>   // 电脑上日历直接放在侧栏，不单独成页
    `<li><button type="button" data-dview="${v.id}" aria-current="${state.section === 'days' && state.dview === v.id}"><span>${v.label}</span>${v.id === 'list' ? `<span class="n">${nDays}</span>` : ''}</button></li>`).join('');
  if (state.section === 'days') renderDaysSideCal();
  document.querySelectorAll('#dbar [data-dview]').forEach(b => b.setAttribute('aria-current', String(state.dview === b.dataset.dview)));
  $('#lview-list').innerHTML = LVIEWS.map(v =>
    `<li><button type="button" data-lview="${v.id}" aria-current="${state.section === 'live' && state.lview === v.id}"><span>${v.label}</span>${v.id === 'list' ? `<span class="n">${state.shows.length}</span>` : ''}</button></li>`).join('');
  document.querySelectorAll('#lbar [data-lview]').forEach(b => b.setAttribute('aria-current', String(state.lview === b.dataset.lview)));
  // 现场：列表 / 卡片 + 分类（分类可以多选）
  const inList = state.section === 'live' && state.lview === 'list';
  $('#lmode-list').innerHTML = [['list', '列表'], ['card', '卡片'], ['poster', '海报']].map(([id, label]) =>
    `<li><button type="button" data-lmode="${id}" aria-current="${inList && state.lmode === id}"><span>${label}</span></button></li>`).join('');
  const cats = liveCounts('lcat');
  $('#lcat-list').innerHTML = cats.length ? [['', '全部', state.shows.length], ...cats.map(([c, n]) => [c, c, n])].map(([c, label, n]) =>
    `<li><button type="button" data-lcat="${esc(c)}" aria-current="${inList && (c ? state.lcats.includes(c) : !state.lcats.length)}"><span>${esc(label)}</span><span class="n">${n}</span></button></li>`).join('') : '';
  $('#sec-lcats').hidden = !cats.length;
  // 标签：可以多选，要同时有（和手记的标签一样排成一片）
  const ltags = liveCounts('ltag');
  $('#ltag-list').innerHTML = ltags.map(([g, n]) => { const on = inList && state.ltags.includes(g);
    return `<li><button type="button" data-ltag="${esc(g)}" aria-pressed="${on}" title="${on ? '再点一次取消' : '只看有这个标签的演出'}">${esc(g)}<span class="n">（${n}）</span></button></li>`; }).join('');
  $('#sec-ltags').hidden = !ltags.length;
  const ls = $('#live-search');
  if (document.activeElement !== ls) ls.value = state.lquery;

  $('#views').innerHTML = VIEWS.map(v =>
    `<li><button type="button" data-view="${v.id}" aria-current="${state.page === 'journal' && state.view === v.id}"><span>${v.label}</span></button></li>`).join('')
    + `<li><button type="button" data-page="drafts" aria-current="${state.page === 'drafts'}"><span>草稿箱</span>${state.drafts.length ? `<span class="n">${state.drafts.length}</span>` : ''}</button></li>`;

  // 日记本
  const nbCount = new Map();
  const inDays = state.section === 'days', nbSel = inDays ? state.dbook : state.notebook, axis = inDays ? axisItems() : [];   // 手记和时间轴共用一套日记本，各数各的、各选各的
  if (inDays) axis.forEach(a => { const b = bookOf(a); nbCount.set(b, (nbCount.get(b) || 0) + 1); });
  else state.entries.forEach(e => nbCount.set(e.notebookId, (nbCount.get(e.notebookId) || 0) + 1));
  const nbs = sortedNotebooks();
  let nbHTML;
  const defNb = nbById(state.prefs.defaultNotebook) ? state.prefs.defaultNotebook : '';
  if (state.editNotebooks) {
    // 编辑：拖左边的把手排序；“设为默认”= 打开网站时先显示这一本，新日记也默认放进这一本
    nbHTML = nbs.map(n => `<li class="edit-row" data-sort-kind="nb" data-sort-id="${n.id}">
      <span class="drag-handle" title="拖动排序" aria-hidden="true">⠿</span>
      <label class="sr-only" for="nb-name-${n.id}">日记本名称</label>
      <input id="nb-name-${n.id}" data-nbrename="${n.id}" value="${esc(n.name)}">
      ${n.id === defNb ? `<button type="button" class="nb-def on" data-nbdef="" title="再点一次取消">默认</button>`
        : `<button type="button" class="nb-def" data-nbdef="${n.id}" title="新记的都放进这一本；打开手记时先显示这一本">设为默认</button>`}
      <button type="button" data-delnb="${n.id}" ${nbs.length < 2 ? 'disabled title="至少要保留一个日记本"' : ''} aria-label="删除日记本 ${esc(n.name)}">删除</button></li>`).join('');
  } else {
    nbHTML = `<li><button type="button" data-nb="" aria-current="${!nbSel}"><span>所有</span><span class="n">${inDays ? axis.length : state.entries.length}</span></button></li>`
      + nbs.map(n => `<li><button type="button" data-nb="${n.id}" aria-current="${nbSel === n.id}"><span>${esc(n.name)}${n.id === defNb ? '<span class="def-mark">默认</span>' : ''}</span><span class="n">${nbCount.get(n.id) || 0}</span></button></li>`).join('');
  }
  if (state.addingNotebook) nbHTML += `<li class="edit-row"><label class="sr-only" for="new-nb">新日记本名称</label><input id="new-nb" placeholder="新日记本名称，回车确定" autocomplete="off"></li>`;
  $('#notebook-list').innerHTML = nbHTML;
  if (state.editNotebooks) { $('#notebook-list').dataset.sortZone = 'nb'; $('#notebook-list').dataset.zoneId = ''; }
  else delete $('#notebook-list').dataset.sortZone;
  $('#toggle-nb-edit').textContent = state.editNotebooks ? '完成' : '编辑';

  // 标签：侧栏里按分组显示，平时一行排好几个“生活（10）”，可以多选；分组可以点名字收起；上面有搜索框。
  // 编辑（改名 / 删除 / 换分组 / 拖动排序）在单独的窗口里（openTagEditor），用的是同一套列表，只是 editing = true
  const tags = sortedTags();
  $('#tag-list').className = 'nav tag-groups';
  $('#tag-list').innerHTML = tagListHTML(false);
  $('#tag-search').hidden = !tags.length;
  if (state.editTags && $('#tag-edit-list')) $('#tag-edit-list').innerHTML = state.editTags === 'dcat' ? catEditHTML() : LIVE_EDIT[state.editTags] ? liveEditHTML(state.editTags) : tagListHTML(true);
  $('#toggle-tag-edit').hidden = !tags.length;
  $('#clear-tags').hidden = !(state.section === 'days' ? state.dtags : state.tagSel).length;

  // 统计摘要
  const s = computeStats();
  const p = periodStats(String(new Date().getFullYear()));
  const all = periodStats('all');
  $('#stats-summary').innerHTML = `
    <span class="stat"><b>${s.current ? s.current.len : 0}</b><span>连续天数</span></span>
    <span class="stat"><b>${p.count}</b><span>今年篇数</span></span>
    <span class="stat"><b>${fmtWords(all.words)}</b><span>总字数</span></span>
    <span class="more-link">查看全部统计 →</span>`;

  document.querySelectorAll('[data-mpanel]').forEach(b => b.setAttribute('aria-expanded', String(state.mpanel === b.dataset.mpanel)));
  document.querySelector('[data-page="stats"]').setAttribute('aria-current', String(state.page === 'stats'));
}

/* ---------- 渲染：主区 ---------- */
function contextLabel() {
  const parts = [state.notebook ? (nbById(state.notebook) || {}).name : '所有'];
  if (state.tagSel.length) parts.push(state.tagSel.map(id => '#' + tagName(id)).join(' + '));
  if (state.query.trim()) parts.push(`搜索“${state.query.trim()}”`);
  return parts.join(' · ');
}
function nbBadge(e) {
  if (state.notebook || state.notebooks.length < 2) return '';
  const nb = nbById(e.notebookId);
  return nb ? `<span class="tag nb">#${esc(nb.name)}</span>` : '';
}
function thumbsHTML(e) {
  const photos = e.photos;
  const shown = photos.slice(0, 3);
  if (!shown.length) return '';
  return `<div class="thumbs n${shown.length}">${shown.map((p, i) =>
    `<div class="thumb"><img data-photo="${p}" alt="">${i === 2 && photos.length > 3 ? `<span class="more">+${photos.length - 3}</span>` : ''}</div>`).join('')}</div>`;
}
function attachHTML(e) {
  if (!e.audios.length && !e.links.length) return '';
  const parts = [];
  if (e.audios.length) parts.push(`<span>♪ 录音 ${e.audios.length} 段</span>`);
  e.links.slice(0, 3).forEach(l => parts.push(`<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">↗ ${esc(l.title || domainOf(l.url))}</a>`));
  if (e.links.length > 3) parts.push(`<span>另有 ${e.links.length - 3} 个链接</span>`);
  return `<div class="attach-line">${parts.join('')}</div>`;
}
// 日记下面的浅灰标注：第一个是所在日记本（只在“所有”里显示），后面是这篇的标签
function tagsHTML(e, withNb) {
  const nb = withNb ? nbBadge(e) : '';
  if (!e.tags.length && !nb) return '';
  return `<div class="meta">${nb}${e.tags.map(t => `<span class="tag">#${esc(tagName(t))}</span>`).join('')}</div>`;
}
// 列表预览：去掉正文最后“只有 #标签”的几行（这些标签已经显示在下面的浅灰标注里）。阅读页仍显示全文
function previewText(e) {
  const lines = e.body.trim().split('\n');
  const tagOnly = new RegExp(`^\\s*(#${TAG_CHARS}+\\s*)+$`);
  while (lines.length && (tagOnly.test(lines[lines.length - 1]) || !lines[lines.length - 1].trim())) lines.pop();
  return lines.join('\n').trim();
}
function ariaLabel(e) {
  const d = new Date(e.date);
  return esc(`${e.title || plainText(e.body).slice(0, 20) || '没有文字的日记'}，${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`);
}
function entryHTML(e) {
  const d = new Date(e.date);
  return `<article class="entry" data-id="${e.id}" tabindex="0" aria-label="${ariaLabel(e)}">
    <div class="e-date"><span class="day">${d.getDate()}</span><span class="wk">${WEEK[d.getDay()]}</span><span class="tm">${pad(d.getHours())}:${pad(d.getMinutes())}</span></div>
    <div class="entry-body">
      ${e.title ? `<h4>${esc(e.title)}</h4>` : ''}
      ${previewText(e) ? `<p class="preview">${richText(previewText(e))}</p>` : ''}
      ${thumbsHTML(e)}${attachHTML(e)}${tagsHTML(e, true)}
    </div>
  </article>`;
}
function yearEntryHTML(e) {
  const d = new Date(e.date);
  return `<article class="entry yentry" data-id="${e.id}" tabindex="0" aria-label="${ariaLabel(e)}">
    <div class="y-time"><span>${pad(d.getHours())}:${pad(d.getMinutes())}</span></div>
    ${e.title ? `<h4>${esc(e.title)}</h4>` : ''}
    ${previewText(e) ? `<p class="preview">${richText(previewText(e))}</p>` : ''}
    ${thumbsHTML(e)}${attachHTML(e)}${tagsHTML(e, true)}
  </article>`;
}
const setTitle = (title, sub) => { $('#view-title').innerHTML = `${esc(title)}${sub ? `<span class="count">${esc(sub)}</span>` : ''}`; };

function renderTimeline(list) {
  const tl = $('#timeline');
  $('#banner-slot').innerHTML = draftBar();
  if (state.day) {
    const [y, m, d] = state.day.split('-').map(Number);
    setTitle(`${m}月${d}日`, `${y} · ${contextLabel()} · ${list.length} 篇`);
    $('#banner-slot').innerHTML += `<span class="filter-chip">只看这一天<button type="button" id="clear-day" aria-label="显示全部日记">×</button></span>`;
  } else {
    setTitle(contextLabel(), `时间线 · ${list.length} 篇`);
  }
  if (!list.length) {
    if (state.day) {
      tl.innerHTML = `<div class="empty"><p>这一天没有写日记。</p>${state.day <= todayKey() ? `<button type="button" class="btn ghost" data-write="${state.day}">在这一天写</button>` : ''}</div>`;
    } else {
      tl.innerHTML = state.entries.length
        ? `<div class="empty"><p>没有符合条件的日记。</p><button type="button" class="btn ghost" id="clear-filters">查看所有日记</button></div>`
        : `<div class="empty"><p>还没有日记。</p><button type="button" class="btn" id="empty-new">写第一篇</button></div>`;
    }
    return;
  }
  list.sort((a, b) => b.date.localeCompare(a.date));
  let html = '', current = '';
  for (const e of list) {
    const d = new Date(e.date);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    if (key !== current) {
      if (current) html += '</section>';
      current = key;
      html += `<section><div class="month"><h3>${d.getFullYear()} · ${MONTH_CN[d.getMonth()]}</h3></div>`;
    }
    html += entryHTML(e);
  }
  tl.innerHTML = html + '</section>';
  hydrate(tl);
}

// 三年 / 五年的翻页：前一天、选日期、后一天（手记和时间轴共用）
const dayNavHTML = () => `<div class="daynav">
    <button type="button" data-shift="-1" aria-label="前一天">‹ 前一天</button>
    <label class="sr-only" for="anchor">选择日期</label>
    <input type="date" id="anchor" value="${state.anchor}">
    <button type="button" data-shift="1" aria-label="后一天">后一天 ›</button>
    ${state.anchor !== todayKey() ? '<button type="button" id="to-today">回到今天</button>' : ''}
    <span class="hint">键盘 ← → 翻页</span>
  </div>`;
// 时间轴的三年 / 五年：一年一格，里面是那天的几句话，点开和平时一样
function axisYearsHTML(items, sel, inks, ids) {
  const [ay, am, ad] = state.anchor.split('-').map(Number), today = todayKey();
  return dayNavHTML() + Array.from({ length: state.dyears }, (_, i) => {
    const y = ay - i, key = `${y}-${state.anchor.slice(5)}`, date = new Date(y, am - 1, ad), exists = date.getMonth() === am - 1;
    const list = items.filter(a => a.date === key);
    return `<section class="yrow${key === today ? ' now' : ''}" aria-label="${y}年">
      <div class="y-label"><span class="y">${y}</span>${exists ? `<span class="wk">${WEEK[date.getDay()]}</span>` : ''}</div>
      <div class="y-entries">${!exists ? '<div class="slot-empty">这一年没有 2 月 29 日。</div>' : list.map(a => tlLineHTML(a, sel, inks, ids)).join('')
        || `<div class="slot-empty">${key > today ? '还没到。' : '这一天没有记录。'}${key <= today ? `<button type="button" class="slot-write" data-sayday="${key}">补一句</button>` : ''}</div>`}</div></section>`;
  }).join('');
}
function renderYears(list, view) {
  const [ay, am, ad] = state.anchor.split('-').map(Number);
  const md = state.anchor.slice(5);
  const today = todayKey();
  let shown = 0, html = dayNavHTML();
  for (let i = 0; i < view.years; i++) {
    const y = ay - i;
    const date = new Date(y, am - 1, ad);
    const exists = date.getMonth() === am - 1;   // 2月29日在平年不存在
    const key = `${y}-${md}`;
    const items = exists ? list.filter(e => e.date.slice(0, 10) === key).sort((a, b) => a.date.localeCompare(b.date)) : [];
    shown += items.length;
    let body;
    if (!exists) body = `<div class="slot-empty">这一年没有 2 月 29 日。</div>`;
    else if (items.length) body = items.map(yearEntryHTML).join('');
    else body = `<div class="slot-empty"><span>这一天没有写日记。</span>${key === today ? `<button type="button" class="slot-write" data-write="${key}">现在写</button>` : ''}</div>`;
    html += `<section class="yrow${key === today ? ' now' : ''}" aria-label="${y}年">
      <div class="y-label"><span class="y">${y}</span>${exists ? `<span class="wk">${WEEK[date.getDay()]}</span>` : ''}</div>
      <div class="y-entries">${body}</div></section>`;
  }
  setTitle(`${am}月${ad}日`, `${view.name}日记 · ${contextLabel()} · ${shown} 篇`);
  const tl = $('#timeline');
  tl.innerHTML = html;
  hydrate(tl);
}

function barChart(values, labels, unit = '篇') {
  const W = 640, H = 170, top = 18, bottom = 24, gap = 10;
  const max = Math.max(1, ...values);
  const bw = (W - gap * (values.length - 1)) / values.length;
  const ch = H - top - bottom;
  const bars = values.map((v, i) => {
    const h = v ? Math.max(3, (v / max) * ch) : 2;
    const x = i * (bw + gap), y = top + ch - h;
    return `<rect class="bar${v ? '' : ' zero'}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"/>`
      + (v ? `<text class="val" x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle">${v}</text>` : '')
      + `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${labels[i]}</text>`;
  }).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${labels.map((l, i) => `${l} ${values[i]} ${unit}`).join('，')}"><line class="grid" x1="0" x2="${W}" y1="${top + ch + 0.5}" y2="${top + ch + 0.5}"/>${bars}</svg></div>`;
}

function renderStatsPage() {
  $('#banner-slot').innerHTML = '';
  setTitle('统计', `${state.entries.length} 篇日记`);
  const s = computeStats();
  const years = s.years;
  if (state.statsYear !== 'all' && !years.includes(state.statsYear)) state.statsYear = years[0] || 'all';
  const p = periodStats(state.statsYear);
  const range = r => r ? (r.start === r.end ? shortDate(r.start) : `${shortDate(r.start)} – ${shortDate(r.end)}`) : '还没有';
  const cell = (lab, num, unit, sub, lead) => `<div class="st-cell${lead ? ' lead' : ''}"><div class="lab">${lab}</div><div class="num">${num}<small>${unit}</small></div>${sub ? `<div class="range">${sub}</div>` : ''}</div>`;

  let chart;
  if (state.statsYear === 'all') {
    const ys = [...years].reverse();
    chart = ys.length ? barChart(ys.map(y => state.entries.filter(e => e.date.startsWith(y)).length), ys) : '';
  } else {
    const months = Array(12).fill(0);
    p.list.forEach(e => { months[Number(e.date.slice(5, 7)) - 1]++; });
    chart = barChart(months, months.map((_, i) => `${i + 1}月`));
  }
  const isThisYear = state.statsYear === String(new Date().getFullYear());

  $('#timeline').innerHTML = `
    <button type="button" class="btn ghost back-link" data-page="journal">← 返回手记</button>
    <section class="st-section"><h3>连续记录</h3>
      <div class="st-grid">
        ${cell('当前连续', s.current ? s.current.len : 0, '天', s.current ? `从 ${shortDate(s.current.start)} 开始` : '今天写一篇就开始了', true)}
        ${cell('最长连续', s.longestDay ? s.longestDay.len : 0, '天', range(s.longestDay))}
        ${cell('当前每周连续', s.currentWeek ? s.currentWeek.len : 0, '周', s.currentWeek ? `从 ${shortDate(s.currentWeek.start)} 那周开始` : '这周写一篇就开始了')}
        ${cell('最长每周连续', s.longestWeek ? s.longestWeek.len : 0, '周', s.longestWeek ? `${shortDate(s.longestWeek.start)} 那周起` : '还没有')}
      </div>
    </section>
    <section class="st-section"><h3>数据</h3>
      <div class="yr-tabs" role="group" aria-label="统计范围">
        <button type="button" data-year="all" aria-pressed="${state.statsYear === 'all'}">全部</button>
        ${years.map(y => `<button type="button" data-year="${y}" aria-pressed="${state.statsYear === y}">${y}</button>`).join('')}
      </div>
      ${chart}
      <div class="st-grid">
        ${cell('日记', p.count, '篇', state.statsYear === 'all' ? '全部' : `${state.statsYear} 年`)}
        ${cell('写日记的天数', p.days, '天')}
        ${cell('字数', p.words.toLocaleString('zh-CN'), '字')}
        ${isThisYear ? cell('本月', p.thisMonth, '篇') : ''}
        ${cell('照片', p.photos, '张')}
        ${cell('录音', p.audios, '段')}
        ${cell('链接', p.links, '个')}
      </div>
    </section>`;
}

/* ============================================================
   纪念日 · 倒数日
   ------------------------------------------------------------
   数据：records 表 store = 'anniversaries'，每条一个“日子”：
     { id, title, date: 'YYYY-MM-DD', emoji, group, repeat: 'none' | 'yearly', life, note, createdAt, updatedAt }
     group：分类（文字，比如“英国”）；repeat：每年重复（生日、周年）；life：放进“人生足迹”
   出生日期和预计寿命存在 meta：{ key: 'life', birth: 'YYYY-MM-DD', lifespan: 88 }，生日会自动出现在倒数里。
   天数按“日”算，当天算 0：9月28日 → 11月23日 = 56 天。
   三个页面：今日 / 倒数（电脑上左边列表、右边详情）/ 人生
   ============================================================ */
const DVIEWS = [{ id: 'list', label: '时间轴' }, { id: 'today', label: '今日' }, { id: 'life', label: '人生' }, { id: 'cal', label: '日历' }];
const DAY_MARKS = [30, 50, 100, 200, 300, 500, 1000, 1500, 2000, 3000, 5000, 10000];
const EMOJI_PICKS = ['🎂', '❤️', '🎓', '✈️', '🏠', '📚', '🎵', '🧗', '💼', '🌱', '⭐', '🎉'];
const BDAY_ID = '__birthday';
const WEEK_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const dayDiff = (a, b) => Math.round((keyToUTC(b) - keyToUTC(a)) / 86400000);   // b 比 a 晚几天
const wkOf = k => WEEK[new Date(keyToUTC(k)).getUTCDay()];
const fmtMD = k => { const [, m, d] = k.split('-').map(Number); return `${m}月${d}日 ${wkOf(k)}`; };
const fmtFull = k => `${shortDate(k)} ${wkOf(k)}`;
const fmtSmart = k => k.slice(0, 4) === todayKey().slice(0, 4) ? fmtMD(k) : fmtFull(k);
const fmtN = n => n.toLocaleString('zh-CN');
// 某年没有这一天（2月29日）就用这个月最后一天
const clampDay = (y, m, d) => `${y}-${pad(m)}-${pad(Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate()))}`;
const yearsLater = (k, n) => { const [y, m, d] = k.split('-').map(Number); return clampDay(y + n, m, d); };
function nextYearly(k, from) {
  let n = Math.max(0, Number(from.slice(0, 4)) - Number(k.slice(0, 4)));
  while (yearsLater(k, n) < from) n++;
  return { date: yearsLater(k, n), n };
}
// “3 个月 15 天”
function spanText(from, to) {
  const [y1, m1, d1] = from.split('-').map(Number), [y2, m2, d2] = to.split('-').map(Number);
  let y = y2 - y1, m = m2 - m1, d = d2 - d1;
  if (d < 0) { m--; d += new Date(Date.UTC(y2, m2 - 1, 0)).getUTCDate(); }
  if (m < 0) { y--; m += 12; }
  return [y && `${y} 年`, m && `${m} 个月`, d && `${d} 天`].filter(Boolean).join(' ') || '0 天';
}
const firstGrapheme = s => {
  if (!s) return '';
  try { return [...new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(s)][0].segment; } catch (e) { return [...s][0]; }
};

/* v0.8：“倒数日”“纪念日”变成两个标记（countdown / memorial），和“放进人生足迹”并列。
   以前的 countMode 不读也不删：没有标记的旧数据按原来的样子补上——
   每年重复的：显示“离下一次”→ 倒数日，显示“已经多少天”→ 纪念日；不重复的：以后的 → 倒数日，过去的 → 纪念日。
   remind：提前几天提醒（null = 不提醒）；remindSeen：已经看过哪一次的提醒（那一次的日期）；
   entries：关联的手记 id。 */
function normalizeAnn(raw) {
  const a = { emoji: '', group: '', repeat: 'none', countMode: 'next', life: false, note: '', remind: null, remindSeen: '', entries: [], ...raw };   // tags 不在这里补：没有这个字段 = 还没整理过，见 titleTagsToField()
  const future = a.date > todayKey();
  if (typeof a.countdown !== 'boolean') a.countdown = a.repeat === 'yearly' ? a.countMode !== 'since' : future;
  if (typeof a.memorial !== 'boolean') a.memorial = a.repeat === 'yearly' ? a.countMode === 'since' : !future;
  return a;
}
function birthdayItem() {
  const L = state.life;
  return L.birth ? { id: BDAY_ID, title: '生日', emoji: '🎂', date: L.birth, repeat: 'yearly', group: '', life: false, note: '', birthday: true,
    countdown: true, memorial: false, remind: L.remind ?? null, remindSeen: L.remindSeen || '', entries: [] } : null;
}
// 时间轴上的全部日子：生日 + 自己记的 + 现场的演出（演出由 showItem() 生成，不另外存）
const allDays = () => { const b = birthdayItem(); return [...(b ? [b] : []), ...state.days, ...state.shows.filter(attended).map(showItem)]; };
const annById = id => allDays().find(a => a.id === id);
// 名称可以有好几行；只能放一行的地方用第一行
// v0.19 的标签写在句子里（#标签），v0.20 起单独存在 tags 里。下面两行只用来整理旧数据，和去掉从手记里挑来的句子末尾的标签
const TAIL_TAGS = new RegExp(`(?:\\s*(?<![A-Za-z0-9_&#/])#${TAG_CHARS}+)+\\s*$`);
function splitTitle(title) {
  const m = (title || '').match(TAIL_TAGS);
  return m && m.index && tagsInText(m[0]).length ? [title.slice(0, m.index).trimEnd(), m[0].trim()] : [title || '', ''];
}
const annTags = a => a.show ? [] : (a.tags || []).map(tagById).filter(Boolean);   // 演出的标签是另一套（文字），不算
const titleHTML = a => { const tags = annTags(a); return `<span class="tl-t">${esc(a.title)}</span>${tags.length ? `<span class="tl-tags"> ${tags.map(t => '#' + esc(t.name)).join(' ')}</span>` : ''}`; };
const annName = a => (a.title || '').split('\n').find(x => x.trim()) || '';
/* ----- 分类和颜色（v0.18）-----
   存在 prefs.dayCats：[{ name, color }]，顺序就是显示顺序；没改过时用下面这一套（Lili 以前写时间轴用的 17 类）。
   已经用过、但不在里面的分类排在后面，没有颜色（和正文同色）。旧的 prefs.dayGroupOrder 只用来给它们排序。 */
const DAY_CATS = [['游戏', '#73bff9'], ['阅读', '#3274b5'], ['影视', '#1e4c7c'], ['天气', '#98faea'], ['生活', '#6be3cf'], ['演出', '#4ca98f'], ['工作', '#306f1d'], ['公益', '#81d652'], ['摄影', '#fdf171'],
  ['创作', '#f2b13e'], ['社交', '#e2792e'], ['美食', '#f19b91'], ['精神', '#da3b26'], ['月经', '#f19ac8'], ['约会', '#eb539f'], ['运动', '#8a2052'], ['第四面墙', '#5e5f5e']].map(([name, color]) => ({ name, color }));
const baseCats = () => { const l = state.prefs.dayCats || DAY_CATS; return l.some(c => c.name === LIVE_GROUP) ? l : [...l, DAY_CATS.find(c => c.name === LIVE_GROUP)]; };
function dayCats() {
  const base = baseCats(), known = new Set(base.map(c => c.name)), order = state.prefs.dayGroupOrder || [];
  const idx = g => { const i = order.indexOf(g); return i < 0 ? Infinity : i; };
  const extra = [...new Set(state.days.map(dayGroupOf))].filter(g => g && !known.has(g)).sort((a, b) => (idx(a) === idx(b) ? 0 : idx(a) - idx(b)) || a.localeCompare(b, 'zh'));
  return [...base, ...extra.map(name => ({ name, color: '' }))];
}
const dayGroups = () => dayCats().map(c => c.name);
// 深色主题里，太深的颜色调亮到看得清；浅色主题用原色
function fitColor(hex) {
  const lum = h => { const [x, y, z] = [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * x + .7152 * y + .0722 * z; };
  const paper = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim();
  if (!HEX_RE.test(paper) || lum(paper) > .3) return hex;
  let c = hex;
  for (let i = 0; i < 12 && (lum(c) + .05) / (lum(paper) + .05) < 4.5; i++) c = '#' + [1, 3, 5].map(k => Math.round(parseInt(c.slice(k, k + 2), 16) * .88 + 255 * .12).toString(16).padStart(2, '0')).join('');
  return c;
}
// { 分类名: ' style="--c:#…"' }，每次渲染算一次
function catInks() {
  return new Map(dayCats().map(c => [c.name, HEX_RE.test(c.color || '') ? ` style="--c:${fitColor(c.color)}"` : '']));
}
function catPicksHTML(cur, attr, extra = '') {
  const inks = catInks();
  return `<div class="cat-row" role="group" aria-label="分类">${[...inks].map(([g, st]) => `<button type="button" ${attr}="${esc(g)}"${extra}${st} aria-pressed="${g === cur}">${esc(g)}</button>`).join('')}</div>`;
}
function catEditHTML() {
  const inks = catInks(), n = new Map();
  allDays().forEach(a => { const g = dayGroupOf(a); n.set(g, (n.get(g) || 0) + 1); });
  return `<li class="tg-block"><ul class="nav cloud cat-edit" data-sort-zone="dgroup" data-zone-id="">${[...inks].map(([g, st]) =>
    `<li data-sort-kind="dgroup" data-sort-id="${esc(g)}"><button type="button" data-catitem="${esc(g)}"${st}>${esc(g)}<span class="n">（${n.get(g) || 0}）</span></button></li>`).join('')}</ul></li>
    <li class="hint"><button type="button" class="link-btn" id="add-dcat">＋ 新建分类</button></li>`;
}
function catDialog(name) {
  const cat = dayCats().find(c => c.name === name) || { name: '', color: '#2d3f66' }, live = name === LIVE_GROUP;
  const box = $('#confirm');
  box.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dc-l">
    <label class="dialog-label" id="dc-l" for="dc-name">${live ? '现场的演出都在这一类，名字不能改' : '分类的名字'}</label>
    <input id="dc-name" class="dialog-input" value="${esc(cat.name)}" autocomplete="off" ${live ? 'disabled' : ''}>
    <label class="dialog-label" for="dc-color">颜色</label>
    <input type="color" id="dc-color" class="dc-color" value="${HEX_RE.test(cat.color || '') ? cat.color : '#77736a'}">
    ${name && !live ? `<p class="af-hint">这其实是一个阶段或地方，不是一类事？<button type="button" class="text-btn" id="dc-book">改成日记本</button></p>` : ''}
    <div class="row">${name && !live ? '<button type="button" class="text-btn danger" id="dc-del">删除这个分类</button>' : ''}<span class="grow"></span>
      <button type="button" class="btn ghost" id="dc-no">取消</button><button type="button" class="btn" id="dc-yes">保存</button></div></div>`;
  box.hidden = false;
  const close = () => { box.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', onKey, true); };
  const onKey = ev => {
    if (ev.key === 'Escape') { ev.stopPropagation(); close(); }
    if (ev.key === 'Enter' && ev.target.id === 'dc-name' && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); $('#dc-yes').click(); }
  };
  document.addEventListener('keydown', onKey, true);
  if (!live) $('#dc-name').focus();
  $('#dc-no').onclick = close;
  box.onclick = ev => { if (ev.target === box) close(); };
  $('#dc-yes').onclick = async () => {
    const to = live ? name : $('#dc-name').value.trim().replace(/^#/, ''), color = $('#dc-color').value;
    if (!to) { toast('写一个名字吧'); return; }
    close();
    const same = to !== name && dayGroups().includes(to);
    if (same && !name) { toast('已经有同名的分类了'); return; }
    if (same && !await askConfirm(`已经有分类“${to}”了。要把“${name}”合并进去吗？合并后不能自动分开。`, '合并', false)) return;
    await changeCat(name, to, color, same);
  };
  if ($('#dc-book')) $('#dc-book').onclick = () => { close(); catToBook(name); };
  if ($('#dc-del')) $('#dc-del').onclick = async () => {
    close();
    const n = state.days.filter(a => dayGroupOf(a) === name).length;
    if (await askConfirm(`删除分类“${name}”？${n ? `用它的 ${n} 条会保留，变成没有分类。` : ''}`, '删除分类')) await changeCat(name, '');
  };
}
// 把一个分类变成日记本（v1.1，为“英国”做的）：那些话归进同名的日记本（没有就新建），分类删掉。先存日记本，再改那些话，最后删分类
async function catToBook(name) {
  const list = state.days.filter(a => dayGroupOf(a) === name), old = state.notebooks.find(n => n.name === name);
  if (!await askConfirm(`把“${name}”从分类改成日记本？${list.length} 句话会归进${old ? '已有的' : '新建的'}日记本“${name}”，然后删掉这个分类。这些话会变成没有分类、没有颜色，之后可以再给它们选。`, '改成日记本', false)) return;
  try {
    let nb = old;
    if (!nb) { nb = { id: uid(), name, order: Math.max(0, ...state.notebooks.map(n => n.order ?? 0)) + 1, createdAt: new Date().toISOString() }; await Store.put('notebooks', nb); state.notebooks.push(nb); }
    const days = list.map(a => ({ ...a, notebookId: nb.id, group: '' }));
    if (days.length) await Store.putMany('anniversaries', days);
    days.forEach(a => { state.days[state.days.findIndex(x => x.id === a.id)] = a; });
    await changeCat(name, '');
    toast(`“${name}”现在是日记本了，里面有 ${list.length} 句话`, 5000);
  } catch (err) { toast('没能全部改好，可能是网络断了，请再试一次', 5000); render(); }
}
// 改名 / 换颜色 / 合并 / 删除（to 为空）/ 新建（name 为空）
async function changeCat(name, to, color = '', merge = false) {
  let cats = dayCats();
  if (!name) cats.push({ name: to, color });
  else if (!to || merge) cats = cats.filter(c => c.name !== name);
  else cats = cats.map(c => c.name === name ? { name: to, color } : c);
  const days = name && to !== name ? state.days.filter(a => dayGroupOf(a) === name).map(a => ({ ...a, group: to })) : [];
  const tags = name && to !== name ? state.tags.filter(t => t.dayGroup === name).map(t => ({ ...t, dayGroup: to })) : [];
  try {
    if (days.length) await Store.putMany('anniversaries', days);
    if (tags.length) await Store.putMany('tags', tags);
    await savePrefs({ dayCats: cats });
  } catch (err) { toast('没能全部改好，可能是网络断了，请再试一次', 5000); try { await loadAll(); } catch (e) { /* 还是连不上：保持原样 */ } render(); return; }
  days.forEach(a => { state.days[state.days.findIndex(x => x.id === a.id)] = a; });
  tags.forEach(t => Object.assign(tagById(t.id), t));
  state.dgroups = state.dgroups.map(g => g === name ? to : g).filter(Boolean);
  if (state.say.group === name) { state.say.group = to; writePref('say', state.say); }
  render();
}

/* ----- 手记在时间轴上（v0.18）-----
   关联了日子 / 演出的手记：那一句后面写（手记）。没有关联的：自己占一行，标签有对应的分类就有颜色，没有就是浅色的 ✎。
   都是显示时算出来的，不另外存。 */
const sentences = text => text.match(/[^。！？!?\n]+[。！？!?]*/g) || [];
const trimEnd = t => t.trim().replace(/。$/, '');
function axisLabel(e) {
  if (e.title) return e.title;
  const line = plainText(previewText(e)).split('\n').find(l => l.trim()) || '';
  return trimEnd(sentences(line)[0] || '').slice(0, 80) || (e.photos.length ? '照片' : '没有文字的手记');
}
function noteGroup(e, names = new Set(dayGroups())) {
  for (const id of e.tags) {
    const t = tagById(id);
    if (!t) continue;
    if (t.dayGroup && names.has(t.dayGroup)) return t.dayGroup;
    if (t.dayGroup === undefined && names.has(t.name)) return t.name;   // 没指定过：和分类同名的标签自动算那一类
  }
  return '';
}
const entryItem = (e, group) => ({ id: 'entry:' + e.id, entry: e.id, title: axisLabel(e), date: e.date.slice(0, 10), group, free: !group, entries: [e.id], createdAt: e.createdAt });
function axisItems() {
  const today = todayKey(), names = new Set(dayGroups());
  const used = new Set([...state.days, ...state.shows.filter(attended)].flatMap(x => x.entries || []));
  const notes = state.entries.filter(e => !used.has(e.id)).map(e => entryItem(e, noteGroup(e, names))).filter(x => !x.free || state.axisNotes);
  return [...allDays(), ...notes].filter(a => a.date <= today)
    .sort((x, y) => y.date.localeCompare(x.date) || !!x.free - !!y.free || (x.createdAt || '').localeCompare(y.createdAt || ''));
}
function axisById(id) {
  if (!String(id).startsWith('entry:')) return annById(id);
  const e = state.entries.find(x => x.id === id.slice(6));
  return e ? entryItem(e, noteGroup(e)) : undefined;
}
/* ----- 日记本 = 人生的一个阶段（v1.1）：手记、时间轴上的话、演出共用 -----
   每一条都一定属于某一本（v1.2）：自己选过的（notebookId）为准；没选过的跟着它关联的手记；
   也没有手记的，看那段日子写的手记在哪一本（日期最近的一篇）。后两种只是显示时算出来的，不改数据，编辑保存后就固定下来。 */
let bookDays = null;   // 算“最近的一篇”用的：[日期, 日记本]，按日期排好；每次刷新页面重新算
function bookNear(day) {
  if (!bookDays) bookDays = state.entries.filter(e => e.source !== 'day-note' && nbById(e.notebookId)).map(e => [e.date.slice(0, 10), e.notebookId]).sort((x, y) => x[0].localeCompare(y[0]));   // 备注转成的手记是程序放的，不拿来参考
  let lo = 0, hi = bookDays.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (bookDays[m][0] < day) lo = m + 1; else hi = m; }
  const after = bookDays[lo], before = bookDays[lo - 1], pick = !after ? before : !before ? after : dayDiff(before[0], day) < dayDiff(day, after[0]) ? before : after;
  return pick ? pick[1] : defaultNotebookId();
}
const bookOf = a => {
  if (a.birthday) return '';   // 生日不算在哪个阶段里
  if (a.notebookId && nbById(a.notebookId)) return a.notebookId;
  const e = linkedEntries(a)[0];
  return e && nbById(e.notebookId) ? e.notebookId : bookNear(a.date.slice(0, 10));
};
// 新记的放进哪一本：正在看的那一本；没有就是默认的那一本，补记以前的日子时看那段日子在哪一本
const currentBook = (day = todayKey()) => state.section === 'days' && nbById(state.dbook) ? state.dbook : day < todayKey() ? bookNear(day) : defaultNotebookId();
const bookOptions = cur => sortedNotebooks().map(n => `<option value="${n.id}"${n.id === cur ? ' selected' : ''}>${esc(n.name)}</option>`).join('');
const bookField = (id, a) => `<label class="dialog-label" for="${id}">日记本（哪个阶段）</label><select id="${id}" class="dialog-input">${bookOptions(bookOf(a))}</select>`;
// 时间轴上每一条有哪些标签：自己写的 + 展开的手记里的。返回 条目 → [tagId]
function axisTagger() {
  const byId = new Map(state.entries.map(e => [e.id, e]));
  return a => [...new Set([...(a.entry ? [] : annTagIds(a)), ...(a.entries || []).flatMap(id => (byId.get(id) || { tags: [] }).tags)])];
}
function axisTagCounts() {
  const of = axisTagger(), n = new Map();
  axisItems().forEach(a => of(a).forEach(id => n.set(id, (n.get(id) || 0) + 1)));
  return n;
}
// 选中的分类和标签都符合才显示
function axisFilter() {
  bookDays = null;
  const of = axisTagger();
  return a => { if (!inDGroups(a) || (state.dbook && bookOf(a) !== state.dbook)) return false; const tags = state.dtags.length ? of(a) : []; return state.dtags.every(t => tags.includes(t)); };
}
const showInAxis = a => { if (!axisFilter()(a)) { state.dgroups = []; state.dtags = []; if (state.dbook && bookOf(a) !== state.dbook) state.dbook = null; } };   // 刚记下 / 要看的这条被筛掉了：清掉筛选
const linkedEntries = a => (a.entries || []).map(id => state.entries.find(e => e.id === id)).filter(Boolean).sort((x, y) => x.date.localeCompare(y.date));

// 一个日子现在的状态：since 已经 N 天 / until 还有 N 天 / next 每年重复的，离下一次还有 N 天
function dayInfo(a, today = todayKey()) {
  const since = dayDiff(a.date, today);
  if (a.repeat === 'yearly' && since > 0 && a.countdown) {   // 标了“倒数日”的每年重复的日子：显示离下一次还有几天
    const nx = nextYearly(a.date, today);
    return { mode: 'next', target: nx.date, days: dayDiff(today, nx.date), since, nth: nx.n };
  }
  if (since >= 0) return { mode: 'since', target: a.date, days: since, since };
  return { mode: 'until', target: a.date, days: -since, since };
}
const nthLabel = (a, n) => a.birthday ? `${n} 岁生日` : `${n} 周年`;
function annSub(a, i) {
  if (i.mode === 'since') return `已经 · 自 ${fmtSmart(a.date)}`;
  if (i.mode === 'next') return `还有 · ${fmtSmart(i.target)} · ${nthLabel(a, i.nth)}`;
  return `还有 · ${fmtSmart(i.target)}`;
}
const numHTML = i => i.days === 0 ? '<span class="big-num">今天</span>' : `<span class="big-num">${fmtN(i.days)}</span><small>天</small>`;

// 时间节点：30 / 50 / 100 天……和每一个周年
function marksOf(a, today) {
  const out = DAY_MARKS.map(n => ({ label: `${n} 天纪念`, date: addDays(a.date, n) }));
  for (let y = 1; y <= 120; y++) out.push({ label: a.birthday ? `${y} 岁` : `${y} 周年`, date: yearsLater(a.date, y) });
  out.sort((x, y) => x.date.localeCompare(y.date));
  return { past: out.filter(m => m.date <= today), future: out.filter(m => m.date > today) };
}
// 列表里那一排小格子：离下一个节点走了多少
function annProgress(a, i, today) {
  if (i.mode === 'since') {
    const m = marksOf(a, today);
    const prev = m.past.length ? m.past[m.past.length - 1].date : a.date, nx = m.future[0];
    return nx ? dayDiff(prev, today) / Math.max(1, dayDiff(prev, nx.date)) : 1;
  }
  if (i.mode === 'next') { const last = yearsLater(a.date, i.nth - 1); return dayDiff(last, today) / Math.max(1, dayDiff(last, i.target)); }
  const from = (a.createdAt || '').slice(0, 10) || today;
  return from >= a.date ? 0 : Math.max(0, dayDiff(from, today)) / dayDiff(from, a.date);
}
const dotsHTML = (frac, n) => {
  const on = Math.round(Math.min(1, Math.max(0, frac)) * n);
  return `<span class="dots" aria-hidden="true">${Array.from({ length: n }, (_, k) => k < on ? '<i class="on"></i>' : '<i></i>').join('')}</span>`;
};

// 年龄（带小数）：每过一个生日加 1
function ageAt(birth, k) {
  const [by, bm, bd] = birth.split('-').map(Number);
  let y = Number(k.slice(0, 4)) - by;
  if (clampDay(by + y, bm, bd) > k) y--;
  const start = clampDay(by + y, bm, bd), end = clampDay(by + y + 1, bm, bd);
  return y + dayDiff(start, k) / dayDiff(start, end);
}

/* ----- 时间轴：列表 + 详情 ----- */
// 只放已经过去（含今天）的日子：同一天的几件事放在同一个日期下面，名称可以有好几行，不显示天数
function tlLineHTML(a, sel, inks, ids) {
  const today = todayKey(), i = a.free || a.entry ? null : dayInfo(a, today);
  const parts = [a.show && '现场', !a.show && a.countdown && '倒数日', a.memorial && '纪念日', !a.show && !a.free && (a.entries || []).some(id => ids.has(id)) && '手记'].filter(Boolean);
  const more = (parts.length ? `（${parts.join(' · ')}）` : '') + (a.date > today ? ` 还有 ${fmtN(i.days)} 天` : '');
  return `<button type="button" class="tl-ev${a.free ? ' free' : ''}" data-ann="${a.id}" aria-current="${a.id === sel}"${isPhone() ? ` aria-expanded="${state.dline === a.id}"` : ''}${inks.get(dayGroupOf(a)) || ''}>${a.free ? '<span aria-label="手记">✎ </span>' : ''}${a.free ? `<span class="tl-t">${esc(a.title)}</span>` : titleHTML(a)}${more ? `<i>${more}</i>` : ''}</button>${state.dline === a.id && isPhone() ? openLineHTML(a) : ''}`;
}
function tlDayHTML(day, items, sel, inks, ids) {
  return `<li class="tl-day"><button type="button" class="tl-date" data-sayday="${day}" title="给这天补一句" aria-label="${fmtFull(day)}，给这天补一句">${day > todayKey() && day.slice(0, 4) !== todayKey().slice(0, 4) ? day : day.slice(5)}</button>${items.map(a => tlLineHTML(a, sel, inks, ids)).join('')}</li>`;
}
// 手机：点一条，内容就在它下面展开（v1.0），不换页。最后有“收起”，回到这一条
function openLineHTML(a) {
  const linked = linkedEntries(a), btn = (attr, id, label, cls = '') => `<button type="button" ${attr}="${id}"${cls}>${label}</button>`;
  let html, acts = '';
  if (a.show) html = showDetailHTML(showById(a.show), 'inline');
  else if (a.entry) html = linked.map(e => entryBlockHTML(e, a.title) + axisBlockHTML(e)).join('');
  else {
    const c = isPlainLine(a) ? null : countHTML(a);
    html = (c ? c.grid + c.big : '') + (linked.length ? linked.map(e => entryBlockHTML(e, annName(a))).join('') : a.birthday ? '' : lineActsHTML(a)) + (c ? c.marks : sinceHTML(a));
    if (a.birthday) acts = '<button type="button" id="ann-edit">改出生日期</button>';
    else if (linked.length) acts = btn('data-lineedit', a.id, '编辑这一句') + btn('data-linedel', a.id, '删除这一句', ' class="del"');
  }
  return `<div class="tl-open" data-open="${a.id}">${html}<div class="tl-btns">${acts}${btn('data-lineshut', a.id, '收起 ↑')}</div></div>`;
}
// 展开 / 收起：上面原来展开的会收起来，页面会跳，所以把点的那一条留在原来的位置
function toggleLine(id, open = state.dline !== id) {
  const row = () => document.querySelector(`.tl-ev[data-ann="${CSS.escape(id)}"]`), top = row() ? row().getBoundingClientRect().top : 0;
  state.dline = open ? id : null; state.dsel = id; state.dAllMarks = false;
  renderMain();
  if (row()) setMainScroll(Math.max(0, mainScroll() + row().getBoundingClientRect().top - Math.max(top, 60)));   // 60：从底下点“收起”时，这一条停在顶部栏下面
}
// 点开一句话：换分类、展开写、编辑、删除
function lineActsHTML(a, full = true) {
  return `<div class="tl-acts">${catPicksHTML(dayGroupOf(a), 'data-linecat', ` data-id="${a.id}"`)}
    <div class="tl-btns"><button type="button" data-linewrite="${a.id}">展开写成手记</button>${full ? `<button type="button" data-lineedit="${a.id}">编辑</button><button type="button" class="del" data-linedel="${a.id}">删除</button>` : ''}</div></div>`;
}
async function putLine(a) {
  const n = { ...a, updatedAt: new Date().toISOString() };
  try { await inTime(Store.put('anniversaries', n)); } catch (err) { toast('没能保存，可能是网络断了，请再试一次', 5000); return false; }
  const i = state.days.findIndex(x => x.id === a.id);
  if (i >= 0) state.days[i] = n; else state.days.push(n);
  return true;
}
async function removeLine(a) {
  try { await inTime(Store.del('anniversaries', a.id)); } catch (err) { toast('没能删除，可能是网络断了，请稍后再试。', 5000); return false; }
  state.days = state.days.filter(x => x.id !== a.id);
  if (state.dsel === a.id) { state.dsel = null; state.dopen = false; }
  return true;
}
// 展开写：这句话当标题，写完自动连回这一句
const dayTime = day => day === todayKey() ? undefined : day + 'T21:00';
function writeFrom(a) {
  openEditor({ ...newEntry(dayTime(a.date)), title: annName(a), notebookId: bookOf(a) }, true, false, null, { anns: [a.id] });
}

/* ----- 记一句：输入框在时间轴列表上（电脑在列表上面，手机固定在底部）。内容边打边存在本机 ----- */
function renderSay() {
  const on = state.section === 'days' && state.dview === 'list' && !state.dopen, box = $('#say');
  box.hidden = !on;
  document.body.classList.toggle('has-say', on);
  if (!on) return;
  if (state.say.group && !dayGroups().includes(state.say.group)) state.say.group = '';
  const input = $('#say-text');
  if (input.value !== state.say.text) input.value = state.say.text;
  input.setAttribute('style', (catInks().get(state.say.group) || '').replace(/^ style="|"$/g, ''));
  $('#say-date').value = sayDay();
  const sb = $('#say-book'), book = nbById(state.say.book) ? state.say.book : currentBook(sayDay());
  sb.hidden = state.notebooks.length < 2;
  sb.innerHTML = bookOptions(book);
  $('#say-cats').innerHTML = catPicksHTML(state.say.group, 'data-saycat');
  $('#say-note').textContent = state.say.text.trim() ? '把这句展开写' : '写一篇手记';
}
// 没自己选过日期：今天；三年 / 五年里是正在看的那一天
const sayDay = () => state.say.date || (state.dyears && state.anchor < todayKey() ? state.anchor : todayKey());
const setSay = patch => { Object.assign(state.say, patch); writePref('say', state.say); renderSay(); };
const openSay = open => { $('#say-more').hidden = !open; };
let saying = false;
async function saveSay() {
  const title = state.say.text.trim(), date = sayDay(), today = todayKey();
  if (!title) { $('#say-text').focus(); return null; }
  if (saying) return null;
  saying = true;
  if (!state.say.id) setSay({ id: uid() });   // 没收到回音再点一次：还是同一条，不会变成两条
  const a = newAnn({ id: state.say.id, title, date, notebookId: $('#say-book').value, group: state.say.group, life: false, countdown: date > today });
  const ok = await putLine(a);
  saying = false;
  if (!ok) return null;
  setSay({ text: state.say.text.trim() === title ? '' : state.say.text, date: '', id: '', book: null });
  showInAxis(a);
  state.dsel = a.id;
  if (date > today) { state.dfuture = true; toast('已记下，在最上面的“以后”里', 4000); }
  return state.days.find(x => x.id === a.id);
}
async function submitSay() {
  const a = await saveSay();
  if (!a) return;
  render();
  const el = document.querySelector(`[data-ann="${a.id}"]`);
  if (el) el.scrollIntoView({ block: 'center' });
  $('#say-text').focus({ preventScroll: true });
}
// 手机键盘弹出来时，把输入框推到键盘上面
if (window.visualViewport) {
  const fit = () => {
    const vv = window.visualViewport, h = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', (vv.scale === 1 && h > 80 ? Math.round(h) : 0) + 'px');
  };
  window.visualViewport.addEventListener('resize', fit);
  window.visualViewport.addEventListener('scroll', fit);
}

// 一格一格的时间：格子太多时自动换成每格一周 / 一个月 / 一年
const UNITS = [[1, '一天'], [7, '一周'], [30.4375, '一个月'], [365.25, '一年']];
function gridHTML(a, i, today) {
  const COLS = 14, MAX = 140;
  const span = Math.max(1, i.days);       // 格子数和天数一致：已经 107 天 = 107 格，最后一格是今天
  const [size, unit] = UNITS.find(u => Math.ceil(span / u[0]) <= MAX) || UNITS[3];
  const n = Math.ceil(span / size);
  let cells = '', cap;
  if (i.mode === 'since') {
    const total = Math.ceil(n / COLS) * COLS + COLS;     // 多留一排空格：接下来的日子
    for (let k = 0; k < total; k++) {
      if (k >= n) { cells += '<i></i>'; continue; }
      const op = n > 1 ? (0.35 + 0.65 * k / (n - 1)).toFixed(2) : 1;
      cells += `<i class="on${k === n - 1 ? ' now' : ''}" style="opacity:${op}"></i>`;
    }
    cap = [`${shortDate(a.date)}`, '今天', `每格${unit} · 已走 ${fmtN(n)} 格`];
  } else {
    const total = Math.ceil(n / COLS) * COLS;
    for (let k = 0; k < total; k++) cells += k >= n ? '<i class="pad"></i>' : `<i class="${k === 0 ? 'now' : k === n - 1 ? 'goal' : ''}"></i>`;
    cap = ['今天', shortDate(i.target), `每格${unit} · 还有 ${fmtN(n)} 格`];
  }
  return `<div class="d-grid" aria-hidden="true">${cells}</div>
    <div class="d-cap"><span>${cap[0]}</span><span>${cap[1]}</span></div><p class="d-cap-note">${cap[2]}</p>`;
}
function marksHTML(a, today) {
  const m = marksOf(a, today);
  if (!m.past.length && !m.future.length) return '';
  const past = state.dAllMarks ? m.past : m.past.slice(-2);
  const future = m.future.slice(0, state.dAllMarks ? 8 : 3);
  const row = (k, cls, sub) => `<li class="mark ${cls}"><span class="mk-dot" aria-hidden="true"></span><span><b>${esc(k.label)}</b><span class="ann-sub">${fmtSmart(k.date)} · ${sub}</span></span></li>`;
  return `<section class="marks">
    <div class="td-row"><p class="d-label">时间节点</p>${m.past.length > 2 ? `<button type="button" class="text-btn" id="toggle-marks">${state.dAllMarks ? '收起' : '显示全部'}</button>` : ''}</div>
    <ol>${past.map(k => row(k, 'done', '已达成')).join('')}${future.map((k, j) => row(k, j === 0 ? 'next' : '', `${fmtN(dayDiff(today, k.date))} 天后`)).join('')}</ol>
  </section>`;
}
const remindLabel = n => n === 0 ? '当天提醒' : `提前 ${n} 天提醒`;
const entryTime = e => `${fmtFull(e.date.slice(0, 10))} ${e.date.slice(11, 16)}`;
const entryLabel = e => (e.title || plainText(e.body).split('\n').find(l => l.trim()) || '没有文字的日记').slice(0, 80);
// 手记的内容：阅读页和时间轴右栏共用。pick：正文变成一句一句，点了就放到时间轴上
function entryInner(e, h = 'h1') {
  const pick = state.pick === e.id, on = new Set(state.days.filter(a => (a.entries || []).includes(e.id)).map(a => a.src).filter(Boolean));
  const body = !e.body.trim() ? '' : pick
    ? `<div class="rd-body">${plainText(previewText(e)).split('\n').map(l => sentences(l).map(t => t.trim()).filter(Boolean).map(t => `<button type="button" class="sent" data-sent="${esc(t)}" data-id="${e.id}" aria-pressed="${on.has(t)}">${esc(t)}</button>`).join('')).join('\n')}</div>`
    : `<div class="rd-body">${richText(e.body.trim(), true)}</div>`;
  return `${e.title ? `<${h} class="rd-title">${esc(e.title)}</${h}>` : ''}${body}
    ${e.photos.length ? `<div class="rd-photos n${Math.min(e.photos.length, 3)}">${e.photos.map(p => `<img data-photo="${p}" data-zoom="1" alt="日记照片">`).join('')}</div>` : ''}
    ${e.audios.length ? `<div class="audio-list">${audiosHTML(e.audios, false)}</div>` : ''}
    ${e.links.length ? `<div class="link-list">${linksHTML(e.links, false)}</div>` : ''}`;
}
// 手记下面的“在时间轴上”：这篇在时间轴上是哪几句，可以上色、从正文里挑句子
function axisBlockHTML(e) {
  const anns = state.days.filter(a => (a.entries || []).includes(e.id)).sort((x, y) => x.date.localeCompare(y.date) || (x.createdAt || '').localeCompare(y.createdAt || ''));
  const onShow = state.shows.some(s => attended(s) && s.entries.includes(e.id)), inks = catInks(), auto = noteGroup(e);
  const row = a => `<div class="ax-row"><button type="button" class="ax-t" data-axopen="${a.id}" aria-expanded="${state.axOpen === a.id}"${inks.get(dayGroupOf(a)) || ''}>${titleHTML(a)}</button>${state.axOpen === a.id
    ? `<div class="tl-acts">${catPicksHTML(dayGroupOf(a), 'data-linecat', ` data-id="${a.id}"`)}<div class="tl-btns"><button type="button" data-lineedit="${a.id}">编辑</button><button type="button" data-goann="${a.id}">在时间轴里看</button></div></div>` : ''}</div>`;
  return `<section class="rd-anns ax"><p class="d-label">在时间轴上</p>
    ${anns.map(row).join('')}
    ${!anns.length && !onShow ? `<p class="ax-t"${inks.get(auto) || ''}>${auto ? '' : '✎ '}${esc(axisLabel(e))}</p><p class="muted">${auto ? '颜色来自标签。' : ''}选一个分类，它就是那天的一件事：</p>${catPicksHTML(auto, 'data-promote', ` data-id="${e.id}"`)}` : ''}
    ${e.body.trim() ? `<button type="button" class="btn ghost small" data-pickfrom="${e.id}">${state.pick === e.id ? '挑好了' : '从正文里挑几句'}</button>` : ''}
    ${state.pick === e.id ? '<p class="muted">点正文里的句子，每句是时间轴上的一条；再点一次取消。</p>' : ''}
  </section>`;
}
// 手记标题和那句话一样时不重复显示
const entryBlockHTML = (e, line = '') => `<section class="d-note-full reader"><div class="td-row"><p class="d-label">${entryTime(e)}</p><span><button type="button" class="text-btn" data-openentry="${e.id}">单独打开</button><button type="button" class="text-btn" data-editentry="${e.id}">编辑手记</button></span></div>${entryInner(e.title && e.title.trim() === line.trim() ? { ...e, title: '' } : e, 'h4')}</section>`;
// 右栏里只看一篇没有对应事件的手记（电脑）
const entryDetailHTML = e => `<article class="d-detail" aria-label="${ariaLabel(e)}">${entryBlockHTML(e)}${axisBlockHTML(e)}</article>`;
// 一句话的详情：没有倒数日 / 纪念日这些标记的，先看内容和手记，天数和时间节点收起来
const isPlainLine = a => !a.birthday && !a.countdown && !a.memorial && !a.life && a.repeat !== 'yearly';
// 普通的一句话：天数收在最下面，点开才看
function sinceHTML(a) {
  const today = todayKey(), i = dayInfo(a, today);
  return i.mode === 'since' && i.days ? `<details class="d-days" ${state.dAllMarks ? 'open' : ''}><summary>已经 ${fmtN(i.days)} 天</summary>${gridHTML(a, i, today)}${marksHTML(a, today)}</details>` : '';
}
// 倒数日、纪念日、人生足迹、生日：格子、大数字、说明都直接显示（Lili 要的，不要收起来）；手记接在后面，再是时间节点
function countHTML(a) {
  const today = todayKey(), i = dayInfo(a, today), lines = [];
  if (i.mode === 'since') {
    const nx = marksOf(a, today).future[0];
    if (nx) lines.push(`再 ${fmtN(dayDiff(today, nx.date))} 天，就满 ${nx.label.replace('纪念', '')}了`);
    if (i.days >= 31) lines.push(`也就是 ${spanText(a.date, today)}`);
    lines.push(`${fmtFull(a.date)} 起`);
    if (a.repeat === 'yearly') { const nx2 = nextYearly(a.date, addDays(today, 1)); lines.push(`下一次 ${fmtSmart(nx2.date)} · ${nthLabel(a, nx2.n)} · 还有 ${fmtN(dayDiff(today, nx2.date))} 天`); }
  } else if (i.mode === 'next') {
    lines.push(`${fmtFull(i.target)} · ${nthLabel(a, i.nth)}`);
    lines.push(`从 ${fmtFull(a.date)} 起，已经 ${fmtN(i.since)} 天`);
  } else {
    lines.push(fmtFull(a.date));
    if (i.days >= 31) lines.push(`也就是 ${spanText(today, a.date)}以后`);
  }
  const tags = [a.group && '#' + dayGroupOf(a), a.countdown && '倒数日', a.memorial && '纪念日', a.life && '人生足迹', a.repeat === 'yearly' && '每年重复',
    a.remind != null && remindLabel(a.remind)].filter(Boolean);
  return { grid: gridHTML(a, i, today),
    big: `${tags.length ? `<p class="d-meta">${esc(tags.join(' · '))}</p>` : ''}
    <div class="d-big"><span class="pre">${i.days === 0 ? '' : i.mode === 'since' ? '已经' : '还有'}</span>${numHTML(i)}</div>
    <div class="d-lines">${lines.map(l => `<p>${esc(l)}</p>`).join('')}</div>`,
    marks: i.mode !== 'until' ? marksHTML(a, today) : '' };
}
// 一件事的详情。手记都直接显示全文，和普通的一句话一样
function annDetailHTML(a) {
  const linked = linkedEntries(a), book = nbById(bookOf(a)), c = isPlainLine(a) ? null : countHTML(a);
  return `<article class="d-detail" aria-label="${esc(annName(a))}">
    ${isPhone() ? '<button type="button" class="btn ghost back-link" id="ann-back">← 返回</button>' : ''}
    ${c ? c.grid : ''}
    ${c && !book ? '' : `<p class="d-label${c ? ' d-after' : ''}">${fmtFull(a.date)}${book ? ' · ' + esc(book.name) : ''}</p>`}
    <div class="d-head ln-head">${a.emoji ? `<span class="ann-emoji" aria-hidden="true">${esc(a.emoji)}</span>` : ''}<h3${catInks().get(dayGroupOf(a)) || ''}>${titleHTML(a)}</h3><button type="button" class="btn" id="ann-edit">${a.birthday ? '改出生日期' : '编辑'}</button></div>
    ${c ? c.big : ''}
    ${a.note ? `<p class="d-note">${esc(a.note)}</p>` : ''}
    ${linked.length ? linked.map(e => entryBlockHTML(e, annName(a))).join('') : a.birthday ? '' : lineActsHTML(a, false)}
    ${c ? c.marks : sinceHTML(a)}
  </article>`;
}
// 时间轴最上面的“以后”（v1.2.1）：还没到的日子和演出，加上每年重复的下一次；近的在前，平时只放 3 个
function futureHTML(pass, sel, inks, ids) {
  const today = todayKey();
  const list = allDays().filter(pass).map(a => ({ a, i: dayInfo(a, today) })).filter(x => x.i.mode !== 'since' && x.i.days > 0).sort((x, y) => x.i.days - y.i.days);
  if (!list.length) return '';
  const shown = state.dfuture ? list : list.slice(0, 3);
  return `<h3 class="tl-year tl-future">以后</h3><ol class="tl">${shown.map(({ a, i }) => i.mode === 'until' ? tlDayHTML(a.date, [a], sel, inks, ids)
    // 每年重复的：本身在过去的那一年里，这里只提醒下一次，点了跳过去看
    : `<li class="tl-day"><span class="tl-date">${i.target.slice(0, 4) === today.slice(0, 4) ? i.target.slice(5) : i.target}</span><button type="button" class="tl-ev" data-goann="${a.id}"${inks.get(dayGroupOf(a)) || ''}>${titleHTML(a)}<i>（${nthLabel(a, i.nth)}） 还有 ${fmtN(i.days)} 天</i></button></li>`).join('')}</ol>
    ${list.length > 3 ? `<p class="tl-tools"><button type="button" class="link-btn" id="more-future">${state.dfuture ? '只看最近 3 个' : `还有 ${list.length - 3} 个`}</button></p>` : ''}`;
}
function renderDList() {
  const groups = dayGroups(), inks = catInks();
  state.dgroups = state.dgroups.filter(g => groups.includes(g));
  const pass = axisFilter(), gone = axisItems().filter(pass);
  const book = nbById(state.dbook), years = state.dyears, md = state.anchor.slice(5);
  const name = [...(book ? [book.name] : []), ...state.dgroups, ...state.dtags.map(id => '#' + tagName(id))].join(' + ');
  const shown = years ? gone.filter(a => a.date.slice(5) === md && +state.anchor.slice(0, 4) - +a.date.slice(0, 4) >= 0 && +state.anchor.slice(0, 4) - +a.date.slice(0, 4) < years) : gone;
  const ym = d => `${+d.slice(0, 4)}年${+d.slice(5, 7)}月`, from = gone.length && ym(gone[gone.length - 1].date), to = gone.length && ym(gone[0].date);
  if (years) setTitle(`${+md.slice(0, 2)}月${+md.slice(3)}日`, `${years === 3 ? '三' : '五'}年 · ${name || '全部'} · ${shown.length} 条`);
  else setTitle(name || '时间轴', book && gone.length ? `${from === to ? from : `${from} – ${to}`} · ${gone.length} 条` : `${gone.length} 条`);   // 一个阶段：写出从什么时候到什么时候
  // 从“今日”点进来的以后的日子也能看详情，只是不在列表里
  let sel = axisById(state.dsel);
  if (!sel || !pass(sel) || (years && !shown.includes(sel) && !shown.some(x => x.id === sel.id))) { sel = shown[0] || null; state.dsel = sel ? sel.id : null; }
  const phone = isPhone();
  const detail = a => a.show ? showDetailHTML(showById(a.show), 'days') : a.entry ? entryDetailHTML(state.entries.find(e => e.id === a.entry)) : annDetailHTML(a);
  if (phone && state.dopen && sel) { $('#timeline').innerHTML = detail(sel); return; }
  state.dopen = false;
  // 分类表：可以多选；电脑上按住拖动、手机上长按拖动可以排序
  const spans = `<div class="tl-span" role="group" aria-label="看法">${[[0, '全部日子'], [3, '三年'], [5, '五年']].map(([n, l]) => `<button type="button" data-dyears="${n}" aria-pressed="${years === n}">${l}</button>`).join('')}</div>`;
  const legend = `${spans}<div class="cat-row legend" role="group" aria-label="分类" data-sort-zone="dgroup" data-zone-id="">
    <button type="button" data-dgroup="" aria-pressed="${!state.dgroups.length}">全部</button>
    ${groups.map(g => `<button type="button" data-dgroup="${esc(g)}" data-sort-kind="dgroup" data-sort-id="${esc(g)}"${inks.get(g)} aria-pressed="${state.dgroups.includes(g)}" title="可以多选；按住拖动排序">${esc(g)}</button>`).join('')}</div>
    <p class="tl-tools"><button type="button" class="link-btn" id="edit-dcats">编辑分类</button><button type="button" class="link-btn" id="axis-notes">${state.axisNotes ? '隐藏' : '显示'}单独的手记 ✎</button></p>`;
  const selId = phone ? null : state.dsel, ids = new Set(state.entries.map(e => e.id));
  let rows = '', year = '';
  if (years) rows = axisYearsHTML(shown, selId, inks, ids);
  else for (let i = 0; i < gone.length;) {
    const day = gone[i].date, items = [];
    while (i < gone.length && gone[i].date === day) items.push(gone[i++]);
    if (day.slice(0, 4) !== year) { year = day.slice(0, 4); rows += `${rows ? '</ol>' : ''}<h3 class="tl-year">${year}</h3><ol class="tl">`; }
    rows += tlDayHTML(day, items, selId, inks, ids);
  }
  const future = years ? '' : futureHTML(pass, selId, inks, ids);
  rows = years ? rows : rows ? future + rows + '</ol>' : future || `<div class="empty"><p>${name ? '没有符合的记录。' : '还没有记下任何事。写一句今天发生了什么吧。'}</p></div>`;
  const listHTML = `<div class="d-list">${legend}${rows}</div>`;
  $('#timeline').innerHTML = phone ? listHTML : `<div class="d-split">${listHTML}<div class="d-side">${sel ? detail(sel) : ''}</div></div>`;
}

/* ----- 今日 ----- */
function smallRowHTML({ a, i }) {
  const n = i.days === 0 ? '今天' : `${i.mode === 'since' ? '已' : '还有'} <b>${fmtN(i.days)}</b> 天`;
  const sub = i.mode === 'since' ? `自 ${fmtSmart(a.date)}` : fmtSmart(i.target);
  return `<button type="button" class="td-item" data-goann="${a.id}">
    <span class="ann-emoji" aria-hidden="true">${esc(a.emoji)}</span>
    <span class="ann-main"><span class="td-title">${esc(annName(a))}</span><span class="ann-sub">${esc(sub)}</span></span>
    <span class="td-n">${n}</span></button>`;
}
function renderDToday() {
  const today = todayKey(), now = new Date();
  const items = allDays().map(a => ({ a, i: dayInfo(a, today) }));
  // 倒数日：标了“倒数日”、还没到（或每年重复的下一次）；纪念日：标了“纪念日”的，显示已经多少天
  const coming = items.filter(x => x.a.countdown && x.i.mode !== 'since').sort((x, y) => x.i.days - y.i.days);
  const memorials = items.filter(x => x.a.memorial)
    .map(x => x.i.mode === 'next' ? { a: x.a, i: { mode: 'since', target: x.a.date, days: x.i.since, since: x.i.since } } : x)
    .sort((x, y) => y.a.date.localeCompare(x.a.date));
  const y = now.getFullYear();
  const frac = (now - new Date(y, 0, 1)) / (new Date(y + 1, 0, 1) - new Date(y, 0, 1));
  const [, m, d] = today.split('-').map(Number);
  const next = coming[0];
  const own = items.filter(x => !x.a.birthday && !x.a.show);
  const sumDays = own.reduce((s, x) => s + Math.max(0, x.i.since), 0);
  // 已陪伴：从记下第一个日子那天算起
  const firstRec = state.days.map(a => (a.createdAt || '').slice(0, 10)).filter(Boolean).sort()[0];
  const thisYear = state.days.filter(a => a.date.startsWith(String(y))).length;
  setTitle('今日', '');
  const sTop = `<section class="td-top">
      ${next ? `<p class="td-hint">离 ${esc(annName(next.a))} ${next.i.days ? `还有 ${fmtN(next.i.days)} 天` : '就是今天'}</p>` : ''}
      <div class="td-date"><span class="big-num">${m}月${d}日</span><span class="td-wk">${WEEK_FULL[now.getDay()]}</span></div>
    </section>`;
  const sYear = `<section>
      <div class="td-row"><p class="d-label">今年已过</p><span class="td-pct">${(frac * 100).toFixed(1)}%</span></div>
      <span title="每格一周">${dotsHTML(frac, 52)}</span>
    </section>`;
  const sNext = `<section>
      <p class="d-label">倒数日</p>
      ${next ? `<button type="button" class="td-next" data-goann="${next.a.id}">
          <span class="ann-main"><span class="td-title"><span class="ann-emoji" aria-hidden="true">${esc(next.a.emoji)}</span>${esc(annName(next.a))}</span>
          <span class="ann-sub">${esc(annSub(next.a, next.i))}</span></span>
          <span class="ann-num">${numHTML(next.i)}</span></button>
          ${coming.slice(1).map(smallRowHTML).join('')}`
        : `<p class="muted">还没有标为“倒数日”的日子。</p>`}
    </section>`;
  const sPast = `<section>
      <p class="d-label">纪念日</p>
      ${memorials.length ? memorials.map(smallRowHTML).join('') : `<p class="muted">还没有标为“纪念日”的日子。<button type="button" class="slot-write" id="ann-new">记一个</button></p>`}
    </section>`;
  const sLedger = `<section class="ledger">
      <p class="d-label">时间账本</p>
      <p class="ledger-lead">记下的日子加起来，已经走过</p>
      <p class="ledger-big"><span class="big-num">${fmtN(sumDays)}</span><small>天</small></p>
      <div class="ledger-row">
        <div><span class="big-num">${thisYear}</span><span class="ann-sub">今年记下的日子</span></div>
        <div><span class="big-num">${state.days.length}</span><span class="ann-sub">一共记着</span></div>
      </div>
      ${firstRec ? `<p class="ledger-note">已陪伴 ${fmtN(Math.max(0, dayDiff(firstRec, today)) + 1)} 天</p>` : ''}
    </section>`;
  // 电脑：左栏 日期 / 今年已过 / 时间账本，右栏 倒数日 / 纪念日。手机：一栏。时间刻度在“人生”页最后
  $('#timeline').innerHTML = isPhone()
    ? `<div class="today"><div class="td-col">${sTop}${sYear}${sNext}${sPast}${sLedger}</div></div>`
    : `<div class="today"><div class="td-col">${sTop}${sYear}${sLedger}</div><div class="td-col">${sNext}${sPast}</div></div>`;
}
// 时间刻度：在世界上逗留了多久 + 今年 / 本月 / 本周过了多少
function timeScaleHTML(now) {
  const today = todayKey();
  const cell = (num, unit) => `<div class="ts-cell"><span class="big-num">${fmtN(num)}</span><span class="ann-sub">${unit}</span></div>`;
  const pulse = (label, start, end) => {
    const pct = Math.round((now - start) / (end - start) * 100);
    const left = dayDiff(today, dayKey(new Date(end - 1))) + 1;
    return `<div class="ts-cell"><span class="ann-sub">${label}</span><span class="ts-pct"><span class="big-num">${pct}</span><small>%</small></span><span class="ann-sub">含今天，剩 ${left} 天</span></div>`;
  };
  const y = now.getFullYear(), m = now.getMonth();
  const wk = new Date(y, m, now.getDate() - (now.getDay() + 6) % 7);
  let stay = `<p class="muted">填写出生日期后，这里会显示你在世界上逗留了多久。<button type="button" class="slot-write" id="life-settings">填写出生日期</button></p>`;
  const b = state.life.birth;
  if (b) {
    const [by, bm, bd] = b.split('-').map(Number);
    const born = new Date(by, bm - 1, bd), ms = now - born, days = dayDiff(b, today);
    const months = (y - by) * 12 + (m + 1 - bm) - (now.getDate() < bd ? 1 : 0);
    stay = `<div class="ts-grid">${cell(Math.floor(ageAt(b, today)), '年')}${cell(months, '月')}${cell(Math.floor(days / 7), '周')}
      ${cell(days, '天')}${cell(Math.floor(ms / 3600000), '时')}${cell(Math.floor(ms / 60000), '分')}</div>`;
  }
  return `<section class="tscale">
      <p class="d-label">时间刻度</p>
      <p class="ts-h">逗留了</p>${stay}
      <p class="ts-h">时间脉搏</p>
      <div class="ts-grid">${pulse('今年', new Date(y, 0, 1), new Date(y + 1, 0, 1))}${pulse('本月', new Date(y, m, 1), new Date(y, m + 1, 1))}${pulse('本周', wk, new Date(wk.getFullYear(), wk.getMonth(), wk.getDate() + 7))}</div>
    </section>`;
}

/* ----- 人生：每个点是一个月，一行两年 ----- */
function lifeDotsHTML(birth, span, age, sel, events) {
  const total = span * 12, nowM = Math.floor(age * 12);
  const ev = new Map();
  for (const e of events) {
    if (e.date < birth) continue;
    const mi = Math.floor(ageAt(birth, e.date) * 12);
    if (mi >= 0 && mi < total && !ev.has(mi)) ev.set(mi, e);
  }
  let s = '';
  for (let mi = 0; mi < total; mi++) {
    const yr = Math.floor(mi / 12);
    const cls = [mi < nowM ? 'past' : mi === nowM ? 'now' : '', yr === sel && 'sel'].filter(Boolean).join(' ');
    const e = ev.get(mi);
    if (e && e.emoji) s += `<span class="ld ev${yr === sel ? ' sel' : ''}" data-lifeage="${yr}" title="${esc(annName(e))} · ${yr} 岁">${esc(e.emoji)}</span>`;
    else s += `<span class="ld ${cls}${e ? ' mark' : ''}" data-lifeage="${yr}" title="${e ? esc(annName(e)) + ' · ' : ''}${yr} 岁${mi === nowM ? ' · 现在' : ''}"></span>`;
  }
  return `<div class="life-dots" role="img" aria-label="从出生到 ${span} 岁，每个点是一个月">${s}</div>`;
}
function renderDLife() {
  setTitle('人生', '');
  const L = state.life;
  if (!L.birth) {
    $('#timeline').innerHTML = `<div class="empty"><p>“人生”页面按出生日期来画：从出生到老，每个点是一个月。</p><button type="button" class="btn" id="life-settings">填写出生日期</button></div>`;
    return;
  }
  const today = todayKey(), span = L.lifespan || 88;
  const age = ageAt(L.birth, today);
  const cur = Math.floor(age);
  const sel = Math.min(span - 1, Math.max(0, state.lifeAge ?? cur));
  const evs = state.days.filter(a => a.life).sort((x, y) => y.date.localeCompare(x.date));
  const inYear = evs.filter(a => a.date >= L.birth && Math.floor(ageAt(L.birth, a.date)) === sel).reverse();
  const nextBday = nextYearly(L.birth, addDays(today, 1));
  const yStart = yearsLater(L.birth, sel), yEnd = addDays(yearsLater(L.birth, sel + 1), -1);
  const ago = a => { const n = dayDiff(a.date, today); return n > 0 ? `${fmtN(n)} 天前` : n === 0 ? '今天' : `还有 ${fmtN(-n)} 天`; };
  let fps = '', year = '';
  for (const a of evs) {
    if (a.date.slice(0, 4) !== year) { year = a.date.slice(0, 4); fps += `<li class="fp-year">${year}</li>`; }
    const ageTxt = a.date >= L.birth ? ` · ${Math.floor(ageAt(L.birth, a.date))} 岁` : '';
    fps += `<li><button type="button" class="fp" data-goann="${a.id}"><span class="ann-emoji" aria-hidden="true">${esc(a.emoji)}</span>
      <span class="ann-main"><span class="td-title">${esc(annName(a))}</span><span class="ann-sub">${shortDate(a.date)}${ageTxt} · ${ago(a)}</span></span></button></li>`;
  }
  // 时间刻度放在“人生”页最后：电脑在左栏最下面，手机在整页最下面
  const phone = isPhone(), sScale = timeScaleHTML(new Date());
  $('#timeline').innerHTML = `<div class="life">
    <div class="life-col">
      <div class="life-head">
        <div><p class="life-pct"><span class="big-num">${(age / span * 100).toFixed(1)}%</span></p>
          <p class="ann-sub">人生第 ${cur + 1} 年 · 已走过 ${fmtN(dayDiff(L.birth, today))} 天</p></div>
        <button type="button" class="text-btn" id="life-settings">设置</button>
      </div>
      ${lifeDotsHTML(L.birth, span, age, sel, evs)}
      <div class="td-row life-foot"><span>${Math.floor(age * 12) + 1} / ${span * 12} 个月</span><span>每个点是一个月 · 点一下看那一年</span></div>
      <section class="life-year">
        <div class="td-row"><h3>${sel} 岁这一年</h3><span class="life-nav">
          <button type="button" class="text-btn" data-lifeage="${sel - 1}" ${sel <= 0 ? 'disabled' : ''} aria-label="前一年">‹</button>
          ${sel !== cur ? `<button type="button" class="text-btn" data-lifeage="${cur}">回到今年</button>` : ''}
          <button type="button" class="text-btn" data-lifeage="${sel + 1}" ${sel >= span - 1 ? 'disabled' : ''} aria-label="后一年">›</button></span></div>
        <p class="ann-sub">${shortDate(yStart)} – ${shortDate(yEnd)}${sel === cur ? ' · 就是现在' : ''}</p>
        ${inYear.length ? `<ul class="fp-list">${inYear.map(a => `<li><button type="button" class="fp" data-goann="${a.id}"><span class="ann-emoji" aria-hidden="true">${esc(a.emoji)}</span><span class="ann-main"><span class="td-title">${esc(annName(a))}</span><span class="ann-sub">${fmtSmart(a.date)}</span></span></button></li>`).join('')}</ul>`
          : `<p class="muted">这一年还没有记下人生足迹。</p>`}
      </section>
      <section class="life-next"><p class="d-label">下一站</p><p>再过 ${fmtN(dayDiff(today, nextBday.date))} 天，迎来 ${nextBday.n} 岁生日</p></section>
      ${phone ? '' : sScale}
    </div>
    <div class="life-col">
      <div class="td-row"><p class="d-label">人生足迹</p><button type="button" class="text-btn" id="ann-new" data-life="1">＋ 添加</button></div>
      ${evs.length ? `<ol class="fp-list fp-line">${fps}</ol>` : `<p class="muted">新建日子时勾选“放进人生足迹”，重要的事就会出现在这里，也会标在上面的点阵里。</p>`}
      ${phone ? sScale : ''}
    </div>
  </div>`;
}

/* ----- 日历：有日子的那天显示 emoji ----- */
// 某个月里每天有哪些日子（每年重复的也算上，比如生日）
function eventsInMonth(ym) {
  const y = Number(ym.slice(0, 4)), map = new Map();
  for (const a of allDays()) {
    let k = a.date;
    if (a.repeat === 'yearly') { const n = y - Number(a.date.slice(0, 4)); if (n < 0) continue; k = yearsLater(a.date, n); }
    if (k.slice(0, 7) !== ym) continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(a);
  }
  return map;
}
// 电脑侧栏里的小日历：有日子的那天显示 emoji，点一下打开那个日子
function renderDaysSideCal() {
  const ym = state.dcalMonth, [y, m] = ym.split('-').map(Number);
  const evs = eventsInMonth(ym), today = todayKey();
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, daysIn = new Date(y, m, 0).getDate();
  let cells = ['一', '二', '三', '四', '五', '六', '日'].map(w => `<span class="wd" aria-hidden="true">${w}</span>`).join('') + '<span></span>'.repeat(lead);
  for (let d = 1; d <= daysIn; d++) {
    const k = `${ym}-${pad(d)}`, list = evs.get(k) || [];
    const ev = list.find(a => a.emoji);
    const selDay = state.dview === 'list' && state.dsel && (annById(state.dsel) || {}).date;
    const cls = ['cal-day', k === today && 'is-today', k === selDay && 'sel', ev && 'emo', list.length && !ev && 'has', list.length > 1 && 'more'].filter(Boolean).join(' ');
    const names = list.map(annName).join('、');
    cells += `<button type="button" class="${cls}" ${list.length ? `data-dgo="${list[0].id}" title="${esc(names)}"` : 'tabindex="-1"'} aria-label="${m}月${d}日${names ? '：' + esc(names) : ''}">${ev ? esc(ev.emoji) : d}</button>`;
  }
  $('#days-cal').innerHTML = `<div class="cal-head"><button type="button" data-dcal="-1" aria-label="上个月">‹</button><span>${y} · ${MONTH_CN[m - 1]}</span><button type="button" data-dcal="1" aria-label="下个月">›</button></div><div class="cal-grid">${cells}</div>`;
}
function renderDCal() {
  const ym = state.dcalMonth, [y, m] = ym.split('-').map(Number);
  const today = todayKey();
  const evs = eventsInMonth(ym);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, daysIn = new Date(y, m, 0).getDate();
  setTitle(`${y}年${m}月`, '日历');
  let cells = ['一', '二', '三', '四', '五', '六', '日'].map(w => `<span class="ec-wd" aria-hidden="true">${w}</span>`).join('') + '<span></span>'.repeat(lead);
  for (let d = 1; d <= daysIn; d++) {
    const k = `${ym}-${pad(d)}`, list = evs.get(k) || [];
    const first = list[0];
    const cls = ['ec-day', k === today && 'is-today', k === state.dcalDay && 'sel', list.length && !(first && first.emoji) && 'has'].filter(Boolean).join(' ');
    const label = list.length ? `${m}月${d}日：${list.map(annName).join('、')}` : `${m}月${d}日`;
    cells += `<button type="button" class="${cls}" data-dday="${k}" aria-label="${esc(label)}">
      ${first && first.emoji ? `<span class="ec-emoji">${esc(first.emoji)}</span>` : `<span class="ec-num">${d}</span>`}${list.length > 1 ? '<i class="ec-more" aria-hidden="true"></i>' : ''}</button>`;
  }
  // 右边（手机在下面）：选中的那天，没选就列出这个月
  const day = state.dcalDay && state.dcalDay.startsWith(ym) ? state.dcalDay : null;
  const rowOf = a => smallRowHTML({ a, i: dayInfo(a, today) });
  let side;
  if (day) {
    const [, , dd] = day.split('-').map(Number);
    const n = state.entries.filter(e => e.date.slice(0, 10) === day).length;
    const list = evs.get(day) || [];
    side = `<p class="d-label">${m}月${dd}日 ${wkOf(day)}</p>
      ${list.length ? list.map(rowOf).join('') : '<p class="muted">这一天没有记下日子。</p>'}
      <div class="ec-links">${n ? `<button type="button" class="slot-write" data-jday="${day}">这天写了 ${n} 篇手记 →</button>` : ''}
        <button type="button" class="slot-write" id="ann-new" data-date="${day}">在这天记一个日子</button></div>`;
  } else {
    const all = [...evs.entries()].sort((p, q) => p[0].localeCompare(q[0]));
    side = `<p class="d-label">这个月</p>${all.length ? all.map(([, list]) => list.map(rowOf).join('')).join('') : '<p class="muted">这个月没有记下日子。</p>'}`;
  }
  $('#timeline').innerHTML = `<div class="ecal-wrap">
    <div>
      <div class="ec-head"><button type="button" class="text-btn" data-dcal="-1" aria-label="上个月">‹ 上个月</button>
        ${ym !== today.slice(0, 7) ? '<button type="button" class="text-btn" id="dcal-today">回到这个月</button>' : ''}
        <button type="button" class="text-btn" data-dcal="1" aria-label="下个月">下个月 ›</button></div>
      <div class="ec-grid">${cells}</div>
    </div>
    <div class="ec-side">${side}</div>
  </div>`;
}

function renderDays() {
  $('#banner-slot').innerHTML = '';
  if (state.dview === 'today') return renderDToday();
  if (state.dview === 'life') return renderDLife();
  if (state.dview === 'cal') { if (isPhone()) return renderDCal(); state.dview = 'today'; return renderDToday(); }
  return renderDList();
}
function goAnn(id) {
  const a = annById(id);
  if (!a) return;
  state.section = 'days'; state.dview = 'list'; state.dyears = 0; state.dsel = id;
  const inList = isPhone();   // 手机：在列表里原地展开
  state.dopen = false; state.dline = inList ? id : null; state.dscroll = 0;
  if (a.date > todayKey()) state.dfuture = true;
  showInAxis(a);
  state.readFrom = null;
  state.dAllMarks = false;
  closeMPanel(); render(); scrollTop();
  if (inList) { const row = document.querySelector(`.tl-ev[data-ann="${CSS.escape(id)}"]`); if (row) setMainScroll(mainScroll() + row.getBoundingClientRect().top - 60); }
}

/* ----- 新建 / 编辑一个日子（浮在上面的小纸） ----- */
function newAnn(extra = {}) {
  return {
    id: uid(), title: '', date: todayKey(), emoji: '', group: state.dview === 'list' && state.dgroups.length === 1 ? state.dgroups[0] : '',
    repeat: 'none', countdown: false, memorial: false, life: state.dview === 'life', remind: null, remindSeen: '', entries: [], tags: [], note: '', notebookId: currentBook(),
    createdAt: new Date().toISOString(), updatedAt: null, ...extra,
  };
}
const REMIND_OPTS = [['', '不提醒'], ['0', '当天'], ['1', '提前 1 天'], ['3', '提前 3 天'], ['7', '提前 7 天']];
const remindSelect = (id, v) => `<select id="${id}" class="dialog-input">${REMIND_OPTS.map(([k, l]) => `<option value="${k}" ${String(v ?? '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
function openAnnEditor(a, isNew) {
  if (a.birthday) return openLifeSettings();
  if (a.show) return openShowEditor(showById(a.show), false);
  closeMPanel();
  const sel = new Set((a.entries || []).filter(id => state.entries.some(e => e.id === id)));
  state.dEditing = { kind: 'ann', a: { ...a, group: dayGroupOf(a), notebookId: bookOf(a), entries: [...sel] }, isNew, flagsTouched: !isNew, sel, lkDay: a.date, lkDayTouched: false,
    lists: { dtags: annTags(a).map(t => t.name) }, tags0: annTags(a).map(t => t.name).join(' ') };
  $('#editor').innerHTML = `<div class="dialog ann-form" role="dialog" aria-modal="true" aria-label="${isNew ? '记一个日子' : '编辑日子'}">
    <div class="af-top">
      <label class="sr-only" for="af-emoji">图标</label>
      <input id="af-emoji" class="af-emoji" value="${esc(a.emoji)}" placeholder="☺" autocomplete="off">
      <label class="sr-only" for="af-title">内容</label>
      <textarea id="af-title" class="af-title" rows="1" placeholder="发生了什么？可以写好几行">${esc(a.title)}</textarea>
    </div>
    <div class="af-picks" role="group" aria-label="常用图标">${EMOJI_PICKS.map(e => `<button type="button" data-pick="${e}">${e}</button>`).join('')}</div>
    <label class="dialog-label" for="af-date">日期</label>
    <input type="date" id="af-date" class="dialog-input" value="${esc(a.date)}">
    <label class="dialog-label" for="af-group">分类</label>
    <input id="af-group" class="dialog-input" list="af-groups" value="${esc(dayGroupOf(a))}" placeholder="比如：英国、攀岩、DDL" autocomplete="off">
    <datalist id="af-groups">${dayGroups().map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <div id="af-cats">${catPicksHTML(dayGroupOf(a), 'data-afcat')}</div>
    ${tokenField('dtags', '标签')}
    ${bookField('af-book', a)}
    <label class="af-check"><input type="checkbox" id="af-repeat" ${a.repeat === 'yearly' ? 'checked' : ''}> 每年重复</label>
    <div class="af-flags" role="group" aria-label="标记">
      <label class="af-check"><input type="checkbox" id="af-countdown" ${a.countdown ? 'checked' : ''}> 倒数日</label>
      <label class="af-check"><input type="checkbox" id="af-memorial" ${a.memorial ? 'checked' : ''}> 纪念日</label>
      <label class="af-check"><input type="checkbox" id="af-life" ${a.life ? 'checked' : ''}> 放进人生足迹</label>
    </div>
    <p class="af-hint">倒数日、纪念日会出现在“今日”页。</p>
    <label class="dialog-label" for="af-remind">提醒</label>
    ${remindSelect('af-remind', a.remind)}
    <button type="button" class="btn ghost small af-write" id="af-write">写成手记</button>
    <div class="af-links" id="af-links"></div>
    <div class="row">${isNew ? '' : '<button type="button" class="text-btn danger" id="af-del">删除</button>'}<span class="grow"></span>
      <button type="button" class="btn ghost" id="af-cancel">取消</button><button type="button" class="btn" id="af-save" title="⌘↵">保存</button></div>
  </div>`;
  renderAnnLinks();
  $('#editor').hidden = false;
  fitAnnTitle();
  $('#af-title').focus();
}
// 内容框跟着文字变高
function fitAnnTitle() {
  const ta = $('#af-title');
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}
function readAnnForm() {
  finishTokenEdit();   // 正在改的标签也算上
  const r = $('#af-remind').value;
  return {
    ...state.dEditing.a,
    emoji: firstGrapheme($('#af-emoji').value.trim()),
    title: $('#af-title').value.replace(/^\s*\n/, '').trimEnd(),
    date: $('#af-date').value,
    group: $('#af-group').value.trim().replace(/^#/, ''),
    notebookId: $('#af-book').value,
    repeat: $('#af-repeat').checked ? 'yearly' : 'none',
    countdown: $('#af-countdown').checked,
    memorial: $('#af-memorial').checked,
    life: $('#af-life').checked,
    remind: r === '' ? null : Number(r),
    entries: [...state.dEditing.sel],
  };
}
// 标签框里的名字，打了还没按回车的也算
function annTagNames() {
  const ed = state.dEditing, keep = ed.lists.dtags;
  ed.lists.dtags = [...keep];
  addTokens('dtags', $('#tk-in-dtags').value);
  const names = ed.lists.dtags;
  ed.lists.dtags = keep;
  return names;
}
function annDirty() {
  const ed = state.dEditing;
  if (!ed) return false;
  if (ed.kind === 'show') return showDirty();
  if (ed.kind !== 'ann') return false;
  const now = readAnnForm();
  return ['emoji', 'title', 'date', 'group', 'notebookId', 'repeat', 'countdown', 'memorial', 'life', 'remind'].some(k => now[k] !== ed.a[k])
    || annTagNames().join(' ') !== ed.tags0
    || now.entries.length !== ed.a.entries.length || now.entries.some(id => !ed.a.entries.includes(id));
}
function closeAnnEditor() {
  const ed = state.dEditing;
  if (ed && ed.kind === 'show') ed.posterAdded.forEach(p => quietly(() => Store.delPhoto(p)));   // 上传了但没保存的海报
  state.dEditing = null; $('#editor').hidden = true; $('#editor').innerHTML = ''; }
async function cancelAnnEditor() {
  if (annDirty() && !await askConfirm('放弃这次修改？', '放弃')) return;
  closeAnnEditor();
}
async function saveAnn() {
  const ed = state.dEditing;
  if (!ed) return;
  const a = readAnnForm(), names = annTagNames();
  if (!a.title.trim()) { toast('写点内容吧'); $('#af-title').focus(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date)) { toast('请选一个日期'); $('#af-date').focus(); return; }
  a.updatedAt = new Date().toISOString();
  $('#af-save').disabled = true;
  try { a.tags = await ensureTags(names); await Store.put('anniversaries', a); }
  catch (err) {
    $('#af-save').disabled = false;
    toast('没能保存，可能是网络断了。内容还在，联网后再点“保存”。', 6000);
    return;
  }
  const i = state.days.findIndex(x => x.id === a.id);
  if (i >= 0) state.days[i] = a; else state.days.push(a);
  if (ed.fromSay) setSay({ text: '', date: '', id: '', book: null });   // 从“记一句”点“更多”进来的：存好了才清空
  closeAnnEditor();
  if (state.dview === 'list') { state.dsel = a.id; if (a.date > todayKey()) state.dfuture = true; showInAxis(a); }
  render();
  toast(ed.isNew ? '已保存' : '已更新');
  return a;
}
async function deleteAnn() {
  const a = state.dEditing.a;
  if (!await askConfirm(`删除“${annName(a)}”？删除后无法恢复。`, '删除')) return;
  try { await Store.del('anniversaries', a.id); } catch (err) { toast('没能删除，可能是网络断了，请稍后再试。', 5000); return; }
  state.days = state.days.filter(x => x.id !== a.id);
  if (state.dsel === a.id) { state.dsel = null; state.dopen = false; }
  closeAnnEditor();
  render();
  toast('已删除');
}

/* ----- 关联手记：在“记一个日子 / 编辑日子”里勾选哪几篇手记和这个日子放在一起 ----- */
// 默认看这个日子当天的手记，也可以换一天看；已勾选的其他日子的手记列在下面
function renderAnnLinks() {
  const ed = state.dEditing, box = $('#af-links');
  if (!box) return;
  const byDate = (x, y) => x.date.localeCompare(y.date);
  const dayList = state.entries.filter(e => e.date.slice(0, 10) === ed.lkDay).sort(byDate);
  const others = [...ed.sel].map(id => state.entries.find(e => e.id === id)).filter(e => e && e.date.slice(0, 10) !== ed.lkDay).sort(byDate);
  const row = e => `<label class="lk-row"><input type="checkbox" data-lkentry="${e.id}" ${ed.sel.has(e.id) ? 'checked' : ''}>
    <span class="ann-main"><span class="ann-sub">${entryTime(e)}</span><span class="lk-title">${esc(entryLabel(e))}</span></span></label>`;
  // 平时用“写成手记”就好；这里是把以前写好的一篇连过来，所以收起来
  const was = box.querySelector('details'), open = was && was.open;
  box.innerHTML = `<details class="lk-more"${open ? ' open' : ''}><summary>${ed.sel.size ? `手记 · ${ed.sel.size} 篇（换一篇 / 取消）` : '连上一篇已经写好的手记'}</summary>
    <label class="dialog-label" for="lk-day">哪一天的手记</label>
    <input type="date" id="lk-day" class="dialog-input" value="${ed.lkDay}">
    <div class="lk-list">${dayList.length ? dayList.map(row).join('') : '<p class="muted">这一天没有手记。</p>'}</div>
    ${others.length ? `<p class="dialog-label lk-other">已关联的其他日子的手记</p><div class="lk-list">${others.map(row).join('')}</div>` : ''}</details>`;
}

/* ----- 提醒：到了提醒的日子，打开网站先看到 ----- */
// 这一次提醒的是哪一天（每年重复的看下一次）；不用提醒就返回 null
function remindTarget(a, today) {
  if (a.remind == null) return null;
  const target = a.repeat === 'yearly' ? nextYearly(a.date, today).date : a.date;
  if (target < today || dayDiff(today, target) > a.remind || a.remindSeen === target) return null;
  return target;
}
function showReminders() {
  const today = todayKey();
  const due = allDays().map(a => ({ a, target: remindTarget(a, today) })).filter(x => x.target).sort((x, y) => x.target.localeCompare(y.target));
  if (!due.length || !$('#confirm').hidden) return;
  const box = $('#confirm');
  box.innerHTML = `<div class="dialog remind-box" role="alertdialog" aria-modal="true" aria-labelledby="rm-h">
    <p class="d-label" id="rm-h">提醒</p>
    ${due.map(({ a, target }) => {
      const n = dayDiff(today, target);
      const nth = a.repeat === 'yearly' ? ' · ' + nthLabel(a, nextYearly(a.date, today).n) : '';
      return `<button type="button" class="td-item" data-rmgo="${a.id}"><span class="ann-emoji" aria-hidden="true">${esc(a.emoji)}</span>
        <span class="ann-main"><span class="td-title">${esc(annName(a))}</span><span class="ann-sub">${fmtFull(target)}${nth}</span></span>
        <span class="td-n">${n ? `还有 <b>${n}</b> 天` : '就是今天'}</span></button>`;
    }).join('')}
    <div class="row"><button type="button" class="btn" id="rm-ok">知道了</button></div></div>`;
  box.hidden = false;
  $('#rm-ok').focus();
  const close = () => { box.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', onKey, true); };
  const onKey = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };   // Esc：先关掉，下次打开还会提醒
  document.addEventListener('keydown', onKey, true);
  $('#rm-ok').onclick = () => { close(); markRemindersSeen(due); };
  box.querySelectorAll('[data-rmgo]').forEach(b => { b.onclick = () => { close(); markRemindersSeen(due); goAnn(b.dataset.rmgo); }; });
}
// 记下“这一次已经看过了”（存在数据库里，换手机也不会再弹）
async function markRemindersSeen(due) {
  const anns = [];
  let life = null;
  for (const { a, target } of due) {
    if (a.birthday) life = { ...state.life, remindSeen: target };
    else { const x = state.days.find(d => d.id === a.id); if (x) anns.push({ ...x, remindSeen: target }); }
  }
  try {
    if (anns.length) await Store.putMany('anniversaries', anns);
    if (life) await Store.put('meta', life);
  } catch (err) { toast('没能记下“已看过”，下次打开还会提醒', 4000); return; }
  anns.forEach(n => { state.days[state.days.findIndex(d => d.id === n.id)] = n; });
  if (life) state.life = life;
}
function openLifeSettings() {
  closeMPanel();
  state.dEditing = { kind: 'life' };
  $('#editor').innerHTML = `<div class="dialog ann-form" role="dialog" aria-modal="true" aria-labelledby="lf-h">
    <p id="lf-h">“人生”页面按出生日期来画，生日也会自动出现在倒数里。</p>
    <label class="dialog-label" for="lf-birth">出生日期</label>
    <input type="date" id="lf-birth" class="dialog-input" value="${esc(state.life.birth)}">
    <label class="dialog-label" for="lf-span">这条线画到多少岁</label>
    <input type="number" id="lf-span" class="dialog-input" min="30" max="120" inputmode="numeric" value="${state.life.lifespan || 88}">
    <label class="dialog-label" for="lf-remind">生日提醒</label>
    ${remindSelect('lf-remind', state.life.remind)}
    <div class="row"><span class="grow"></span><button type="button" class="btn ghost" id="af-cancel">取消</button><button type="button" class="btn" id="lf-save">保存</button></div>
  </div>`;
  $('#editor').hidden = false;
  $('#lf-birth').focus();
}
async function saveLife() {
  const birth = $('#lf-birth').value, span = Math.round(Number($('#lf-span').value) || 88);
  if (birth && birth > todayKey()) { toast('出生日期不能晚于今天'); return; }
  if (span < 30 || span > 120) { toast('请填 30 到 120 之间的数字'); return; }
  const r = $('#lf-remind').value;
  const life = { ...state.life, key: 'life', birth, lifespan: span, remind: r === '' ? null : Number(r) };
  try { await Store.put('meta', life); } catch (err) { toast('没能保存，可能是网络断了。', 5000); return; }
  state.life = life;
  state.lifeAge = null;
  closeAnnEditor();
  render();
  toast('已保存');
}

/* ============================================================
   现场 · 看过的演出（v0.12）
   ------------------------------------------------------------
   数据：records 表 store = 'shows'，每条一场：
     { id, date: 'YYYY-MM-DDTHH:MM', name 演出名, work 剧目 / 主题, category 分类, emoji,
       city, venue 剧场, seat 座位号, tags / cast 阵容 / guests 嘉宾 / brands 厂牌 / friends 同行好友: [文字],
       rating 0.5–5（null 没评分）, price 票价, paid 实付, other 其它（数字，null 没填）, currency 货币,
       channel 渠道, duration 分钟（null 按 120 算）, setlist 歌单（一行一首）, note 备注,
       status 状态（'' 正常 / SHOW_STATUS 里的一种：没去成，v0.12.1）, entries 关联的手记 id, createdAt, updatedAt,
       poster 海报（photos 桶里的照片 id，null 没有）, bg / fg 卡片的背景色 / 文字色（'#rrggbb'，'' 跟随配色）（v0.13）,
       bg2 渐变的第二个颜色（v0.13.1，'' = 由 bg 自动配一个） }
   没去成的演出（已取消 / 未赴约 / 延期）留在现场列表里，但不上时间轴、不算进统计。
   海报（v0.13）：和手记照片放在同一个 photos 桶，压缩到长边 1200px。不存票根等其它图片。
   时间轴：每场演出自动出现在时间轴上（showItem()，不复制到 anniversaries）。在时间轴上所有演出都是“现场”一类（v0.16），
   演出自己的分类只在现场板块里用。以后的演出出现在“今日 → 倒数日”。
   两个页面：现场（电脑上左边列表、右边详情）/ 统计
   ============================================================ */
const LVIEWS = [{ id: 'list', label: '现场' }, { id: 'stats', label: '统计' }];
const LIVE_GROUP = '演出';   // 时间轴上演出的分类（v0.18 前叫“现场”，旧数据里的“现场”也算这一类）
const SHOW_EMOJI = '🎭';
const SHOW_PICKS = ['🎭', '🎵', '🎸', '🎤', '🎻', '🎹', '🥁', '🎷', '💃', '🎪', '🎶', '✨'];
const SHOW_LISTS = { tags: '标签', cast: '阵容', guests: '嘉宾', brands: '厂牌', friends: '同行好友' };
const CURRENCIES = ['CNY', 'GBP', 'USD', 'EUR', 'JPY', 'HKD', 'KRW', 'TWD'];
const DEFAULT_MINUTES = 120;
const SHOW_STATUS = { cancelled: '已取消', missed: '未赴约', postponed: '延期' };
const attended = s => !s.status;   // 正常（去了 / 还没到）的演出
const statusTag = s => s.status ? `<span class="lv-status">${SHOW_STATUS[s.status]}</span>` : '';
// 卡片 / 海报视图里没去成的演出：海报上盖一个章（v0.15，代替原来的整张变淡）
const stampHTML = s => s.status ? `<span class="lc-stamp" aria-hidden="true">${SHOW_STATUS[s.status]}</span>` : '';

/* ----- 海报和卡片颜色（v0.13） ----- */
const HEX_RE = /^#[0-9a-f]{6}$/i;
const POSTER_MAX = 1200;   // 海报长边，一张大约 100–200KB
// 文字色没选时：背景（渐变两个颜色的平均）深就用浅字，浅就用深字
const lum = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const autoFg = (bg, bg2 = bg) => (lum(bg) + lum(bg2)) / 2 > 0.25 ? '#262421' : '#f7f4ee';
// 渐变的第二个颜色没选时：色相挪一点，深色变亮一点、浅色变暗一点
function shiftColor(hex) {
  let [h, s, l] = rgbToHsl(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
  l = l < 0.5 ? Math.min(l + 0.14, 0.62) : Math.max(l - 0.1, 0.3);
  return hslToHex((h + 18) % 360, Math.min(s + 0.06, 0.6), l);
}
const showBg2 = s => s.bg2 || (s.bg ? shiftColor(s.bg) : '');
const showFg = s => s.fg || (s.bg ? autoFg(s.bg, showBg2(s)) : '');
const colorStyle = s => s.bg ? ` style="--c-bg:${s.bg};--c-bg2:${showBg2(s)};--c-fg:${showFg(s)}"` : '';
// 从海报里取卡片的渐变色：上半部分一个、下半部分一个。缩成 40×40，按颜色分组，取最多（鲜艳的多算一点）的一组，再调得柔和一点
function posterColors(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const n = 40, c = document.createElement('canvas');
      c.width = n; c.height = n;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, n, n);
      try { ctx.getImageData(0, 0, 1, 1); } catch (err) { resolve(null); return; }   // 别的网站的图片读不了像素（跨域），这时返回 null
      const main = (y0, y1) => {
        const px = ctx.getImageData(0, y0, n, y1 - y0).data, bins = new Map();
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
          const k = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5), w = 1 + sat * 2;
          const o = bins.get(k) || { w: 0, r: 0, g: 0, b: 0 };
          o.w += w; o.r += r * w; o.g += g * w; o.b += b * w; bins.set(k, o);
        }
        const best = [...bins.values()].sort((x, y) => y.w - x.w)[0];
        let [h, sl, l] = rgbToHsl(best.r / best.w, best.g / best.w, best.b / best.w);
        sl = Math.min(sl, 0.55); l = Math.min(Math.max(l, 0.16), 0.86);
        return hslToHex(h, sl, l);
      };
      const bg = main(0, n / 2), bg2 = main(n / 2, n);
      resolve({ bg, bg2, fg: autoFg(bg, bg2) });
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToHex(h, s, l) {
  const f = k => { const a = s * Math.min(l, 1 - l), t = (k + h / 30) % 12; return l - a * Math.max(-1, Math.min(t - 3, 9 - t, 1)); };
  return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}
const ICON = {
  date: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  place: '<path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  cast: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.8 3.6-6 7-6s6.2 2.2 7 6"/>',
  price: '<circle cx="12" cy="12" r="8.5"/><path d="M9 7.5l3 4 3-4M8.5 12.5h7M8.5 15.5h7M12 11.5V18"/>',
  seat: '<path d="M4 7h16v3.5a1.5 1.5 0 0 0 0 3V17H4v-3.5a1.5 1.5 0 0 0 0-3zM14 7v10"/>',
};
const icon = k => `<svg class="lc-i" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

function normalizeShow(raw) {
  const s = { name: '', work: '', category: '', emoji: '', city: '', venue: '', seat: '', rating: null, price: null, paid: null, other: null,
    currency: 'CNY', channel: '', duration: null, setlist: '', note: '', status: '', ...raw };
  if (!SHOW_STATUS[s.status]) s.status = '';
  if (!s.poster) s.poster = null;
  ['bg', 'bg2', 'fg'].forEach(k => { if (!HEX_RE.test(s[k] || '')) s[k] = ''; });
  Object.keys(SHOW_LISTS).forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
  if (!Array.isArray(s.entries)) s.entries = [];
  if (!/^\d{4}-\d{2}-\d{2}/.test(s.date || '')) s.date = todayKey() + 'T19:30';
  if (s.date.length === 10) s.date += 'T00:00';
  return s;
}
const showById = id => state.shows.find(s => s.id === id);
const showDay = s => s.date.slice(0, 10);
const showName = s => s.name || s.work || '没有名字的演出';
const showPlace = s => [s.city, showName(s)].filter(Boolean).join(' · ');
const showWhen = s => `${showDay(s)} ${s.date.slice(11, 16)} ${wkOf(showDay(s))}`;
const showPaid = s => s.paid ?? s.price ?? 0;
const fmtMoney = n => (Math.round(n * 100) / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sortedShows = () => [...state.shows].sort((x, y) => y.date.localeCompare(x.date) || (y.createdAt || '').localeCompare(x.createdAt || ''));
const agoText = (k, today = todayKey()) => { const n = dayDiff(k, today); return n === 0 ? '今天' : n > 0 ? `${fmtN(n)} 天前` : `还有 ${fmtN(-n)} 天`; };

// 演出在时间轴上的样子：分类都是“演出”；以后的演出算倒数日
function showItem(s) {
  const k = showDay(s);
  return { id: 'show:' + s.id, show: s.id, title: showName(s), emoji: s.emoji, date: k, group: LIVE_GROUP, repeat: 'none',
    countdown: k > todayKey(), memorial: false, life: false, note: '', remind: null, remindSeen: '', entries: s.entries, notebookId: s.notebookId, createdAt: s.createdAt };
}
// 时间轴上算哪一类：自己记的日子如果用了和现场同名的细分类（比如“音乐剧”），也归到“演出”（只是显示，不改数据）；时间轴自己有的分类不受影响
const dayGroupOf = a => !a.group ? '' : baseCats().some(c => c.name === a.group) ? a.group : a.group === '现场' || state.shows.some(x => x.category === a.group) ? LIVE_GROUP : a.group;
const inDGroups = a => !state.dgroups.length || state.dgroups.includes(dayGroupOf(a));

// 以前填过的值，按用得多少排：输入时提示，免得同一个名字写成两种
function countBy(list, fn) {
  const m = new Map();
  for (const s of list) for (const v of new Set([].concat(fn(s)))) if (v) m.set(v, (m.get(v) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'));
}
/* ----- 现场的分类、标签：排序、改名、合并、删除（v0.16） -----
   它们只是写在每场演出里的文字，顺序存在 prefs 里（名字的数组）；没排过的按场数排在后面 */
const LIVE_EDIT = { lcat: { label: '分类', order: 'showCatOrder', sel: 'lcats' }, ltag: { label: '标签', order: 'showTagOrder', sel: 'ltags' } };
const liveHas = (kind, s, name) => kind === 'lcat' ? s.category === name : s.tags.includes(name);
function liveCounts(kind) {
  const order = state.prefs[LIVE_EDIT[kind].order] || [];
  const idx = g => { const i = order.indexOf(g); return i < 0 ? order.length : i; };
  return countBy(state.shows, s => kind === 'lcat' ? s.category : s.tags).sort((a, b) => idx(a[0]) - idx(b[0]));
}
function liveEditHTML(kind) {
  const { label } = LIVE_EDIT[kind], list = liveCounts(kind);
  if (!list.length) return `<li><p class="muted">还没有${label}。编辑演出时填上，就会出现在这里。</p></li>`;
  return `<li class="tg-block"><ul class="nav cloud" data-sort-zone="${kind}" data-zone-id="">${list.map(([g, n]) =>
    `<li data-sort-kind="${kind}" data-sort-id="${esc(g)}"><button type="button" data-liveitem="${esc(g)}" title="点一下改名或删除；按住拖动排序">${esc(g)}<span class="n">（${n}）</span></button></li>`).join('')}</ul></li>`;
}
async function editLiveItem(kind, name) {
  const { label } = LIVE_EDIT[kind], n = state.shows.filter(s => liveHas(kind, s, name)).length;
  const r = await askText(`${label}“${name}”，用在 ${n} 场演出里。改名：`, name, '保存', `<button type="button" class="text-btn danger" id="tx-del">删除这个${label}</button>`);
  if (!r) return;
  if (r.del) {
    if (await askConfirm(`删除${label}“${name}”？会从 ${n} 场演出里去掉，演出本身不会删除。`, '删除' + label)) await changeLiveItem(kind, name, '');
    return;
  }
  let to = r.replace(/^#/, '').trim();
  if (!to || to === name) return;
  if (kind === 'ltag' && TK_SPLIT.test(to)) { toast('标签名里不能有逗号、顿号或分号'); return; }
  const same = liveCounts(kind).map(e => e[0]).find(g => g !== name && g.toLowerCase() === to.toLowerCase());
  if (same) {
    if (!await askConfirm(`已经有${label}“${same}”了。要把“${name}”的 ${n} 场合并进去吗？合并后不能自动分开。`, '合并', false)) return;
    to = same;
  }
  await changeLiveItem(kind, name, to);
}
// 把所有演出里的 name 换成 to（'' = 去掉）
async function changeLiveItem(kind, name, to) {
  const { label, order, sel } = LIVE_EDIT[kind];
  const swap = list => [...new Set(list.map(g => g === name ? to : g).filter(Boolean))];
  const touched = state.shows.filter(s => liveHas(kind, s, name)).map(s => kind === 'lcat' ? { ...s, category: to } : { ...s, tags: swap(s.tags) });
  // 自己记的日子里用了同名分类、一直显示在“演出”的：记成“演出”，免得改名后又单独冒出来
  const days = kind === 'lcat' ? state.days.filter(a => a.group === name && dayGroupOf(a) === LIVE_GROUP).map(a => ({ ...a, group: LIVE_GROUP })) : [];
  try {
    if (days.length) await Store.putMany('anniversaries', days);
    await Store.putMany('shows', touched);
    if ((state.prefs[order] || []).includes(name)) await savePrefs({ [order]: swap(state.prefs[order]) });
  } catch (err) { toast(`没能全部改好，可能是网络断了，请再试一次`, 5000); try { await loadAll(); } catch (e) { /* 还是连不上：保持原样 */ } render(); return; }
  days.forEach(a => { state.days[state.days.findIndex(x => x.id === a.id)] = a; });
  touched.forEach(s => { state.shows[state.shows.findIndex(x => x.id === s.id)] = s; });
  state[sel] = swap(state[sel]);
  render();
  toast(to ? `${label}已改成“${to}”` : `已删除${label}“${name}”`);
}
const showPool = key => countBy(state.shows, s => s[key]).map(e => e[0]);

/* ----- 列表 + 详情 ----- */
function showText(s) {
  return [s.name, s.work, s.city, s.venue, s.category, s.channel, s.seat, s.note, s.setlist, ...Object.keys(SHOW_LISTS).flatMap(k => s[k])].join('\n').toLowerCase();
}
function filteredShows() {
  const q = state.lquery.trim().toLowerCase();
  return sortedShows().filter(s => (!state.lcats.length || state.lcats.includes(s.category))
    && state.ltags.every(t => s.tags.includes(t)) && (!q || showText(s).includes(q)));
}
function liveRowsHTML(list, selId) {
  if (!list.length) {
    return state.shows.length
      ? `<div class="empty"><p>没有符合条件的演出。</p><button type="button" class="btn ghost" id="lq-clear">清除筛选</button></div>`
      : `<div class="empty"><p>还没有记下任何演出。</p><button type="button" class="btn" id="show-new">记一场</button></div>`;
  }
  const today = todayKey();
  let html = '', year = '';
  for (const s of list) {
    const y = s.date.slice(0, 4), k = showDay(s);
    if (y !== year) { year = y; html += `<p class="lv-year">${y}</p>`; }
    html += `<button type="button" class="lv-row${s.status ? ' off' : k > today ? ' future' : ''}" data-show="${s.id}" aria-current="${s.id === selId}">
      <span class="lv-emoji" aria-hidden="true">${s.emoji ? esc(s.emoji) : '<i class="lv-dot"></i>'}</span>
      <span class="ann-main"><span class="lv-when"><span>${showWhen(s)}</span><span class="lv-ago">${agoText(k, today)}</span>${statusTag(s)}</span>
      <span class="lv-name">${esc(showPlace(s))}</span></span></button>`;
  }
  return html;
}
// 卡片视图：左边海报（没有海报就放 emoji），右边演出名、日期、地点、阵容（各一行）、已过去几天、评分。
// 卡片和海报一样高；票价、座位只在详情里（v0.13.1，Lili 定的）。颜色是这场演出自己的渐变
function cardsHTML(list) {
  if (!list.length) return liveRowsHTML(list);
  const today = todayKey();
  let html = '', year = '';
  for (const s of list) {
    const y = s.date.slice(0, 4), k = showDay(s), n = dayDiff(k, today);
    if (y !== year) { year = y; html += `<p class="lv-year">${y}</p>`; }
    const [, m, d] = k.split('-').map(Number);
    const row = (ic, text) => text ? `<span class="lc-row">${icon(ic)}<span>${text}</span></span>` : '';
    html += `<button type="button" class="lv-card${s.bg ? ' colored' : ''}" data-show="${s.id}"${colorStyle(s)}>
      <span class="lc-poster">${s.poster ? `<img data-photo="${s.poster}" alt="" loading="lazy">` : `<span class="lc-emoji" aria-hidden="true">${esc(s.emoji || SHOW_EMOJI)}</span>`}${stampHTML(s)}</span>
      <span class="lc-body"><span class="lc-name">${esc(showName(s))}</span>
        ${row('date', `${y}年${m}月${d}日 ${wkOf(k)} ${s.date.slice(11, 16)}`)}
        ${row('place', esc([s.city, s.venue].filter(Boolean).join(' ｜ ')))}
        ${row('cast', esc(s.cast.join(', ')))}
        <span class="lc-foot"><span class="lc-ago">${n === 0 ? '就是今天' : n > 0 ? `已过去 ${fmtN(n)} 天` : `还有 ${fmtN(-n)} 天`}</span>${s.rating ? starsHTML(s.rating) : ''}</span>
      </span></button>`;
  }
  return html;
}
// 海报视图（v0.15）：只放海报，按年份分组；没有海报的用这场的颜色做底，放 emoji 和名字
function postersHTML(list) {
  if (!list.length) return liveRowsHTML(list);
  let html = '', year = '';
  for (const s of list) {
    const y = s.date.slice(0, 4);
    if (y !== year) { year = y; html += `<p class="lv-year">${y}</p>`; }
    const name = esc(showName(s)), label = `${name} · ${showWhen(s)}${s.status ? ' · ' + SHOW_STATUS[s.status] : ''}`;
    html += `<button type="button" class="lv-pcard${s.poster ? '' : ' lp-none'}${s.bg ? ' colored' : ''}" data-show="${s.id}" title="${label}" aria-label="${label}"${colorStyle(s)}>
      ${s.poster ? `<img data-photo="${s.poster}" alt="" loading="lazy">` : `<span class="lc-emoji" aria-hidden="true">${esc(s.emoji || SHOW_EMOJI)}</span><span class="lp-name">${name}</span>`}${stampHTML(s)}</button>`;
  }
  return html;
}
const liveListHTML = list => state.lmode === 'card' ? cardsHTML(list) : state.lmode === 'poster' ? postersHTML(list) : liveRowsHTML(list, isPhone() ? null : state.lsel);
function setLiveTitle(list) {
  const parts = [...state.lcats, ...state.ltags.map(t => '#' + t)];
  setTitle(parts.length ? parts.join(' + ') : '现场', `${list.length} 场`);
}
// 搜索时只换列表，不动输入框（不然打字会断）
function updateLiveRows() {
  const list = filteredShows();
  setLiveTitle(list);
  if ($('#live-rows')) { $('#live-rows').innerHTML = liveListHTML(list); hydrate($('#live-rows')); }
}
function renderLList() {
  const cats = showPool('category'), tags = showPool('tags');
  state.lcats = state.lcats.filter(c => cats.includes(c));
  state.ltags = state.ltags.filter(t => tags.includes(t));
  const list = filteredShows();
  let sel = showById(state.lsel);
  if (!sel || !list.includes(sel)) { sel = list.find(s => showDay(s) <= todayKey()) || list[0] || null; state.lsel = sel ? sel.id : null; }   // 默认看最近看过的一场
  setLiveTitle(list);
  const phone = isPhone(), card = state.lmode !== 'list';   // 卡片、海报视图一样：铺满，详情单独一页
  if ((phone || card) && state.lopen && sel) { $('#timeline').innerHTML = showDetailHTML(sel, 'live'); return; }   // 手机、卡片视图：详情是单独一页
  state.lopen = false;
  // 搜索、“列表 / 卡片”、分类、标签都在侧栏（手机在“视图”面板）
  const listHTML = `<div class="d-list${card ? ' lv-cardwrap' : ''}"><div class="${{ card: 'lv-cards', poster: 'lv-posters' }[state.lmode] || 'lv-rows'}" id="live-rows">${liveListHTML(list)}</div></div>`;
  $('#timeline').innerHTML = phone || card ? listHTML : `<div class="d-split">${listHTML}<div class="d-side">${sel ? showDetailHTML(sel, 'live') : ''}</div></div>`;
}
function starsHTML(r) {
  return `<span class="stars" role="img" aria-label="${r ? `${r} 星` : '没有评分'}">${[1, 2, 3, 4, 5].map(k => `<i class="${r >= k ? 'on' : r >= k - 0.5 ? 'half' : ''}" aria-hidden="true">★</i>`).join('')}</span>`;
}
// ctx：'live' 在现场里看，'days' 在时间轴里看（多一个“在现场里看”）
function showDetailHTML(s, ctx) {
  if (!s) return '';
  const cur = esc(s.currency || 'CNY');
  const rows = [
    ['状态', statusTag(s)],
    ['剧目 / 主题', esc(s.work)],
    ['时间', `${showWhen(s)} · ${agoText(showDay(s))}`],
    ['地点', esc([s.city, s.venue].filter(Boolean).join(' · '))],
    ['座位', esc(s.seat)],
    ...[['票价', s.price], ['实付', s.paid], ['其它', s.other]].filter(([, v]) => v != null).map(([l, v]) => [l, `${fmtMoney(v)} ${cur}`]),
    ['渠道', esc(s.channel)],
    ['分类', s.category ? `<button type="button" class="lv-link" data-lcatjump="${esc(s.category)}">${esc(s.category)}</button>` : ''],
    ['时长', s.duration ? `${s.duration} 分钟` : ''],
    ['评分', s.rating ? starsHTML(s.rating) : ''],
  ].filter(r => r[1]);
  const people = key => s[key].length ? `<div class="lv-people"><p class="d-label">${SHOW_LISTS[key]}</p>
    <div class="lv-names">${s[key].map(n => `<button type="button" data-lq="${esc(n)}" title="看所有和“${esc(n)}”有关的演出">${esc(n)}</button>`).join('')}</div></div>` : '';
  const songs = s.setlist.split('\n').map(l => l.trim()).filter(Boolean);
  // 有海报：电脑上海报在左、内容在右；手机上海报在上（v0.13.2）。海报不加卡片底色
  return `<article class="d-detail lv-detail${s.poster ? ' has-poster' : ''}" aria-label="${esc(showName(s))}">
    ${(isPhone() && ctx !== 'inline') || (ctx === 'live' && state.lmode !== 'list') ? `<button type="button" class="btn ghost back-link" id="${ctx === 'days' ? 'ann-back' : 'show-back'}">← 返回</button>` : ''}
    ${s.poster ? `<div class="lv-hero"><img data-photo="${s.poster}" data-zoom="1" alt="${esc(showName(s))} 的海报"></div>` : ''}
    <div class="lv-main"><div class="d-head">${s.emoji ? `<span class="ann-emoji" aria-hidden="true">${esc(s.emoji)}</span>` : ''}<h3>${esc(showName(s))}</h3>
      <button type="button" class="btn" data-showedit="${s.id}">编辑</button></div>
    ${s.tags.length ? `<p class="lv-tagline">${s.tags.map(t => `<button type="button" data-ltagjump="${esc(t)}">#${esc(t)}</button>`).join('')}</p>` : ''}
    <dl class="lv-info">${rows.map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${Object.keys(SHOW_LISTS).filter(k => k !== 'tags').map(people).join('')}
    ${songs.length ? `<section class="lv-songs"><p class="d-label">歌单 · ${songs.length} 首</p><ol>${songs.map(x => `<li>${esc(x)}</li>`).join('')}</ol></section>` : ''}
    ${s.note ? `<p class="d-note">${esc(s.note)}</p>` : ''}
    ${linkedEntries(s).map(e => entryBlockHTML(e, showName(s))).join('')}
    ${linkedEntries(s).length ? '' : `<p class="lv-jump"><button type="button" class="slot-write" data-showwrite="${s.id}">写这场的手记 →</button></p>`}
    ${ctx !== 'live' ? `<p class="lv-jump"><button type="button" class="slot-write" data-goshow="${s.id}">在“现场”里看 →</button></p>` : ''}
  </div></article>`;
}
function renderLive() {
  $('#banner-slot').innerHTML = '';
  return state.lview === 'stats' ? renderLStats() : renderLList();
}
function goShow(id) {
  const s = showById(id);
  if (!s) return;
  state.section = 'live'; state.lview = 'list'; state.lsel = id; state.lopen = isPhone(); state.readFrom = null;
  if (!filteredShows().includes(s)) { state.lcats = []; state.ltags = []; state.lquery = ''; }
  closeMPanel(); render(); scrollTop();
}
// 点名字、分类、标签：回到现场列表，只看相关的演出
function goLiveFilter(patch) {
  Object.assign(state, { section: 'live', lview: 'list', lopen: false, lsel: null, lcats: [], ltags: [], lquery: '', readFrom: null }, patch);
  closeMPanel(); render(); scrollTop();
}

/* ----- 统计 ----- */
const uniqCI = arr => new Set(arr.filter(Boolean).map(x => x.toLowerCase())).size;
// 排行：jump = 点一下去列表里看（lq 搜名字 / lcatjump 分类 / ltagjump 标签）
function rankHTML(title, rows, jump, limit = 10) {
  if (!rows.length) return '';
  const max = rows[0][1];
  const open = name => jump ? `<button type="button" data-${jump}="${esc(name)}">` : '<div>';
  return `<section class="st-section lv-rank"><h3>${title}</h3><ol>${rows.slice(0, limit).map(([name, n], i) => `<li>${open(name)}
      <span class="rk-i">${i + 1}</span><span class="rk-name">${esc(name)}</span><span class="rk-bar"><i style="width:${(n / max * 100).toFixed(1)}%"></i></span><span class="rk-n">${n} 场</span>${jump ? '</button>' : '</div>'}</li>`).join('')}</ol>
    ${rows.length > limit ? `<p class="muted">一共 ${rows.length} 个，这里列出前 ${limit} 个</p>` : ''}</section>`;
}
function yearCalHTML(y, list) {
  const by = new Map();
  list.forEach(s => { const k = showDay(s); if (!by.has(k)) by.set(k, []); by.get(k).push(s); });
  const today = todayKey();
  let html = '';
  for (let m = 1; m <= 12; m++) {
    const ym = `${y}-${pad(m)}`, lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, n = new Date(y, m, 0).getDate();
    const cnt = list.filter(s => s.date.startsWith(ym)).length;
    let cells = '<span></span>'.repeat(lead);
    for (let d = 1; d <= n; d++) {
      const k = `${ym}-${pad(d)}`, ss = by.get(k);
      cells += ss ? `<button type="button" class="yc-d on" data-goshow="${ss[0].id}" title="${esc(ss.map(showName).join('、'))}" aria-label="${m}月${d}日：${esc(ss.map(showName).join('、'))}">${d}</button>`
        : `<span class="yc-d${k === today ? ' is-today' : ''}">${d}</span>`;
    }
    html += `<div class="yc-m"><p class="yc-h">${m}月${cnt ? ` · ${cnt} 场` : ''}</p><div class="yc-g">${cells}</div></div>`;
  }
  return `<section class="st-section"><h3>观演日历</h3><div class="ycal">${html}</div></section>`;
}
function renderLStats() {
  const all = state.shows.filter(attended);   // 没去成的不算
  const years = [...new Set(all.map(s => s.date.slice(0, 4)))].sort().reverse();
  if (state.lstatsYear !== 'all' && !years.includes(state.lstatsYear)) state.lstatsYear = 'all';
  const Y = state.lstatsYear, list = Y === 'all' ? all : all.filter(s => s.date.startsWith(Y));
  setTitle('统计', Y === 'all' ? `一共 ${all.length} 场` : `${Y} 年 · ${list.length} 场`);
  const off = state.shows.filter(s => s.status && (Y === 'all' || s.date.startsWith(Y)));
  const offHTML = off.length ? `<p class="muted lv-off">另有 ${off.length} 场没去成（${countBy(off, s => SHOW_STATUS[s.status]).map(([l, n]) => `${l} ${n}`).join(' · ')}），不算在统计里</p>` : '';
  if (!all.length) { $('#timeline').innerHTML = `<div class="empty"><p>${off.length ? '还没有去过的演出。' : '还没有记下任何演出。'}</p>${offHTML}<button type="button" class="btn" id="show-new">记一场</button></div>`; return; }
  const cell = (lab, num, unit, cls = '') => `<div class="st-cell ${cls}"><div class="lab">${lab}</div><div class="num">${num}<small>${unit}</small></div></div>`;
  const hours = list.reduce((h, s) => h + (s.duration ?? DEFAULT_MINUTES), 0) / 60;
  // 花费：不同货币分开算。总花费 = 实付（没填就用票价）+ 其它
  const money = countBy(list, s => s.currency || 'CNY').map(([c]) => {
    const ls = list.filter(s => (s.currency || 'CNY') === c);
    const sum = f => ls.reduce((t, s) => t + (f(s) || 0), 0);
    const price = sum(s => s.price), paid = sum(showPaid), other = sum(s => s.other);
    return `<div class="st-grid lv-money">${cell(`总花费 · ${esc(c)}`, fmtMoney(paid + other), '', 'lead')}${cell('票价', fmtMoney(price), '')}${cell('实付', fmtMoney(paid), '')}${cell('其它', fmtMoney(other), '')}</div>`;
  }).join('');
  let chart;
  if (Y === 'all') { const ys = [...years].reverse(); chart = barChart(ys.map(y => all.filter(s => s.date.startsWith(y)).length), ys, '场'); }
  else { const ms = Array(12).fill(0); list.forEach(s => { ms[Number(s.date.slice(5, 7)) - 1]++; }); chart = barChart(ms, ms.map((_, i) => `${i + 1}月`), '场'); }
  const rated = list.filter(s => s.rating);
  const rates = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5].map(r => [r, rated.filter(s => s.rating === r).length]);
  const rmax = Math.max(1, ...rates.map(r => r[1]));
  const rateHTML = rated.length ? `<section class="st-section lv-rank no-i"><h3>我的评分</h3><ol>${rates.map(([r, n]) => `<li><div><span class="rk-name">${starsHTML(r)}</span>
      <span class="rk-bar"><i style="width:${(n / rmax * 100).toFixed(1)}%"></i></span><span class="rk-n">${n} 场</span></div></li>`).join('')}</ol>
    <p class="muted">平均 ${(rated.reduce((t, s) => t + s.rating, 0) / rated.length).toFixed(1)} 星${list.length > rated.length ? ` · ${list.length - rated.length} 场没有评分` : ''}</p></section>` : '';
  $('#timeline').innerHTML = `
    <div class="yr-tabs" role="group" aria-label="统计范围"><button type="button" data-lyear="all" aria-pressed="${Y === 'all'}">全部</button>${years.map(y => `<button type="button" data-lyear="${y}" aria-pressed="${Y === y}">${y}</button>`).join('')}</div>
    <section class="st-section"><h3>${Y === 'all' ? '全部' : Y + ' 年'}</h3>
      <div class="st-grid lv-sum">${cell('演出', list.length, '场', 'lead')}${cell('阵容', uniqCI(list.flatMap(s => [...s.cast, ...s.guests])), '人')}${cell('剧目 / 主题', uniqCI(list.map(s => s.work)), '部')}
        ${cell('城市', uniqCI(list.map(s => s.city)), '个')}${cell('剧场', uniqCI(list.map(s => s.venue)), '个')}${cell('时长 · 约', fmtN(Math.round(hours)), '小时')}</div>${offHTML}
    </section>
    <section class="st-section"><h3>花费</h3>${money}</section>
    <section class="st-section"><h3>${Y === 'all' ? '每年场次' : '每月场次'}</h3>${chart}</section>
    ${Y !== 'all' ? yearCalHTML(Number(Y), list) : ''}
    <div class="lv-stats">
      ${rankHTML('分类', countBy(list, s => s.category), 'lcatjump', 20)}
      ${rateHTML}
      ${rankHTML('阵容', countBy(list, s => [...s.cast, ...s.guests]), 'lq')}
      ${rankHTML('剧目 / 主题', countBy(list, s => s.work), 'lq')}
      ${rankHTML('城市', countBy(list, s => s.city), 'lq')}
      ${rankHTML('剧场', countBy(list, s => s.venue), 'lq')}
      ${rankHTML('同行好友', countBy(list, s => s.friends), 'lq')}
      ${rankHTML('厂牌', countBy(list, s => s.brands), 'lq')}
      ${rankHTML('标签', countBy(list, s => s.tags), 'ltagjump')}
      ${rankHTML('渠道', countBy(list, s => s.channel), null)}
    </div>`;
}

/* ----- 记一场 / 编辑演出（浮在上面的小纸，和“记一个日子”共用 state.dEditing，kind = 'show'） ----- */
function newShow(extra = {}) {
  const last = sortedShows()[0];
  return normalizeShow({ id: uid(), date: todayKey() + 'T19:30', emoji: SHOW_EMOJI, currency: last ? last.currency : 'CNY',
    category: state.lcats.length === 1 ? state.lcats[0] : '', tags: [...state.ltags], entries: [], notebookId: currentBook(),
    createdAt: new Date().toISOString(), updatedAt: null, ...extra });
}
const dlHTML = (id, list) => `<datalist id="${id}">${list.map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
function openShowEditor(s, isNew) {
  if (!s) return;
  closeMPanel();
  const sel = new Set(s.entries.filter(id => state.entries.some(e => e.id === id)));
  const lists = {};
  Object.keys(SHOW_LISTS).forEach(k => { lists[k] = [...s[k]]; });
  state.dEditing = { kind: 'show', s: { ...s, notebookId: bookOf(s), entries: [...sel] }, isNew, sel, lists, rating: s.rating, lkDay: showDay(s), lkDayTouched: false,
    poster: s.poster, posterAdded: [], bg: s.bg, bg2: s.bg2, fg: s.fg, fgSet: !!s.fg, busy: '' };
  const f = (id, label, value, extra = '') => `<label class="dialog-label" for="${id}">${label}</label><input id="${id}" class="dialog-input" value="${esc(value ?? '')}" autocomplete="off" ${extra}>`;
  $('#editor').innerHTML = `<div class="dialog ann-form show-form" role="dialog" aria-modal="true" aria-label="${isNew ? '记一场演出' : '编辑演出'}">
    <div class="af-top">
      <label class="sr-only" for="af-emoji">图标</label>
      <input id="af-emoji" class="af-emoji" value="${esc(s.emoji)}" placeholder="☺" autocomplete="off">
      <label class="sr-only" for="sf-name">演出名</label>
      <input id="sf-name" class="af-title" value="${esc(s.name)}" placeholder="演出名" autocomplete="off">
    </div>
    <div class="af-picks" role="group" aria-label="常用图标">${SHOW_PICKS.map(e => `<button type="button" data-pick="${e}">${e}</button>`).join('')}</div>
    <div class="sf-look">
      <div><p class="dialog-label">海报</p><div class="sf-poster" id="sf-poster"></div>
        <input type="file" id="sf-poster-file" accept="image/*" hidden></div>
      <div><p class="dialog-label">卡片颜色</p><div class="sf-colors" id="sf-colors"></div></div>
    </div>
    ${f('sf-work', '剧目 / 主题', s.work, 'list="sf-works"')}${dlHTML('sf-works', showPool('work'))}
    <label class="dialog-label" for="sf-date">日期和时间</label>
    <input type="datetime-local" id="sf-date" class="dialog-input" value="${esc(s.date)}">
    <label class="dialog-label" for="sf-status">状态</label>
    <select id="sf-status" class="dialog-input">${[['', '正常'], ...Object.entries(SHOW_STATUS)].map(([v, l]) => `<option value="${v}"${s.status === v ? ' selected' : ''}>${l}${v ? '（没去成，不上时间轴、不算进统计）' : ''}</option>`).join('')}</select>
    <div class="sf-cols"><div>${f('sf-city', '城市', s.city, 'list="sf-cities"')}</div><div>${f('sf-venue', '剧场', s.venue, 'list="sf-venues"')}</div></div>
    ${dlHTML('sf-cities', showPool('city'))}${dlHTML('sf-venues', showPool('venue'))}
    <div class="sf-cols"><div>${f('sf-cat', '分类', s.category, 'list="sf-cats" placeholder="比如：音乐剧、乐队"')}</div><div>${f('sf-seat', '座位号', s.seat)}</div></div>
    ${bookField('sf-book', s)}
    ${dlHTML('sf-cats', showPool('category'))}
    ${Object.keys(SHOW_LISTS).map(k => tokenField(k, SHOW_LISTS[k])).join('')}
    <p class="dialog-label">我的评分</p>
    <div class="sf-stars" id="sf-stars">${ratePickerHTML(s.rating)}</div>
    <div class="sf-cols sf-money">
      <div>${f('sf-price', '票价', s.price, 'inputmode="decimal"')}</div><div>${f('sf-paid', '实付', s.paid, 'inputmode="decimal"')}</div>
      <div>${f('sf-other', '其它', s.other, 'inputmode="decimal"')}</div><div>${f('sf-cur', '货币', s.currency, 'list="sf-curs"')}</div>
    </div>${dlHTML('sf-curs', [...new Set([...showPool('currency'), ...CURRENCIES])])}
    <div class="sf-cols"><div>${f('sf-channel', '渠道', s.channel, 'list="sf-channels"')}</div><div>${f('sf-dur', '时长', s.duration, `inputmode="numeric" placeholder="分钟，不填按 ${DEFAULT_MINUTES}"`)}</div></div>
    ${dlHTML('sf-channels', showPool('channel'))}
    <label class="dialog-label" for="sf-setlist">歌单</label>
    <textarea id="sf-setlist" class="dialog-input af-note" rows="3" placeholder="一行一首">${esc(s.setlist)}</textarea>
    <label class="dialog-label" for="sf-note">备注</label>
    <textarea id="sf-note" class="dialog-input af-note" rows="2">${esc(s.note)}</textarea>
    <div class="af-links" id="af-links"></div>
    <div class="row">${isNew ? '' : '<button type="button" class="text-btn danger" id="sf-del">删除</button>'}<span class="grow"></span>
      <button type="button" class="btn ghost" id="af-cancel">取消</button><button type="button" class="btn" id="sf-save" title="⌘↵">保存</button></div>
  </div>`;
  renderAnnLinks();
  renderShowLook();
  $('#editor').hidden = false;
  $('#sf-name').focus();
}
// 编辑演出：海报 + 卡片颜色（预览就是卡片的样子）
function renderShowLook() {
  const ed = state.dEditing;
  const look = { bg: ed.bg, bg2: ed.bg2, fg: ed.fg };
  // 海报：右上角的“换”图标打开小菜单（换一张 / 去掉）；没有海报时点整块直接选图
  const emo = esc($('#af-emoji') ? $('#af-emoji').value || SHOW_EMOJI : SHOW_EMOJI);
  $('#sf-poster').innerHTML = `<div class="sf-pwrap">
      ${ed.poster ? `<div class="sf-prev${ed.bg ? ' colored' : ''}"${colorStyle(look)}><img data-photo="${ed.poster}" data-zoom="1" alt="海报"></div>
        <button type="button" class="sf-swap" id="sf-swap" aria-label="换海报" aria-expanded="${!!ed.menu}" title="换海报"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5"/></svg></button>
        ${ed.menu ? `<div class="sf-menu" role="menu"><button type="button" role="menuitem" id="sf-poster-pick">换一张海报</button><button type="button" role="menuitem" class="danger" id="sf-poster-rm">去掉海报</button></div>` : ''}`
      : `<button type="button" class="sf-prev sf-empty${ed.bg ? ' colored' : ''}" id="sf-poster-pick"${colorStyle(look)}><span class="lc-emoji" aria-hidden="true">${emo}</span><span class="sf-add">＋ 选海报</span></button>`}
    </div>${ed.busy ? `<span class="muted">${ed.busy}</span>` : ''}`;
  $('#sf-colors').innerHTML = `<div class="sf-sample${ed.bg ? ' colored' : ''}" id="sf-sample"${colorStyle(look)}>${ed.bg ? '这场的颜色' : '跟随配色'}</div>
    <label class="sf-color"><input type="color" id="sf-bg" value="${ed.bg || '#f4efe6'}"><span>上</span></label>
    <label class="sf-color"><input type="color" id="sf-bg2" value="${showBg2(look) || '#e6dccb'}"><span>下</span></label>
    <label class="sf-color"><input type="color" id="sf-fg" value="${showFg(look) || '#262421'}"><span>文字</span></label>
    ${ed.poster || ed.bg ? `<div class="sf-acts"><button type="button" class="text-btn" id="sf-color-default" title="${ed.poster ? '重新从海报取颜色' : '跟随配色主题'}">默认</button></div>` : ''}`;
  hydrate($('#sf-poster'));
}
// 只更新颜色预览（拖取色器时不能重画，不然取色器会关掉）
function paintShowLook() {
  const ed = state.dEditing, fg = showFg(ed), bg2 = showBg2(ed);
  ['#sf-sample', '.sf-prev'].forEach(q => { const el = $(q); if (!el) return;
    el.classList.toggle('colored', !!ed.bg); el.style.setProperty('--c-bg', ed.bg); el.style.setProperty('--c-bg2', bg2); el.style.setProperty('--c-fg', fg); });
  $('#sf-sample').textContent = ed.bg ? '这场的颜色' : '跟随配色';
}
async function pickPoster(file) {
  const ed = state.dEditing;
  ed.busy = '海报上传中……'; renderShowLook();
  try {
    const data = await compressImage(file, POSTER_MAX);
    const id = uid();
    await Store.putPhoto(id, data);
    state.urls.set('p:' + id, { url: data, until: Date.now() + 3600 * 1000 });
    ed.posterAdded.push(id);
    ed.poster = id;
    if (!ed.bg) { const c = await posterColors(data); if (c) Object.assign(ed, { bg: c.bg, bg2: c.bg2, fg: '' }); }   // 还没设颜色：从海报取
  } catch (err) {
    toast(err.message && !/fetch|network/i.test(err.message) ? err.message : '海报没能上传，可能是网络断了', 5000);
  }
  ed.busy = '';
  if (state.dEditing === ed) renderShowLook();
}
async function autoShowColors() {
  const ed = state.dEditing;
  // 海报的网址在 Supabase（别的网站），浏览器不让直接读像素，所以先把图片下载成 dataURL 再取色（v0.13.4 修）
  let src = ed.poster && (state.urls.get('p:' + ed.poster) || {}).url;
  if (ed.poster && !/^data:/.test(src || '')) { try { src = await Store.photoData(ed.poster); } catch (err) { src = ''; } }
  const c = src && await posterColors(src);
  if (!c) { toast('没能读出海报的颜色，可能是网络断了'); return; }
  Object.assign(ed, { bg: c.bg, bg2: c.bg2, fg: '' }); ed.fgSet = false; renderShowLook();
}
const tokenField = (k, label) => `<div class="tk-wrap"><label class="dialog-label" for="tk-in-${k}">${label}</label>
      <div class="tk-box" id="tk-${k}" data-sort-zone="tk-${k}" data-zone-id="">${tokensHTML(k)}</div><div class="tk-sug" id="tks-${k}" role="group" aria-label="以前填过的" hidden></div></div>`;
// 阵容、嘉宾等：一个个名字，回车或顿号、逗号分开；打字时提示以前填过的
const TK_SPLIT = /[、,，;；\n]/;
// 时间轴的标签（dtags）和手记共用一套，手记里要能写成 #标签，所以名字里不能有空格和标点：遇到就分成两个，纯数字不算
const TAG_SPLIT = new RegExp(`[${TAG_STOP}]`);
const tkSplit = k => k === 'dtags' ? TAG_SPLIT : TK_SPLIT;
const tkNames = (k, text) => text.split(tkSplit(k)).map(v => v.trim().replace(/^#/, '')).filter(v => v && !(k === 'dtags' && isNumberTag(v)));
function tkPool(k) {
  if (k !== 'dtags') return showPool(k);
  const n = axisTagCounts(), m = tagCounts(), used = t => (n.get(t.id) || 0) + (m.get(t.id) || 0);
  return [...state.tags].sort((a, b) => used(b) - used(a)).map(t => t.name);
}
// 点名字改字，按住拖动排序（手机长按）
const tokenHTML = (k, v) => `<span class="tk" data-sort-kind="tk-${k}" data-sort-id="${esc(v)}"><button type="button" class="tk-name" data-tkedit="${k}" title="点一下改字；按住拖动排序">${esc(v)}</button><button type="button" data-tkrm="${k}" aria-label="去掉 ${esc(v)}">×</button></span>`;
const tokenIndex = el => [...el.parentElement.querySelectorAll(':scope > .tk')].indexOf(el);
const tokenWidth = v => [...v].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0) + 2 + 'ch';
function editToken(btn) {
  finishTokenEdit();
  const tk = btn.closest('.tk'), k = btn.dataset.tkedit, i = tokenIndex(tk), old = state.dEditing.lists[k][i];
  const input = document.createElement('input');
  Object.assign(input, { className: 'tk-edit', value: old, autocomplete: 'off', enterKeyHint: 'done' });
  input.setAttribute('aria-label', '改“' + old + '”');
  input.style.width = tokenWidth(old);
  state.dEditing.tkEdit = { k, tk, input, old };
  btn.replaceWith(input);
  input.focus(); input.select();
}
// 只换这一个名字，不重画整排：否则点“×”“保存”时按钮会被换掉，点了没反应
function finishTokenEdit(keep = true) {
  const ed = state.dEditing, te = ed && ed.tkEdit;
  if (!te) return;
  ed.tkEdit = null;                       // 先清掉：移走输入框时会再触发一次 focusout
  const { k, tk, input, old } = te, list = ed.lists[k], i = tokenIndex(tk);
  const names = keep ? tkNames(k, input.value) : [old];
  const fresh = names.filter((v, n) => names.findIndex(x => x.toLowerCase() === v.toLowerCase()) === n
    && !list.some((x, j) => j !== i && x.toLowerCase() === v.toLowerCase()));
  if (names.length && !fresh.length) { toast('已经有这个名字了'); fresh.push(old); }
  list.splice(i, 1, ...fresh);
  tk.insertAdjacentHTML('beforebegin', fresh.map(v => tokenHTML(k, v)).join(''));
  tk.remove();
}
function tokensHTML(k) {
  const vals = state.dEditing.lists[k];
  return vals.map(v => tokenHTML(k, v)).join('')
    + `<input id="tk-in-${k}" class="tk-input" data-tk="${k}" autocomplete="off" enterkeyhint="done"${vals.length ? '' : ' placeholder="回车或顿号分开"'}>`;
}
function renderTokens(k, focus) {
  $('#tk-' + k).innerHTML = tokensHTML(k);
  $('#tks-' + k).hidden = true;
  if (focus) $('#tk-in-' + k).focus();
}
function addTokens(k, text) {
  const list = state.dEditing.lists[k], pool = tkPool(k);
  for (const v of tkNames(k, text)) {
    if (list.some(x => x.toLowerCase() === v.toLowerCase())) continue;
    list.push(pool.find(x => x.toLowerCase() === v.toLowerCase()) || v);   // 只是大小写不同：用以前的写法
  }
}
function tokenSuggest(input) {
  const k = input.dataset.tk, q = input.value.trim().toLowerCase(), box = $('#tks-' + k);
  const have = state.dEditing.lists[k].map(x => x.toLowerCase());
  const list = q || k === 'dtags' ? tkPool(k).filter(v => v.toLowerCase().includes(q) && !have.includes(v.toLowerCase())).slice(0, 8) : [];
  box.hidden = !list.length;
  box.innerHTML = list.map(v => `<button type="button" data-tkadd="${k}" data-v="${esc(v)}">${esc(v)}</button>`).join('');
}
function ratePickerHTML(r) {
  return [1, 2, 3, 4, 5].map(k => `<button type="button" data-rate="${k}" class="${r >= k ? 'on' : r >= k - 0.5 ? 'half' : ''}" aria-label="${k} 星">★</button>`).join('')
    + `<span class="sf-rate-n">${r ? r + ' 星' : '再点一次同一颗是半颗'}</span>${r ? '<button type="button" class="text-btn" id="rate-clear">清除</button>' : ''}`;
}
// 填了以前看过的剧目：图标和分类跟上一次一样（自己改过的不动）
function autofillShow(work) {
  if (!work) return;
  const prev = sortedShows().find(s => s.id !== state.dEditing.s.id && s.work.toLowerCase() === work.toLowerCase());
  if (!prev) return;
  const emo = $('#af-emoji');
  if (prev.emoji && (!emo.value.trim() || emo.value.trim() === SHOW_EMOJI)) emo.value = prev.emoji;
  if (prev.category && !$('#sf-cat').value.trim()) $('#sf-cat').value = prev.category;
}
function readShowForm() {
  finishTokenEdit();   // 正在改的名字也算上
  const ed = state.dEditing;
  const lists = {};
  Object.keys(SHOW_LISTS).forEach(k => {
    lists[k] = [...ed.lists[k]];
    const inp = $('#tk-in-' + k);
    if (inp && inp.value.trim()) {   // 打了还没按回车的名字也算上
      const keep = ed.lists[k]; ed.lists[k] = lists[k]; addTokens(k, inp.value); ed.lists[k] = keep;
    }
  });
  const txt = id => $(id).value.trim();
  const num = id => { const v = txt(id).replace(/[,，\s]/g, ''); if (!v) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
  const dur = num('#sf-dur');
  return { ...ed.s, ...lists,
    emoji: firstGrapheme(txt('#af-emoji')), name: txt('#sf-name'), work: txt('#sf-work'), date: $('#sf-date').value.slice(0, 16),
    city: txt('#sf-city'), venue: txt('#sf-venue'), seat: txt('#sf-seat'), category: txt('#sf-cat').replace(/^#/, ''), notebookId: $('#sf-book').value,
    rating: ed.rating || null, price: num('#sf-price'), paid: num('#sf-paid'), other: num('#sf-other'),
    currency: txt('#sf-cur').toUpperCase() || 'CNY', channel: txt('#sf-channel'), duration: dur ? Math.round(dur) : null,
    setlist: $('#sf-setlist').value.replace(/\s+$/, ''), note: txt('#sf-note'), status: $('#sf-status').value,
    poster: ed.poster || null, bg: ed.bg || '', bg2: ed.bg ? ed.bg2 || '' : '', fg: ed.bg ? ed.fg || '' : '', entries: [...ed.sel] };
}
const SHOW_KEYS = ['notebookId', 'emoji', 'name', 'work', 'date', 'city', 'venue', 'seat', 'category', 'rating', 'price', 'paid', 'other', 'currency', 'channel', 'duration', 'setlist', 'note', 'status', 'poster', 'bg', 'bg2', 'fg', ...Object.keys(SHOW_LISTS)];
function showDirty() {
  const ed = state.dEditing, now = readShowForm();
  const pick = o => JSON.stringify(SHOW_KEYS.map(k => o[k] ?? null));
  return pick(now) !== pick(ed.s) || now.entries.length !== ed.s.entries.length || now.entries.some(id => !ed.s.entries.includes(id));
}
async function saveShow() {
  const ed = state.dEditing;
  if (!ed || ed.kind !== 'show') return;
  const s = readShowForm();
  if (!s.name && !s.work) { toast('写一下演出名吧'); $('#sf-name').focus(); return; }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s.date)) { toast('请选日期和时间'); $('#sf-date').focus(); return; }
  s.updatedAt = new Date().toISOString();
  $('#sf-save').disabled = true;
  try { await Store.put('shows', s); }
  catch (err) {
    $('#sf-save').disabled = false;
    // 数据库还没加上 shows 这种数据（schema.sql 没重新运行）
    const notReady = /23514|check constraint/i.test(`${err.code || ''} ${err.message || ''}`);
    toast(notReady ? '数据库还不认识“现场”：请先在 Supabase 的 SQL Editor 里重新运行一次 schema.sql。内容还在，运行后再点“保存”。'
      : '没能保存，可能是网络断了。内容还在，联网后再点“保存”。', 8000);
    return;
  }
  const i = state.shows.findIndex(x => x.id === s.id);
  if (i >= 0) state.shows[i] = s; else state.shows.push(s);
  // 换掉或去掉的海报：删掉旧文件
  const drop = [...ed.posterAdded, ed.s.poster].filter(p => p && p !== s.poster);
  ed.posterAdded = [];
  drop.forEach(p => { quietly(() => Store.delPhoto(p)); state.urls.delete('p:' + p); });
  closeAnnEditor();
  if (state.section === 'live') { state.lsel = s.id; if (!filteredShows().includes(s)) { state.lcats = []; state.ltags = []; state.lquery = ''; } }
  render();
  toast(ed.isNew ? '已保存' : '已更新');
}
async function deleteShow() {
  const s = state.dEditing.s;
  if (!await askConfirm(`删除“${showName(s)}”？删除后无法恢复。`, '删除')) return;
  try { await Store.del('shows', s.id); } catch (err) { toast('没能删除，可能是网络断了，请稍后再试。', 5000); return; }
  state.shows = state.shows.filter(x => x.id !== s.id);
  if (s.poster) quietly(() => Store.delPhoto(s.poster));
  if (state.lsel === s.id) { state.lsel = null; state.lopen = false; }
  if (state.dsel === 'show:' + s.id) { state.dsel = null; state.dopen = false; }
  closeAnnEditor();
  render();
  toast('已删除');
}

/* ----- 写手记时关联现场：存在演出那边（show.entries），点“完成”时一起保存 ----- */
function renderEdShows() {
  const ed = state.editing;
  const list = ed.shows.map(showById).filter(Boolean).sort((x, y) => x.date.localeCompare(y.date));
  $('#ed-shows').innerHTML = list.length ? `<p class="dialog-label">关联的现场</p>${list.map(s => `<div class="ed-ann">${s.emoji ? `<span class="ann-emoji" aria-hidden="true">${esc(s.emoji)}</span>` : ''}
    <span class="ann-main"><span class="lk-title">${esc(showPlace(s))}</span><span class="ann-sub">${showWhen(s)}</span></span>
    <button type="button" data-rmshow="${s.id}" aria-label="取消关联“${esc(showName(s))}”">×</button></div>`).join('')}` : '';
}
// 选一场演出：这篇手记当天的排在前面，其他按日期从近到远
function showShowForm(open) {
  const ed = state.editing, box = $('#ed-show-form');
  box.hidden = !open;
  $('#ed-add-menu').hidden = open;
  if (!open) { box.innerHTML = ''; return; }
  setAddMenu(false);
  const day = ed.e.date.slice(0, 10);
  const pool = sortedShows().filter(s => !ed.shows.includes(s.id));
  if (!pool.length) { box.innerHTML = '<span class="muted">没有可以关联的演出了。</span><button type="button" class="text-btn" id="ed-show-cancel">好的</button>'; return; }
  const opt = s => `<option value="${s.id}">${esc((s.emoji ? s.emoji + ' ' : '') + showPlace(s).slice(0, 40))} · ${showDay(s)}</option>`;
  const same = pool.filter(s => showDay(s) === day), rest = pool.filter(s => showDay(s) !== day);
  box.innerHTML = `<label class="sr-only" for="ed-show-pick">选一场演出</label>
    <select id="ed-show-pick" class="ann-pick"><option value="">选一场演出……</option>
      ${same.length ? `<optgroup label="这一天">${same.map(opt).join('')}</optgroup>` : ''}
      ${rest.length ? `<optgroup label="${same.length ? '其他演出' : '全部'}">${rest.map(opt).join('')}</optgroup>` : ''}</select>
    <button type="button" class="text-btn" id="ed-show-cancel">取消</button>`;
  $('#ed-show-pick').focus();
}
// 把这篇手记的关联写回各场演出；返回 false 表示没存上
async function saveEntryShows(ed) {
  const id = ed.e.id;
  const changed = state.shows.filter(s => s.entries.includes(id) !== ed.shows.includes(s.id))
    .map(s => ({ ...s, entries: ed.shows.includes(s.id) ? [...s.entries, id] : s.entries.filter(x => x !== id), updatedAt: new Date().toISOString() }));
  if (!changed.length) return true;
  try { await Store.putMany('shows', changed); } catch (err) { return false; }
  changed.forEach(n => { state.shows[state.shows.findIndex(s => s.id === n.id)] = n; });
  return true;
}

function renderMain() {
  if (state.shown !== state.section) { state.scrolls[state.shown] = mainScroll(); state.shown = state.section; }   // 换板块：记下刚才翻到哪里
  const journal = state.section === 'journal', live = state.section === 'live';
  const reading = journal && state.page === 'journal' && !!state.reading;
  document.body.classList.toggle('plain', !journal);   // 时间轴和现场用无衬线字体，见 style.css
  const newLabel = journal ? '写一篇' : live ? '记一场' : '记一个日子';
  const axis = state.section === 'days' && state.dview === 'list';   // 时间轴列表用“记一句”，不用＋
  renderSay();
  $('#new-btn').hidden = journal ? reading : axis;
  $('#new-btn').textContent = newLabel;
  $('#fab').hidden = journal ? reading : live ? state.lopen : axis || state.dopen;
  $('#fab').textContent = '＋';
  $('#fab').setAttribute('aria-label', journal ? '写一篇日记' : newLabel);
  $('#rd-back').hidden = !reading;
  $('#rd-edit').hidden = !reading;
  $('#mbar').hidden = !journal;
  $('#dbar').hidden = state.section !== 'days';
  $('#lbar').hidden = !live;
  $('#main').classList.toggle('wide', !journal);
  if (live) { renderLive(); return hydrate($('#timeline')); }   // 海报
  if (!journal) { renderDays(); return hydrate($('#timeline')); }
  if (state.page === 'stats') return renderStatsPage();
  if (state.page === 'drafts') return renderDraftsPage();
  if (reading) return renderReader();
  $('#banner-slot').innerHTML = '';
  const list = filtered();
  const view = VIEWS.find(v => v.id === state.view);
  if (view.years) renderYears(list, view); else renderTimeline(list);
}
function render() { renderSide(); renderMain(); }

/* ---------- 阅读页：点日记先看全文，右上角“编辑”才进编辑页 ---------- */
const fmtEdited = iso => new Date(iso).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function audiosHTML(audios, removable) {
  return audios.map(a => `<div class="audio-item">
      <audio controls preload="none" data-media="${a.id}"></audio>
      <span class="name" title="${esc(a.name)}">${esc(a.name || '录音')}${a.size ? ' · ' + fmtSize(a.size) : ''}</span>
      ${removable ? `<button type="button" data-rmaudio="${a.id}" aria-label="移除录音 ${esc(a.name)}">移除</button>` : ''}</div>`).join('');
}
// 链接卡片：标题、作者 · 网站名、一两行简介（不存图片）
function linksHTML(links, removable) {
  return links.map((l, i) => {
    const by = [l.author, l.site || domainOf(l.url)].filter(Boolean);
    return `<div class="link-card">
      <span class="lc-mark" aria-hidden="true">${esc((l.site || domainOf(l.url) || '↗').slice(0, 1).toUpperCase())}</span>
      <span class="lc-main">
        <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" class="lc-title">${esc(l.title || l.url)}</a>
        <span class="lc-by">${esc(by.join(' · '))}</span>
        ${l.desc ? `<span class="lc-desc">${esc(l.desc)}</span>` : ''}
        ${removable && !l.fetched ? `<button type="button" class="lc-fetch" data-fetchlink="${i}">读取标题和作者</button>` : ''}
      </span>
      ${removable ? `<button type="button" class="lc-rm" data-rmlink="${i}" aria-label="移除链接">×</button>` : ''}</div>`;
  }).join('');
}
/* 读取链接的标题、作者、网站名：浏览器不能直接读别的网站，借用免费的 microlink（每天 50 次，只发送链接网址）。
   读不到也没关系，卡片照样显示网址。 */
async function fetchLinkInfo(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const res = await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url), { signal: ctl.signal });
    const j = await res.json();
    if (j.status !== 'success' || !j.data) return null;
    const d = j.data, clip = (v, n) => (v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    return { title: clip(d.title, 200), author: clip(d.author, 60), site: clip(d.publisher, 40), desc: clip(d.description, 160) };
  } catch (err) { return null; } finally { clearTimeout(timer); }
}
async function fillLinkInfo(link) {
  const ed = state.editing;
  setAddBusy('正在读取链接信息……');
  const info = await fetchLinkInfo(link.url);
  if (state.editing !== ed) return;
  setAddBusy('');
  link.fetched = true;
  if (info) {
    if (!link.title) link.title = info.title;
    ['author', 'site', 'desc'].forEach(k => { if (info[k] && !link[k]) link[k] = info[k]; });
  } else toast('没能读到这个链接的信息，卡片会显示网址');
  renderEdLinks();
}
// 阅读页直接显示在右栏（主区）。“← 返回”回到列表，并回到原来看到的位置
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
const mainScroll = () => isPhone() ? window.scrollY : $('#main').scrollTop;
const setMainScroll = y => { $('#main').scrollTop = y; window.scrollTo(0, y); };
function openReader(id) {
  if (!state.entries.some(x => x.id === id)) return;
  closeMPanel();
  if (!state.reading) state.listScroll = state.readFrom ? state.scrolls.journal || 0 : mainScroll();   // 从别的板块打开的：用手记自己上次的位置
  state.reading = id; state.pick = state.axOpen = null;
  renderMain();
  setMainScroll(0);
  $('#rd-back').focus({ preventScroll: true });
}
// 从时间轴 / 现场打开手记的阅读页；“← 返回”回到原来的地方
function openFromDays(id) {
  state.readFrom = state.section === 'live' ? 'live' : 'days';
  if (state.reading) state.scrolls.journal = state.listScroll;      // 手记那边原来开着另一篇：之后回到列表的位置
  else if (state.page !== 'journal') state.scrolls.journal = 0;
  state.section = 'journal'; state.page = 'journal'; state.reading = null;
  renderSide(); openReader(id);
}
function closeReader() {
  if (state.readFrom === 'days' || state.readFrom === 'live') {   // 从时间轴 / 现场详情打开的手记：回到原来的板块
    state.section = state.readFrom; state.readFrom = null; state.reading = null;
    render();
    state.scrolls.journal = state.listScroll;
    if (isPhone()) setMainScroll(state.scrolls[state.section] || 0);
    return;
  }
  const id = state.reading;
  state.reading = null;
  renderMain();
  setMainScroll(state.listScroll || 0);
  const card = id && document.querySelector(`.entry[data-id="${id}"]`);
  if (card) card.focus({ preventScroll: true });
}
function renderReader() {
  const e = state.entries.find(x => x.id === state.reading);
  if (!e) { state.reading = null; return renderMain(); }
  const d = new Date(e.date);
  const nb = state.notebooks.length > 1 ? nbById(e.notebookId) : null;
  setTitle(`${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`, `${WEEK[d.getDay()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}${nb ? ' · #' + nb.name : ''}`);
  $('#banner-slot').innerHTML = '';
  const shows = state.shows.filter(s => s.entries.includes(e.id)).sort((x, y) => x.date.localeCompare(y.date));
  const tl = $('#timeline');
  tl.innerHTML = `<article class="reader" aria-label="${ariaLabel(e)}">
    ${entryInner(e)}
    ${axisBlockHTML(e)}
    ${shows.length ? `<div class="rd-anns"><p class="d-label">关联的现场</p>${shows.map(s => `<button type="button" class="rd-ann" data-goshow="${s.id}">${s.emoji ? `<span class="ann-emoji" aria-hidden="true">${esc(s.emoji)}</span>` : ''}<span class="ann-main"><span class="td-title">${esc(showPlace(s))}</span><span class="ann-sub">${showWhen(s)}${s.status ? ' · ' + SHOW_STATUS[s.status] : ''}</span></span></button>`).join('')}</div>` : ''}
    <div class="sheet-foot"><span>${countWords(e.title + ' ' + e.body)} 字</span><span>${e.updatedAt ? '上次修改 ' + fmtEdited(e.updatedAt) : ''}</span></div>
  </article>`;
  hydrate(tl);
}

/* ---------- 编辑器 ---------- */
function newEntry(date) {
  return {
    id: uid(), date: date || localISO(new Date()), title: '', body: '', tags: [], photos: [], audios: [], links: [],
    notebookId: state.notebook || defaultNotebookId(),
    createdAt: new Date().toISOString(), updatedAt: null,
  };
}
// fromReader：从阅读页点“编辑”进来的，完成后回到阅读页。draft：从草稿箱打开的。link：先关联好的 { anns, shows }
function openEditor(entry, isNew, fromReader = false, draft = null, link = null) {
  closeMPanel();
  if (!fromReader) state.reading = null;
  const anns = state.days.filter(a => (a.entries || []).includes(entry.id)).map(a => a.id);
  const shows = state.shows.filter(s => s.entries.includes(entry.id)).map(s => s.id);
  state.editing = { e: JSON.parse(JSON.stringify(entry)), isNew, fromReader, added: [], removed: [], addedMedia: [], removedMedia: [], hash: null, sug: [], anns, annsOrig: [...anns], shows, showsOrig: [...shows],
    local: [], pending: [], base: entry.updatedAt || null, attempts: [], draft };   // 草稿用：本机有的照片、还没上传的照片、改的是云端哪一版、发过哪几次
  if (draft) for (const k of ['added', 'removed', 'addedMedia', 'removedMedia', 'anns', 'annsOrig', 'shows', 'showsOrig', 'local', 'pending', 'base', 'attempts']) state.editing[k] = JSON.parse(JSON.stringify(draft[k]));
  if (link) { state.editing.anns.push(...link.anns || []); state.editing.shows.push(...link.shows || []); }   // 从一句话 / 一场演出展开写的：发布时连回去
  state.editing.first = state.editing.saved = edKey(state.editing);
  state.editing.unlock = holdLock(entry.id);
  renderEditor();
  $('#editor').hidden = false;
  (isNew || fromReader ? $('#ed-body') : $('#ed-title')).focus({ preventScroll: true });
  if (fromReader) $('#ed-body').setSelectionRange(0, 0);
  autosize();
}
function renderEditor() {
  const { e, isNew, draft } = state.editing;
  const nbOptions = sortedNotebooks().map(n => `<option value="${n.id}" ${n.id === e.notebookId ? 'selected' : ''}>${esc(n.name)}</option>`).join('');
  $('#editor').innerHTML = `
  <div class="sheet" role="dialog" aria-modal="true" aria-label="${isNew ? '写日记' : '编辑日记'}">
    <div class="sheet-bar">
      <div class="bar-left">
        <label class="sr-only" for="ed-date">日期和时间</label>
        <input type="datetime-local" id="ed-date" value="${e.date}">
        <label class="sr-only" for="ed-notebook">放进哪个日记本</label>
        <select id="ed-notebook" class="nb-select">${nbOptions}</select>
      </div>
      <div class="bar-actions">
        ${draft ? '<button type="button" class="text-btn danger" id="ed-drop">删除草稿</button>' : isNew ? '' : '<button type="button" class="text-btn danger" id="ed-del">删除</button>'}
        <button type="button" class="btn ghost" id="ed-draft" title="先存在这台设备的草稿箱里，不发布">存草稿</button>
        <button type="button" class="btn" id="ed-done" title="${draft ? '⌘↵' : 'Esc 或 ⌘↵'}">${draft ? '发布' : '完成'}</button>
      </div>
      <div class="fmt-bar" role="toolbar" aria-label="正文格式">
      <button type="button" data-fmt="**" title="粗体（⌘B）" aria-label="粗体"><b>B</b></button>
      <button type="button" data-fmt="*" title="斜体（⌘I）" aria-label="斜体"><i>I</i></button>
      <button type="button" data-fmt="++" title="下划线（⌘U）" aria-label="下划线"><u>U</u></button>
      <button type="button" data-fmt="~~" title="删除线" aria-label="删除线"><s>S</s></button>
      <button type="button" data-fmt=">" title="引用：整行变成灰色" aria-label="引用">"C"</button>
    </div>
    </div>
    <label class="sr-only" for="ed-title">标题</label>
    <input id="ed-title" class="ed-title" placeholder="标题" value="${esc(e.title)}" autocomplete="off">
    <label class="sr-only" for="ed-body">正文</label>
    <textarea id="ed-body" class="ed-body" placeholder="今天发生了什么……">${esc(e.body)}</textarea>
    <div class="tag-suggest" id="ed-tagsug" role="group" aria-label="已有标签，点一下补全" hidden></div>

    <div class="ed-attach">
      <div class="ed-photos" id="ed-photos"></div>
      <div class="audio-list" id="ed-audios"></div>
      <div class="link-list" id="ed-links"></div>
      <div class="ed-anns" id="ed-anns"></div>
      <div class="ed-anns" id="ed-shows"></div>
      <div class="link-form" id="ed-link-form" hidden>
        <label class="sr-only" for="ed-link-url">链接地址</label>
        <input id="ed-link-url" type="url" placeholder="粘贴链接，比如一首歌、一部电影" autocomplete="off">
        <label class="sr-only" for="ed-link-title">链接标题</label>
        <input id="ed-link-title" placeholder="标题" autocomplete="off">
        <button type="button" class="btn ghost small" id="ed-link-add">添加链接</button>
        <button type="button" class="text-btn" id="ed-link-cancel">取消</button>
      </div>
      <div class="link-form" id="ed-ann-form" hidden></div>
      <div class="link-form" id="ed-show-form" hidden></div>
      <div class="add-menu" id="ed-add-menu">
        <button type="button" class="add-btn" id="ed-add" aria-expanded="false" aria-controls="ed-add-opts">＋ 添加</button>
        <span class="add-opts" id="ed-add-opts" hidden>
          <label class="add-opt" for="ed-file" id="add-photo" tabindex="0">照片</label>
          <label class="add-opt" for="ed-audio-file" id="add-audio" tabindex="0">录音</label>
          <button type="button" class="add-opt" id="add-link">链接</button>
          <button type="button" class="add-opt" id="add-ann">时间轴</button>
          <button type="button" class="add-opt" id="add-show">现场</button>
        </span>
        <span class="add-status" id="ed-add-status" role="status"></span>
      </div>
      <input type="file" id="ed-file" accept="image/*" multiple hidden>
      <input type="file" id="ed-audio-file" accept="audio/*,.m4a,.mp3,.wav,.aac,.caf" multiple hidden>
    </div>

    <div class="sheet-foot"><span id="ed-words"></span><span id="ed-saved">${e.updatedAt ? '上次修改 ' + fmtEdited(e.updatedAt) : draft ? '关闭时存回草稿箱' : '关闭时自动保存'}</span></div>
  </div>`;
  renderEdPhotos(); renderEdAudios(); renderEdLinks(); renderEdAnns(); renderEdShows(); updateWords();
}
function renderEdPhotos() {
  const { e } = state.editing;
  const box = $('#ed-photos');
  box.innerHTML = e.photos.map(p => `<div class="ed-photo"><img data-photo="${p}" data-zoom="1" alt="日记照片"><button type="button" data-rmphoto="${p}" aria-label="移除这张照片">×</button></div>`).join('');
  hydrate(box);
}
function renderEdAudios() {
  const box = $('#ed-audios');
  box.innerHTML = audiosHTML(state.editing.e.audios, true);
  hydrate(box);
}
function renderEdLinks() {
  $('#ed-links').innerHTML = linksHTML(state.editing.e.links, true);
}
// 关联的时间轴：存在日子那边（anniversary.entries），点“完成”时一起保存
function renderEdAnns() {
  const ed = state.editing;
  const list = ed.anns.map(id => state.days.find(a => a.id === id)).filter(Boolean).sort((x, y) => x.date.localeCompare(y.date));
  $('#ed-anns').innerHTML = list.length ? `<p class="dialog-label">关联的时间轴</p>${list.map(a => `<div class="ed-ann">${a.emoji ? `<span class="ann-emoji" aria-hidden="true">${esc(a.emoji)}</span>` : ''}
    <span class="ann-main"><span class="lk-title">${esc(annName(a))}</span><span class="ann-sub">${fmtFull(a.date)}</span></span>
    <button type="button" data-rmann="${a.id}" aria-label="取消关联“${esc(annName(a))}”">×</button></div>`).join('')}` : '';
}
// 选一个日子：这篇手记当天的排在前面，其他按日期从近到远
function showAnnForm(open) {
  const ed = state.editing, box = $('#ed-ann-form');
  box.hidden = !open;
  $('#ed-add-menu').hidden = open;
  if (!open) { box.innerHTML = ''; return; }
  setAddMenu(false);
  const day = ed.e.date.slice(0, 10);
  const pool = state.days.filter(a => !ed.anns.includes(a.id));
  if (!pool.length) { box.innerHTML = '<span class="muted">时间轴上没有可以关联的日子了。</span><button type="button" class="text-btn" id="ed-ann-cancel">好的</button>'; return; }
  const opt = a => `<option value="${a.id}">${esc((a.emoji ? a.emoji + ' ' : '') + annName(a).slice(0, 40))} · ${a.date}</option>`;
  const same = pool.filter(a => a.date === day), rest = pool.filter(a => a.date !== day).sort((x, y) => y.date.localeCompare(x.date));
  box.innerHTML = `<label class="sr-only" for="ed-ann-pick">选一个时间轴上的日子</label>
    <select id="ed-ann-pick" class="ann-pick"><option value="">选一个时间轴上的日子……</option>
      ${same.length ? `<optgroup label="这一天">${same.map(opt).join('')}</optgroup>` : ''}
      ${rest.length ? `<optgroup label="${same.length ? '其他日子' : '全部'}">${rest.map(opt).join('')}</optgroup>` : ''}</select>
    <button type="button" class="text-btn" id="ed-ann-cancel">取消</button>`;
  $('#ed-ann-pick').focus();
}
// 把这篇手记的关联写回各个日子；返回 false 表示没存上
async function saveEntryAnns(ed) {
  const id = ed.e.id;
  const changed = state.days.filter(a => (a.entries || []).includes(id) !== ed.anns.includes(a.id))
    .map(a => ({ ...a, entries: ed.anns.includes(a.id) ? [...(a.entries || []), id] : (a.entries || []).filter(x => x !== id), updatedAt: new Date().toISOString() }));
  if (!changed.length) return true;
  try { await Store.putMany('anniversaries', changed); } catch (err) { return false; }
  changed.forEach(n => { state.days[state.days.findIndex(d => d.id === n.id)] = n; });
  ed.annsOrig = [...ed.anns];
  return true;
}
function updateWords() {
  const { e } = state.editing;
  $('#ed-words').textContent = `${countWords(e.title + ' ' + e.body)} 字`;
}
function autosize() {
  const ta = $('#ed-body');
  if (!ta) return;
  const sheet = ta.closest('.sheet');
  const keep = sheet.scrollTop;          // 改高度时不要让页面跳回顶部
  ta.style.height = 'auto';
  ta.style.height = Math.max(240, ta.scrollHeight) + 'px';
  sheet.scrollTop = keep;
}

/* “＋ 添加”：点开才出现 照片 / 录音 / 链接 */
function setAddMenu(open) {
  const btn = $('#ed-add');
  if (!btn) return;
  btn.setAttribute('aria-expanded', String(open));
  $('#ed-add-opts').hidden = !open;
}
function setAddBusy(text) {
  const menu = $('#ed-add-menu');
  if (!menu) return;
  menu.classList.toggle('busy', !!text);
  $('#ed-add-status').textContent = text || '';
  if (text) setAddMenu(false);
}
function showLinkForm(open) {
  $('#ed-link-form').hidden = !open;
  $('#ed-add-menu').hidden = open;
  if (open) { setAddMenu(false); $('#ed-link-url').focus(); }
  else { $('#ed-link-url').value = ''; $('#ed-link-title').value = ''; }
}
function addLinkFromForm() {
  const ed = state.editing;
  const url = normalizeURL($('#ed-link-url').value);
  if (!url) { toast('这个链接看起来不对，请检查一下'); return; }
  const link = { url, title: $('#ed-link-title').value.trim() };
  ed.e.links.push(link);
  renderEdLinks();
  showLinkForm(false);
  fillLinkInfo(link);
}

/* 正文格式按钮：选中文字点一下加上符号，再点一下去掉；“引用”是给选中的每一行开头加 “> ” */
function replaceInBody(ta, start, end, text) {
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(start, end);
  // 用 insertText 才能 ⌘Z 撤销；不支持的浏览器直接改
  if (!document.execCommand || !document.execCommand('insertText', false, text)) ta.setRangeText(text, start, end, 'end');
}
function applyFormat(mark) {
  const ta = $('#ed-body');
  if (!ta || !state.editing) return;
  const v = ta.value;
  // 手机上点按钮时正文可能已经失去焦点，就用最后记下的选区
  const saved = document.activeElement !== ta && state.editing.sel;
  let s = saved ? saved[0] : ta.selectionStart, e = saved ? saved[1] : ta.selectionEnd;
  if (mark === '>') {
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', e > s && v[e - 1] === '\n' ? e - 1 : e); if (le < 0) le = v.length;
    const lines = v.slice(ls, le).split('\n');
    const allQuoted = lines.every(l => QUOTE_RE.test(l) || !l.trim());
    const out = lines.map(l => allQuoted ? l.replace(QUOTE_RE, '') : (QUOTE_RE.test(l) || !l.trim() ? l : '> ' + l)).join('\n');
    replaceInBody(ta, ls, le, out);
    ta.setSelectionRange(ls, ls + out.length);
  } else {
    const n = mark.length;
    const sel = v.slice(s, e);
    if (sel.startsWith(mark) && sel.endsWith(mark) && sel.length >= 2 * n) {          // 选中的连符号一起：去掉
      const inner = sel.slice(n, -n);
      replaceInBody(ta, s, e, inner); ta.setSelectionRange(s, s + inner.length);
    } else if (v.slice(s - n, s) === mark && v.slice(e, e + n) === mark && !(mark === '*' && (v[s - 2] === '*' || v[e + 1] === '*'))) {   // 两边已经有符号：去掉
      replaceInBody(ta, s - n, e + n, sel); ta.setSelectionRange(s - n, e - n);
    } else {
      // 选区两头的空格留在外面，不然符号不生效
      const lead = sel.length - sel.trimStart().length, trail = sel.length - sel.trimEnd().length;
      const core = sel.trim();
      if (!core) { replaceInBody(ta, s, e, mark + mark); ta.setSelectionRange(s + n, s + n); }
      else {
        replaceInBody(ta, s + lead, e - trail, mark + core + mark);
        ta.setSelectionRange(s + lead + n, s + lead + n + core.length);
      }
    }
  }
  state.editing.e.body = ta.value;
  autosize(); updateWords();
}

/* 正文里输入 # 时，提示已有的标签，点一下（或按 Tab）补全 */
function hashAtCaret() {
  const ta = $('#ed-body');
  if (!ta || ta.selectionStart !== ta.selectionEnd) return null;
  const m = ta.value.slice(0, ta.selectionStart).match(new RegExp(`${TAG_BEFORE}#(${TAG_CHARS}*)$`));
  return m ? { start: ta.selectionStart - m[2].length - 1, end: ta.selectionStart, query: m[2] } : null;
}
function renderTagSuggest() {
  const ed = state.editing;
  const box = $('#ed-tagsug');
  if (!ed || !box) return;
  const h = document.activeElement && document.activeElement.id === 'ed-body' ? hashAtCaret() : null;
  let list = [];
  if (h) {
    const q = h.query.toLowerCase();
    const counts = tagCounts();
    list = state.tags
      .filter(t => t.name.toLowerCase() !== q && t.name.toLowerCase().includes(q))
      .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || (counts.get(b.id) || 0) - (counts.get(a.id) || 0))
      .slice(0, 8);
  }
  ed.hash = list.length ? h : null;
  ed.sug = list.map(t => t.name);
  box.hidden = !list.length;
  box.innerHTML = list.length ? `<span class="lab">已有标签</span>` + list.map((t, i) => `<button type="button" data-hashtag="${i}">#${esc(t.name)}</button>`).join('') + '<span class="lab">Tab 补全第一个</span>' : '';
}
function insertHashtag(name) {
  const ed = state.editing;
  const ta = $('#ed-body');
  if (!ed || !ed.hash || !ta) return;
  const { start, end } = ed.hash;
  const after = ta.value.slice(end);
  ta.focus({ preventScroll: true });
  ta.setRangeText('#' + name + (/^\s/.test(after) ? '' : ' '), start, end, 'end');
  ed.e.body = ta.value;
  autosize(); updateWords(); renderTagSuggest();
}

// 正文里的标签名 → 标签 id；还没有的标签会新建（一次性存进数据库）
const freshTags = new Map();   // 新建过、但可能没收到回音的标签：重试时用同一个 id，不会建出两个
async function ensureTags(names) {
  const fresh = [];
  for (const name of names) {
    if (!tagByName(name) && !fresh.some(t => t.name.toLowerCase() === name.toLowerCase())) {
      const k = name.toLowerCase();
      if (!freshTags.has(k)) freshTags.set(k, { id: uid(), name, createdAt: new Date().toISOString() });
      fresh.push(freshTags.get(k));
    }
  }
  if (fresh.length) {
    await Store.putMany('tags', fresh);
    fresh.forEach(t => { freshTags.delete(t.name.toLowerCase()); if (!tagByName(t.name)) state.tags.push(t); });
  }
  return names.map(n => tagByName(n).id);
}

async function addPhotos(files) {
  const ed = state.editing;
  for (let i = 0; i < files.length; i++) {
    setAddBusy(`照片上传中 ${i + 1} / ${files.length}……`);
    try {
      const data = await compressImage(files[i]);
      const id = uid();
      let local = true;
      try { await Drafts.putFile(id, data); ed.local.push(id); } catch (err) { local = false; }   // 先在本机留一份
      try { if (isOffline()) throw new Error('network'); await inTime(Store.putPhoto(id, data), 30000); }
      catch (err) {
        if (!local) throw err;
        ed.pending.push(id);
        toast('网络不好，照片先存在本机，发布时再上传', 4000);
      }
      state.urls.set('p:' + id, { url: data, until: Date.now() + 3600 * 1000 });
      ed.e.photos.push(id);
      ed.added.push(id);
    } catch (err) {
      toast(err.message && !/fetch|network/i.test(err.message) ? err.message : '照片没能上传，可能是网络断了', 5000);
    }
  }
  if (state.editing === ed) { setAddBusy(''); renderEdPhotos(); }
}
async function addAudios(files) {
  const ed = state.editing;
  if (isOffline()) { toast('录音文件比较大，要联网才能加。可以先存草稿，联网后再点开加上。', 5000); return; }
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (file.size > MAX_AUDIO) { toast(`“${file.name}”有 ${fmtSize(file.size)}，超过 50MB 的上限`, 5000); continue; }
    setAddBusy(`录音上传中 ${i + 1} / ${files.length}……`);
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const mime = file.type || AUDIO_EXT[ext] || 'audio/mp4';
    try {
      const id = uid();
      await Store.putMedia(id, file, mime);
      ed.e.audios.push({ id, name: file.name, mime, size: file.size });
      ed.addedMedia.push(id);
    } catch (err) {
      toast(`“${file.name}”没能上传：${/mime|type/i.test(err.message || '') ? '不支持这种音频格式' : '可能是网络断了'}`, 5000);
    }
  }
  if (state.editing === ed) { setAddBusy(''); renderEdAudios(); }
}

const isEmptyEntry = e => !e.title && !e.body.trim() && !e.photos.length && !e.audios.length && !e.links.length;
async function quietly(fn) { try { await fn(); } catch (err) { console.warn(err); } }

function edBusy() {
  const busy = !!$('#ed-add-menu') && $('#ed-add-menu').classList.contains('busy');
  if (busy) toast('还在上传文件或读取链接，请等一下再点');
  return busy;
}
// 点“完成”：先存一份在本机，再发到云端。发不出去就留在草稿箱里，联网后自动发
async function saveEditor() {
  const ed = state.editing;
  if (!ed || ed.closing || edBusy()) return;
  const e = ed.e;
  e.title = e.title.trim();
  if (ed.isNew && isEmptyEntry(e)) {
    ed.closing = true;
    await quietly(() => dropDraft(makeDraft(ed, 'draft')));
    closeEditor();
    render();
    return;
  }
  if (!ed.draft && edKey(ed) === ed.first) {   // 什么都没改
    ed.closing = true;
    if (ed.kept) await quietly(() => Drafts.del({ id: e.id, local: [] }));
    closeEditor();
    render();
    return;
  }
  lockEditor(true);
  const d = makeDraft(ed, 'queued');
  let kept = true;
  try { await Drafts.put(d); } catch (err) { kept = false; console.warn('没能存在本机', err); }
  const r = isOffline() ? 'fail' : await publishDraft(d);
  if (r !== 'ok' && !kept) {   // 本机和云端都没存上：编辑页不能关
    Object.assign(ed, { pending: d.pending, attempts: d.attempts, base: d.base });
    lockEditor(false);
    if (r !== 'conflict') { toast('没能保存，可能是网络断了。内容还在编辑页里，联网后再点“完成”。', 6000); return; }
    await resolveConflict(d);
    if (state.entries.some(x => x.id === d.id && x.updatedAt === d.base)) { closeEditor(); render(); }
    return;
  }
  await refreshDrafts();
  closeEditor();
  render();             // 从阅读页进来的，会回到这篇的阅读页
  if (r === 'conflict') return resolveConflict(d);
  if (r !== 'ok') toast(failText(d), 6000);
  else if (ed.isNew || ed.draft) toast(ed.draft ? '已发布' : '已保存');
}
function closeEditor() {
  const id = state.editing && state.editing.e.id;
  if (state.editing) state.editing.unlock();
  state.editing = null;
  $('#editor').hidden = true;
  $('#editor').innerHTML = '';
  const card = id && document.querySelector(`.entry[data-id="${id}"]`);
  if (card) card.focus({ preventScroll: true });
  if (!state.offline) return;
  if (state.loaded) finishBoot(); else if (state.reconnect) location.reload(); else renderOffline();   // 写的时候连上网了
}
async function deleteEntry(id) {
  const e = state.entries.find(x => x.id === id) || (state.editing && state.editing.e);
  await inTime(Store.del('entries', id));
  const photos = [...(e.photos || []), ...(state.editing ? state.editing.added : [])];
  const media = [...(e.audios || []).map(a => a.id), ...(state.editing ? state.editing.addedMedia : [])];
  for (const p of photos) { await quietly(() => Store.delPhoto(p)); state.urls.delete('p:' + p); }
  for (const m of media) { await quietly(() => Store.delMedia(m)); state.urls.delete('m:' + m); }
  state.entries = state.entries.filter(x => x.id !== id);
  const local = [...((state.drafts.find(d => d.id === id) || {}).local || []), ...(state.editing ? state.editing.local : [])];
  await quietly(() => Drafts.del({ id, local }));   // 这篇的草稿也不留
  state.drafts = state.drafts.filter(d => d.id !== id);
}

/* ---------- 草稿箱（v0.17，只有手记） ----------
   草稿存在这台设备的浏览器里（IndexedDB），不在云端，也不在自动备份里。Drafts 是唯一碰它的地方。
     drafts：一篇草稿一条，id 就是日记的 id；files：断网时加的照片（压缩好的），发布时再上传。
   草稿的 state：auto 正在写、随时自动存的 / draft 自己存的，点“发布”才发 / queued 点过“完成”，联网后自动发 / conflict 云端也改过，要选一份。
   只有云端确认存好了，才会删掉本机的草稿。 */
const Drafts = (() => {
  let user = null, opening = null;
  const local = new Set();   // 本机有存的照片 id
  const open = () => opening = opening || new Promise((resolve, reject) => {
    const r = indexedDB.open('a-tape', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('drafts', { keyPath: 'id' }); r.result.createObjectStore('files', { keyPath: 'id' }); };
    r.onsuccess = () => {
      r.result.onclose = () => { opening = null; };
      r.result.onversionchange = () => { r.result.close(); opening = null; };
      resolve(r.result);
    };
    r.onerror = () => { opening = null; reject(r.error); };
  });
  async function run(mode, fn, again = true) {
    try {
      const db = await open();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(['drafts', 'files'], mode);
        const req = fn(tx.objectStore('drafts'), tx.objectStore('files'));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('没能写进本机'));
      });
    } catch (err) {
      if (!again || err.name !== 'InvalidStateError') throw err;   // 连接被系统断开（iPhone 切后台会这样）：重连一次
      opening = null;
      return run(mode, fn, false);
    }
  }
  return {
    local,
    setUser(id) { user = id; },
    async all() {
      const list = (await run('readonly', d => d.getAll())).filter(d => d.user === user).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      list.forEach(d => d.local.forEach(p => local.add(p)));
      return list;
    },
    get: id => run('readonly', d => d.get(id)),
    put: d => run('readwrite', s => s.put({ ...d, user })),
    del: d => run('readwrite', (s, f) => { s.delete(d.id); d.local.forEach(p => f.delete(p)); }),
    putFile: async (id, data) => { await run('readwrite', (s, f) => f.put({ id, data })); local.add(id); },
    getFile: async id => ((await run('readonly', (s, f) => f.get(id))) || {}).data || null,
    delFile: id => run('readwrite', (s, f) => f.delete(id)),
  };
})();
const isOffline = () => !state.loaded || navigator.onLine === false;
const inTime = (p, ms = 15000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('network timeout')), ms); })]).finally(() => clearTimeout(t)); };
const isNetError = err => /fetch|network|load failed|timeout|connection/i.test((err && err.message) || '');

/* 正在编辑的那篇挂一个“锁”：别的窗口就不会同时打开它，也不会把它发出去。窗口关掉或崩溃时浏览器会自动解开 */
function holdLock(id) {
  if (!navigator.locks) return () => {};
  let done; const until = new Promise(r => { done = r; });
  navigator.locks.request('edit:' + id, { ifAvailable: true }, lock => lock && until).catch(() => {});
  return done;
}
async function lockedDrafts() {
  if (!navigator.locks) return new Set();
  return new Set((await navigator.locks.query()).held.map(l => l.name));
}
async function refreshDrafts() {
  try { state.drafts = await Drafts.all(); } catch (err) { console.warn('读不到草稿箱', err); }
}

/* ----- 边写边存 ----- */
const edKey = ed => JSON.stringify([ed.e, ed.anns, ed.shows, ed.pending]);
function makeDraft(ed, st) {
  const { e, isNew, anns, annsOrig, shows, showsOrig, added, removed, addedMedia, removedMedia, local, pending, base, attempts } = ed;
  return JSON.parse(JSON.stringify({ id: e.id, e, isNew, anns, annsOrig, shows, showsOrig, added, removed, addedMedia, removedMedia, local, pending, base, attempts, state: st, savedAt: new Date().toISOString() }));
}
async function autosaveDraft() {
  const ed = state.editing;
  if (!ed || ed.closing) return;
  const key = edKey(ed);
  if (key === ed.saved) return;
  ed.saved = key;
  if (!ed.draft && (key === ed.first || (ed.isNew && isEmptyEntry(ed.e)))) {   // 又改回原样了：不用留草稿
    if (ed.kept) { ed.kept = false; await quietly(() => Drafts.del({ id: ed.e.id, local: [] })); }
    return;
  }
  ed.kept = true;
  let ok = true;
  try { await Drafts.put(makeDraft(ed, ed.draft ? 'draft' : 'auto')); }
  catch (err) { ok = false; ed.saved = null; console.warn('草稿没能存进本机', err); }
  const hint = $('#ed-saved');
  if (hint && state.editing === ed) hint.textContent = ok ? `已存在本机 ${localISO(new Date()).slice(11)}` : '没能存在本机，请尽快点“完成”';
}
setInterval(autosaveDraft, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) autosaveDraft(); });
window.addEventListener('pagehide', autosaveDraft);

// 收起编辑页（存进本机之后）。lock：保存时整页不能再改，免得漏掉后面打的字
function lockEditor(on) {
  const ed = state.editing, sheet = $('#editor .sheet');
  ed.closing = on;
  sheet.inert = on;
  $('#ed-done').textContent = on ? '正在保存……' : ed.draft ? '发布' : '完成';
}
async function storeDraft() {
  const ed = state.editing;
  if (!ed || ed.closing) return;
  if (edBusy()) return;
  ed.e.title = ed.e.title.trim();
  if (ed.isNew && isEmptyEntry(ed.e)) return saveEditor();   // 什么都没写：不留
  if (!ed.draft && edKey(ed) === ed.first) { closeEditor(); render(); return; }
  lockEditor(true);
  try { await Drafts.put(makeDraft(ed, 'draft')); }
  catch (err) { lockEditor(false); toast('没能存进草稿箱：这个浏览器不让网站存东西（比如无痕模式）。内容还在编辑页里。', 6000); return; }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // 请浏览器不要自动清掉
  await refreshDrafts();
  closeEditor();
  render();
  toast('已存进草稿箱');
}
// 点纸外面、按 Esc：草稿还是存回草稿箱，不会不小心发出去
function leaveEditor() {
  const d = state.editing.draft;
  return d && d.state !== 'queued' ? storeDraft() : saveEditor();
}

/* ----- 发布 ----- */
const publishing = new Set();
function draftConflict(d, cloud) {
  if (!cloud) return !d.isNew;                                  // 在别的设备上删掉了
  const at = cloud.updatedAt || null;
  return at !== (d.base || null) && !d.attempts.includes(at);   // attempts：自己发过、但没收到回音的，不算别人改的
}
// 关联只补上这篇草稿改动的部分，不动别处后来加的
const mergeLinks = (cur, orig, now) => [...cur.filter(i => now.includes(i) || !orig.includes(i)), ...now.filter(i => !orig.includes(i) && !cur.includes(i))];

// 返回 'ok' | 'fail' | 'conflict' | 'busy'。每一步做完都记进草稿，中途断网可以接着来
async function publishDraft(d, force = false) {
  if (publishing.has(d.id)) return 'busy';
  publishing.add(d.id);
  const keep = () => quietly(() => Drafts.put(d));
  try {
    delete d.error;
    if (!force && draftConflict(d, await inTime(Store.get('entries', d.id)))) { d.state = 'conflict'; await keep(); return 'conflict'; }
    for (const p of [...d.pending]) {
      const data = await Drafts.getFile(p);
      if (!data) throw new Error('有一张照片在这台设备上找不到了，请点开草稿把它去掉或重新添加');
      await inTime(Store.putPhoto(p, data), 60000);
      d.pending = d.pending.filter(x => x !== p);
      await keep();
    }
    const e = d.e;
    if (!nbById(e.notebookId)) e.notebookId = defaultNotebookId();
    e.tags = await inTime(ensureTags(tagsInText(e.body)));   // 标签以正文里的 #标签 为准
    const i = state.entries.findIndex(x => x.id === e.id);
    const changed = force || i < 0 || JSON.stringify({ ...state.entries[i], updatedAt: null }) !== JSON.stringify({ ...e, updatedAt: null });
    if (changed) {
      e.updatedAt = new Date().toISOString();
      d.attempts.push(e.updatedAt);
      await keep();
      await inTime(Store.put('entries', e));
      d.base = e.updatedAt;
      if (i >= 0) state.entries[i] = e; else state.entries.push(e);
      for (const p of d.removed) { await quietly(() => inTime(Store.delPhoto(p))); state.urls.delete('p:' + p); }
      for (const m of d.removedMedia) { await quietly(() => inTime(Store.delMedia(m))); state.urls.delete('m:' + m); }
    }
    const linked = { e,
      anns: mergeLinks(state.days.filter(a => (a.entries || []).includes(e.id)).map(a => a.id), d.annsOrig, d.anns),
      shows: mergeLinks(state.shows.filter(s => s.entries.includes(e.id)).map(s => s.id), d.showsOrig, d.shows) };
    if (!await inTime(saveEntryAnns(linked)) || !await inTime(saveEntryShows(linked))) throw new Error('network');
    await quietly(() => Drafts.del(d));
    state.drafts = state.drafts.filter(x => x.id !== d.id);
    return 'ok';
  } catch (err) {
    console.warn('草稿没能发布', err);
    d.error = isNetError(err) ? '' : (err.message || '');
    await keep();
    return 'fail';
  } finally { publishing.delete(d.id); }
}
const failText = d => d.error ? `没能发布：${d.error}。草稿还在草稿箱里。` : '现在连不上网，已存进草稿箱，联网后会自动发布。';

// 点草稿箱里的“发布”
async function publishFromBox(id) {
  const d = state.drafts.find(x => x.id === id);
  if (!d || publishing.has(id)) return;
  if ((await lockedDrafts()).has('edit:' + id)) { toast('这篇正在另一个窗口里编辑'); return; }
  if (d.state === 'conflict' && !isOffline()) return resolveConflict(d);
  d.state = 'queued';
  await quietly(() => Drafts.put(d));
  let r = 'fail';
  if (!isOffline()) { toast('正在发布……', 60000); r = await publishDraft(d); }
  await refreshDrafts();
  renderDraftViews();
  if (r === 'conflict') { $('#toast').hidden = true; return resolveConflict(d); }
  if (r !== 'busy') toast(r === 'ok' ? '已发布' : failText(d), r === 'ok' ? 2200 : 6000);
}
// 联网后自动发布点过“完成”的草稿
let flushing = false;
async function flushDrafts() {
  if (flushing || isOffline()) return;
  flushing = true;
  let ok = 0, clash = 0;
  const work = async () => {
    const all = await Drafts.all(), locked = await lockedDrafts();
    for (const d of all) {
      if (d.state !== 'queued' || locked.has('edit:' + d.id) || (state.editing && state.editing.e.id === d.id)) continue;
      const r = await publishDraft(d);
      if (r === 'ok') ok++;
      else if (r === 'conflict') clash++;
      else if (r === 'fail' && !d.error) break;   // 又没网了，下次再试
    }
  };
  try {
    if (navigator.locks) await navigator.locks.request('a-tape-flush', { ifAvailable: true }, lock => lock && work());
    else await work();
  } catch (err) { console.warn(err); } finally { flushing = false; }
  if (!ok && !clash) return;
  await refreshDrafts();
  renderDraftViews();
  toast((ok ? `已发布 ${ok} 篇草稿` : '') + (ok && clash ? '；' : '') + (clash ? `有 ${clash} 篇在别的设备上也改过，请到草稿箱里选留哪一份` : ''), clash ? 6000 : 3000);
}
window.addEventListener('online', () => {
  if (!state.offline) return void flushDrafts();
  if (state.editing) state.reconnect = true; else location.reload();   // 正在写：写完关掉再重新连接
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) flushDrafts(); });
setInterval(() => { if (state.drafts.some(d => d.state === 'queued')) flushDrafts(); }, 60000);

// 删掉草稿；草稿里新传的照片、录音如果没有被云端的日记用到，也一起删
async function dropDraft(d) {
  await Drafts.del(d);
  state.drafts = state.drafts.filter(x => x.id !== d.id);
  if (isOffline()) return;
  quietly(async () => {
    const cloud = d.attempts.length ? await Store.get('entries', d.id) : state.entries.find(x => x.id === d.id);   // 查不到就会报错，不删
    const used = new Set(cloud ? [...(cloud.photos || []), ...(cloud.audios || []).map(a => a.id)] : []);
    for (const p of d.added) if (!used.has(p) && !d.pending.includes(p)) await Store.delPhoto(p);
    for (const m of d.addedMedia) if (!used.has(m)) await Store.delMedia(m);
  });
}
// 几个选项的小窗口：options [[值, 文字, 样式]]，按 Esc 返回 null
function askChoice(message, options) {
  return new Promise(resolve => {
    const box = $('#confirm');
    box.onclick = null;
    box.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cf-msg">
      <p id="cf-msg" class="pre">${esc(message)}</p>
      <div class="row wrap">${options.map(([, label, cls], i) => `<button type="button" class="btn ${cls ?? 'ghost'}" data-choice="${i}">${esc(label)}</button>`).join('')}</div></div>`;
    box.hidden = false;
    const btns = [...box.querySelectorAll('[data-choice]')];
    btns[btns.length - 1].focus();
    const done = v => { box.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    btns.forEach((b, i) => { b.onclick = () => done(options[i][0]); });
  });
}
async function resolveConflict(d) {
  let cloud;
  try { cloud = await inTime(Store.get('entries', d.id)); } catch (err) { toast('现在连不上网，草稿还在草稿箱里。', 5000); return; }
  const info = e => `${e.updatedAt ? fmtEdited(e.updatedAt) + ' 改的，' : ''}${countWords((e.title || '') + ' ' + (e.body || ''))} 字`;
  const pick = cloud
    ? await askChoice(`这篇手记在别的地方也改过，只能留一份：\n草稿：${fmtEdited(d.savedAt)} 存的，${countWords(d.e.title + ' ' + d.e.body)} 字\n云端：${info(cloud)}`, [['mine', '用草稿替换云端的'], ['cloud', '用云端的，删掉草稿'], [null, '先放着', '']])
    : await askChoice('这篇手记已经在别的地方删掉了。要用草稿重新发布吗？', [['mine', '重新发布'], ['cloud', '删掉草稿'], [null, '先放着', '']]);
  if (pick === 'mine') {
    d.state = 'queued';
    const r = await publishDraft(d, true);
    toast(r === 'ok' ? '已发布' : failText(d), r === 'ok' ? 2200 : 6000);
  } else if (pick === 'cloud') {
    try { await dropDraft(d); } catch (err) { toast('没能删掉草稿，请再试一次'); return; }
    const i = state.entries.findIndex(x => x.id === d.id);
    if (cloud) { const e = { tags: [], photos: [], audios: [], links: [], title: '', body: '', ...cloud }; if (i >= 0) state.entries[i] = e; else state.entries.push(e); }
    else if (i >= 0) state.entries.splice(i, 1);
    if (!cloud && state.reading === d.id) state.reading = null;
    toast('已删掉草稿');
  }
  await refreshDrafts();
  renderDraftViews();
}

/* ----- 草稿箱页面 ----- */
async function openDraft(id, fromReader = false) {
  await refreshDrafts();
  const d = state.drafts.find(x => x.id === id);
  if (!d) { renderDraftViews(); toast('这篇草稿已经不在了'); return; }
  if (publishing.has(id)) { toast('正在发布这篇，请等一下'); return; }
  if ((await lockedDrafts()).has('edit:' + id)) { toast('这篇正在另一个窗口里编辑'); return; }
  openEditor(d.e, d.isNew, fromReader, d);
}
const DRAFT_STATE = { queued: '联网后自动发布', conflict: '云端也改过，要选一份', auto: '没写完' };
function draftsHTML() {
  if (!state.drafts.length) return '<div class="empty"><p>草稿箱是空的。</p><p class="muted">写手记时点“存草稿”，就会放在这里。</p></div>';
  return state.drafts.map(d => {
    const e = d.e, text = plainText(e.body).trim(), files = [e.photos.length && `${e.photos.length} 张照片`, e.audios.length && `${e.audios.length} 段录音`].filter(Boolean).join('、');
    const title = e.title || text.split('\n')[0] || '（没有文字）';
    return `<article class="draft">
      <button type="button" class="dr-open" data-draft="${d.id}">
        <span class="dr-title">${esc(title)}</span>
        ${e.title && text ? `<span class="dr-text">${esc(text.slice(0, 200))}</span>` : ''}
        <span class="dr-meta">${shortDate(e.date.slice(0, 10))}${files ? ' · ' + files : ''} · ${DRAFT_STATE[d.state] || (d.isNew ? '还没发布' : '修改还没发布')}</span>
        ${d.error ? `<span class="dr-meta dr-err">上次没发出去：${esc(d.error)}</span>` : ''}
      </button>
      <span class="dr-acts"><button type="button" class="text-btn danger" data-draftdel="${d.id}">删除</button><button type="button" class="btn ghost small" data-draftpub="${d.id}">发布</button></span>
    </article>`;
  }).join('');
}
const DRAFT_NOTE = '草稿只存在这台设备的浏览器里，发布之后才会到云端。';
function renderDraftsPage() {
  setTitle('草稿箱', `${state.drafts.length} 篇`);
  $('#banner-slot').innerHTML = '';
  $('#timeline').innerHTML = `<p class="muted dr-note">${DRAFT_NOTE}</p>${draftsHTML()}`;
}
// 时间线最上面的一行入口，有草稿才出现
const draftBar = () => state.drafts.length ? `<button type="button" class="draft-bar" data-page="drafts">草稿箱 · ${state.drafts.length} 篇还没发布<span aria-hidden="true">→</span></button>` : '';
// 后台更新了草稿：别打断正在做的事
function renderDraftViews() {
  if (state.offline) return renderOffline();
  if (!state.loaded || state.editing || state.dEditing || state.editTags || state.mpanel || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  render();
}

/* ----- 断网时打开网站：只能写草稿的简单页面 ----- */
function renderOffline() {
  $('#offline').innerHTML = `<div class="off-inner">
    <h1>一卷磁带</h1>
    <p>现在连不上网，看不到以前的手记，但可以先写草稿。</p>
    ${state.offlineWhy ? `<p class="muted">${esc(state.offlineWhy)}</p>` : ''}
    <div class="off-acts"><button type="button" class="btn" id="off-new">写一篇草稿</button><button type="button" class="btn ghost" id="off-retry">重新连接</button></div>
    <h2>草稿箱</h2><p class="muted dr-note">${DRAFT_NOTE}</p>${draftsHTML()}</div>`;
}
async function goOffline(why = '') {
  const last = readPref('lastUser', null), cache = readPref('shell', {});
  state.offline = true;
  state.offlineWhy = why;
  Drafts.setUser(last.id);
  if (!state.notebooks.length) state.notebooks = cache.notebooks || [];
  if (!state.tags.length) state.tags = cache.tags || [];
  if (!state.prefs.defaultNotebook) state.prefs = { ...state.prefs, defaultNotebook: cache.defaultNotebook };
  await refreshDrafts();
  if (!state.offline) return;   // 等的时候已经连上了
  renderOffline();
  $('#loading').hidden = true;
  $('#login').hidden = true;
  $('#offline').hidden = false;
}
// 上次没点“完成”就关掉的（比如浏览器被系统关了）：放进草稿箱，并问要不要接着写。返回是否打开了编辑页
async function recoverDrafts() {
  const locked = await lockedDrafts();
  const left = state.drafts.filter(d => d.state === 'auto' && !locked.has('edit:' + d.id));
  if (!left.length) return false;
  for (const d of left) { d.state = 'draft'; await quietly(() => Drafts.put(d)); }
  render();
  const go = await askChoice(`上次有 ${left.length} 篇手记没写完就关掉了，已经放进草稿箱。`, [[null, '以后再写'], ['go', '接着写', '']]);
  if (go) await openDraft(left[0].id);
  return !!go;
}

/* ---------- 日记本 ---------- */
async function createNotebook(name) {
  name = name.trim();
  if (!name) return;
  if (state.notebooks.some(n => n.name === name)) { toast('已经有同名的日记本了'); return; }
  const maxOrder = Math.max(0, ...state.notebooks.map(n => n.order ?? 0));
  const nb = { id: uid(), name, order: maxOrder + 1, createdAt: new Date().toISOString() };
  try { await Store.put('notebooks', nb); } catch (err) { toast('没能新建日记本，可能是网络断了'); return; }
  state.notebooks.push(nb);
  if (state.section === 'days') Object.assign(state, { dbook: nb.id, dview: 'list', dopen: false }); else state.notebook = nb.id;
  toast(`已新建日记本“${name}”`);
}
async function finishAddingNotebook(save) {
  if (!state.addingNotebook) return;
  const input = $('#new-nb');
  const value = input ? input.value : '';
  state.addingNotebook = false;
  if (save && value.trim()) await createNotebook(value);
  render();
}
async function deleteNotebook(id) {
  const nb = nbById(id);
  const others = sortedNotebooks().filter(n => n.id !== id);
  if (!others.length) return;
  const target = others[0];
  const inside = state.entries.filter(e => e.notebookId === id);
  const days = state.days.filter(a => a.notebookId === id), shows = state.shows.filter(x => x.notebookId === id);
  const parts = [[inside, '篇手记'], [days, '句话'], [shows, '场演出']].filter(([l]) => l.length).map(([l, u]) => `${l.length} ${u}`).join('、');
  const msg = parts
    ? `删除日记本“${nb.name}”？里面的 ${parts}会移到“${target.name}”，不会被删掉。`
    : `删除日记本“${nb.name}”？`;
  if (!await askConfirm(msg, '删除日记本')) return;
  try {
    for (const e of inside) e.notebookId = target.id;
    [...days, ...shows].forEach(x => { x.notebookId = target.id; });
    await Store.putMany('entries', inside);
    await Store.putMany('anniversaries', days);
    await Store.putMany('shows', shows);
    await Store.del('notebooks', id);
  } catch (err) { toast('没能删除日记本，可能是网络断了'); await loadAll(); render(); return; }
  state.notebooks = state.notebooks.filter(n => n.id !== id);
  if (state.notebook === id) state.notebook = null;
  if (state.dbook === id) state.dbook = null;
  render();
}

/* ---------- 标签：改名 / 删除（正文里的 #标签 一起改） ---------- */
function tagDialog(tag) {
  if (!tag) return;
  const n = state.entries.filter(e => e.tags.includes(tag.id)).length;
  const nDay = state.days.filter(a => annTagIds(a).includes(tag.id)).length;
  const curCat = noteGroup({ tags: [tag.id] });
  const box = $('#confirm');
  box.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="tg-msg">
    <p id="tg-msg">标签 <span class="htag">#${esc(tag.name)}</span>，用在 ${n} 篇手记${nDay ? `、时间轴上的 ${nDay} 句话` : ''}里。</p>
    <label class="dialog-label" for="tg-name">改名</label>
    <input id="tg-name" class="dialog-input" value="${esc(tag.name)}" autocomplete="off">
    ${tagGroups().length ? `<label class="dialog-label" for="tg-group">分组</label>
    <select id="tg-group" class="dialog-input"><option value="">不分组</option>${tagGroups().map(g => `<option value="${g.id}" ${groupOfTag(tag) === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` : ''}
    <label class="dialog-label" for="tg-cat">有这个标签的手记，在时间轴上算哪一类</label>
    <select id="tg-cat" class="dialog-input"><option value="">不上色</option>${dayGroups().map(g => `<option value="${esc(g)}" ${curCat === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
    <div class="row"><button type="button" class="text-btn danger" id="tg-del">删除这个标签</button><span class="grow"></span>
      <button type="button" class="btn ghost" id="tg-no">取消</button><button type="button" class="btn" id="tg-save">保存</button></div></div>`;
  box.hidden = false;
  $('#tg-name').focus(); $('#tg-name').select();
  const close = () => { box.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', onKey, true); };
  const onKey = ev => {
    if (ev.key === 'Escape') { ev.stopPropagation(); close(); }
    if (ev.key === 'Enter' && ev.target.id === 'tg-name' && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); $('#tg-save').click(); }
  };
  document.addEventListener('keydown', onKey, true);
  $('#tg-no').onclick = close;
  box.onclick = ev => { if (ev.target === box) close(); };
  $('#tg-save').onclick = async () => {
    const name = $('#tg-name').value, gid = $('#tg-group') ? $('#tg-group').value : groupOfTag(tag), cat = $('#tg-cat').value;
    close();
    if (cat !== curCat) {
      try { await Store.put('tags', { ...tag, dayGroup: cat }); tag.dayGroup = cat; } catch (err) { toast('没能保存，可能是网络断了'); }
    }
    if (gid !== groupOfTag(tag)) {
      try { await Store.put('tags', { ...tag, groupId: gid }); tag.groupId = gid; } catch (err) { toast('没能换分组，可能是网络断了'); }
    }
    await renameTag(tag, name);
    render();
  };
  $('#tg-del').onclick = async () => { close(); await deleteTag(tag); };
}
async function renameTag(tag, input) {
  const name = input.trim().replace(/^#/, '');
  if (!name || name === tag.name) return;
  if (!validTagName(name)) { toast('标签名里不能有空格或标点，也不能全是数字'); return; }
  if (state.tags.some(x => x.id !== tag.id && x.name.toLowerCase() === name.toLowerCase())) { toast('已经有同名标签了'); return; }
  const re = oneTagRE(tag.name);
  const touched = state.entries.filter(e => e.tags.includes(tag.id)).map(e => ({ ...e, body: e.body.replace(re, (m, before) => before + '#' + name) }));
  try {
    await Store.put('tags', { ...tag, name });
    await Store.putMany('entries', touched);
  } catch (err) { toast('没能改名，可能是网络断了'); await loadAll(); render(); return; }
  tag.name = name;
  touched.forEach(e => { state.entries[state.entries.findIndex(x => x.id === e.id)] = e; });
  render();
  toast(`已改名为 #${name}`);
}
async function deleteTag(tag) {
  if (!await askConfirm(`删除标签“${tag.name}”？手记和时间轴上的记录都会保留，手记正文里的“#${tag.name}”会变成普通文字“${tag.name}”。`, '删除标签')) return;
  const re = oneTagRE(tag.name);
  const touched = state.entries.filter(e => e.tags.includes(tag.id)).map(e => ({
    ...e, tags: e.tags.filter(x => x !== tag.id),
    body: e.body.replace(re, (m, before) => before + m.slice(before.length + 1)),
  }));
  const days = state.days.filter(a => annTagIds(a).includes(tag.id)).map(a => ({ ...a, tags: a.tags.filter(x => x !== tag.id) }));
  try {
    await Store.putMany('entries', touched);
    await Store.putMany('anniversaries', days);
    await Store.del('tags', tag.id);
  } catch (err) { toast('没能删除标签，可能是网络断了'); await loadAll(); render(); return; }
  touched.forEach(e => { state.entries[state.entries.findIndex(x => x.id === e.id)] = e; });
  days.forEach(a => { state.days[state.days.findIndex(x => x.id === a.id)] = a; });
  state.tags = state.tags.filter(x => x.id !== tag.id);
  state.tagSel = state.tagSel.filter(x => x !== tag.id);
  state.dtags = state.dtags.filter(x => x !== tag.id);
  render();
}

/* ---------- 标签分组：新建 / 改名 / 删除（删除分组不删标签，标签回到“不分组”） ---------- */
function askText(message, value = '', okLabel = '确定', extra = '') {
  return new Promise(resolve => {
    const box = $('#confirm');
    box.innerHTML = `<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="tx-msg">
      <label class="dialog-label" id="tx-msg" for="tx-in">${esc(message)}</label>
      <input id="tx-in" class="dialog-input" value="${esc(value)}" autocomplete="off">
      <div class="row">${extra}<span class="grow"></span><button type="button" class="btn ghost" id="tx-no">取消</button><button type="button" class="btn" id="tx-yes">${esc(okLabel)}</button></div></div>`;
    box.hidden = false;
    $('#tx-in').focus(); $('#tx-in').select();
    const done = v => { box.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = ev => {
      if (ev.key === 'Escape') { ev.stopPropagation(); done(null); }
      if (ev.key === 'Enter' && ev.target.id === 'tx-in' && !ev.isComposing) { ev.preventDefault(); ev.stopPropagation(); done($('#tx-in').value.trim()); }
    };
    document.addEventListener('keydown', onKey, true);
    $('#tx-no').onclick = () => done(null);
    $('#tx-yes').onclick = () => done($('#tx-in').value.trim());
    const del = $('#tx-del'); if (del) del.onclick = () => done({ del: true });
    box.onclick = ev => { if (ev.target === box) done(null); };
  });
}
async function addTagGroup() {
  const name = await askText('新分组的名字', '', '新建分组');
  if (!name) return;
  if (tagGroups().some(g => g.name === name)) { toast('已经有同名的分组了'); return; }
  try { await savePrefs({ tagGroups: [...tagGroups(), { id: uid(), name }] }); } catch (err) { toast('没能新建分组，可能是网络断了'); return; }
  renderSide();
}
async function editTagGroup(id) {
  const g = tagGroups().find(x => x.id === id);
  if (!g) return;
  const r = await askText('分组名字', g.name, '改名', '<button type="button" class="text-btn danger" id="tx-del">删除这个分组</button>');
  if (!r) return;
  try {
    if (r.del) {
      if (!await askConfirm(`删除分组“${g.name}”？里面的标签不会删除，会回到“不分组”。`, '删除分组')) return;
      const moved = state.tags.filter(t => t.groupId === id).map(t => ({ ...t, groupId: '' }));
      await Store.putMany('tags', moved);
      moved.forEach(t => { tagById(t.id).groupId = ''; });
      await savePrefs({ tagGroups: tagGroups().filter(x => x.id !== id) });
    } else if (r !== g.name) {
      if (tagGroups().some(x => x.name === r)) { toast('已经有同名的分组了'); return; }
      await savePrefs({ tagGroups: tagGroups().map(x => x.id === id ? { ...x, name: r } : x) });
    }
  } catch (err) { toast('没能保存，可能是网络断了'); }
  renderSide();
}

/* ---------- 通用：确认框 / 提示 / 大图 ---------- */
function askConfirm(message, okLabel = '确定', danger = true) {
  return new Promise(resolve => {
    const box = $('#confirm');
    box.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cf-msg">
      <p id="cf-msg">${esc(message)}</p>
      <div class="row"><button type="button" class="btn ghost" id="cf-no">取消</button><button type="button" class="btn ${danger ? 'danger' : ''}" id="cf-yes">${esc(okLabel)}</button></div></div>`;
    box.hidden = false;
    $('#cf-no').focus();
    const done = v => { box.hidden = true; box.innerHTML = ''; document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = ev => { if (ev.key === 'Escape') { ev.stopPropagation(); done(false); } };
    document.addEventListener('keydown', onKey, true);
    $('#cf-no').onclick = () => done(false);
    $('#cf-yes').onclick = () => done(true);
    box.onclick = ev => { if (ev.target === box) done(false); };
  });
}
let toastTimer;
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function showLightbox(src) {
  const lb = $('#lightbox');
  $('img', lb).src = src;
  lb.hidden = false;
}

/* ---------- 备份 ---------- */
async function exportData() {
  const photoIds = [...new Set([...state.entries.flatMap(e => e.photos), ...state.shows.map(s => s.poster).filter(Boolean)])];   // 日记照片 + 演出海报
  const audios = [...new Map(state.entries.flatMap(e => e.audios).map(a => [a.id, a])).values()];
  const photos = [], media = [];
  let failed = 0;
  for (let i = 0; i < photoIds.length; i++) {
    toast(`正在打包照片 ${i + 1} / ${photoIds.length}……`, 60000);
    try { photos.push({ id: photoIds[i], data: await Store.photoData(photoIds[i]) }); } catch (err) { failed++; }
  }
  for (let i = 0; i < audios.length; i++) {
    toast(`正在打包录音 ${i + 1} / ${audios.length}……`, 60000);
    try { media.push({ id: audios[i].id, mime: audios[i].mime, data: await Store.mediaData(audios[i].id) }); } catch (err) { failed++; }
  }
  const data = {
    app: 'paper-journal', version: 5, exportedAt: new Date().toISOString(),
    notebooks: state.notebooks, entries: state.entries, tags: state.tags, photos, media,
    anniversaries: state.days, meta: [...(state.life.birth ? [state.life] : []), state.prefs], shows: state.shows,
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `一卷磁带备份-${todayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`已导出 ${state.entries.length} 篇日记、${state.days.length} 条时间轴、${state.shows.length} 场演出、${photos.length} 张照片、${media.length} 段录音${failed ? `；有 ${failed} 个文件没能打包` : ''}`, 5000);
}
async function importData(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (e) { toast('这个文件不是有效的备份文件', 4000); return; }
  if (!data || data.app !== 'paper-journal' || !Array.isArray(data.entries)) { toast('这个文件不是一卷磁带的备份', 4000); return; }
  const anns = Array.isArray(data.anniversaries) ? data.anniversaries : [];
  const shows = Array.isArray(data.shows) ? data.shows : [];
  const ok = await askConfirm(`备份里有 ${data.entries.length} 篇日记${anns.length ? `、${anns.length} 条时间轴` : ''}${shows.length ? `、${shows.length} 场演出` : ''}。导入后会和现有内容合并，同一篇会被备份里的版本覆盖。`, '导入', false);
  if (!ok) return;
  const photos = data.photos || [], media = data.media || [];
  let failed = 0;
  try {
    for (let i = 0; i < photos.length; i++) {
      toast(`正在上传照片 ${i + 1} / ${photos.length}……`, 60000);
      try { await Store.putPhoto(photos[i].id, photos[i].data); } catch (err) { failed++; console.warn('照片上传失败', photos[i].id, err); }
    }
    for (let i = 0; i < media.length; i++) {
      toast(`正在上传录音 ${i + 1} / ${media.length}……`, 60000);
      try { await Store.putMedia(media[i].id, media[i].data, media[i].mime || 'audio/mp4'); } catch (err) { failed++; console.warn('录音上传失败', media[i].id, err); }
    }
    toast('正在保存日记……', 60000);
    // 自动建的空日记本，如果和备份里的同名就删掉，避免出现两个同名日记本
    const incoming = data.notebooks || [];
    for (const n of state.notebooks) {
      const dup = !incoming.some(x => x.id === n.id) && incoming.some(x => x.name === n.name);
      if (dup && !state.entries.some(e => e.notebookId === n.id)) await Store.del('notebooks', n.id);
    }
    await Store.putMany('notebooks', incoming);
    await Store.putMany('tags', data.tags || []);
    await Store.putMany('entries', data.entries);
    await Store.putMany('anniversaries', anns);
    if (Array.isArray(data.meta)) await Store.putMany('meta', data.meta.filter(m => m && m.key));
    if (shows.length) await Store.putMany('shows', shows);
  } catch (err) {
    toast('导入中途失败了：' + (err.message || '网络问题') + '。可以再导入一次，已经导入的不会重复。', 8000);
    await loadAll(); render();
    return;
  }
  state.urls.clear();
  await loadAll();
  render();
  toast(`已导入 ${data.entries.length} 篇日记${anns.length ? `、${anns.length} 条时间轴` : ''}${shows.length ? `、${shows.length} 场演出` : ''}${failed ? `，有 ${failed} 个文件没传上去` : ''}`, 5000);
}

/* ---------- 读取 ---------- */
async function loadAll() {
  state.notebooks = await Store.all('notebooks');
  if (!state.notebooks.length) {
    const nb = { id: uid(), name: '日记', order: 0, createdAt: new Date().toISOString() };
    await Store.put('notebooks', nb);
    state.notebooks = [nb];
  }
  const ids = new Set(state.notebooks.map(n => n.id));
  const fallback = (sortedNotebooks()[0] || {}).id;
  state.tags = await Store.all('tags');
  const fix = [];
  state.entries = (await Store.all('entries')).map(raw => {
    const e = { tags: [], photos: [], audios: [], links: [], title: '', body: '', ...raw };
    if (!ids.has(e.notebookId)) { e.notebookId = fallback; fix.push(e); }
    return e;
  });
  if (fix.length) await Store.putMany('entries', fix);
  try { await syncTags(); } catch (err) { console.warn('标签整理失败，下次打开会再试', err); }
  state.tagSel = state.tagSel.filter(id => tagById(id));
  state.dtags = state.dtags.filter(id => tagById(id));
  if (state.notebook && !nbById(state.notebook)) state.notebook = null;
  if (state.dbook && !nbById(state.dbook)) state.dbook = null;
  // 纪念日：旧数据缺的字段补上默认值
  state.days = (await Store.all('anniversaries')).map(normalizeAnn);
  const meta = await Store.all('meta');
  const life = meta.find(m => m.key === 'life');
  state.life = { key: 'life', birth: '', lifespan: 88, ...(life || {}) };
  state.prefs = { key: 'prefs', ...(meta.find(m => m.key === 'prefs') || {}) };
  // 现场：旧数据缺的字段补上默认值
  state.shows = (await Store.all('shows')).map(normalizeShow);
  try {
    await titleTagsToField();
    await notesToEntries();
  } catch (err) { console.warn('时间轴的旧标签 / 备注没能整理，下次打开会再试', err); }
}

/* v0.20：标签从句子里挪到单独的 tags（存标签 id）。只处理还没有 tags 这个字段、而且句子里有 #标签 的：
   写在最后的直接拿走，写在句子中间的去掉 #、留下文字。整理过就有 tags 了，之后句子里再写 # 只是普通文字。 */
async function titleTagsToField() {
  const days = [];
  for (const a of state.days) {
    if (a.tags) continue;
    const names = tagsInText(a.title);
    if (!names.length) { a.tags = []; continue; }
    const tags = await ensureTags(names), main = splitTitle(a.title)[0];
    days.push({ ...a, tags, title: names.reduce((t, n) => t.replace(oneTagRE(n), (m, before) => before + m.slice(before.length + 1)), main) });
  }
  if (!days.length) return;
  await Store.putMany('anniversaries', days);
  days.forEach(a => { state.days[state.days.findIndex(x => x.id === a.id)] = a; });
}

/* v0.19：时间轴不再有备注，以前写的备注每条变成一篇手记（标题 = 那件事，正文 = 备注），关联回那件事。
   手记的 id 由那件事的 id 得来，中途断网、两台设备同时打开、再导入旧备份，都不会重复建。
   先存手记，再清掉备注；原文另外留在 oldNote 里，不显示也不删。 */
async function notesToEntries() {
  const list = state.days.filter(a => (a.note || '').trim());
  if (!list.length) return;
  const today = todayKey(), fresh = [], days = [];
  for (const a of list) {
    const id = 'note-' + a.id, day = a.date <= today ? a.date : (a.createdAt || '').slice(0, 10) || today;   // 以后的日子：手记放在记下它的那天
    if (!state.entries.some(e => e.id === id)) {
      fresh.push({ id, date: day + 'T12:00', title: annName(a), body: a.note.trim(), tags: await ensureTags(tagsInText(a.note)), photos: [], audios: [], links: [],
        notebookId: defaultNotebookId(), createdAt: new Date().toISOString(), updatedAt: null, source: 'day-note' });
    }
    days.push({ ...a, note: '', oldNote: a.note, entries: [...new Set([...(a.entries || []), id])] });
  }
  if (fresh.length) { await Store.putMany('entries', fresh); state.entries.push(...fresh); }
  await Store.putMany('anniversaries', days);
  days.forEach(a => { state.days[state.days.findIndex(x => x.id === a.id)] = a; });
  state.notesMoved = list.length;
}

/* v0.5 起，标签以正文里的 #标签 为准。每次打开时检查一遍，只有需要时才写入：
   1. 以前用标签框打的标签，如果正文里没有，就补到正文最后一行（比如“#生活 #散步”）。
      标签名里有空格或标点的，先改成下划线，不然写进正文会断开。
   2. 根据正文里的 #标签 更新每篇日记的 tags（正文里新出现的标签会自动新建）。
   补过一次之后正文里就有了，不会重复补。 */
async function syncTags() {
  const renamed = [];
  for (const t of state.tags) {
    if (validTagName(t.name)) continue;
    let name = t.name.trim().replace(new RegExp(`[${TAG_STOP}]+`, 'g'), '_').replace(/^_+|_+$/g, '');
    if (!name || isNumberTag(name)) name = '标签' + (name || t.id.slice(-4));
    while (state.tags.some(x => x !== t && x.name.toLowerCase() === name.toLowerCase())) name += '_';
    t.name = name;
    renamed.push(t);
  }
  const changed = new Set();
  for (const e of state.entries) {
    const inBody = new Set(tagsInText(e.body).map(n => n.toLowerCase()));
    const missing = e.tags.map(tagById).filter(t => t && !inBody.has(t.name.toLowerCase()));
    if (!missing.length) continue;
    const body = e.body.replace(/\s+$/, '');
    e.body = body + (body ? '\n\n' : '') + missing.map(t => '#' + t.name).join(' ');
    changed.add(e);
  }
  if (renamed.length) await Store.putMany('tags', renamed);
  await ensureTags([...new Set(state.entries.flatMap(e => tagsInText(e.body)))]);
  for (const e of state.entries) {
    const want = tagsInText(e.body).map(n => tagByName(n).id);
    const same = want.length === e.tags.length && want.every(id => e.tags.includes(id));
    if (!same) { e.tags = want; changed.add(e); }
  }
  if (changed.size) await Store.putMany('entries', [...changed]);
}

/* ---------- 手机：顶部按钮打开的面板 ----------
   面板里显示的就是侧栏里的同一块内容（搬过去，关掉时再搬回来），
   所以电脑和手机共用一套功能代码。 */
const MPANELS = { views: ['sec-cal', 'sec-views'], nb: ['sec-nb'], tags: ['sec-tags'], search: ['sec-search'], backup: ['sec-backup'], lfilter: ['sec-lsearch', 'sec-lmode', 'sec-lcats', 'sec-ltags'] };
const SIDE_ORDER = ['sec-sections', 'sec-dviews', 'sec-dcal', 'sec-lviews', 'sec-lsearch', 'sec-lmode', 'sec-lcats', 'sec-ltags', 'sec-cal', 'sec-search', 'sec-views', 'sec-nb', 'sec-tags', 'sec-stats', 'sec-backup'];
function restoreSide() { const side = $('#side'); SIDE_ORDER.forEach(id => side.appendChild(document.getElementById(id))); }
function openMPanel(name) {
  if (state.mpanel === name) { closeMPanel(); return; }
  restoreSide();
  const panel = $('#mpanel');
  MPANELS[name].forEach(id => panel.appendChild(document.getElementById(id)));
  panel.hidden = false;
  $('#mscrim').hidden = false;
  state.mpanel = name;
  renderSide();
  if (name === 'search') setTimeout(() => $('#search').focus(), 0);
}
function closeMPanel() {
  if (!state.mpanel) return;
  restoreSide();
  $('#mpanel').hidden = true;
  $('#mscrim').hidden = true;
  state.mpanel = null;
  document.querySelectorAll('[data-mpanel]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}
window.matchMedia('(min-width: 761px)').addEventListener('change', () => {
  closeMPanel();
  if (state.section !== 'journal' && $('#loading').hidden) renderMain();   // 时间轴、现场：电脑是左右两栏，手机是单独一页
});

/* ---------- 事件 ---------- */
function goJournal() { state.page = 'journal'; state.section = 'journal'; state.reading = null; state.readFrom = null; }
function shiftAnchor(days) { state.anchor = addDays(state.anchor, days); state.calMonth = state.anchor.slice(0, 7); render(); }
// 手机底部栏：换板块时回到那个板块离开时的样子（页面、打开的详情、翻到的位置）；再点一次当前板块，回到它的首页顶部
function switchSection(name) {
  closeMPanel();
  if (name === state.section) {
    if (name === 'journal') goJournal();
    else if (name === 'days') { state.dview = 'list'; state.dopen = false; state.lifeAge = null; }
    else { state.lview = 'list'; state.lopen = false; }
    render(); scrollTop(); return;
  }
  const detour = state.section === 'journal' && state.readFrom;   // 正在看从时间轴 / 现场点过来的手记：只是路过，手记回到原来的列表
  if (detour) { state.reading = null; state.readFrom = null; }
  state.section = name;
  render();
  if (detour) state.scrolls.journal = state.listScroll;
  setMainScroll(state.scrolls[name] || 0);
}
const scrollTop = () => { $('#main').scrollTop = 0; window.scrollTo(0, 0); };

document.addEventListener('click', async ev => {
  if (ev.target.closest('a[href]')) return; // 链接照常打开，不打开编辑页
  // 点别处：收起编辑演出里“换海报”的小菜单
  if (state.dEditing && state.dEditing.menu && !ev.target.closest('#sf-swap, .sf-menu')) { state.dEditing.menu = false; renderShowLook(); }
  const t = ev.target.closest('button, .entry, img[data-zoom], #mscrim, [data-lifeage]');
  if (!t) return;
  if (t.id === 'mscrim') return closeMPanel();
  if (t.matches('img[data-zoom]')) return showLightbox(t.src);

  // 纪念日：编辑小纸
  if (state.dEditing) {
    if (t.matches('[data-afcat]')) { const g = $('#af-group'), v = t.dataset.afcat; g.value = g.value === v ? '' : v; $('#af-cats').innerHTML = catPicksHTML(g.value, 'data-afcat'); return; }
    if (t.matches('[data-pick]')) { $('#af-emoji').value = t.dataset.pick; return; }
    if (t.id === 'af-save') return saveAnn();
    if (t.id === 'af-write') { const a = await saveAnn(); if (a) writeFrom(a); return; }   // 先存好这件事，再写手记
    if (t.id === 'lf-save') return saveLife();
    if (t.id === 'af-cancel') return cancelAnnEditor();
    if (t.id === 'af-del') return deleteAnn();
    // 现场：编辑演出
    if (t.id === 'sf-save') return saveShow();
    if (t.id === 'sf-del') return deleteShow();
    if (t.id === 'sf-swap') { state.dEditing.menu = !state.dEditing.menu; renderShowLook(); return; }
    if (t.id === 'sf-poster-pick') { state.dEditing.menu = false; renderShowLook(); return $('#sf-poster-file').click(); }
    if (t.id === 'sf-poster-rm') { Object.assign(state.dEditing, { poster: null, menu: false }); renderShowLook(); return; }
    // “默认”：有海报就从海报取色，没有就跟随配色主题
    if (t.id === 'sf-color-default') {
      if (state.dEditing.poster) return autoShowColors();
      Object.assign(state.dEditing, { bg: '', bg2: '', fg: '', fgSet: false }); renderShowLook(); return;
    }
    if (t.matches('[data-rate]')) {   // 点一颗星 = 几星；再点同一颗 = 少半颗
      const ed = state.dEditing, k = +t.dataset.rate;
      ed.rating = ed.rating === k ? k - 0.5 : k;
      $('#sf-stars').innerHTML = ratePickerHTML(ed.rating); return;
    }
    if (t.id === 'rate-clear') { state.dEditing.rating = null; $('#sf-stars').innerHTML = ratePickerHTML(null); return; }
    if (t.matches('[data-tkrm]')) {
      const k = t.dataset.tkrm, inp = $('#tk-in-' + k);
      if (inp && inp.value.trim()) addTokens(k, inp.value);   // 先收下正在打的字，免得丢
      state.dEditing.lists[k].splice(tokenIndex(t.closest('.tk')), 1);
      renderTokens(k, true); return;
    }
    if (t.matches('[data-tkedit]')) return editToken(t);
    if (t.matches('[data-tkadd]')) { const k = t.dataset.tkadd; addTokens(k, t.dataset.v); renderTokens(k, true); return; }
    return;
  }
  // 现场：页面
  if (t.matches('[data-lview]')) { state.section = 'live'; state.lview = t.dataset.lview; state.lopen = false; closeMPanel(); render(); scrollTop(); return; }
  if (t.matches('[data-lcat]')) {   // 分类可以多选，再点一次取消
    const c = t.dataset.lcat;
    state.lcats = !c ? [] : state.lcats.includes(c) ? state.lcats.filter(x => x !== c) : [...state.lcats, c];
    Object.assign(state, { section: 'live', lview: 'list', lsel: null, lopen: false }); render(); return;
  }
  if (t.matches('[data-lmode]')) {
    state.lmode = t.dataset.lmode; writePref('liveMode', state.lmode);
    Object.assign(state, { section: 'live', lview: 'list', lopen: false }); closeMPanel(); render(); scrollTop(); return;
  }
  if (t.matches('[data-ltag]')) {
    const g = t.dataset.ltag;
    state.ltags = state.ltags.includes(g) ? state.ltags.filter(x => x !== g) : [...state.ltags, g];
    Object.assign(state, { section: 'live', lview: 'list', lsel: null, lopen: false }); render(); return;
  }
  if (t.matches('[data-show]')) {
    state.lsel = t.dataset.show;
    if (isPhone() || state.lmode !== 'list') { state.lopen = true; renderMain(); scrollTop(); } else renderMain();
    return;
  }
  if (t.matches('[data-showedit]')) return openShowEditor(showById(t.dataset.showedit), false);
  if (t.id === 'show-back') { state.lopen = false; renderMain(); return; }
  if (t.id === 'show-new') return openShowEditor(newShow(), true);
  if (t.matches('[data-goshow]')) return goShow(t.dataset.goshow);
  if (t.matches('[data-lq]')) return goLiveFilter({ lquery: t.dataset.lq });
  if (t.matches('[data-lcatjump]')) return goLiveFilter({ lcats: [t.dataset.lcatjump] });
  if (t.matches('[data-ltagjump]')) return goLiveFilter({ ltags: [t.dataset.ltagjump] });
  if (t.id === 'lq-clear') return goLiveFilter({});
  if (t.matches('[data-lyear]')) { state.lstatsYear = t.dataset.lyear; renderMain(); return; }
  // 纪念日：页面
  if (t.matches('[data-dview]')) { state.section = 'days'; state.dview = t.dataset.dview; state.dopen = false; state.dyears = 0; state.lifeAge = null; closeMPanel(); render(); scrollTop(); return; }
  if (t.matches('[data-dgroup]')) {   // 分类可以多选，再点一次取消
    const g = t.dataset.dgroup;
    state.dgroups = !g ? [] : state.dgroups.includes(g) ? state.dgroups.filter(x => x !== g) : [...state.dgroups, g];
    state.dsel = null; state.dline = null; renderMain(); return;
  }
  // 时间轴：一句话
  if (t.matches('[data-saycat]')) { setSay({ group: state.say.group === t.dataset.saycat ? '' : t.dataset.saycat }); $('#say-text').focus({ preventScroll: true }); return; }
  if (t.matches('[data-sayday]')) { setSay({ date: t.dataset.sayday }); openSay(true); $('#say-text').focus({ preventScroll: isPhone() }); return; }
  if (t.id === 'say-full') { openAnnEditor(newAnn({ ...(state.say.id ? { id: state.say.id } : {}), title: state.say.text.trim(), date: sayDay(), notebookId: $('#say-book').value, group: state.say.group, life: false, countdown: sayDay() > todayKey() }), true); state.dEditing.fromSay = true; return; }
  if (t.id === 'say-note') {
    if (!state.say.text.trim()) { const day = sayDay(), nb = $('#say-book').value; setSay({ date: '', book: null }); return openEditor({ ...newEntry(dayTime(day)), ...(nb ? { notebookId: nb } : {}) }, true); }
    const a = await saveSay();
    if (a) { render(); writeFrom(a); }
    return;
  }
  if (t.id === 'edit-dcats') return openTagEditor('dcat');
  if (t.id === 'add-dcat') return catDialog('');
  if (t.matches('[data-catitem]')) return catDialog(t.dataset.catitem);
  if (t.id === 'axis-notes') { state.axisNotes = !state.axisNotes; writePref('axisNotes', state.axisNotes); render(); return; }
  if (t.id === 'more-future') { state.dfuture = !state.dfuture; renderMain(); return; }
  if (t.matches('[data-dyears]')) { Object.assign(state, { dyears: +t.dataset.dyears, dline: null }); if (state.dyears) state.anchor = todayKey(); render(); scrollTop(); return; }
  if (t.matches('[data-linecat]')) {
    const a = state.days.find(x => x.id === t.dataset.id), g = t.dataset.linecat;
    if (a && await putLine({ ...a, group: dayGroupOf(a) === g ? '' : g })) { showInAxis(annById(a.id)); render(); }
    return;
  }
  if (t.matches('[data-linewrite]')) { const a = state.days.find(x => x.id === t.dataset.linewrite); if (a) writeFrom(a); return; }   // 写完回来还是展开的，直接看到手记
  if (t.matches('[data-lineedit]')) { const a = annById(t.dataset.lineedit); if (a) openAnnEditor(a, false); return; }
  if (t.matches('[data-lineshut]')) return toggleLine(t.dataset.lineshut, false);
  if (t.matches('[data-linedel]')) {
    const a = state.days.find(x => x.id === t.dataset.linedel);
    if (!a || !await askConfirm(`删除“${annName(a)}”？删除后无法恢复。`, '删除')) return;
    if (await removeLine(a)) { state.dline = null; render(); toast('已删除'); }
    return;
  }
  if (t.matches('[data-showwrite]')) {
    const s = showById(t.dataset.showwrite);
    if (s) openEditor({ ...newEntry(showDay(s) === todayKey() ? undefined : showDay(s) + 'T23:00'), title: '', notebookId: bookOf(s) }, true, false, null, { shows: [s.id] });
    return;
  }
  // 手记在时间轴上：上色、挑句子
  if (t.matches('[data-axopen]')) { state.axOpen = state.axOpen === t.dataset.axopen ? null : t.dataset.axopen; renderMain(); return; }
  if (t.matches('[data-pickfrom]')) { state.pick = state.pick === t.dataset.pickfrom ? null : t.dataset.pickfrom; renderMain(); return; }
  if (t.matches('[data-promote], [data-sent]')) {
    const e = state.entries.find(x => x.id === t.dataset.id), src = t.dataset.sent;
    if (!e || t.disabled) return;
    t.disabled = true;
    const old = src && state.days.find(a => a.src === src && (a.entries || []).includes(e.id));
    let ok;
    if (old) {
      if ((old.title !== splitTitle(trimEnd(src))[0] || old.note || !isPlainLine(old)) && !await askConfirm(`这一句后来改过（“${annName(old)}”），要从时间轴删除吗？手记不受影响。`, '删除')) { t.disabled = false; return; }
      ok = await removeLine(old);
    } else {
      const a = newAnn({ title: splitTitle(src ? trimEnd(src) : axisLabel(e))[0], date: e.date.slice(0, 10), group: src ? noteGroup(e) : t.dataset.promote, life: false, notebookId: e.notebookId, entries: [e.id], ...(src ? { src } : {}) });
      ok = await putLine(a);
      if (ok) { state.axOpen = src ? a.id : null; if (state.dsel === 'entry:' + e.id && !src) state.dsel = a.id; if (state.dline === 'entry:' + e.id) state.dline = a.id; }
    }
    if (ok && old && state.dline === old.id) state.dline = 'entry:' + e.id;
    if (ok) render(); else t.disabled = false;
    return;
  }
  if (t.matches('[data-editentry]')) { const e = state.entries.find(x => x.id === t.dataset.editentry); if (!e) return; if (state.drafts.some(d => d.id === e.id)) return openDraft(e.id, true); return openEditor(e, false, true); }
  if (t.matches('[data-ann]')) {
    const a = axisById(t.dataset.ann);
    if (!a) return;
    state.pick = state.axOpen = null;
    if (isPhone()) return toggleLine(a.id);   // 手机：在原地展开；电脑：在右边看
    state.dsel = a.id; state.dAllMarks = false;
    render();   // 侧栏日历也要圈出这一天
    return;
  }
  if (t.matches('[data-goann]')) return goAnn(t.dataset.goann);
  if (t.id === 'ann-back') { state.dopen = false; renderMain(); setMainScroll(state.dscroll); return; }
  if (t.id === 'ann-edit') { const a = annById(state.dsel); if (a) openAnnEditor(a, false); return; }
  if (t.id === 'ann-new') return openAnnEditor(newAnn({ ...(t.dataset.life ? { life: true } : {}), ...(t.dataset.date ? { date: t.dataset.date } : {}) }), true);
  if (t.id === 'toggle-marks') { state.dAllMarks = !state.dAllMarks; renderMain(); return; }
  if (t.id === 'life-settings') return openLifeSettings();
  if (t.matches('[data-lifeage]')) { state.lifeAge = +t.dataset.lifeage; renderMain(); return; }
  if (t.matches('[data-openentry]')) {   // 从时间轴打开关联的手记；“← 返回”回到时间轴
    return openFromDays(t.dataset.openentry);
  }
  if (t.matches('[data-dcal]')) {
    const [y, m] = state.dcalMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(t.dataset.dcal), 1);
    state.dcalMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; state.dcalDay = null;
    render(); return;
  }
  if (t.matches('[data-dgo]')) return goAnn(t.dataset.dgo);
  if (t.id === 'dcal-today') { state.dcalMonth = todayKey().slice(0, 7); state.dcalDay = null; renderMain(); return; }
  if (t.matches('[data-dday]')) { state.dcalDay = state.dcalDay === t.dataset.dday ? null : t.dataset.dday; renderMain(); return; }
  if (t.matches('[data-jday]')) {   // 从日历跳到那天的手记
    const k = t.dataset.jday;
    state.section = 'journal'; goJournal(); state.view = 'timeline'; state.day = k; state.calMonth = k.slice(0, 7);
    render(); scrollTop(); return;
  }
  if (t.matches('[data-theme-pick]')) { writePref('theme', t.dataset.themePick); applyTheme(); if (state.loaded) renderMain(); return; }
  if (t.id === 'cal-emoji') { state.calEmoji = !state.calEmoji; writePref('calEmoji', state.calEmoji); renderCalendar(); return; }

  // 阅读页
  if (t.id === 'rd-back') return closeReader();
  if (t.id === 'rd-edit') { const e = state.entries.find(x => x.id === state.reading); if (!e) return; if (state.drafts.some(d => d.id === e.id)) return openDraft(e.id, true); openEditor(e, false, true); return; }   // 有没发布的修改：接着改那一份

  // 板块 / 页面 / 手机面板
  if (t.matches('[data-section]') && isPhone()) return switchSection(t.dataset.section);
  if (t.matches('[data-section]')) { state.section = t.dataset.section; state.page = 'journal'; state.reading = null; state.readFrom = null; state.dopen = false; state.lopen = false; closeMPanel(); render(); scrollTop(); return; }
  if (t.matches('[data-mpanel]')) return openMPanel(t.dataset.mpanel);
  if (t.matches('[data-page]')) { state.page = t.dataset.page; state.reading = null; closeMPanel(); render(); scrollTop(); return; }
  if (t.id === 'stats-summary') { state.page = 'stats'; state.reading = null; render(); scrollTop(); return; }
  if (t.matches('[data-year]')) { state.statsYear = t.dataset.year; renderMain(); return; }

  // 日历
  if (t.matches('[data-cal]')) {
    const [y, m] = state.calMonth.split('-').map(Number);
    const d = new Date(y, m - 1 + Number(t.dataset.cal), 1);
    state.calMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    renderCalendar();
    return;
  }
  if (t.matches('[data-day]')) {
    const k = t.dataset.day;
    goJournal();
    if (state.view === 'timeline') state.day = state.day === k ? null : k;
    else state.anchor = k;
    closeMPanel(); render(); scrollTop();
    return;
  }

  // 视图 / 日记本 / 标签
  if (t.matches('[data-view]')) { goJournal(); state.view = t.dataset.view; closeMPanel(); render(); scrollTop(); return; }
  if (t.matches('[data-nb]') && state.section === 'days') { Object.assign(state, { dbook: t.dataset.nb || null, dview: 'list', dopen: false, dsel: null, dline: null }); closeMPanel(); render(); scrollTop(); return; }
  if (t.matches('[data-nb]')) { goJournal(); state.notebook = t.dataset.nb || null; closeMPanel(); render(); scrollTop(); return; }
  if (t.matches('[data-collapse]')) {
    if (t.closest('#mpanel')) return;          // 手机面板里不收起
    const id = t.dataset.collapse;
    if (state.collapsed.has(id)) state.collapsed.delete(id); else state.collapsed.add(id);
    writePref('collapsed', [...state.collapsed]);
    renderSide();
    return;
  }
  // 标签可以多选：再点一次取消。手机上面板不关，方便连着选几个
  if (t.matches('[data-tag]')) {
    const id = t.dataset.tag;
    if (state.section === 'days') {
      state.dtags = state.dtags.includes(id) ? state.dtags.filter(x => x !== id) : [...state.dtags, id];
      Object.assign(state, { dview: 'list', dopen: false, dsel: null, dline: null });
      render(); scrollTop(); return;
    }
    goJournal();
    state.tagSel = state.tagSel.includes(id) ? state.tagSel.filter(x => x !== id) : [...state.tagSel, id];
    render(); scrollTop();
    return;
  }
  if (t.id === 'clear-tags') { if (state.section === 'days') state.dtags = []; else state.tagSel = []; render(); scrollTop(); return; }
  if (t.id === 'add-notebook') { state.addingNotebook = true; state.editNotebooks = false; renderSide(); $('#new-nb').focus(); return; }
  if (t.id === 'toggle-nb-edit') { state.editNotebooks = !state.editNotebooks; state.addingNotebook = false; renderSide(); return; }
  if (t.matches('[data-delnb]')) return deleteNotebook(t.dataset.delnb);
  if (t.id === 'toggle-tag-edit') return openTagEditor();
  if (t.matches('[data-liveedit]')) return openTagEditor(t.dataset.liveedit);
  if (t.matches('[data-liveitem]')) return editLiveItem(state.editTags, t.dataset.liveitem);
  if (t.id === 'te-done') return closeTagEditor();
  if (t.matches('[data-tgtoggle]')) {
    const id = t.dataset.tgtoggle;
    if (state.tgShut.has(id)) state.tgShut.delete(id); else state.tgShut.add(id);
    writePref('tagGroupsShut', [...state.tgShut]);
    renderSide();
    return;
  }
  if (t.matches('[data-tagedit]')) return tagDialog(tagById(t.dataset.tagedit));
  if (t.matches('[data-tgedit]')) return editTagGroup(t.dataset.tgedit);
  if (t.id === 'add-tgroup') return addTagGroup();
  if (t.matches('[data-nbdef]')) {
    try { await savePrefs({ defaultNotebook: t.dataset.nbdef }); } catch (err) { toast('没能保存，可能是网络断了'); return; }
    renderSide();
    toast(t.dataset.nbdef ? `新记的都会放进“${nbById(t.dataset.nbdef).name}”，打开手记时也先显示它` : '已取消默认日记本');
    return;
  }
  // 备份 / 账户
  if (t.id === 'export-btn') { closeMPanel(); return exportData(); }
  if (t.id === 'import-btn') return $('#import-file').click();
  if (t.id === 'signout-btn') {
    closeMPanel();
    await quietly(() => Store.client.auth.signOut());
    state.entries = []; state.tags = []; state.notebooks = []; state.urls.clear();
    state.days = []; state.life = { key: 'life', birth: '', lifespan: 88 }; state.shows = [];
    $('#timeline').innerHTML = '';
    state.loaded = false; state.drafts = [];   // 草稿还留在这台设备上，再登录就能看到
    writePref('lastUser', null); writePref('shell', {});
    showLogin();
    return;
  }

  // 主区
  if (t.id === 'new-btn' || t.id === 'fab' || t.id === 'empty-new') {
    if (state.section === 'days') return openAnnEditor(newAnn(), true);
    if (state.section === 'live') return openShowEditor(newShow(), true);
    const inYears = state.page === 'journal' && state.view !== 'timeline' && state.anchor !== todayKey();
    const onDay = state.page === 'journal' && state.view === 'timeline' && state.day && state.day !== todayKey();
    return openEditor(newEntry(inYears ? state.anchor + 'T21:00' : onDay ? state.day + 'T21:00' : undefined), true);
  }
  if (t.matches('[data-write]')) {
    const k = t.dataset.write;
    return openEditor(newEntry(k === todayKey() ? undefined : k + 'T21:00'), true);
  }
  if (t.matches('[data-shift]')) return shiftAnchor(+t.dataset.shift);
  if (t.id === 'to-today') { state.anchor = todayKey(); state.calMonth = state.anchor.slice(0, 7); render(); return; }
  if (t.id === 'clear-day') { state.day = null; render(); return; }
  if (t.id === 'clear-filters') { state.notebook = null; state.tagSel = []; state.query = ''; state.day = null; $('#search').value = ''; render(); return; }
  if (t.classList.contains('entry')) return openReader(t.dataset.id);

  // 草稿箱
  if (t.matches('[data-draft]')) return openDraft(t.dataset.draft);
  if (t.matches('[data-draftpub]')) return publishFromBox(t.dataset.draftpub);
  if (t.matches('[data-draftdel]')) {
    const d = state.drafts.find(x => x.id === t.dataset.draftdel);
    if (!d || publishing.has(d.id) || !await askConfirm(d.isNew ? '删除这篇草稿？删除后无法恢复。' : '删除这份还没发布的修改？云端原来的手记不受影响。', '删除')) return;
    try { await dropDraft(d); toast('已删除'); } catch (err) { toast('没能删除，请再试一次'); }
    renderDraftViews();
    return;
  }
  if (t.id === 'off-new') return openEditor(newEntry(), true);
  if (t.id === 'off-retry') return location.reload();
  if (t.id === 'load-offline') return goOffline();

  // 编辑器
  if (!state.editing) return;
  const ed = state.editing;
  if (t.id === 'ed-done') return saveEditor();
  if (t.id === 'ed-draft') return storeDraft();
  if (t.id === 'ed-drop') {
    if (!await askConfirm(ed.isNew ? '删除这篇草稿？删除后无法恢复。' : '删除这份还没发布的修改？云端原来的手记不受影响。', '删除')) return;
    ed.closing = true;
    try { await dropDraft(makeDraft(ed, 'draft')); } catch (err) { ed.closing = false; toast('没能删除，请再试一次'); return; }
    closeEditor(); render(); toast('已删除');
    return;
  }
  if (t.id === 'ed-add') return setAddMenu(t.getAttribute('aria-expanded') !== 'true');
  if (t.id === 'add-link') return showLinkForm(true);
  if (t.id === 'ed-link-cancel') return showLinkForm(false);
  if (t.id === 'add-ann') return showAnnForm(true);
  if (t.id === 'ed-ann-cancel') return showAnnForm(false);
  if (t.matches('[data-rmann]')) { ed.anns = ed.anns.filter(x => x !== t.dataset.rmann); renderEdAnns(); return; }
  if (t.id === 'add-show') return showShowForm(true);
  if (t.id === 'ed-show-cancel') return showShowForm(false);
  if (t.matches('[data-rmshow]')) { ed.shows = ed.shows.filter(x => x !== t.dataset.rmshow); renderEdShows(); return; }
  if (t.matches('[data-hashtag]')) return insertHashtag(ed.sug[+t.dataset.hashtag]);
  if (t.matches('[data-fmt]')) return applyFormat(t.dataset.fmt);
  if (t.id === 'ed-del') {
    if (!await askConfirm('删除这篇日记？删除后无法恢复。', '删除')) return;
    ed.closing = true;
    try { await deleteEntry(ed.e.id); } catch (err) { ed.closing = false; toast('没能删除，可能是网络断了，请稍后再试。', 5000); return; }
    ed.unlock();
    state.editing = null;
    state.reading = null;
    $('#editor').hidden = true;
    render();
    toast('已删除');
    return;
  }
  if (t.matches('[data-rmphoto]')) {
    const id = t.dataset.rmphoto;
    ed.e.photos = ed.e.photos.filter(p => p !== id);
    const waiting = ed.pending.includes(id);
    if (ed.added.includes(id)) ed.added = ed.added.filter(p => p !== id); else ed.removed.push(id);
    ed.pending = ed.pending.filter(p => p !== id);
    renderEdPhotos();
    if (ed.removed.includes(id)) return;
    await autosaveDraft();   // 先让草稿不再用它，再删文件
    if (ed.local.includes(id)) { ed.local = ed.local.filter(p => p !== id); await quietly(() => Drafts.delFile(id)); }
    if (!waiting) await quietly(() => Store.delPhoto(id));
    return;
  }
  if (t.matches('[data-rmaudio]')) {
    const id = t.dataset.rmaudio;
    ed.e.audios = ed.e.audios.filter(a => a.id !== id);
    if (ed.addedMedia.includes(id)) { ed.addedMedia = ed.addedMedia.filter(m => m !== id); await quietly(() => Store.delMedia(id)); }
    else ed.removedMedia.push(id);
    renderEdAudios();
    return;
  }
  if (t.matches('[data-rmlink]')) { ed.e.links.splice(+t.dataset.rmlink, 1); renderEdLinks(); return; }
  if (t.matches('[data-fetchlink]')) { const l = ed.e.links[+t.dataset.fetchlink]; if (l) fillLinkInfo(l); return; }
  if (t.id === 'ed-link-add') return addLinkFromForm();
});

// 点纸外面的空白处：编辑时 = 完成，阅读时 = 关闭
$('#editor').addEventListener('mousedown', ev => {
  if (ev.target.closest('#ed-tagsug, .fmt-bar, .tk-sug')) { ev.preventDefault(); return; }   // 点标签提示、格式按钮、名字提示时不让输入框失去焦点
  if (ev.target.id !== 'editor') return;
  if (state.editing) leaveEditor();
  else if (state.dEditing) cancelAnnEditor();
  else if (state.editTags) closeTagEditor();
});
$('#say-form').addEventListener('submit', ev => { ev.preventDefault(); submitSay(); });
$('#say-text').addEventListener('focus', () => openSay(true));
// 点完（不是按下时）才收起：按下就收起的话列表会往上跳，这一下就点空了。true：要赶在按钮被重画之前判断
document.addEventListener('click', ev => { if (!ev.target.closest('#say, .tl-date') && !state.say.text) openSay(false); }, true);
$('#lightbox').addEventListener('click', () => { $('#lightbox').hidden = true; });

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'search') { state.query = t.value; goJournal(); renderMain(); renderCalendar(); return; }
  if (t.id === 'tag-search') { state.tagQuery = t.value; renderSide(); return; }
  if (t.id === 'say-text') { setSay({ text: t.value }); return; }
  if (t.id === 'af-group') { $('#af-cats').innerHTML = catPicksHTML(t.value.trim(), 'data-afcat'); return; }
  if (t.id === 'af-title') { fitAnnTitle(); return; }
  if (t.id === 'live-search') {   // 搜索框在侧栏：只换列表，不动输入框
    state.lquery = t.value;
    if (state.lview !== 'list' || state.lopen || !$('#live-rows')) { Object.assign(state, { section: 'live', lview: 'list', lopen: false }); renderMain(); }
    else updateLiveRows();
    return;
  }
  if (/^sf-(bg|bg2|fg)$/.test(t.id) && state.dEditing) {   // 卡片颜色：没自己选文字色时，文字色跟着背景自动配
    const ed = state.dEditing;
    if (!ed.bg) ed.bg = $('#sf-bg').value;
    if (t.id === 'sf-bg') ed.bg = t.value;
    else if (t.id === 'sf-bg2') ed.bg2 = t.value;
    else { ed.fg = t.value; ed.fgSet = true; }
    if (!ed.fgSet) ed.fg = '';
    paintShowLook(); return;
  }
  if (t.matches('.tk-edit')) { t.style.width = tokenWidth(t.value); return; }
  if (t.matches('[data-tk]') && state.dEditing) {   // 阵容等：打了顿号、逗号就分成一个个名字
    const k = t.dataset.tk;
    if (!ev.isComposing && tkSplit(k).test(t.value)) {
      const parts = t.value.split(tkSplit(k)), rest = parts.pop();
      addTokens(k, parts.join('、'));
      renderTokens(k, true);
      const inp = $('#tk-in-' + k); inp.value = rest.trimStart(); tokenSuggest(inp);
    } else tokenSuggest(t);
    return;
  }
  if (t.id === 'anchor') { if (t.value) { state.anchor = t.value; state.calMonth = t.value.slice(0, 7); render(); } return; }
  if (!state.editing) return;
  const e = state.editing.e;
  if (t.id === 'ed-title') { e.title = t.value; updateWords(); }
  if (t.id === 'ed-body') { e.body = t.value; autosize(); updateWords(); renderTagSuggest(); }
  if (t.id === 'ed-date' && t.value) e.date = t.value;
  if (t.id === 'ed-notebook') e.notebookId = t.value;
});
document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.id === 'say-date') { setSay({ date: t.value }); return; }
  if (t.id === 'say-book') { setSay({ book: t.value }); return; }
  if (state.dEditing && (state.dEditing.kind === 'ann' || state.dEditing.kind === 'show')) {
    const ed = state.dEditing;
    if (t.matches('[data-lkentry]')) { if (t.checked) ed.sel.add(t.dataset.lkentry); else ed.sel.delete(t.dataset.lkentry); return; }
    if (t.id === 'lk-day' && t.value) { ed.lkDay = t.value; ed.lkDayTouched = true; renderAnnLinks(); $('#lk-day').focus(); return; }
    if (ed.kind === 'show') {
      if (t.id === 'sf-poster-file') { const f = t.files[0]; t.value = ''; if (f) pickPoster(f); return; }
      if (/^sf-(bg|bg2|fg)$/.test(t.id)) { renderShowLook(); return; }   // 选完颜色：按钮跟着更新
      if (t.id === 'sf-date' && t.value && !ed.lkDayTouched) { ed.lkDay = t.value.slice(0, 10); renderAnnLinks(); }
      if (t.id === 'sf-work') autofillShow(t.value.trim());
      return;
    }
    if (t.id === 'af-countdown' || t.id === 'af-memorial') { ed.flagsTouched = true; return; }
    if (t.id === 'af-date' && t.value) {
      // 新记的日子：选了以后的日期，自动勾上“倒数日”（自己改过勾选就不动）
      if (!ed.flagsTouched) $('#af-countdown').checked = t.value > todayKey();
      // 关联手记跟着看新的日期（自己换过就不动）
      if (!ed.lkDayTouched) { ed.lkDay = t.value; renderAnnLinks(); }
      return;
    }
  }
  if (t.id === 'ed-ann-pick' && t.value && state.editing) { state.editing.anns.push(t.value); renderEdAnns(); showAnnForm(false); return; }
  if (t.id === 'ed-show-pick' && t.value && state.editing) { state.editing.shows.push(t.value); renderEdShows(); showShowForm(false); return; }
  if (t.id === 'ed-file' && t.files.length) { const files = [...t.files]; t.value = ''; await addPhotos(files); }
  if (t.id === 'ed-audio-file' && t.files.length) { const files = [...t.files]; t.value = ''; await addAudios(files); }
  if (t.id === 'import-file' && t.files[0]) { closeMPanel(); await importData(t.files[0]); t.value = ''; }
  if (t.matches('[data-nbrename]')) {
    const nb = nbById(t.dataset.nbrename);
    const name = t.value.trim();
    if (!name) { t.value = nb.name; return; }
    if (state.notebooks.some(x => x.id !== nb.id && x.name === name)) { toast('已经有同名的日记本了'); t.value = nb.name; return; }
    try { await Store.put('notebooks', { ...nb, name }); } catch (err) { toast('没能改名，可能是网络断了'); t.value = nb.name; return; }
    nb.name = name;
    renderMain();
  }
});
// 正文里移动光标时，更新 #标签 提示；离开正文就收起
document.addEventListener('selectionchange', () => {
  const ta = document.activeElement;
  if (state.editing && ta && ta.id === 'ed-body') state.editing.sel = [ta.selectionStart, ta.selectionEnd];
});
document.addEventListener('keyup', ev => { if (ev.target.id === 'ed-body' && /^Arrow|Home|End/.test(ev.key)) renderTagSuggest(); });
document.addEventListener('pointerup', ev => { if (ev.target.id === 'ed-body') setTimeout(renderTagSuggest, 0); });
document.addEventListener('focusout', ev => {
  if (ev.target.id === 'ed-body') setTimeout(renderTagSuggest, 200);
  if (ev.target.matches('.tk-edit')) finishTokenEdit();
  if (ev.target.id === 'new-nb') setTimeout(() => finishAddingNotebook(true), 0);
  if (ev.target.dataset && ev.target.dataset.tk) { const box = $('#tks-' + ev.target.dataset.tk); setTimeout(() => { if (box && !(document.activeElement && document.activeElement.dataset.tk === ev.target.dataset.tk)) box.hidden = true; }, 150); }
});
document.addEventListener('focusin', ev => { if (ev.target.id === 'tk-in-dtags') tokenSuggest(ev.target); });

document.addEventListener('keydown', ev => {
  if (!$('#login').hidden || !$('#loading').hidden) return;
  const mod = ev.metaKey || ev.ctrlKey;
  if (!$('#lightbox').hidden && ev.key === 'Escape') { $('#lightbox').hidden = true; return; }
  if (state.editTags && ev.key === 'Escape') { ev.preventDefault(); closeTagEditor(); return; }
  if (!$('#confirm').hidden) return;

  if (ev.target.id === 'new-nb') {
    if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); finishAddingNotebook(true); }
    if (ev.key === 'Escape') { ev.preventDefault(); finishAddingNotebook(false); }
    return;
  }

  if (state.dEditing) {
    const k = state.dEditing.kind, tk = ev.target.dataset && ev.target.dataset.tk;
    if (ev.target.matches('.tk-edit') && !mod && (ev.key === 'Escape' || ev.key === 'Enter')) {   // 改名字：回车改好，Esc 不改
      if (!ev.isComposing) { ev.preventDefault(); finishTokenEdit(ev.key === 'Enter'); }
      return;
    }
    if (ev.key === 'Escape') { ev.preventDefault(); cancelAnnEditor(); }
    else if (mod && ev.key === 'Enter') { ev.preventDefault(); if (k === 'life') saveLife(); else if (k === 'show') saveShow(); else saveAnn(); }
    else if (tk && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); if (ev.target.value.trim()) { addTokens(tk, ev.target.value); renderTokens(tk, true); } }
    else if (tk && ev.key === 'Backspace' && !ev.target.value && state.dEditing.lists[tk].length) { ev.preventDefault(); state.dEditing.lists[tk].pop(); renderTokens(tk, true); }
    return;
  }
  if (state.editing) {
    if (ev.key === 'Escape' && !$('#ed-link-form').hidden) { ev.preventDefault(); showLinkForm(false); return; }
    if (ev.key === 'Escape') { ev.preventDefault(); leaveEditor(); return; }
    if (mod && ev.key === 'Enter') { ev.preventDefault(); saveEditor(); return; }
    if (ev.target.id === 'ed-body' && mod && !ev.shiftKey && !ev.altKey && /^[biu]$/i.test(ev.key)) { ev.preventDefault(); applyFormat({ b: '**', i: '*', u: '++' }[ev.key.toLowerCase()]); return; }
    if (ev.target.id === 'ed-body' && ev.key === 'Tab' && !ev.isComposing && state.editing.hash && state.editing.sug.length) { ev.preventDefault(); insertHashtag(state.editing.sug[0]); return; }
    if ((ev.target.id === 'ed-link-url' || ev.target.id === 'ed-link-title') && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); addLinkFromForm(); return; }
    if ((ev.target.id === 'add-photo' || ev.target.id === 'add-audio') && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); ev.target.click(); }
    return;
  }
  if (ev.key === 'Escape' && state.mpanel) { closeMPanel(); return; }
  if (mod && ev.key.toLowerCase() === 'k') { ev.preventDefault(); if (window.matchMedia('(max-width: 760px)').matches) openMPanel('search'); else $('#search').focus(); return; }
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
  if (typing) {
    if (ev.key === 'Escape' && document.activeElement.id === 'search') { ev.target.value = ''; state.query = ''; render(); }
    return;
  }
  if (state.section === 'live') {
    if (!mod && ev.key.toLowerCase() === 'n') { ev.preventDefault(); openShowEditor(newShow(), true); }
    else if (ev.key === 'Escape' && state.lopen) { ev.preventDefault(); state.lopen = false; renderMain(); }
    return;
  }
  if (state.section !== 'journal') {
    if (!mod && ev.key.toLowerCase() === 'n') { ev.preventDefault(); if (!$('#say').hidden) $('#say-text').focus(); else openAnnEditor(newAnn(), true); }
    else if (state.dview === 'list' && state.dyears && !state.dopen && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) { ev.preventDefault(); shiftAnchor(ev.key === 'ArrowLeft' ? -1 : 1); }
    else if (ev.key === 'Escape' && state.dopen) { ev.preventDefault(); state.dopen = false; renderMain(); }
    return;
  }
  if (state.reading && state.page === 'journal') {
    if (ev.key === 'Escape') { ev.preventDefault(); closeReader(); }
    else if (!mod && ev.key.toLowerCase() === 'e') { ev.preventDefault(); $('#rd-edit').click(); }
    return;
  }
  if (!mod && ev.key.toLowerCase() === 'n') { ev.preventDefault(); $('#new-btn').click(); return; }
  if (state.page === 'journal' && state.view !== 'timeline' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) { ev.preventDefault(); shiftAnchor(ev.key === 'ArrowLeft' ? -1 : 1); return; }
  if (ev.key === 'Enter' && document.activeElement.classList.contains('entry')) document.activeElement.click();
});

/* ---------- 登录与启动 ---------- */
function showLogin(message) {
  $('#loading').hidden = true;
  $('#login').hidden = false;
  $('#login-error').textContent = message || '';
  $('#login-btn').disabled = false;
  setTimeout(() => $('#login-email').focus(), 0);
}
async function boot(session) {
  Store.setUser(session.user.id);
  Drafts.setUser(session.user.id);
  writePref('lastUser', { id: session.user.id });   // 断网打开时知道是谁的草稿
  $('#account-email').textContent = session.user.email || '';
  $('#app-version').textContent = '版本 v' + APP_VERSION;
  $('#login').hidden = true;
  if (!state.offline) showLoading();
  try { await loadAll(); }
  catch (err) {
    if (!state.offline) await goOffline(isNetError(err) ? '' : '读取失败：' + (err.message || '网络问题'));
    return;
  }
  state.loaded = true;
  if (!state.editing) finishBoot();   // 等不及先写起草稿来了：关掉编辑页时再进来
}
async function finishBoot() {
  state.offline = false;
  $('#offline').hidden = true;
  $('#loading').hidden = true;
  writePref('shell', { notebooks: state.notebooks, tags: state.tags, defaultNotebook: state.prefs.defaultNotebook });   // 断网写草稿时，日记本和标签提示要用
  if (nbById(state.prefs.defaultNotebook)) state.notebook = state.prefs.defaultNotebook;   // 打开网站时先显示默认的日记本
  await refreshDrafts();
  render();
  if (state.notesMoved) { toast(`时间轴上的 ${state.notesMoved} 条备注已经变成手记`, 6000); state.notesMoved = 0; }
  if (!await recoverDrafts()) showReminders();
  flushDrafts();
}
// 等了 6 秒还没好：给一个先写草稿的入口
let loadTimer;
function showLoading() {
  const box = $('#loading');
  box.hidden = false;
  box.textContent = '正在打开日记本……';
  clearTimeout(loadTimer);
  if (readPref('lastUser', null)) loadTimer = setTimeout(() => {
    if (!box.hidden) box.innerHTML = '<div><p>网络有点慢，还在打开……</p><button type="button" class="btn ghost" id="load-offline">先写草稿</button></div>';
  }, 6000);
}
$('#login-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  const email = $('#login-email').value.trim();
  const password = $('#login-password').value;
  if (!email || !password) { $('#login-error').textContent = '请填写邮箱和密码。'; return; }
  $('#login-btn').disabled = true;
  $('#login-error').textContent = '';
  const { data, error } = await Store.client.auth.signInWithPassword({ email, password });
  if (error) { showLogin(/invalid/i.test(error.message) ? '邮箱或密码不对。' : '登录失败：' + error.message); return; }
  $('#login-password').value = '';
  boot(data.session);
});

(async function start() {
  const last = readPref('lastUser', null);
  if (last && (!Store.ready || navigator.onLine === false)) return goOffline();
  if (!Store.ready) {
    $('#loading').hidden = false;
    $('#loading').textContent = '没能加载 Supabase。请检查网络后刷新页面。';
    return;
  }
  showLoading();
  let res;
  try { res = await Store.client.auth.getSession(); } catch (err) { res = { data: {}, error: err }; }
  if (res.data.session) boot(res.data.session);
  else if (res.error && last && (isNetError(res.error) || res.error.name === 'AuthRetryableFetchError')) { if (!state.offline) goOffline(); }   // 登录状态要联网才能续：不是退出了
  else { state.offline = false; $('#offline').hidden = true; showLogin(); }
})();

// 断网也能打开网站（sw.js 会把网页本身存在这台设备上）。本地预览时不开，要测试就在网址后面加 &sw
if ('serviceWorker' in navigator && (!window.__TEST_STORE__ || /[?&]sw\b/.test(location.search))) navigator.serviceWorker.register('sw.js').catch(err => console.warn('没能开启断网打开', err));
