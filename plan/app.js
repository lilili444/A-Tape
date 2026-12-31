/* ============================================================
   一本手账 · 程序逻辑。第一版：拖延计时
   ------------------------------------------------------------
   Store：唯一和 Supabase 打交道的地方（plan_records 表，见 supabase/schema.sql）。
   一条计时：{ id, kind: 'scroll' 刷了 | 'skip' 忍住了, task 本来要做什么,
              start, end（null = 正在计时；skip 的 start 和 end 一样）, createdAt, updatedAt }
   时间存 UTC，显示时换成这台设备的当地时间。计时只看开始和结束的时间点，网页关掉也不影响。
   和一卷磁带在同一个域名下：localStorage 如果要用，名字一律以 techo: 开头，免得撞名。
   ============================================================ */
const APP_VERSION = '0.1.0';   // 和 index.html 里的 ?v= 保持一致

const Store = window.__PLAN_TEST_STORE__ || (() => {
  const cfg = window.JOURNAL_CONFIG || {};
  const sb = window.supabase ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey) : null;
  const check = ({ data, error }) => { if (error) throw error; return data; };
  let userId = null;
  return {
    ready: !!sb,
    async session() { const s = check(await sb.auth.getSession()).session; userId = s && s.user.id; return !!s; },
    async login(email, password) { userId = check(await sb.auth.signInWithPassword({ email, password })).user.id; },
    async all(store) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const rows = check(await sb.from('plan_records').select('data').eq('store', store).order('id').range(from, from + 999));
        out.push(...rows.map(r => r.data));
        if (rows.length < 1000) return out;
      }
    },
    async put(store, obj) { check(await sb.from('plan_records').upsert({ user_id: userId, store, id: obj.id, data: obj, updated_at: new Date().toISOString() }, { onConflict: 'user_id,store,id' })); },
    async del(store, id) { check(await sb.from('plan_records').delete().eq('store', store).eq('id', id)); },
    async newToken() { return check(await sb.rpc('plan_new_token')); },
  };
})();

/* ---------- 小工具 ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = d => addDays(d, -((d.getDay() + 6) % 7));   // 周一开始
const sameDay = (a, b) => dayStart(a).getTime() === dayStart(b).getTime();
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const md = d => `${d.getMonth() + 1}月${d.getDate()}日`;
const localInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(d)}`;
function span(ms, short) {
  const m = Math.round(ms / 60000);
  if (ms > 0 && m < 1) return short ? '<1分' : '不到 1 分钟';
  if (m < 60) return short ? `${m}分` : `${m} 分钟`;
  return short ? `${Math.floor(m / 60)}:${pad(m % 60)}` : `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600);
  return (h ? h + ':' : '') + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60);
}
let toastTimer;
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}
function errText(e) {
  if (e && /^(PGRST205|PGRST202|42P01)$/.test(e.code)) return '数据库还没设置好：请在 Supabase 的 SQL Editor 里运行 supabase/schema.sql。';
  if (/fetch|network|load failed/i.test(e && e.message)) return '网络不通，没有存上。';
  return '出错了：' + ((e && e.message) || '不知道原因');
}

/* ---------- 数据 ---------- */
const state = { sessions: [], day: dayStart(new Date()), today: dayStart(new Date()), busy: false };
const running = () => state.sessions.find(s => s.kind === 'scroll' && !s.end);
// 某一天里刷手机的时间段；跨过半夜的切成两天
function dayParts(day) {
  const a = day.getTime(), b = addDays(day, 1).getTime();
  return state.sessions.filter(s => s.kind === 'scroll').map(s => ({
    from: Math.max(a, Date.parse(s.start)), to: Math.min(b, s.end ? Date.parse(s.end) : Date.now()),
  })).filter(p => p.to > p.from);
}
const dayTotal = day => dayParts(day).reduce((n, p) => n + p.to - p.from, 0);
const daySkips = day => state.sessions.filter(s => s.kind === 'skip' && sameDay(new Date(s.start), day)).length;
const dayList = day => state.sessions.filter(s => {
  const a = day.getTime(), b = addDays(day, 1).getTime(), from = Date.parse(s.start), to = s.end ? Date.parse(s.end) : Date.now();
  return from < b && (from >= a || to > a);
}).sort((x, y) => y.start.localeCompare(x.start));

async function reload() { state.sessions = await Store.all('sessions'); }
// 做一件要写数据库的事：做完重新读一遍，出错就提示。返回有没有成功
async function act(job) {
  if (state.busy) return false;
  state.busy = true;
  document.querySelectorAll('.btn').forEach(b => { b.disabled = true; });
  let ok = false;
  try { await job(); ok = true; await reload(); }
  catch (e) { toast(ok ? '已经存好了，但没能刷新页面' : errText(e)); }
  state.busy = false;
  document.querySelectorAll('.btn').forEach(b => { b.disabled = false; });
  if (ok) render();
  return ok;
}

