#!/bin/bash
# Sotto 用のファームをビルドする。
#
# 使い方：
#   OTA_URL=https://<voice のホスト>/xiaozhi/ota/ ./sotto/build.sh <ボード>
#   ボード：esp32-s3-audio-board（Waveshare ESP32-S3-AUDIO-Board）／atoms3r-echo-base（M5Stack AtomS3R）
#
# できるもの（firmware/sotto/out/ に置く）：
#   <ボード>-<版>-usb.bin  … USB で最初に書き込む用（丸ごと。0x0 に書く）
#   <ボード>-<版>.bin      … サーバーから配る用（OTA。apps/voice/firmware/ に置く）
#
# OTA_URL を最初から入れておくので、本体の設定では Wi-Fi を選ぶだけでよい。
set -euo pipefail
cd "$(dirname "$0")/.."

BOARD="${1:?ボードを指定してください（esp32-s3-audio-board / atoms3r-echo-base）}"
: "${OTA_URL:?OTA_URL を指定してください（例：https://voice-xxx.up.railway.app/xiaozhi/ota/）}"

case "$BOARD" in
  esp32-s3-audio-board) DIR="waveshare/esp32-s3-audio-board" ;;
  atoms3r-echo-base)    DIR="m5stack/atoms3r-echo-base" ;;
  *) echo "知らないボードです：$BOARD" >&2; exit 1 ;;
esac

# 元の config.json に OTA の URL を足した sotto.json を作る（ビルドのたびに作り直す）
# DEVICE_AEC=1 なら、本体のエコー除去を使って「話しながら聞く」モードにする（割り込み用）
python3 - "$DIR" "$OTA_URL" "${DEVICE_AEC:-0}" <<'PY'
import json, sys
d, url, aec = sys.argv[1], sys.argv[2], sys.argv[3]
cfg = json.load(open(f"main/boards/{d}/config.json"))
for b in cfg["builds"]:
    b["sdkconfig_append"] = [s for s in b.get("sdkconfig_append", []) if not s.startswith("CONFIG_OTA_URL=")]
    b["sdkconfig_append"].append(f'CONFIG_OTA_URL="{url}"')
    b["sdkconfig_append"] = [s for s in b["sdkconfig_append"] if not s.startswith("CONFIG_USE_DEVICE_AEC=")]
    if aec == "1":
        b["sdkconfig_append"].append("CONFIG_USE_DEVICE_AEC=y")
json.dump(cfg, open(f"main/boards/{d}/sotto.json", "w"), ensure_ascii=False, indent=4)
PY

# ESP-IDF（~/esp/esp-idf）を読み込む
# shellcheck disable=SC1091
source "${IDF_PATH:-$HOME/esp/esp-idf}/export.sh" >/dev/null

python scripts/build.py "$DIR" -c sotto.json --name "$BOARD" --language ja-JP --wake-word disabled

VER=$(sed -n 's/^set(PROJECT_VER "\(.*\)")/\1/p' CMakeLists.txt)
mkdir -p sotto/out
cp build/merged-binary.bin "sotto/out/${BOARD}-${VER}-usb.bin"
cp build/xiaozhi.bin "sotto/out/${BOARD}-${VER}.bin"
grep '^CONFIG_OTA_URL=' build/config/sdkconfig.json >/dev/null 2>&1 || grep '^CONFIG_OTA_URL=' sdkconfig
echo "できました：sotto/out/${BOARD}-${VER}-usb.bin / sotto/out/${BOARD}-${VER}.bin"
