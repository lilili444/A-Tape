# CLAUDE.md · 给 Claude 的项目说明

这是 Lili 自己用的个人管理网页，项目名叫**一卷磁带**（包含“手记”“时间轴”“现场”三个板块；“时间轴”就是纪念日 / 倒数日，“现场”是看过的演出（v0.12）；GitHub 仓库叫 `lilili444/A-Tape`，原名 MyJournal）。每次开始工作前先读完这份说明。
想知道某个设计“为什么这样做”（选型、版本历史、踩过的坑），读 `docs/开发记录.md`；做了重要决定后在那里补一条。

## 和 Lili 合作的方式

- **用中文交流**，直接、具体、讲人话。她是设计 / 交互艺术背景，会写一点代码，但不是专业程序员：技术概念用一两句话解释清楚就好，不用长篇大论。
- **改代码前先说清楚要改什么**，尤其是会影响数据的改动。推送 / 提交前让她看过改动。
- **她会自己改视觉（主要是 `style.css`）**。动任何文件之前，先读仓库里的**最新版本**，绝对不能用旧版本覆盖她的修改。只改需要改的部分，不要顺手重排、重写整个文件。
- 她在意：手机上写日记要顺手（打开就能写）、极简纸面风、数据安全（不能丢日记）、免费服务。

## 项目是什么

- 三个板块：**手记**（日记）、**时间轴**（纪念日 / 倒数日，v0.6 起，代码里叫 `section: 'days'`，页面 `dview`：list 时间轴 / today 今日 / life 人生 / cal 日历（v0.11.1 起侧栏里时间轴排在今日前面））。日历在电脑上是侧栏里的小日历（`renderDaysSideCal`），只有手机才是单独一页（`renderDCal`）。时间轴列表不显示 emoji，详情页显示（v0.8）。时间轴列表只放已经过去的日子，按日期分组；还没到的倒数日只在“今日”看（Lili 定的）。
  **现场**（v0.12，`section: 'live'`，页面 `lview`：list 现场 / stats 统计）：演出记录，有列表 / 卡片 / 海报三种显示（`state.lmode`：list / card（v0.13）/ poster（v0.15，`postersHTML`，只放海报，没海报的用这场的颜色加 emoji 和名字））：列表在电脑上是左边列表右边详情，卡片和海报是铺满的、点开详情单独一页（`state.lopen`）。没去成的演出在卡片和海报上盖章（`stampHTML`，v0.15，不再整张变淡）。侧栏里现场自己的几块都有 `class="lsec"`：`#sec-lsearch` 搜索、`#sec-lmode` 视图（列表 / 卡片 / 海报）、`#sec-lcats` 分类、`#sec-ltags` 标签（v0.13.1，后三块可以收起；手机在顶部“视图”面板）。手机顶部栏 现场 / 统计 / 视图 / 设置。演出**自动出现在时间轴上**：`showItem()` 把演出变成时间轴条目（id 是 `show:演出id`，`allDays()` 里加进去，不存进 anniversaries）；在时间轴上所有演出都是“演出”一类（`LIVE_GROUP`，v0.16～0.17 叫“现场”），演出的细分类只在现场板块用；自己记的日子用了和现场同名的分类时，显示和筛选也归“演出”（`dayGroupOf()`，不改数据；时间轴自己有的分类不受影响）。编辑演出和编辑日子共用 `state.dEditing`（`kind: 'show'`）。
  三个板块的数据放在一起。**v0.18 起时间轴是主线**（打开网站先到时间轴列表，板块顺序是 时间轴 / 手记 / 现场）：最小单位是“一句话”，就是一条普通的 anniversary（没有任何标记），`title` 是那句话，`entries` 里是展开写的手记。
  时间轴列表的内容由 `axisItems()` 算出来：日子 + 演出 + 没有关联到日子 / 演出的手记（`entryItem()`，id 是 `entry:手记id`，不另外存；没有分类的是浅色 ✎，`free: true`）。选中的可能是这三种，用 `axisById()` 找。手机上点一条在原地展开（v1.0，`openLineHTML()` / `toggleLine()`，`state.dline`），只有以后的日子还用单独一页（`state.dopen`）；电脑在右栏看。倒数日、纪念日的格子、大数字、时间节点要直接显示，不要收起来（`countHTML()`）。三年 / 五年是 `state.dyears`（还是 `dview: 'list'`，`axisYearsHTML()`）。“记一句”是 `#say`（在 `#timeline` 外面，刷新列表不会打断打字；`state.say` 存在 localStorage `say`）。阅读页的“在时间轴上”是 `axisBlockHTML()`。
