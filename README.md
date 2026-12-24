<div align="center">

<img src="assets/icon.png" width="112" alt="Qoder">

# Qoder / 千问办公 for magpie

### 一个插件五个供应商：Qoder、Qoder CN、Qoder Teams、QwenWork 和千问办公企业版，同一套 COSY 协议，外加模型回显和请求节流。

[![version](https://img.shields.io/badge/version-0.2.105-111111)](CHANGELOG.md)
[![providers](https://img.shields.io/badge/providers-5-2f81f7)](#通道)
[![protocol](https://img.shields.io/badge/protocol-COSY-6ea8fe)](#qoder-与国际站)
[![license](https://img.shields.io/badge/license-MIT-111111)](NOTICE.md)

<sub>私人仓库 · 仅限受邀成员使用 · 基于 <code>@magpie-community/opencode-qoder-auth</code> 0.2.105（<code>magpie-community/plugins</code> 的 <code>packages/qoder</code>） · 维护 <a href="https://github.com/Zey0829">Zey0829</a></sub>

</div>

---

> 非官方插件，与 Qoder / 阿里巴巴 / 千问办公没有隶属或合作关系。
> 私人仓库，请勿外传或公开分发。

把 [magpie](https://usemagpie.ai) 接到 Qoder 和阿里千问办公。一个插件覆盖两个产品的五个站点，账号存在各自的站点上，互不通用。

## 通道

| Provider id | 站点 | 账号 | 插件导出 |
|---|---|---|---|
| `qoder` | qoder.com（国际站） | 个人和企业账号，Google、GitHub 或邮箱 | `QoderAuthPlugin` |
| `qoder-cn` | qoder.cn | 阿里云账号或手机号 | `QoderCNAuthPlugin` |
| `qoder-team` | qoder.com.cn | Qoder Teams 成员：手机、邮箱或组织 SSO | `QoderTeamAuthPlugin` |
| `qwenwork` | gateway.qwenwork.cn | 手机号或邮箱 | `QwenWorkAuthPlugin` |
| `qwenwork-enterprise` | 企业自有域名 | 邮箱 OTP 或企业 SSO | `QwenWorkEnterpriseAuthPlugin` |

### Qoder 与国际站

- 聊天入口：`POST https://api3.qoder.sh/algo/api/v2/service/pro/sse/agent_chat_generation`；模型列表 `/algo/api/v2/model/list`。
- 请求体用客户端自己的编码器编码，并用客户端的 COSY 信封签名。信封里带：RSA 包裹密钥 AES 加密的账号、MD5 签名、机器码和客户端请求头。`Cosy-Version` 跟随 Qoder 桌面端携带的 worker 运行时版本（0.6.8 为 `1.1.107-hotfix.5`）。`Cosy-ClientType` 表明是桌面端。
- 发出去的提示词会先做几处改写，避免被上游判成别的客户端：
  - Qoder 自己的 system 行排在用户 system 之前。
  - Claude Code 的身份行改写成 Claude Agent SDK 的身份行；Kimi Code 的身份行改写成 `You are a coding agent, ...`。
  - DeepSeek Harness 的开场行在 `powered by` 前补一个逗号；ZCode、Codex 这类“名字 + 逗号”的开场改成两句。Qoder 自己的名字保持原样。
  - 消息转成文本与图片块；工具调用与结果转成 OpenAI tool 轮次；工具转成 Qoder 的原生 function tools。
  - 客户端丢了 id 的结果按顺序回答同一轮调用；没有可回答调用的结果作为文本放进用户轮。
  - `response_format`（含 Responses 的 `text.format` 与 Anthropic 的 `output_config.format`）按 Qoder CLI 的做法走 `StructuredOutput` 工具，或在 system 末尾声明 schema。
- 缓存标记与 Qoder 客户端一致：最后一个用户轮携带 `cache_control: ephemeral`，`session_id` 为会话头（或其他 agent 自己的会话头）的哈希；每次请求有独立的 `request_id` 与 `chat_record_id`。
- 一个用户提示词产生的所有调用合成一个任务：共享 `request_set_id`（即 `business.id`）和 `business.begin_at`，`business.stage` 在调用被回答前是 `start`，之后是 `processing`。任务最多保留 512 个，最后一次调用后保留 2 小时。
- 推理档位取最接近的一档（平局取高）；没要求时用模型默认档，除非 `max_tokens` ≤ 1024（按“none”请求）。上下文窗口从模型自身的窗口里挑：默认够用就用默认，不够取能装下的最小一档，再不够取最大一档。
- 响应是 Qoder 的 SSE，返回为 chat completion（流式或非流式），带思考与用量。Qoder 计费的 `credits` 写入 `usage.credit`。
- 文本里以 XML / JSON 写的工具调用会转成 tool calls。以 OpenAI 方式发来、同一 index 的两个不同 id 视为两个调用；永远拿不到函数名的调用不会下发。

### 千问办公

- `QwenWork` 与 `QwenWork 企业版` 走同一套协议，使用千问办公桌面客户端的 client id、自己的 `qwork` scene，并把设备令牌当聊天令牌用。
- 个人账号的额度只有 `remaining`，额度卡显示剩余值，并按 `/api/v1/adapter/user/wallets` 给出每日 / 每月 / 长期钱包的到期与余额（`runsOutAt`、`runsOut`）。
- 企业旗舰版（VPC / 私有部署）在企业的自有域名上提供 web / openapi / api，设备流程不带 `redirect_uri`；`QWENWORK_ENT_DOMAIN` 可预填域名。旗舰版没有模型目录服务（`/algo/api/v2/model/list` 返回 503），会回退到随包发布的 `qwork` 模型表。
- 该站点 `pat: false`、`checkin: false`：没有 PAT，也没有每日签到。

### 企业版入口

- **VPC 实例**：登录时填实例名（如 `acme`）或地址（`acme.vpc.qoder.com.cn`），只接受 https 与 `vpc.qoder.com.cn` 下的主机。账号以 `<email> (<instance>)` 命名，与同一人的公共账号分开。
- **企业版专属域**：填 Qoder IDE 设置里的域名。插件先探 `GET <domain>/algo/api/v1/version`，404 判为 Lingma 1.0 专属域，其余判为 Qoder CN 2.0；后者按 IDE 的规则推导 `-openapi` / `-gateway` 主机。
- **Lingma 1.0 专属域**：没有设备流程，读取本机 Qoder CN IDE 的 `SharedClientCache`（Windows 为 `%APPDATA%\QoderCN\SharedClientCache`），使用 IDE worker 的签名方式。模型为 `qmodel_latest`、`dashscope_qmodel`、`q36fmodel`；某个模型被拒时依次尝试下一个。不读用量，也没有签到。

### 错误映射

| Qoder 说什么 | 请求返回什么 |
|---|---|
| 登录被拒（无 code、105，或明确的登录失效措辞） | 401 `lapsed`，续期一次后重试；续期失败或拒绝则 401 + `X-Magpie-Sign-In: expired` |
| 带其它 code 的 401 / 403（风控、权限、内容） | 保留上游状态与 code（403 的 `type: "forbidden"`），不当作登录失效，不续期 |
| 402 额度不足（含流内 `statusCodeValue: 402` 帧、`code: "402"` 与 "Error in upstream response"） | 402 `insufficient_quota` + 中文提示「账号额度不足」，不归成 502、不触发 429 冷却（本地补丁） |
| 404 | 404 `model_unavailable` + 中文提示（本地补丁） |
| 429 且带 `Retry-After` | 429，透传 `Retry-After`，开启按账号冷却（本地补丁） |
| 额度类 code（110、112–119、122） | 429 |
| 额度用完的字样（401/403，含 "Daily allowance exhausted…"） | 429，保留登录态，不续期 |
| 免费用完、提示用 Credits 继续（145、146） | 429；打开 **Continue with Credits** 开关时带 `Cosy-Paid-Confirmed: true` 重发一次，再被拒仍 429 |
| 模型在列表中被关闭且用量显示无额度 | 429 并说明已用额度；有额度却被关闭或无用量时保持 400 `unknown or disabled model` |
| 排队（10605，含 `RESOURCE_LIMIT` / `isQueued`） | 按 Qoder 客户端方式查队列并等待；流式请求立刻回 200 并用 SSE 注释保活（最长 1 小时；队首 5 分钟不动则 503）；有下一个候选（`x-magpie-fallback: 1`）时立即 503 交给下一个 |
| 内容安全拒绝（406 或 code 406） | 400 `content_filter` + 上游原文，账号不休息 |
| 请求本身被拒（416、430、80411、80412、100400–100403） | 400 + 上游原文 |
| "Error in upstream response"（非 402） | 502，让 magpie 重试或换号 |
| `max_tokens` 超范围 | 按上游给的 N 重发一次，之后该模型的请求默认带 N；QoDuck（`lmodel`）不超过 131072 |
| 回答开始前失败 | 上游状态码 |
| 回答开始后失败 | 流以错误帧结束 |

所有错误响应（含本地 400/冷却 429/未知模型）都带出模型 ID（本地补丁）：响应头 `x-magpie-error-model` 与正文 `error.model` / `model` 为实际发往上游的模型 key（如 `deepseek-flash`），文案中没有该 ID 时在末尾补 `（模型 <id>）`，全程脱敏（`redactText`）。流式回答开始后的错误帧同样带 `error.model`。

### 本地补丁

- 回显修正：聊天响应（JSON 与每个 SSE 块）的 `model` 一律写成请求的公开模型 ID；上游返回的 key、apiId、显示名、QwenWork 池标签（`qwork-openai-chat-mode-pool`）或任何其它值都不会透传，旧 raw key 仅作请求别名并归一到公开 ID（如 `deepseek-flash` → `deepseek-v4.1-flash-1017`）。同一个 `servedModel` 供 JSON、SSE 与 usage 共用。Qoder、Qoder CN、Qoder Teams、QwenWork、QwenWork 企业版与 Lingma 专属域共用。
- 上下文显示：真实窗口 ≥ 1,000,000 的模型 `limit.context` 统一写 `1,000,000`（前端显示 `1M`），真实窗口仍保留给 `windowFor` 与 `model_config.max_input_tokens`；小于 1M 的模型保留真实 `limit.context` 并写模型 tag（如 `259K`、`131K`、`40K`），已有 tag 会合并为 `180K · 原tag` 并按码点截到 16；真实 context ≥ 1M 时会去掉旧的 K tag（如 `180K`），其它 tag 文字保留；未知的 context/output 不再写 0。上下文同时读取 `context_length` / `contextLength` / `max_input_tokens`。
- 模型权限过滤：只列出账号目录中真实可用的模型，`enable:false`、`enabled:false`、`isEnabled:false`、`disabled:true`、`available:false`、`hidden:true` 或 `presentation.visible:false` 等明确字段的条目会被过滤（字符串布尔不区分大小写，`TRUE/FALSE/1/0/yes/no/on/off` 均识别）；过滤结果为空时按设计回退，但保留非 chat/别名排除和显式禁用约束，不会重新列出禁用模型，也不会覆盖成功读取的目录；禁用模型的请求在本地返回 400（或原有的 off/429 处理），不发上游。组织私有且禁用/不可用的 key 即使目录只含这些条目也会从列表和回退表剔除，请求在本地返回 400，不加入共享续期键集合，不触发 relogin/off。
- 公开 ID：Qoder/CN/Teams 的 `smodel`、`cmodel`、`qmodel_38max`、`qfmodel`、`qmodel_latest`、`qmodel`、`kmodel_latest`、`kmodel`、`gmodel`、`gfmodel`、`dmodel`、`dfmodel`、`mmodel`、`lmodel` 以及 Lingma 的 3 个 raw key 映射为干净公开 ID，QwenWork 与 QwenWork 企业版（`qwenwork-enterprise`）的 `deepseek-flash` 映射为 `deepseek-v4.1-flash-1017`；显示名包含公开 ID 字母数字、不露 raw key；上游请求仍用 raw key（`apiId` / `model_config.key`），旧 raw key 保留为请求别名。config 迁移会把旧 raw 槽位的 tag/name/limit 合并进公开 ID 条目，已持久化的真实 live limit 优先于静态快照；旧持久化公开槽（如 QwenWork `flash`/`pro` 的旧名 `标准`/`高级`）在 config 钩子和 `provider.models` 回退表都会补公开 ID 字母数字到显示名；Qoder CN config 钩子也把 Lingma 旧 raw 槽（`dashscope_qmodel`/`q36fmodel`）迁移到公开 ID。
- 错误归属：错误响应头 `x-magpie-error-model`、正文 `error.model`/`model` 带出实际发往上游的模型 ID（未解析到模型时为请求的模型 ID），文案补 `（模型 <id>）`；本地冷却 429 文案写明模型。402 Payment Required（含 QwenWork 流内 `statusCodeValue: 402` + `code: "402"` + "Error in upstream response"）按 `insufficient_quota` 上报，文案为「账号额度不足」，不再被 "Error in upstream response" 规则归成 502；非 402 的该报错仍为 502；冷却逻辑只认 429，不受影响。
- 思考字段 `reasoning_content` 与 `reasoning` 双写（JSON 与 SSE delta）。
- `src/pacing.mjs` 请求节流，`src/redact.mjs` 凭据脱敏。
- 细节见 `docs/LOCAL-PATCHES.md`，变更见 `CHANGELOG.md`。

## 模型目录

`provider.models` 读取账号自己的模型列表（`/algo/api/v2/model/list`，`session_type: "app"`）：保留 `app` 场景启用的模型，并补上只留在 `chat` 场景里、排在其所跟随模型之后的条目。`auto` 与 `default` 不列；`enable:false` / `enabled:false` / `isEnabled:false` / `disabled:true` / `available:false` / `hidden:true` / `presentation.visible:false` 的模型不列（字符串布尔大小写稳健，过滤为空时按设计回退但保留非 chat/别名排除和显式禁用约束）。推理档位来自 `thinking_config`，上下文取 `context_config` 中最大的窗口（没有窗口字段时取 `context_length` / `contextLength` / `max_input_tokens`）；真实上下文 ≥ 1M 的展示 limit 归一到 `1,000,000`（前端显示 `1M`），不足 1M 的保留真实值并用模型 tag 显示 `Math.round(context/1000)+"K"`；输出取 `max_output_tokens` / `max_tokens`（有值才写）。

登录前 `config` 声明的内置静态目录（实际列表以账号目录为准）：

| 系列 | 模型 |
|---|---|
| 档位 | Ultimate、Fast、Performance、Efficient |
| 其它 | Sonus、Cantus |
| Qwen | Qwen3.8-Max、Qwen3.8-Flash、Qwen3.7-Max、Qwen3.7-Plus |
| Kimi | Kimi-K3、Kimi-K2.8-Preview |
| GLM | GLM-5.3、GLM-5.3-Flash |
| DeepSeek | DeepSeek-V4-Pro、DeepSeek-Flash |
| MiniMax | MiniMax-M3 |

- 所有模型都使用 chat completions 协议（`@ai-sdk/openai-compatible`）。
- 每个模型条目都显式声明是否接收图片（`attachment` / `modalities.input`），避免 magpie 按同名模型误判。
- Qoder CN 登录前列出 CLI 用到的档位：Ultimate、Performance、Efficient、Lite；登录后被账号自己的列表替换。
- Qoder 企业版账号还会追加 `byok_enterprise.organization` 里启用的条目，请求使用条目给出的 key、来源、格式与 `enterprise_model_id`；这些组织私有 key 不进入共享续期集合。
- 静态列表与 live 列表使用同一套公开 ID；本地补丁的旧 raw ID 不会列入模型列表，但仍可作为请求别名使用。QwenWork 企业版与 QwenWork 使用同一套公开 ID 映射。

## 登录与续期

- **Sign in with Qoder**：PKCE 设备流打开 qoder.com 账号页，每 2 秒轮询 `openapi.qoder.sh`，最多 15 分钟；把 device token 换成 job token，并读取邮箱与昵称。页面不带 `redirect_uri`，登录在浏览器标签页里结束。
- **Sign in with Qoder PAT**：跳过设备流，把 `<site>/account/integrations` 的个人访问令牌（PAT）提交到 `/api/v1/jobToken/exchange`（`personal_token`），得到 job token、refresh token 与到期时间。PAT 保留在凭据里，job token 续期失效时重新换取；PAT 最长有效期一年。PAT 账号没有 device token，用量、活动与签到改用 job token。
- **Qoder CN**：用阿里云账号或手机号在 qoder.cn 登录；协议相同，只是主机与 client id 不同。若 qoder.cn 拒绝签发 job token（4xx），退回 Qoder CN CLI 的做法：device token 直接签模型调用，用 `/api/v1/deviceToken/refresh` 续期。
- **Qoder Teams**：在 qoder.com.cn 登录（主机与协议同 qoder-cn），账号带上组织信息，命名为 `<email> (<organization>)`，与同一人的个人账号分列。
- **QwenWork / 企业版**：千问办公桌面客户端的设备流程（`redirect_uri=qwenwork-cn://`）；企业旗舰版在自有域名上登录，邮箱 OTP 需在管理后台绑定邮箱。`QWENWORK_ENT_DOMAIN` 预填域名。
- 续期规则：
  - Qoder 的 refresh token 只用一次，插件绝不发两次。
  - magpie 通过 `auth.refresh` 在 job token 到期前 10 分钟续期，每账号一次且在其请求、目录读取、用量读取之前才触发；OpenCode 路径在到期前 5 分钟续期（OpenCode 不调用该钩子）。
  - 同一账号的刷新一次只跑一个；续期成功后，先读到旧凭据的请求会用上新凭据。
  - job token 的到期时间依次看 `expire_time` / `expires_at`（日期、秒或毫秒时间戳）、`expires_in`（毫秒），都没有按一天算。
  - 聊天遇到 401/403 且是明确的 "Login expired" 时重发一次：优先用已保存的新凭据，否则在锁内续期一次；5 分钟内刚续过仍被拒就不再续，直接把拒绝返回。
  - 模型被列表关闭或缺失时，续期一次并重读列表再判定，同样遵守 5 分钟规则。
  - device token 没有记录到期时间，被 Qoder 拒绝时轮换；Qoder CN 的 device-token 账号里它就是聊天令牌。
  - 续期被拒（401/403）表示需要重新登录；其它失败稍后再试。
- 账号显示名：手机号显示为打码形式（`138****8000`）；Teams 账号显示为 `email · 组织`。`accountId` 是账号身份，永不改变。
- 凭据保存的字段：job token、refresh token 与到期时间、uid、device token、登录时生成的 machine id。OpenCode 存在 `auth.json`，magpie 存在 `plugin-auth.json`。

## 额度

- 用量读取额度、会员、邀请与积分流水。积分流水完整时，额度卡显示「限时光子（按到期）」与「光子明细」，并上报 `runsOutAt` / `runsOut`；流水不完整时回退为「本月套餐额度」与「额外光子」。
- 企业版用量返回的是链接，插件用同一登录态读 `/api/v2/quota/usage`；`orgResourcePackage` 给出共享额度（即使 `userQuota` 为 0）。组织模型即使被标 `is_free` 也计入共享额度；混合账号额度用完后仍可用免费的个人模型。
- 每日签到所得的额度进入附加额度池，该池有余额时窗口标 `free`；套餐自带额度不算免费。用不完的免费模型写在额度窗口的 `notModels` 里（只看账号列表里 0× 的模型）。
- `dedicatedResourcePackages` 里的专属包（如 SOTA Exclusive Credits、QBot Exclusive Credits）单独成一个窗口：显示名称取 `displayLabels` 里的英文标题，剩余量与 `expiresAt` 作为窗口的 `runsOut` / `runsOutAt`；专属包只抵扣指定模型，用光不影响账号。
- QwenWork 个人账号的余额只有一个剩余值；每个钱包（每日、每月、长期）来自 `/api/v1/adapter/user/wallets`，余额窗口带上这一批额度的到期时间（`valid_to`）与剩余量。

## 签到与插件选项

- 每日签到领取 Qoder 的 `CLAIM_BENEFIT`（据报道每天 100 Credits），两个站点都支持，由 `auth.checkin` 执行；已领取返回 `done`，不可领取返回 `inactive`，领取成功返回 `claimed` 与奖励数量。
- 列表：`GET <openapi>/sash/api/v1/me/campaigns`；领取：`POST <openapi>/sash/api/v1/me/campaigns/{id}/claim`。
- 每日 100 Credits 的窗口是北京时间 10:00 到次日 09:59；每个能判断窗口的返回值都带 `until`（下一期开启时间 + 1 分钟），magpie 到点再查。
- 国际站签到需要 Qoder 原生设备身份（`Cosy-MachineToken`、`Cosy-MachineType`，有 `Cosy-MachineCode` 时一并带上），从 Qoder 桌面端或 Qoder CLI 的 `runtime-info` 读取，内存缓存 1 小时；找不到 helper 时当天返回 `ineligible` 并提示安装 Qoder 或设置 `QODER_RUNTIME_INFO`。插件不会伪造设备身份。
- Qoder CN 使用自己的 `runtime-info`（环境 `0`）；可用 `QODERCN_RUNTIME_INFO` 指定路径。没有设备身份时仍按原方式请求。
- 默认环境（国际站 `3`、Qoder CN `0`）的列表里没有可领取的每日额度时，签到按 `4`、`3`、`0`、`5` 依次换环境重试（最多 4 个环境、8 次活动请求）；成功过的环境按站点与 uid 记在 `~/.cache/magpie/qoder-checkin-env.json`，下次先试它，设备身份仍取自 `runtime-info`。
- 免费（体验版，`personal_standard`）账号不获得每日额度；签到读不到可领活动且套餐是 `personal_standard` 时返回 `ineligible` 并给出说明链接。
- 签到开关在 magpie 的插件选项里；没有其它后台任务。

## 安装与测试

```bash
magpie plugin add github:magpie-provider-Zey/magpie-qoder-auth
```

仓库是私有的，本地 git 需要具备对应 GitHub 授权，例如先执行 `gh auth login`。

```bash
node --test
node --check index.mjs src/*.mjs
node scripts/check.mjs
```

`scripts/check.mjs` 检查语法、危险模式、标记与测试门禁（0 条测试时失败）。结果与验证范围记录在 `CHANGELOG.md`。

## 目录结构

```text
index.mjs               入口：钩子装配与本地补丁接入
opencode.mjs / opencode2.mjs  OpenCode 插件入口
src/pacing.mjs          请求节流与抖动（本地补丁）
src/redact.mjs          凭据脱敏（本地补丁）
docs/LOCAL-PATCHES.md   本地补丁的文件对照、已知限制、环境变量与回滚
tests/                  离线 node --test（mock fetch，不发真实请求）
scripts/check.mjs       工程门禁
CHANGELOG.md            变更记录
NOTICE.md / PROVENANCE.md / LICENSE-CLIProxyAPI  来源、归属与许可
```

## 已知限制

- 非流式请求在 Qoder 队列中最多等 4 分钟；流式请求最长等 1 小时，但 Claude Code 连续 30 次 ping 约 35 分钟后会自行断开。
- 排队中的请求会占用 Qoder 队列租约，直到 `/api/v2/service/ask/finish` 被调用（放弃等待、取消或任务结束时）。
- Qoder 的协议与 `Cosy-Version` 来自桌面端静态分析，上游更新可能导致失效。

## 许可与来源

MIT，见 [NOTICE.md](NOTICE.md) 与 [PROVENANCE.md](PROVENANCE.md)。Qoder 协议（端点、COSY 信封、请求体编解码、设备流）来自 [CLIProxyAPI](https://github.com/ufec/CLIProxyAPI) 的 Qoder 支持（MIT，全文见 `LICENSE-CLIProxyAPI`）。变更记录见 [CHANGELOG.md](CHANGELOG.md)。
