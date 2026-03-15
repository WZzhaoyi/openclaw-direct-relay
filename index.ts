/**
 * openclaw-direct-relay
 *
 * POST /relay — 直接转发消息到 QQBot / Telegram，跳过 LLM
 *
 * 调用示例：
 *   curl -X POST http://127.0.0.1:18789/relay \
 *     -H "x-openclaw-token: YOUR_TOKEN" \
 *     -H "Content-Type: application/json" \
 *     -d '{"text":"✅ 备份完成","channel":"qqbot","to":"c2c:OPENID"}'
 */

import type { IncomingMessage, ServerResponse } from "http";

// ── 工具函数 ─────────────────────────────────────────────

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function json(res: ServerResponse, status: number, body: Record<string, unknown>) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

// ── Runtime channel 发送（第一类：Telegram / Discord / Slack 等）────────────
// 这些 channel 由 openclaw 核心注入到 api.runtime.channel.<name>.<sendFn>
// 签名均为：(to: string, text: string, opts?: {}) => Promise<void|{}>

const RUNTIME_CHANNELS: Record<string, string> = {
  telegram: "sendMessageTelegram",
  discord:  "sendMessageDiscord",
  slack:    "sendMessageSlack",
  signal:   "sendMessageSignal",
  whatsapp: "sendMessageWhatsApp",
  imessage: "sendMessageIMessage",
  line:     "sendMessageLine",
};

// ── QQBot 发送 ───────────────────────────────────────────

const QQ_API_BASE = "https://api.sgroup.qq.com";
const QQ_TOKEN_URL = "https://bots.qq.com/app/getAppAccessToken";

let tokenCache: { token: string; expiresAt: number } | null = null;

async function getQQBotToken(appId: string, clientSecret: string): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 5 * 60 * 1000) {
    return tokenCache.token;
  }

  const res = await fetch(QQ_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appId, clientSecret }),
  });

  if (!res.ok) {
    throw new Error(`Token request failed: ${res.status} ${res.statusText}`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error(`No access_token in response: ${JSON.stringify(data)}`);
  }

  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 7200) * 1000,
  };
  return data.access_token;
}

function parseQQTarget(to: string): { type: "c2c" | "group"; id: string } {
  const s = to.replace(/^qqbot:/i, "");

  if (s.startsWith("c2c:")) {
    const id = s.slice(4);
    if (!id) throw new Error(`Invalid c2c target: ${to}`);
    return { type: "c2c", id };
  }
  if (s.startsWith("group:")) {
    const id = s.slice(6);
    if (!id) throw new Error(`Invalid group target: ${to}`);
    return { type: "group", id };
  }

  // 无前缀默认私聊
  if (!s) throw new Error(`Empty target: ${to}`);
  return { type: "c2c", id: s };
}

async function sendQQBot(
  appId: string,
  clientSecret: string,
  to: string,
  text: string,
  markdownSupport = false,
): Promise<{ ok: boolean; error?: string }> {
  const accessToken = await getQQBotToken(appId, clientSecret);
  const target = parseQQTarget(to);

  const body: Record<string, unknown> = markdownSupport
    ? { markdown: { content: text }, msg_type: 2 }
    : { content: text, msg_type: 0 };

  const path = target.type === "c2c"
    ? `/v2/users/${target.id}/messages`
    : `/v2/groups/${target.id}/messages`;

  const res = await fetch(`${QQ_API_BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `QQBot ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const err = await res.text();
    return { ok: false, error: `QQ API ${res.status}: ${err}` };
  }

  return { ok: true };
}

// ── 插件入口 ─────────────────────────────────────────────

export default function (api: any) {
  const logger = api.logger;
  const config = api.config;

  // 认证 token（复用 hooks.token）
  const hookToken: string =
    config.hooks?.token || process.env.OPENCLAW_HOOKS_TOKEN || "";

  if (!hookToken) {
    logger.warn("[direct-relay] hooks.token 未配置，/relay 将拒绝所有请求");
  }

  // 日志各 runtime channel 可用状态
  for (const [ch, fn] of Object.entries(RUNTIME_CHANNELS)) {
    const avail = typeof api.runtime.channel?.[ch]?.[fn] === "function";
    logger.info(`[direct-relay] ${ch}: ${avail ? "可用" : "不可用"}`);
  }

  // QQBot 配置
  const qqAppId: string = config.channels?.qqbot?.appId || "";
  const qqSecret: string = config.channels?.qqbot?.clientSecret || "";
  const qqMarkdown: boolean = config.channels?.qqbot?.markdownSupport === true;
  logger.info(
    `[direct-relay] qqbot: ${qqAppId ? "已配置" : "未配置"} (markdown: ${qqMarkdown})`
  );

  // ── 注册路由 ────────────────────────────────────────────

  api.registerHttpRoute({
    path: "/relay",
    auth: "plugin",
    match: "exact",
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== "POST") {
        json(res, 405, { ok: false, error: "method not allowed" });
        return true;
      }

      // 认证
      const provided =
        req.headers["x-openclaw-token"]?.toString() ||
        (req.headers["authorization"]?.toString().startsWith("Bearer ")
          ? req.headers["authorization"].toString().slice(7)
          : "");

      if (!hookToken || provided !== hookToken) {
        json(res, 401, { ok: false, error: "unauthorized" });
        return true;
      }

      // 解析
      let body: { text?: string; message?: string; channel?: string; to?: string };
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        json(res, 400, { ok: false, error: "invalid JSON" });
        return true;
      }

      const { text, message, channel, to } = body;
      let content = ''
      if (text) { content = text }
      else if(message) { content = message }
      if (!content) { json(res, 400, { ok: false, error: "text/message required" }); return true; }
      if (!channel) { json(res, 400, { ok: false, error: "channel required" }); return true; }
      if (!to) { json(res, 400, { ok: false, error: "to required" }); return true; }

      // ── 分发 ─────────────────────────────────────────

      try {
        if (channel in RUNTIME_CHANNELS) {
          const fn = RUNTIME_CHANNELS[channel];
          const sendFn = api.runtime.channel?.[channel]?.[fn];
          if (typeof sendFn !== "function") {
            json(res, 400, { ok: false, error: `${channel} not available` });
            return true;
          }
          await sendFn(to, content);
          logger.info(`[direct-relay] ✓ ${channel} → ${to}`);
          json(res, 200, { ok: true, channel });
          return true;
        }

        if (channel === "qqbot") {
          if (!qqAppId || !qqSecret) {
            json(res, 400, { ok: false, error: "qqbot not configured" });
            return true;
          }
          const result = await sendQQBot(qqAppId, qqSecret, to, content, qqMarkdown);
          if (result.ok) {
            logger.info(`[direct-relay] ✓ qqbot → ${to}`);
            json(res, 200, { ok: true, channel: "qqbot" });
          } else {
            logger.error(`[direct-relay] ✗ qqbot: ${result.error}`);
            json(res, 502, { ok: false, error: result.error });
          }
          return true;
        }

        json(res, 400, {
          ok: false,
          error: `unsupported channel: ${channel}`,
        });
        return true;
      } catch (err: any) {
        logger.error(`[direct-relay] 异常: ${err.message}`);
        json(res, 500, { ok: false, error: err.message });
        return true;
      }
    },
  });

  logger.info("[direct-relay] /relay 端点已注册");
}