- 纯静态网页，部署在 GitHub Pages：<https://lilili444.github.io/A-Tape/>（main 分支根目录，推送后 1～3 分钟生效）。
- 后端是 Supabase 免费版（项目网址写在 `config.js` 里）。

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 页面骨架：电脑侧栏、手机顶部按钮栏、主区、登录页 |
| `favicon-32.png` / `icon-180.png` | 网站图标（浏览器标签页 / 苹果主屏幕），`index.html` 里用相对路径引用 |
| `style.css` | 全部视觉。颜色和字体用 `:root` 里的变量，手机样式在底部 `@media (max-width: 760px)` 里 |
| `app.js` | 全部功能，没有构建步骤、没有框架，直接是浏览器 JS |
| `sw.js` | 断网也能打开网站（v0.17）：只缓存网页本身，永远先用网上的，断网或太慢才用缓存；新版本整套下载好才换上。平时不用改它；`index.html` 里新加的本地文件会自动存 |
| `config.js` | Supabase 网址 + Publishable key（可以公开） |
| `supabase/schema.sql` | 建表、RLS、存储桶。可以重复运行；改了它要提醒 Lili 去 SQL Editor 再运行一次 |
| `dev/mock.js` | 本地预览用的假数据（见下文），不会碰真实数据 |
| `README.md` | 给 Lili 看的说明书。功能有变化时同步更新 |
| `docs/开发记录.md` | 选型理由、版本历史、踩过的坑 |

## B 面（规划，`plan/` 文件夹，v0.1.0）

和一卷磁带**分开的小应用**（网址 `/A-Tape/plan/`，暂名“B 面”，手账风），Lili 先试用，不一定会一直用。只共用 `config.js` 和登录账号，**不要让两边的代码互相依赖**；版本号也各算各的（`plan/app.js` 的 `APP_VERSION` + `plan/index.html` 里的 `?v=`）。
- 第一版只有**拖延计时**：刷手机之前手动点一下。**一定要手动，不要做成打开 app 自动计时**（Lili 定的：点那一下就是用来拦住自己的）。以后再做：专注计时、年 / 月 / 周 / 日目标和进度条、习惯打卡（和目标联动）。
- 数据在单独的表 `plan_records`（`supabase/plan.sql`，结构同 `records`），`store: 'sessions'`，格式写在 `plan/app.js` 开头。没有放进日记的导出备份，也还没有放进 `A-Tape-backup`。
- iPhone 快捷指令拿口令调用数据库函数 `plan_timer`（status / start / stop / skip）；口令由 `plan_new_token` 生成，数据库只存哈希。不要把口令写进仓库，也不要给这个函数加读取内容的功能。
- 预览：`/plan/?mock`，加 `&running` 是正在计时的样子。

## 数据