/* ---------- 显示 ---------- */
function render() {
  const now = dayStart(new Date());
  if (!sameDay(now, state.today)) { if (sameDay(state.day, state.today)) state.day = now; state.today = now; }   // 过了半夜
  $('#today').textContent = `${md(now)} 周${WEEK[now.getDay()]}`;
  renderNow(); renderWeek(); renderDay();
}
function renderNow() {
  const box = $('#now'), run = running();
  const key = run ? JSON.stringify(run) : 'idle';
  if (box.dataset.key !== key) {   // 状态没变就不重画，免得打断正在打的字
    box.dataset.key = key;
    box.classList.toggle('on', !!run);
    box.innerHTML = run ? `
      <p class="soft">${sameDay(new Date(run.start), state.today) ? '' : md(new Date(run.start)) + ' '}${hm(new Date(run.start))} 开始刷手机</p>
      <p class="clock" id="clock" role="timer"></p>
      <p class="task">${run.task ? '本来要做：' + esc(run.task) : '本来要做的事，还记得吗？'}</p>
      <div class="btns"><button type="button" class="btn main" data-do="stop">放下手机，停止计时</button></div>
      <p class="forgot"><button type="button" class="link" data-edit="${esc(run.id)}">忘了点停止？改时间</button></p>` : `
      <label for="task">你现在本来要做什么？</label>
      <input id="task" maxlength="200" autocomplete="off" placeholder="可以不写">
      <div class="btns"><button type="button" class="btn main" data-do="skip">算了，去做事</button><button type="button" class="btn" data-do="start">还是要刷</button></div>`;
  }
  tick();
}
function tick() { const run = running(), c = $('#clock'); if (run && c) c.textContent = clock(Date.now() - Date.parse(run.start)); }

function renderWeek() {
  const first = weekStart(state.day), days = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(first, i));
  const sums = days.map(dayTotal), max = Math.max(...sums), all = sums.reduce((a, b) => a + b, 0);
  const isNow = sameDay(first, weekStart(state.today));
  $('#week').innerHTML = `
    <div class="bar-head"><h2>${isNow ? '这一周' : `${md(first)} – ${md(days[6])}`}</h2>
      <div class="arrows"><button type="button" data-week="-7" aria-label="上一周">←</button><button type="button" data-week="7" aria-label="下一周" ${isNow ? 'disabled' : ''}>→</button></div></div>
    <p class="soft">一共刷了 ${span(all)}，忍住 ${days.reduce((n, d) => n + daySkips(d), 0)} 次</p>
    <div class="cols">${days.map((d, i) => {
      const held = daySkips(d), on = sameDay(d, state.day), text = `${md(d)}：刷了 ${span(sums[i])}，忍住 ${held} 次`;
      return `<button type="button" class="col" data-day="${d.getTime()}" aria-pressed="${on}" aria-label="${text}" title="${text}" ${d > state.today ? 'disabled' : ''}>
        <span class="val">${sums[i] && (on || sums[i] === max) ? span(sums[i], true) : ''}</span>
        <span class="plot">${sums[i] ? `<i style="height:${Math.max(3, sums[i] / max * 100)}%"></i>` : ''}</span>
        <span class="name">${WEEK[d.getDay()]}</span><span class="held">${held ? '★' + held : ''}</span></button>`;
    }).join('')}</div>
    <p class="soft">柱子是刷手机的时间，★ 是忍住的次数</p>`;
}
function renderDay() {
  const d = state.day, a = d.getTime(), len = addDays(d, 1) - d, list = dayList(d);
  $('#day').innerHTML = `
    <div class="bar-head"><h2>${sameDay(d, state.today) ? '今天' : `${md(d)} 周${WEEK[d.getDay()]}`}</h2><button type="button" class="link" data-add>补记一条</button></div>
    <div class="sums"><p><b>${span(dayTotal(d))}</b><span class="soft">刷手机</span></p><p><b>${daySkips(d)} 次</b><span class="soft">忍住了</span></p></div>
    <div class="strip" aria-hidden="true">${dayParts(d).map(p => `<i title="${hm(new Date(p.from))}–${hm(new Date(p.to))}" style="left:${(p.from - a) / len * 100}%;width:${(p.to - p.from) / len * 100}%"></i>`).join('')}</div>
    <div class="hours" aria-hidden="true">${[0, 6, 12, 18, 24].map(h => `<span style="left:${h / 24 * 100}%">${h || '0 点'}</span>`).join('')}</div>
    ${list.length ? `<ul class="list">${list.map(s => {
      const from = new Date(s.start), to = s.end && new Date(s.end);
      return `<li><button type="button" data-edit="${esc(s.id)}"><span class="t">${hm(from)}${s.kind === 'skip' ? '' : '–' + (to ? hm(to) : '现在')}</span>
        <span class="what">${esc(s.task) || '<span class="soft">没写</span>'}</span>${s.kind === 'skip' ? '<span class="stamp">忍住了</span>' : `<span>${span((to || new Date()) - from)}</span>`}</button></li>`;
    }).join('')}</ul>` : '<p class="empty">这一天还没有记录。</p>'}`;
}

