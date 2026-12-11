#!/usr/bin/env bash
# Linux / macOS 用の薄い入口。中身は scripts/start-local.mjs（Windows でも同じ）。
cd "$(dirname "$0")/.."
exec node scripts/start-local.mjs