- Supabase `records` 表：`(user_id, store, id, data jsonb, updated_at)`，主键 `(user_id, store, id)`。`store` 取值：`entries` / `tags` / `notebooks` / `meta` / `anniversaries`（时间轴上的日子）/ `shows`（现场的演出，v0.12）。**新增 store 要改 `schema.sql` 里的 `records_store_check`，并提醒 Lili 重新运行**，否则存不进去。RLS 只允许本人；`authenticated` 角色有表权限（新项目不会自动授权，已写进 schema.sql）。
- 存储桶：`photos`（日记照片和演出海报，`用户ID/照片ID.jpg`，只收 JPEG，≤5MB）、`media`（录音，`用户ID/文件ID`，≤50MB）。
- 日记（entry）结构：
  ```js
  { id, date: 'YYYY-MM-DDTHH:MM', title, body, tags: [tagId], photos: [photoId],
    audios: [{ id, name, mime, size }], links: [{ url, title }],
    notebookId, createdAt, updatedAt, source?, sourceFile?, bookmarked? }
  ```
  `bookmarked` 是 v0.5 去掉的收藏功能留下的旧字段，不读也不删。
  链接：`{ url, title, author?, site?, desc?, fetched? }`（v0.8 起自动读取，借 microlink；不存图片）。
- **正文格式**（v0.8）：正文仍是纯文字，用符号标记：`**粗**` `*斜*` `++下划线++` `~~删除~~`，行首 `> ` 是引用（灰色）。显示用 `richText(text, block)`，不要改成存 HTML。
- **标签以正文为准**（v0.5 起）：正文里的 `#标签` 在保存时由 `tagsInText()` 识别，再由 `ensureTags()` 换成 `tags: [tagId]`。不要再做单独的标签输入。`loadAll()` 里的 `syncTags()` 负责旧数据迁移和保持一致。改名、删除标签要同时改正文（`oneTagRE`）。
  `source: 'apple-journal'` 的 319 篇是从苹果手记导入的（2026-11-22），只有日期没有时间，所以同一天从 12:00 起每篇加一分钟。
- **时间轴的标签**（v0.20）：和手记不同，不写在句子里，在编辑页单独的“标签”框填，存成 `tags: [tagId]`；和手记共用 `tags` 这一套。输入框和现场的名字框是同一套代码（`tokenField()`，名字 `dtags`）。`title` 里的 # 只是普通文字。由 `titleHTML()` 显示成灰色小字。侧栏 `#sec-tags` 两个板块共用（`tagListHTML()` 按板块分别计数，选中的是 `state.tagSel` / `state.dtags`）。改名要改手记正文；删除还要从 `anniversaries` 的 `tags` 里去掉。
- **日记本 = 阶段**（v1.1）：手记、`anniversaries`、`shows` 都有 `notebookId`（后两种的旧数据可能没有）。算属于哪一本一律用 `bookOf()`：自己的为准，没有就跟着关联的手记，再没有就看日期最近的手记在哪一本（`bookNear()`），所以**每一条都一定属于某一本**（v1.2，生日除外），界面上没有“不放进日记本”。时间轴选中的是 `state.dbook`，手记的是 `state.notebook`。分类改成日记本是 `catToBook()`。
- 日记本：`{ id, name, order, createdAt }`；标签：`{ id, name, groupId?, order?, dayGroup?, createdAt }`（`dayGroup`：有这个标签的手记在时间轴上算哪一类；没有这个字段时按同名分类，`''` = 不上色）。
- 设置 `meta` 里 `{ key: 'prefs', defaultNotebook, tagGroups: [{ id, name }], dayCats: [{ name, color }]（时间轴分类和颜色，v0.18；没有时用 `DAY_CATS`）, dayGroupOrder: [分类名]（旧，只用来排没有颜色的分类）, showCatOrder: [现场分类名], showTagOrder: [现场标签名] }`（`state.prefs`，用 `savePrefs()` 改）。
- 时间轴上的日子（anniversary）：
  ```js
  { id, title /* 可以多行，单行处用 annName() 取第一行 */, date: 'YYYY-MM-DD', emoji, group /* 分类 */, repeat: 'none' | 'yearly',
    countdown /* 倒数日 */, memorial /* 纪念日 */, life /* 人生足迹 */,
    remind /* 提前几天提醒，null 不提醒 */, remindSeen /* 已看过哪一次（日期） */, entries /* 关联的手记 id */,
    tags /* 标签 id，v0.20；没有这个字段 = 旧数据，打开时由 titleTagsToField() 整理 */,
    note /* v0.19 起不用了：打开时由 notesToEntries() 变成手记 */, oldNote? /* 备注原文，不读也不删 */, createdAt, updatedAt,
    src? /* 从手记正文里挑出来的原句，用来再点一次取消 */,
    countMode? /* v0.8 前的旧字段，不读也不删；没有 countdown/memorial 时由 normalizeAnn() 推出来 */,
    size? /* v0.7 试过又取消的大小，不读也不删 */ }
  ```
  现场的演出（show）：
  ```js
  { id, date: 'YYYY-MM-DDTHH:MM', name /* 演出名 */, work /* 剧目 / 主题 */, category /* 分类 */, emoji,
    city, venue /* 剧场 */, seat, tags, cast /* 阵容 */, guests /* 嘉宾 */, brands /* 厂牌 */, friends /* 同行好友 */ /* 这五个都是文字数组，和手记的标签无关 */,
    rating /* 0.5–5，null 没评 */, price /* 票价 */, paid /* 实付 */, other /* 其它 */ /* 数字或 null */, currency /* 'CNY' 等 */,
    channel /* 渠道 */, duration /* 分钟，null 按 120 */, setlist /* 歌单，一行一首 */, note,
    status /* '' 正常 | 'cancelled' 已取消 | 'missed' 未赴约 | 'postponed' 延期（v0.12.1）：没去成的不上时间轴、不算进统计 */,
    poster /* 海报：photos 桶里的照片 id，null 没有（v0.13） */, bg, bg2, fg /* 卡片渐变的上 / 下颜色、文字色 '#rrggbb'，'' = 跟随配色；bg2 空时由 shiftColor() 从 bg 配，fg 空时由 autoFg() 按背景配（v0.13.1） */,
    entries /* 关联的手记 id */, createdAt, updatedAt }
  ```
  旧数据缺的字段由 `normalizeShow()` 补。海报（v0.13）压缩到长边 1200px，和日记照片放在同一个 `photos` 桶（所以备份不用改桶）；换掉、去掉、删除演出时删旧文件，没保存就关掉编辑时删掉刚上传的。“导出备份”和备份仓库的 `make-import.mjs` 都要把海报算进 `photos`。不存票根等其它图片。
  出生日期存在 meta：`{ key: 'life', birth, lifespan, remind?, remindSeen? }`，生日由它自动生成（`birthdayItem()`，不存数据库）。天数当天算 0。
