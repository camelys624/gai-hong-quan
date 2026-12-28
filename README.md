# 盖红圈（gai-hong-quan）

竖屏 H5 小游戏：把绿色圆盘扔出去，盖住红圈。抖音小站投稿标题：**「没人可以用一个圆盘盖住」**。

游戏没有后端、没有登录、没有网络请求，全部逻辑都在本地运行。

## 玩法

- 画面中央偏上是一个红色实心圆（目标）。玩家点击场地扔出绿色实心圆盘，把红圈**完全遮住**就算赢。
- **绿圆盘直径 = 红圆直径（1.0×）**：一个圆盘只有几乎正中命中时才有机会单独盖住，多数时候要用多个圆盘拼着盖。
- **滚动蓄力 + 点击定方向**：底部蓄力条上的指针来回滚动，点击时的蓄力值决定出手距离；点击位置决定方向（底部出手，左右各约 54° 的瞄准扇区）。
- **惯性前滑**：圆盘先飞行，落地后沿方向继续前滑并受摩擦减速；**所有圆盘停稳后**才做覆盖判定。
- **完全遮住才赢**：判定沿红圈周长取 720 个采样点、0.93r 处取 180 个采样点、内圈再取步长 r/34 的网格，逐点检查是否落在任一绿圆盘内（半径容差 0.01）。
- 不限次数，一局 1 分钟内；**用的绿圆盘越少越好**。
- 结算：本局用盘数、段位、趣味评价、下一局挑战提示、「超越了 xx.xx% 的玩家」和「再来一局」。
  - 段位：一盖封神（1 个）/ 稳准狠（2 个）/ 老练（3 个）/ 在线（4–5 个）/ 耐心（6–9 个）/ 不服输（10 个及以上）。
  - 超越百分比按用盘数 `n` 计算：`clamp(round(100 / (1 + e^((n - 5.8) / 0.75)) * 100) / 100, 0.01, 99.99)`；低于 1% 时（10 个及以上）不展示该行。
- 音效：扔出、落地滑动、盖住庆祝，三段音效（网页版用 WebAudio 实时合成，小站版是预制 MP3）。

## 目录结构

```
.
├── README.md
├── web/
│   └── gai-hong-quan.html          # v4 网页版（单文件，内联 CSS/JS，无外部依赖）
├── xiaozhan/                       # 抖音小站（互动内容）转换版源码
│   ├── index.html                  # 入口页（仅 SDK + main.js，无 DOM 界面）
│   ├── main.js                     # deferFeedReady / 安全区 / 生命周期 / 场景切换 / 进详情
│   ├── openplay.json               # 小站配置（detailEntry / 竖屏 / 自绘详情入口）
│   ├── gai-core.js                 # 玩法状态、物理、覆盖判定、Canvas 2D 绘制、结算与成就页
│   ├── gai-audio.js                # 包内 MP3 播放（throw / land / win）
│   ├── scenes/feed.js              # Feed 场景：只接独立单击，结果画在画布内
│   ├── scenes/detail.js            # 详情场景：点按出手、成就条件页、结算
│   ├── cloud-progress.js           # 云档 + 最佳纪录（最少用盘数）
│   ├── safe-layout.js              # 安全区 / 避让区 / 居中布局工具
│   ├── layer-cache.js              # 背景缓存层
│   ├── pointer-coordinates.js      # 指针坐标换算
│   ├── douyin-interact-bridge-sdk.js
│   ├── .dy/dy.d.ts
│   ├── assets/audio/               # throw.mp3 / land.mp3 / win.mp3（44.1 kHz 单声道 96 kbps）
│   └── fonts/                      # NotoSansSC-Subset.ttf（700 字重子集）+ OFL.txt
├── design/
│   ├── design.webp                 # 初始设计参考图
│   └── settlement-design.png       # 结算页重设计参考图
└── tools/
    ├── make_audio.py               # 离线渲染三段音效 → xiaozhan/assets/audio/*.mp3
    └── make_font.py                # Noto Sans SC 700 实例化 + 子集化 → xiaozhan/fonts/
```

## 本地运行

### 网页版（v4）

单文件，直接双击 `web/gai-hong-quan.html` 用浏览器打开即可（Chrome / Edge / Safari 均可）。也可以起一个静态服务器：

```bash
python -m http.server 8000
# 打开 http://localhost:8000/web/gai-hong-quan.html
```

在手机上看：用浏览器开发者工具切到手机视口（如 390×844），或让手机连同一局域网访问 `http://<电脑IP>:8000/web/gai-hong-quan.html`。

### 抖音小站转换版（xiaozhan）

用到了 ES Module，需要经 HTTP 加载：

```bash
cd xiaozhan
python -m http.server 8080
# 打开 http://localhost:8080/
```

- 普通浏览器里没有抖音小站宿主：`dy` 会走 SDK 的浏览器兜底，Feed 场景可正常游玩；「进详情 · 看成就」需要宿主支持 `dy.enterDetail()`，在普通浏览器里点击后会复原；云存档不可用时控制台会打印警告，不影响本地游玩。
- 官方小站工具链的自检 / 打包需要登录抖音账号，作者本地没有执行过 `check` / `pack`：

```bash
douyin-interact-bridge-cli check ./xiaozhan
douyin-interact-bridge-cli pack ./xiaozhan
```

- 小站版投稿标题：「没人可以用一个圆盘盖住」。

## 两个版本的关系

- `web/gai-hong-quan.html` 是 v4 网页版原型：DOM 界面 + Canvas 场景 + WebAudio 合成 + 本地分享海报（「保存战绩」「分享好友」）。
- `xiaozhan/` 是为抖音小站容器转换的版本：玩法、数值、文案与网页版一致；界面全部改为 Canvas 2D 绘制 + 命中区，拆成 Feed / 详情两个场景文件，接入安全区与避让区布局，音效改为预制 MP3，进度走宿主云档；去掉了海报保存/分享等容器内不可用的能力。
- 两个版本共用同一套核心规则：绿圆盘 = 红圆同尺寸、滚动蓄力、落地惯性前滑、停稳后判定、完全遮住才赢、趣味评价、超越百分比（极低隐藏）、再来一局。

## 构建脚本 tools/

- 音效（`tools/make_audio.py`）：按原 WebAudio 合成参数（带通/低通/高通滤波、指数包络、随机种子）离线渲染 WAV，再用 ffmpeg 编码成 44.1 kHz 单声道 96 kbps MP3；重新生成的文件与仓库内 MP3 字节一致。需要 Python 3 和 PATH 中的 `ffmpeg`。
  ```bash
  python tools/make_audio.py
  ```
- 字体（`tools/make_font.py`）：用 fontTools 把 Noto Sans SC 可变字体实例化为 700 字重，再按小站版界面文案子集化（约 240 KB）。需要 `pip install fonttools` 和 Noto Sans SC 可变字体（默认 `C:/Windows/Fonts/NotoSansSC-VF.ttf`，可用环境变量 `NOTO_SANS_SC_VF` 指定路径）。字体许可证见 `xiaozhan/fonts/OFL.txt`（SIL OFL 1.1）。
  ```bash
  python tools/make_font.py
  ```

## 说明

- 项目无后端、无登录、无付费，不收集任何用户数据。
- `design/` 为设计过程参考图。
- 后续的抽象版本方向待定，目前仓库保持 v4 网页版 + 小站转换版原样。
