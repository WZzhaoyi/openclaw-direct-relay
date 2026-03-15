#!/usr/bin/env python3
"""
notify.py — send a message via openclaw-direct-relay

Usage:
    python notify.py "Backup complete"
    python notify.py "Deploy failed" --channel discord --to "channel:1234567890"

Environment variables:
    RELAY_URL    Gateway URL (default: http://127.0.0.1:18789/relay)
    RELAY_TOKEN  x-openclaw-token value
    RELAY_CHANNEL  Default channel (default: telegram)
    RELAY_TO       Default recipient
"""

import argparse
import os
import sys
import urllib.request
import json

RELAY_URL     = os.getenv("RELAY_URL", "http://127.0.0.1:18789/relay")
RELAY_TOKEN   = os.getenv("RELAY_TOKEN", "")
RELAY_CHANNEL = os.getenv("RELAY_CHANNEL", "telegram")
RELAY_TO      = os.getenv("RELAY_TO", "")


def send(text: str, channel: str, to: str, token: str, url: str) -> None:
    payload = json.dumps({"text": text, "channel": channel, "to": to}).encode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-openclaw-token": token,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        body = json.loads(resp.read())
    if not body.get("ok"):
        raise RuntimeError(f"relay error: {body.get('error')}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Send a message via openclaw-direct-relay")
    parser.add_argument("text", help="Message text")
    parser.add_argument("--channel", default=RELAY_CHANNEL)
    parser.add_argument("--to", default=RELAY_TO)
    parser.add_argument("--url", default=RELAY_URL)
    parser.add_argument("--token", default=RELAY_TOKEN)
    args = parser.parse_args()

    if not args.to:
        sys.exit("Error: --to or RELAY_TO is required")
    if not args.token:
        sys.exit("Error: --token or RELAY_TOKEN is required")

    send(args.text, args.channel, args.to, args.token, args.url)
    print(f"✓ sent to {args.channel}:{args.to}")


if __name__ == "__main__":
    main()