- 备份文件格式（导出 / 导入）：`{ app: 'paper-journal', version: 5, notebooks, tags, entries, photos: [{id, data}], media: [{id, mime, data}], anniversaries, meta, shows }`（v3 的旧备份没有 anniversaries / meta，v4 的没有 shows，照常能导入）。`app` 的值不要改，否则旧备份导不进去。
- 照片一律压缩到长边 1600px、JPEG 质量 0.82（Lili 确认过的标准）。
- **加新字段**：直接在 JSON 里加，在 `loadAll()` 里给旧数据补默认值即可，不用改表。

## 代码规则

- `app.js` 最上面的 **`Store` 是唯一碰 Supabase 的地方**（`all / get / put / putMany / del / putPhoto / photoURL / delPhoto / photoData / putMedia / mediaURL / delMedia / mediaData`）。界面代码只调用 Store，不要在别处直接用 supabase 客户端（登录除外）。
- **草稿箱**（v0.17，只有手记）：`Drafts` 是唯一碰本机 IndexedDB（库名 `a-tape`：`drafts` / `files`）的地方。草稿不上云端、不进备份。`state` 有 `auto`（边写边存）/ `draft`（自己存的，手动发布）/ `queued`（点过“完成”，联网自动发）/ `conflict`（云端也改过）。“完成”= 先存本机再 `publishDraft()`，**只有云端确认存好才删草稿**；发布前用 `Store.get` 对比云端的 `updatedAt`，不一样就问（`resolveConflict`），不直接覆盖。云端数据没读完（`state.loaded` 为假）时不能发布。给编辑页的 `state.editing` 加新内容时，要同时加进 `makeDraft()` 和 `openEditor()` 的恢复列表。断网打开网站显示 `#offline` 页面（`goOffline`），只能写草稿。
- 写入失败不能丢内容：保存失败时编辑页保持打开并提示，参考 `saveEditor()`。
- 界面文字全部中文，按钮写清楚会发生什么。
- 视觉只用 `:root` 里的变量（`--paper --sheet --ink --ink-soft --rule --accent --danger --faint --title`、阴影 `rgba(var(--shadow), 透明度)`、`--font-display --font-body`），不要硬写新颜色。**例外**（v0.13，Lili 要的）：现场卡片用每场演出自己的 `--c-bg / --c-bg2 / --c-fg`（上下渐变）（`colorStyle()`），换配色主题也不变；没设颜色时回到主题变量。时间轴的分类颜色（v0.18）也是：用 `--c`，由 `catInks()` 生成，深色主题里太深的由 `fitColor()` 调亮。
- **字体**（v0.20）：手记用宋体（`--font-display / --font-body`），时间轴和现场用 `--font-plain`：`renderMain()` 给 body 加 `plain`，`style.css` 里把那两个变量整个换掉，所以写样式时照常用 `--font-display / --font-body`。时间轴、现场里出现的手记内容（`.d-note-full`、写手记的编辑页）仍是宋体。
- **配色主题**（v0.10）：手帐 / 试卷 / 杂志 / 暗黑（内部名字 `paper / white / sepia / night`，是最早的叫法，改显示名不要改它们）。`style.css` 顶部 `:root[data-theme="…"]` 只换颜色变量；`app.js` 的 `THEMES` / `applyTheme()` 切换，存在 localStorage（`journal:theme`，每台设备各自记）；`index.html` 开头有一小段脚本在样式加载前先套上主题。加新颜色时每个主题都要给值，否则夜晚主题会看不清。
- 电脑侧栏的“视图 / 日记本 / 标签 / 配色”可以点名字收起（`data-collapse`，存在 localStorage；“配色”默认收起，`data-collapse-default="shut"`）；手机面板里始终展开。
- 手机版：顶部 6 个按钮（视图 / 日记本 / 标签 / 搜索 / 统计 / 设置；时间轴板块是 时间轴 / 今日 / 人生 / 日历 / 日记本 / 标签 / 设置；现场板块是 现场 / 统计 / 视图 / 设置），点开才展开面板；面板里显示的是侧栏的同一块 DOM（`openMPanel` 把它搬过去，关闭时 `restoreSide` 搬回来），所以电脑和手机共用一套功能代码。
- 手机换板块（v0.14）：底部固定栏 `#tabbar`（时间轴 / 手记 / 现场），点击走 `switchSection()`：换板块时不清掉页面和打开的详情，并回到上次翻到的位置（`state.scrolls`，在 `renderMain()` 发现板块变了时记下）；再点当前板块回到首页顶部。顶部栏只放当前板块自己的功能。电脑还是用侧栏的 `.sections`。
- 点日记先打开阅读页（`openReader`，显示在右栏主区，`state.reading` 记着是哪篇；“← 返回”回到列表原位置），点“编辑”才进编辑页（`openEditor(e, false, true)`，浮在上面的 `#editor` 层），完成后回到阅读页。
- 标签（v0.11）：侧栏里有搜索框（`state.tagQuery`），分组可以点名字收起（`state.tgShut`，存在 localStorage `tagGroupsShut`）。点“编辑”打开单独的“编辑标签”窗口（`openTagEditor`，用 `#editor` 层，`state.editTags`），里面拖动排序；点标签弹出 `tagDialog`（改名 / 删除 / 换分组）。侧栏和窗口用同一个 `tagListHTML(editing)`，改完调 `renderSide()` 两边一起更新。现场的分类、标签（v0.16）也用这个窗口（`state.editTags` = `'tag'` / `'lcat'` / `'ltag'`，`LIVE_EDIT`、`liveEditHTML()`、`changeLiveItem()`）：它们只是演出里的文字，改名、删除、合并会改所有用到的演出。
- 拖动排序用通用的 `data-sort-kind / data-sort-id / data-sort-zone`，松手后在 `onSortDone()` 里保存；手机上长按才开始拖。
- **版本号和缓存**：版本号是 `v大.功能.修补`（规则见 `docs/开发记录.md`）。GitHub Pages 让浏览器缓存 10 分钟，所以**改了 `style.css`、`app.js` 或 `config.js`，就要升版本号：改 `app.js` 的 `APP_VERSION`，并把 `index.html` 里三处 `?v=` 改成同一个版本号**，否则会出现新页面配旧程序、页面全乱的情况（2026-11-22 发生过）。然后在开发记录里补一条这个版本改了什么。

