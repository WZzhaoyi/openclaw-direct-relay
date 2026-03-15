# openclaw-direct-relay

Lightweight [OpenClaw](https://openclaw.ai) plugin — push notifications to messaging channels **bypassing the LLM**. One HTTP call, message delivered.

## Supported channels

| `channel` value | Platform | Notes |
|----------------|----------|-------|
| `telegram` | Telegram | Requires Telegram channel configured in OpenClaw |
| `discord` | Discord | Requires Discord channel configured in OpenClaw |
| `slack` | Slack | Requires Slack channel configured in OpenClaw |
| `signal` | Signal | Requires Signal channel configured in OpenClaw |
| `whatsapp` | WhatsApp | Requires WhatsApp channel configured in OpenClaw |
| `imessage` | iMessage | Requires iMessage channel configured in OpenClaw |
| `line` | LINE | Requires LINE channel configured in OpenClaw |
| `qqbot` | QQ Bot | Requires `channels.qqbot.appId` + `clientSecret` in config |

## Install

```bash
openclaw plugins install @wzzhaoyi/direct-relay
```

## Configuration

The plugin has no own config fields — it reuses whatever channels you have already configured in OpenClaw.

For **QQBot**, add to your `openclaw.json`:

```json
{
  "channels": {
    "qqbot": {
      "appId": "YOUR_APP_ID",
      "clientSecret": "YOUR_CLIENT_SECRET",
      "markdownSupport": false
    }
  }
}
```

Authentication token is read from `hooks.token` in your OpenClaw config, or from the `OPENCLAW_HOOKS_TOKEN` environment variable.

## API

### `POST /relay`

**Headers**

| Header | Description |
|--------|-------------|
| `x-openclaw-token` | Auth token (or `Authorization: Bearer <token>`) |
| `Content-Type` | `application/json` |

**Body**

```json
{
  "channel": "telegram",
  "to": "CHAT_ID",
  "text": "Hello from relay!"
}
```

| Field | Required | Description |
|-------|----------|-------------|
| `channel` | yes | One of the channel values above |
| `to` | yes | Recipient identifier (channel-specific, see below) |
| `text` or `message` | yes | Message text |

**`to` format by channel**

| Channel | Format | Example |
|---------|--------|---------|
| `telegram` | Telegram chat ID | `123456789` |
| `discord` | Channel or user ID | `channel:123456789` |
| `slack` | Channel or user | `#general` / `U12345` |
| `signal` | Phone number | `+1234567890` |
| `whatsapp` | Phone number | `+1234567890` |
| `imessage` | Phone or email | `+1234567890` |
| `line` | User / group ID | `U1234...` |
| `qqbot` | `c2c:<openid>` or `group:<group_openid>` | `c2c:OPENID` |

**Response**

```json
{ "ok": true, "channel": "telegram" }
```

On error:

```json
{ "ok": false, "error": "telegram not available" }
```

## Examples

```bash
# Telegram
curl -X POST http://127.0.0.1:18789/relay \
  -H "x-openclaw-token: YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"channel":"telegram","to":"123456789","text":"Backup complete"}'

# QQBot private message
curl -X POST http://127.0.0.1:18789/relay \
  -H "x-openclaw-token: YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"channel":"qqbot","to":"c2c:OPENID","text":"Server alert"}'

# Discord
curl -X POST http://127.0.0.1:18789/relay \
  -H "x-openclaw-token: YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"channel":"discord","to":"channel:1234567890","text":"Deploy finished"}'
```

See [examples/](examples/) for shell and Python scripts.

## License

MIT