/* ---------- 开始 / 停止 / 忍住 ---------- */
const make = (kind, task, start, end) => { const t = new Date().toISOString(); return { id: uid(), kind, task, start, end, createdAt: t, updatedAt: t }; };
async function doTimer(what) {
  const t = new Date().toISOString();
  if (what === 'stop') {
    let done;
    const ok = await act(async () => {
      await reload();   // 可能已经在快捷指令里停过了，不要盖掉那边的时间
      const run = running();
      if (run) { done = { ...run, end: t, updatedAt: t }; await Store.put('sessions', done); }
    });
    if (ok && done) toast('刷了 ' + span(Date.parse(done.end) - Date.parse(done.start)) + (done.task ? '。去做：' + done.task : ''));
    return;
  }
  const task = $('#task').value.trim();
  const ok = await act(async () => {
    try { await Store.put('sessions', make(what === 'start' ? 'scroll' : 'skip', task, t, what === 'start' ? null : t)); }
    catch (e) { if (e.code !== '23505') throw e; }   // 别的设备刚点了开始：直接显示那一个
  });
  if (ok && what === 'skip') { $('#task').value = ''; toast('忍住了一次！' + (task ? '去做：' + task : '')); }
}

/* ---------- 修改 / 补记 / 删除 ---------- */
function openEdit(id) {
  const old = state.sessions.find(s => s.id === id), live = !!old && !old.end;
  if (id && !old) return;
  const from = old ? new Date(old.start) : new Date(state.day.getTime() + (Date.now() - state.today.getTime()) - 1800000);
  const to = old ? (old.end ? new Date(old.end) : null) : new Date(from.getTime() + 1800000);
  const skip = !!old && old.kind === 'skip', box = $('#edit');
  box.innerHTML = `<h2>${old ? '修改这条记录' : '补记一次刷手机'}</h2><form class="form" novalidate>
    <label>本来要做什么<input name="task" maxlength="200" autocomplete="off" value="${esc(old ? old.task : '')}"></label>
    <label>${skip ? '时间' : '开始'}<input name="from" type="datetime-local" value="${localInput(from)}"></label>
    ${skip ? '' : `<label>结束${live ? '（还在刷就空着）' : ''}<input name="to" type="datetime-local" value="${to ? localInput(to) : ''}"></label>`}
    <p class="err" role="alert"></p>
    <div class="btns"><button type="submit" class="btn main">保存</button><button type="button" class="btn" data-close>不改了</button></div>
    ${old ? '<button type="button" class="btn danger" data-del>删除这条</button>' : ''}</form>`;
  const f = box.querySelector('form'), err = t => { f.querySelector('.err').textContent = t; };
  // 没动过的时间保留原来的秒数
  const read = (name, d) => { const v = f.elements[name].value; return !v ? null : d && v === localInput(d) ? d : new Date(v); };
  f.onsubmit = async ev => {
    ev.preventDefault();
    const a = read('from', from), b = skip ? a : read('to', to);
    if (!a) return err('请填开始时间。');
    if (!b && !live) return err('请填结束时间。');
    if (a > new Date() || (b && b > new Date())) return err('时间不能在以后。');
    if (b && !skip && b <= a) return err('结束要比开始晚。');
    const obj = { ...(old || make('scroll')), task: f.elements.task.value.trim(), start: a.toISOString(), end: b ? b.toISOString() : null, updatedAt: new Date().toISOString() };
    if (await act(() => Store.put('sessions', obj))) box.close(); else err('没有存上，内容还在，可以再点一次保存。');
  };
  const del = f.querySelector('[data-del]');
  if (del) del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = '真的删除？删了找不回来，再点一次确认'; return; }
    if (await act(() => Store.del('sessions', id))) { box.close(); toast('删掉了'); }
  };
  box.showModal();
}