## 自动备份（私人仓库 `lilili444/A-Tape-backup`）

- 每周一、周四 UTC 3:23，GitHub Actions 用 Supabase **Secret key**（只存在那个仓库的 Actions Secrets，名字 `SUPABASE_SECRET_KEY`）只读地备份：`records` 整张表 → `data/records.json`，`photos` / `media` 两个桶 → `files/photos/`、`files/media/`（只下载新增的，不删旧的）。
- 恢复：那个仓库的 Actions → “制作恢复文件”，生成和网站“导出备份”同格式的 `.json`，在网站“导入备份”。
- 程序在那个仓库的 `scripts/backup.mjs`（备份）和 `scripts/make-import.mjs`（恢复文件）。
- **网站更新时，大多数情况不用动备份**：日记加新字段、新的 `store` 种类，都会被整表备份进去。**以下情况要同步改备份仓库**，并在给 Lili 的说明里提一句：
  - 新增或改名**存储桶**（现在是 `photos`、`media`）→ 改 `backup.mjs` 最后的 `mirror(...)`，以及 `make-import.mjs`
  - 改了**备份文件格式**（`exportData()` / `importData()` 的字段、`version`），或者新增的 `store` 需要能导回网站 → 改 `make-import.mjs`，让它生成的文件和 `exportData()` 一致
  - 改了表名、Supabase 项目网址 → 改 `backup.mjs` 和 `.github/workflows/backup.yml` 里的 `SUPABASE_URL`
  - 新建表或换了数据库 → `schema.sql` 里要给 `service_role` 加 `grant select`，否则备份会报 `permission denied`

