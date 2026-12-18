#!/bin/bash
# Mở AirLabel trên macOS: bấm đúp file này (lần đầu: chuột phải, chọn Mở).
cd "$(dirname "$0")"
if command -v python3 >/dev/null 2>&1; then
  exec python3 chay_mac.py
fi
osascript -e 'display dialog "Máy chưa có Python 3. Cài Python 3 từ python.org (hoặc chạy xcode-select --install trong Terminal) rồi mở lại AirLabel." with title "AirLabel" buttons {"OK"} default button 1' >/dev/null 2>&1
open "https://www.python.org/downloads/macos/"