/* ---------- 快捷指令的设置说明 ---------- */
function openSetup(token) {
  const cfg = window.JOURNAL_CONFIG || {}, box = $('#setup');
  const copy = (name, text) => `<div class="copy"><div><small>${name}</small><code>${esc(text)}</code></div><button type="button" data-copy="${esc(text)}">复制</button></div>`;
  box.innerHTML = `<h2>在 iPhone 桌面上放一个按钮</h2>
    <p>用苹果自带的“快捷指令”，设置一次就好。建议在 iPhone 上打开这一页，边复制边做。</p>
    ${copy('网址', cfg.supabaseUrl + '/rest/v1/rpc/plan_timer')}
    ${copy('头部 apikey 的值', cfg.supabaseKey)}
    ${token ? copy('口令 p_token 的值（只显示这一次）', token) : '<div class="copy"><div><small>口令 p_token 的值</small>还没有，或者忘了，就生成一个。以前的口令会失效。</div><button type="button" class="btn" data-token>生成口令</button></div>'}
    <ol class="steps">
      <li>新建快捷指令，名字叫“刷手机”。加操作<b>获取 URL 内容</b>，填上面的网址，展开后：
        <ul><li>方法选 <b>POST</b></li><li>头部加一行：<code>apikey</code>，值是上面那串</li><li>请求体选 <b>JSON</b>，加两个“文本”：<code>p_token</code> = 口令，<code>p_action</code> = <code>status</code></li></ul></li>
      <li>加<b>获取词典值</b>：键填 <code>state</code>。</li>
      <li>加<b>如果</b>：条件是“词典值”<b>是</b> <code>running</code>。</li>
      <li>在“如果”里面：把第 1 步的操作复制一份拖进来，<code>p_action</code> 改成 <code>stop</code>。</li>
      <li>在“否则”里面：
        <ul><li>加<b>要求输入</b>，文字：你现在本来要做什么？</li><li>加<b>从菜单中选取</b>，两项：算了，去做事 / 还是要刷</li>
        <li>两项下面各放一份第 1 步的操作，再多加一个“文本” <code>p_task</code> = “要求输入”的结果。<code>p_action</code> 分别是 <code>skip</code> 和 <code>start</code></li></ul></li>
      <li>在“结束如果”后面：加<b>获取词典值</b>，从“如果结果”里取 <code>message</code>；再加<b>显示通知</b>，内容是这个词典值。</li>
      <li>回到桌面，长按空白处，添加“快捷指令”小组件，选“刷手机”。</li>
    </ol>
    <p class="soft">口令只能用来开始、停止计时，读不到日记。手机丢了，就在这里重新生成一个，旧的马上失效。</p>
    <div class="btns" style="margin-top:16px"><button type="button" class="btn" data-close>关闭</button></div>`;
  if (!box.open) box.showModal();
}

/* ---------- 点击 ---------- */
document.addEventListener('click', async ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.do) doTimer(d.do);
  else if (d.edit) openEdit(d.edit);
  else if ('add' in d) openEdit(null);
  else if (d.day) { state.day = new Date(+d.day); renderWeek(); renderDay(); }
  else if (d.week) { const to = addDays(state.day, +d.week); state.day = to > state.today ? state.today : to; renderWeek(); renderDay(); }
  else if (b.id === 'open-setup') openSetup();
  else if ('close' in d) b.closest('dialog').close();
  else if ('token' in d) { b.disabled = true; try { openSetup(await Store.newToken()); } catch (e) { b.disabled = false; toast(errText(e)); } }
  else if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast('复制好了'); } catch (e) { toast('没能复制，请长按文字手动复制'); } }
});
document.addEventListener('keydown', ev => { if (ev.target.id === 'task' && ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); ev.target.blur(); } });   // 回车只收起键盘，要刷还是不刷必须自己选

/* ---------- 启动 ---------- */
function notice(text) { $('#notice').hidden = !text; $('#notice').firstElementChild.textContent = text || ''; }
async function enter() {
  $('#login').hidden = true; notice('正在打开……');
  try { await reload(); } catch (e) { notice(errText(e).replace('，没有存上', '，请刷新页面再试')); return; }
  notice(''); $('#book').hidden = false; $('#version').textContent = 'v' + APP_VERSION;
  render();
}
$('#login-form').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('#login-btn').disabled = true; $('#login-err').textContent = '';
  try { await Store.login($('#email').value.trim(), $('#password').value); $('#password').value = ''; enter(); }
  catch (e) { $('#login-err').textContent = /invalid|missing/i.test(e.message) ? '邮箱或密码不对。' : '登录失败：' + e.message; }
  $('#login-btn').disabled = false;
});
// 刚在快捷指令里点过，回到网页时要看到最新的
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || $('#book').hidden || state.busy) return;
  try { await reload(); render(); } catch (e) { /* 网络不通就先显示旧的 */ }
});
setInterval(tick, 1000);
setInterval(() => { if (!$('#book').hidden && !document.hidden) render(); }, 60000);
(async () => {
  if (!Store.ready) return notice('没能加载 Supabase。请检查网络后刷新页面。');
  try { if (await Store.session()) return enter(); } catch (e) { return notice('没能连上，请检查网络后刷新页面。'); }
  notice(''); $('#login').hidden = false;
})();