## 安全

- 永远不要把 Supabase **Secret key（`sb_secret_…`）/ service_role key / 数据库密码** 写进仓库，也不要让 Lili 发出来。Publishable key 可以公开。
- 仓库是公开的：不要提交任何日记内容、备份 `.json`、照片。`.gitignore` 已经挡掉了常见的备份文件名。
- 删除类操作（数据、存储桶、文件）先问 Lili。

## 本地预览和检查

- 起一个本地服务器（比如 `python3 -m http.server`），打开 `http://localhost:8000/?mock`：带 `?mock` 时会加载 `dev/mock.js`，用内存里的假日记代替 Supabase，不用登录，也碰不到真实数据。
- 改完界面后，在电脑宽度（1280px）和手机宽度（390px）各看一眼；确认浏览器控制台没有报错。
- `node --check app.js` 可以快速查语法。

## 待办

- [x] 时间轴板块（v0.6 / v0.7）
- [x] 时间轴：应用内提醒（v0.8）
- [x] 现场板块（v0.12）
- [x] 现场：导入以前那个 app 的数据（27 场，2026-12-21；转换说明见开发记录 v0.12.1）
- [ ] 时间轴：照片背景（参考第一款 app）、农历、提醒导出到苹果日历、搜索；导入旧倒数日 app 的数据（截图识别）
- [x] 每周用 GitHub Actions 自动备份到私人仓库 `A-Tape-backup`（见上面“自动备份”）
- [x] 项目名：一卷磁带（`<title>`、登录页 `<h1>`、备份文件名“一卷磁带备份-日期.json”）
