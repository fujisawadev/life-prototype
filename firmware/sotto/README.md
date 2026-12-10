# Sotto のファーム

`firmware/` は [xiaozhi-esp32](https://github.com/78/xiaozhi-esp32)（MIT ライセンス）の v2.6.0 を元に、Sotto 用に手を入れたものです。xiaozhi は ESP32 のボードを AI の話し相手にするファームで、M5Stack、Waveshare など多くのボードに対応しています。

- 元にした版：v2.6.0（コミット `4de00ae`）。Sotto の版は `CMakeLists.txt` の `PROJECT_VER`（いまは 2.6.2）
- 元の更新を取り込むときは、下の「変えたファイル」以外は元のものに置き換えてよい

## 変えたファイル

| ファイル | 中身 |
|---|---|
| `main/application.cc` / `.h` | 待機中も WebSocket を保つ（2〜60秒のバックオフで自動で再接続）／声がしたら直前約1秒の音ごと聞き始める（聞き終わりの後8秒は反応しない）／サーバーの `listen_end` で待機に戻る／`ping` を無視／`Lift()`（持ち上げられたら `listen detect "lift"` を送る） |
| `main/protocols/protocol.cc` / `.h` | 裏での再接続の失敗は、警告を出すだけにする |
| `main/boards/m5stack/atoms3r-echo-base/atoms3r_echo_base.cc` | 加速度センサー（BMI270）で持ち上げを検知して `Lift()` を呼ぶ。AtomS3R だけ |
| `CMakeLists.txt` | 版を 2.6.2 に |
| `sotto/build.sh` | Sotto 用のビルド（サーバーの URL を最初から入れる） |

## ビルド

ESP-IDF v6.0.2 を `~/esp/esp-idf` に入れておく（[公式の手順](https://docs.espressif.com/projects/esp-idf/en/latest/esp32s3/get-started/)）。

```bash
cd firmware
OTA_URL=https://<voice のホスト>/xiaozhi/ota/ ./sotto/build.sh esp32-s3-audio-board
# AtomS3R なら ./sotto/build.sh atoms3r-echo-base
```

`sotto/out/` にできるもの：

| ファイル | 使い道 |
|---|---|
| `<ボード>-<版>-usb.bin` | USB で書き込む用（丸ごと） |
| `<ボード>-<版>.bin` | サーバーから配る用（OTA）。`apps/voice/firmware/` に置き、`latest.json` の版とファイル名を書き換える |

ボードの種類（`board`）は、ビルドしたボードの `config.json` の `type`（`esp32-s3-audio-board`、`atoms3r-echo-base`）と同じ名前にする。

## USB で書き込む

```bash
source ~/esp/esp-idf/export.sh
# 書き込む前に、いまの中身を丸ごと保存しておく（戻せるように）
esptool.py --chip esp32s3 -p /dev/cu.usbmodem* read_flash 0 ALL backup.bin
esptool.py --chip esp32s3 -p /dev/cu.usbmodem* write_flash 0x0 sotto/out/esp32-s3-audio-board-2.6.2-usb.bin
```

- 最初から設定し直したいときは、NVS（`0x9000` から `0x4000`）を消す：`esptool.py --chip esp32s3 -p /dev/cu.usbmodem* erase_region 0x9000 0x4000`
- 書き込みモードに入らないときは、BOOT ボタンを押したまま USB を挿す

## サーバーの URL を変えるとき

URL はファームに入っているので、サーバーを移したらビルドし直す。すでに配った本体は、**古いサーバーが動いているうちに**新しいファームを古いサーバーから配れば、新しいサーバーにつながり直すはず（未確認。本体の設定ページで URL を手で入れた本体は、その URL が優先される）。古いサーバーを止めたあとは、USB で書き込み直す必要がある。
