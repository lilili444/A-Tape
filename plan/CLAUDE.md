# CLAUDE.md · 一本手账

Lili 自己用的规划小应用。和一卷磁带（`lilili444/A-Tape`）是**两个独立的应用**：代码不互相依赖，只共用 Supabase 项目和账号。先读 README.md。

- 用中文交流，讲人话。改之前先说清楚要改什么，提交前让她看过。她会自己改 `style.css`，动文件前先读最新版本，只改需要改的部分。
- **白纸风格**：白底、黑墨水、细线、楷体，刷手机的时间用唯一的彩色。颜色只用 `style.css` 里 `:root` 的变量。
- 纯静态网页，没有框架和构建步骤，部署在 GitHub Pages（仓库要公开）。
- 拖延计时**一定要手动点，不要做成打开 app 自动计时**：点那一下就是用来拦住自己的。
- `app.js` 开头的 `Store` 是唯一碰 Supabase 的地方，数据格式也写在那里。表是 `plan_records`，`store: 'sessions'`；以后的目标、习惯用新的 `store`，不用改表。绝对不要动 `records` 表（那是日记）。
- iPhone 快捷指令拿口令调用数据库函数 `plan_timer`（status / start / stop / skip）。数据库只存口令的哈希。不要把口令写进仓库，也不要给这个函数加读取内容的功能。
- 永远不要把 Supabase Secret key 或数据库密码写进仓库。
- 改了 `style.css` / `app.js` / `config.js` 要升版本号：`app.js` 的 `APP_VERSION` 和 `index.html` 里的 `?v=`。
- 检查：`python3 -m http.server` 后打开 `/?mock`，手机（390px）和电脑（1280px）宽度各看一眼。
- 待办：备份（日记的自动备份仓库 `A-Tape-backup` 还不包含 `plan_records`）。
