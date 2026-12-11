# 雀算 · 立直麻将算点器

输入一手牌和和牌条件，查看雀魂段位场四麻或三麻的役种、番符和各家支付。计分在浏览器本地通过 Rust 编译的 WebAssembly 完成。构建时会把网页、牌面、中文字体和两个 Wasm 模块打包到同一个静态目录。

## 从源码构建

需要 Git、Make、通过 rustup 管理的 Rust、Python 3.10 以上（含 `venv` 和 pip）及 uv。以下命令可在 Linux、macOS 或 WSL 中运行。

```sh
git clone https://github.com/SoraShu/riichi.git
cd riichi
make build
```

首次构建需要联网。rustup 会按仓库配置准备 Rust 1.92.0 和 `wasm32-unknown-unknown` 目标。构建脚本下载固定提交的 agari 和 Noto CJK 字体，校验原始字体的 SHA-256，并生成本地字体子集与牌面图集。脚本优先使用已有的 `wasm-bindgen 0.2.108`，缺少匹配版本时会通过 Cargo 安装到项目的 `.build/tools/`。

图片识别构建时，uv 会准备 Python 3.11 和 CPU 版 PyTorch，将固定版本的 `trained_models_v2/yolo11n_best.pt` 导出为 ONNX，并按权重中的实际类别顺序生成标签表。模型和推理工具缓存在 `.build/vision/` 及 uv 缓存中。模型仓库附有 MIT 许可，权重元数据另标注 Ultralytics AGPL-3.0，相关许可随站点打包。[指定权重](https://github.com/nikmomo/Mahjong-YOLO/blob/28ffceed232ad95fd019c47a6c51ae7c78791a0e/trained_models_v2/yolo11n_best.pt)

首次离线缓存中，ONNX 模型约 8.80 MiB，WASM 推理二进制约 2.73 MiB，合计 **11.53 MiB**。构建时使用 gzip 无损压缩，识别时浏览器在 Web Worker 中用 `DecompressionStream('gzip')` 解压到内存。静态服务器应直接提供 `vision/*.gz` 文件。页面显示“离线就绪”后，断网也可以首次使用图片识别。

**发布目录是 `dist/`**。可以将整个目录放到 HTTPS 静态服务器，确保 `.wasm` 文件以 `application/wasm` 提供。每次构建都会根据实际资源内容生成离线缓存版本。

## 本地运行与测试

| 命令 | 用途 |
| --- | --- |
| `make build` | 编译 Rust 并生成可部署的 `dist/` |
| `make serve` | 构建并在本机 8000 端口启动服务。可用 `make serve PORT=8080` 更换端口 |
| `make test` | 构建后运行 Rust 单元测试，并用 Node.js 测试生成的 Wasm。Node.js 建议使用 22.12 或更高版本 |

启动服务后打开[本地算点器](http://127.0.0.1:8000/)。等右上角显示“离线就绪”，即可停止服务并用同一浏览器重新打开原地址。四麻和三麻分别保存上次的输入。

## 部署到 Cloudflare Workers

准备一个 Cloudflare 账号，并安装 Node.js 22.12 或更高版本及 npm。首次部署时在项目根目录登录，再运行部署命令。

```sh
npx --yes wrangler@4.170.0 login
make deploy
```

`make deploy` 会先构建最新的 `dist/`，再通过 Workers Static Assets 发布到当前账号下名为 `riichi` 的 Worker。后续更新只需再运行 `make deploy`。如需先在本地检查部署包，可运行 `make deploy DEPLOY_FLAGS=--dry-run`。[项目部署配置](wrangler.toml) · [Wrangler 部署命令](https://developers.cloudflare.com/workers/wrangler/commands/workers/)

打开命令输出的 HTTPS 地址，等页面显示“离线就绪”，再断网并重新打开同一地址，即可验证离线算点。

## 算一手牌

1. 选择四人或三人麻将。在“中文点牌”中选择录入位置再点牌面，或切到“MPSZ 牌串”粘贴手牌。请指定和牌张，同一手牌可能因听牌形不同而得到不同的番符。天和可直接输入起手 14 张。
2. 在“和牌条件”中点选或拖动档位，设置场风、自风、荣和或自摸、放铳家及立直状态。一发、海底、岭上等特殊条件由录入者按实际牌局开启。
3. 在“宝牌与场棒”中点选或粘贴**指示牌**，用加减按钮设置本场数、供托立直棒和三麻拔北数。点已选的指示牌可移除。
4. 查看“计分结果”。“和牌点数”显示手牌本身的牌值，“各家支付”计入本场，赢家收入再加桌上供托。符合大三元或大四喜包牌条件时，可按牌谱指定责任家。

**试算**　四麻点“载入示例”，得到东场南家立直、西家放铳的手牌 `123m22406p23478s +9s`。表指示牌为 `2m`，里指示牌为 `6z`。立直、平和、宝牌和赤宝牌各 1 番，合计 **4 番 30 符，7700 点**。零本场、桌上有一根供托时，西家付 7700 点，南家收入 8700 点。

### 从图片录入

1. 打开“图片识别”，用手机拍照、选择已有图片或粘贴截图。在照片上拖出手牌和副露的范围，拖动框内移动选区，拖动四角微调，再点“识别选区”。照片里只有手牌时可直接点“识别整图”。识别后可点“重新裁剪”回到原照片，取消会保留已校对的草稿。裁剪在本机完成，模型在浏览器的 Web Worker 中通过 ONNX Runtime 的 WASM 执行，Rust/WASM 负责输入归一化、检测框筛选和排序。
2. 识别区域和草稿都按牌面中心从左到右编号，横向中心相同时从上到下编号。点图中的框或下方牌面即可选中同一张牌。单选后直接点牌面板替换，多检的牌可以移除。漏牌时可先选相邻牌，再点“补牌”在它后面插入。低置信度牌会提示“待核”，问号牌需要修正或移除。
3. 多选三张或四张后点“吃／碰／明杠”，程序会校验牌型。暗杠用“暗杠”单独指定。单选散牌后点“设为荣和张”或“设为自摸张”。选错时可用“还原为散牌”解除标记。
4. 点“用草稿替换手牌”后进入普通编辑器，可继续补录局况或撤销这次导入。只拍到和牌前的手牌时，可以留空和牌张，稍后单独填写。副露和和牌张由使用者指定。

### MPSZ 写法

| 写法 | 含义 |
| --- | --- |
| `123m`、`456p`、`789s` | 万、筒、索。同花色可共用一个后缀 |
| `1234567z` | 东、南、西、北、白、发、中 |
| `0m`、`0p`、`0s` | 对应花色的赤五 |
| `123m22406p23478s +9s` | 和牌前的散牌，加号后是和牌张。也可粘贴完整手牌，再单独指定和牌张 |
| `(406p)`、`(555z)`、`(1111s)` | 已宣告的吃、碰、明杠，括号内填完整一组 |
| `[9999p]` | 暗杠 |

一次计算一名赢家。振听与一发的成立时机需要牌河和行动记录，由录入者确认。多家荣和的整局分账及流局结算超出当前输入范围。四麻和三麻的牌集、自摸损、本场与包牌说明见[计分规则](docs/scoring.md)。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| [engine/](engine/) | Rust 结算代码，按座位分配本场与役满责任支付 |
| [web/](web/) | 浏览器界面、MPSZ 解析、输入校验与役名映射 |
| [scripts/](scripts/) | 编译 Wasm、生成离线资源及 Service Worker |
| [tests/](tests/) | 使用构建后的模块验证手牌、番符和支付 |
| [docs/scoring.md](docs/scoring.md) | 四麻、三麻的计分规则与验算牌例 |

拆牌、判役、计符及基本支付使用 agari v0.27.0。牌面来自 FluffyStuff 的 CC0 图集，离线字体由 Noto CJK 生成。第三方许可随站点发布。[agari 源码](https://github.com/agari-industries/agari/tree/v0.27.0) · [agari 许可](web/assets/LICENSE-agari) · [牌面来源](https://github.com/FluffyStuff/riichi-mahjong-tiles) · [字体许可](web/assets/FONT-LICENSE.txt)
