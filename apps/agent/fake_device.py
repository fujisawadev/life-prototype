"""本体（xiaozhi）のふりをして、bot.py と通しで話す試験用。
使い方：python fake_device.py <ws url> <発話1.pcm> [発話2.pcm ...]  （PCM は 16kHz・16bit・モノラル）"""
import asyncio, json, sys, time, wave
import opuslib, websockets

async def main(url, files):
    enc = opuslib.Encoder(16000, 1, opuslib.APPLICATION_VOIP)
    dec = opuslib.Decoder(24000, 1)
    out = b""
    t0 = time.time()
    log = lambda *a: print(f"{time.time() - t0:6.2f}s", *a, flush=True)
    async with websockets.connect(url, additional_headers={"device-id": "fa:ke:00:00:00:01", "authorization": "Bearer test"}) as ws:
        await ws.send(json.dumps({"type": "hello", "version": 1, "transport": "websocket", "audio_params": {"format": "opus", "sample_rate": 16000, "channels": 1, "frame_duration": 60}}))
        first_audio = [None]
        spoke_end = [None]

        async def reader():
            nonlocal out
            async for m in ws:
                if isinstance(m, bytes):
                    if first_audio[0] is None:
                        first_audio[0] = time.time()
                        if spoke_end[0]:
                            log(f"最初の音（話し終わりから {1000 * (first_audio[0] - spoke_end[0]):.0f}ms）")
                    out += dec.decode(m, 1440)
                else:
                    log("←", m[:160])

        r = asyncio.create_task(reader())
        await asyncio.sleep(1.0)
        silence = b"\0" * 1920

        async def send(pcm, label):
            log("→ 話す：", label)
            for i in range(0, len(pcm) - 1919, 1920):
                await ws.send(enc.encode(pcm[i : i + 1920], 960))
                await asyncio.sleep(0.06)
            spoke_end[0] = time.time(); first_audio[0] = None
            log("→ 話し終わり")

        async def quiet(secs):
            for _ in range(int(secs / 0.06)):
                await ws.send(enc.encode(silence, 960)); await asyncio.sleep(0.06)

        await ws.send(json.dumps({"type": "listen", "state": "start", "mode": "realtime"}))
        await quiet(0.5)
        for f in files:
            await send(open(f, "rb").read(), f.split("/")[-1])
            await quiet(9)
        r.cancel()
    w = wave.open("/private/tmp/claude-501/s/047471638830/scratchpad/agent-out.wav", "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000); w.writeframes(out); w.close()
    log(f"受け取った音：{len(out) / 2 / 24000:.1f} 秒")

asyncio.run(main(sys.argv[1], sys.argv[2:]))
