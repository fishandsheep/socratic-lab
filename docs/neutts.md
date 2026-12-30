# NeuTTS 本地朗读配置

在运行 Socratic Lab 后端的电脑上操作。手机和其他浏览器无需安装模型。下列命令适用于 Bash，在项目根目录执行。

## 1. 检查运行环境

新环境先运行 `npm ci`。每次重装依赖后执行：

```bash
npm run tts:check
```

看到 `NeuTTS native module OK` 表示 Node.js 已能加载原生模块。这一步不下载模型。Arch Linux 等 glibc x64 环境如果被上游误判为 Alpine，检查脚本会从 [neuttsjs 1.0.0 发布页](https://github.com/querycatai/neuttsjs/releases/tag/1.0.0) 下载 Linux x64 版本，核对 SHA-256 后用 tar 安装。

## 2. 授权并下载模型

1. 登录 Hugging Face，打开 [NeuTTS Mini 1](https://huggingface.co/neuphonic/neutts-mini-1)，阅读 NeuTTS Open License 1.1，确认接受后按页面提示申请访问。
2. 获得访问权限后，在[令牌设置](https://huggingface.co/settings/tokens)创建能读取该模型的令牌。
3. 运行下面的命令，在提示处粘贴令牌并回车。输入不会回显。令牌仅传给下载进程，无需写入项目或发送给他人。

```bash
read -rsp 'Hugging Face token: ' token
echo
HF_TOKEN="$token" ./node_modules/.bin/neuttsjs-fetch-models \
  --dir ./data/neutts --cpu-only --accept-license
unset token
./node_modules/.bin/neuttsjs-fetch-models --dir ./data/neutts --verify-only
```

默认下载约 78.5 MB。若后端设置了 `SOCRATIC_DATA_DIR`，请将两处目录换成该目录下的 `neutts`。仅设置了 `SOCRATIC_WORKSPACE_DIR` 时使用该工作目录下的 `data/neutts`。命令行下载工具不会自动读取项目的 .env。

检查以下两个文件都显示 `[OK]`：

- `neutts-backbone-q8_0.gguf`
- `neutts-decoder-q8_0.gguf`

`neutts-voice-encoder-q8_0.gguf` 显示 `[MISS]` 不影响朗读。它用于声音克隆。

## 3. 启动并试听

开发环境运行 `npm run dev`。生产环境运行 `npm run build` 后执行 `npm start`。已启动旧版服务时需重启。模型在首次朗读时加载，后续使用本地文件，无需令牌。

打开一条已完成的导师回复，点击「复制」旁的「朗读」。长回复按段播放，可点击「停止朗读」中断。切换会话或朗读其他回复会停止当前播放。建议分别试听中文和英文，再用长回复验证中途停止。

包含汉字的段落默认使用中文女声 mei，其余段落使用英语 amelia。要切换中文音色，在项目根目录 .env 中添加下面一行并重启后端。可选 mei、wei、hao。

```dotenv
NEUTTS_ZH_VOICE=wei
```

## 排错

- 下载返回 401 或 403 时，确认令牌对应的账号已获模型访问权，且令牌允许读取该仓库。
- 如果提示找不到 neuttsjs，检查 npm 是否省略了可选依赖，确认可以访问 GitHub Releases 后运行 `npm ci --include=optional`，再执行 `npm run tts:check`。
- 朗读请求返回 503 时，查看后端终端的 NeuTTS 错误，核对模型目录、文件校验结果和音色名称。缺少模型不会影响文字对话。
- 如果请求成功但没有声音，检查浏览器站点静音设置和设备音量。当前只支持手动朗读已完成的回复，代码围栏和图表源码会被跳过。
