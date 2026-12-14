"""Sotto の会話の器：音声エージェントの基盤（Pipecat）で、本体（xiaozhi の WebSocket＋Opus）と話す。

受け持つこと：話し終わりの判定（Smart Turn）、先回りして返事を作る、割り込みで止める、声を途切れずに流す、計測。
その子の中身（人格・記憶・暮らし）と会話の記録は、voice サーバー（CORE_URL）が持つ。ここは指示文をもらい、記録を返すだけ。

環境変数：ANTHROPIC_API_KEY、SONIOX_API_KEY、FISH_API_KEY か ELEVENLABS_API_KEY、CORE_URL、AGENT_TOKEN。
  TTS=fish|elevenlabs（既定 fish）、LLM_MODEL（既定 claude-haiku-5-5）、LISTEN_IDLE_SECS（既定 20）
"""

import asyncio
import json
import os
import random
import time

import aiohttp
import opuslib
import uvicorn
from fastapi import FastAPI, WebSocket
from loguru import logger

from pipecat.audio.turn.smart_turn.base_smart_turn import SmartTurnParams
from pipecat.audio.turn.smart_turn.local_smart_turn_v3 import LocalSmartTurnAnalyzerV3
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import (
    BotBackchannelFrame,
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    Frame,
    InputAudioRawFrame,
    InterimTranscriptionFrame,
    InterruptionFrame,
    OutputAudioRawFrame,
    OutputTransportMessageFrame,
    OutputTransportMessageUrgentFrame,
    TranscriptionFrame,
    TTSStartedFrame,
    VADUserStartedSpeakingFrame,
)
from pipecat.observers.user_bot_latency_observer import UserBotLatencyObserver
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineParams, PipelineTask
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import (
    LLMContextAggregatorPair,
    LLMUserAggregatorParams,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.serializers.base_serializer import FrameSerializer
from pipecat.services.anthropic.llm import AnthropicLLMService, AnthropicThinkingConfig
from pipecat.services.soniox.stt import SonioxSTTService
from pipecat.transcriptions.language import Language
from pipecat.turns.user_start.base_user_turn_start_strategy import BaseUserTurnStartStrategy
from pipecat.utils.text.word_count import count_spoken_words
from pipecat.turns.user_stop.turn_analyzer_user_turn_stop_strategy import TurnAnalyzerUserTurnStopStrategy
from pipecat.turns.user_turn_strategies import UserTurnStrategies
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport

IN_RATE = 16000
OUT_RATE = 24000
FRAME_MS = 60
OUT_FRAME_SAMPLES = OUT_RATE * FRAME_MS // 1000  # 1440
CORE_URL = os.environ.get("CORE_URL", "").rstrip("/")
AGENT_TOKEN = os.environ.get("AGENT_TOKEN", "")
LISTEN_IDLE_SECS = float(os.environ.get("LISTEN_IDLE_SECS", "20"))


class XiaozhiSerializer(FrameSerializer):
    """xiaozhi の本体とのやりとり：音声は Opus（上り 16kHz、下り 24kHz・60ms）、制御は JSON。"""

    def __init__(self, on_control):
        super().__init__()
        # 相づちを流している間の時刻。この間は、相手が話し続けても再生を止めない
        self.keep_until = 0.0
        self._decoder = opuslib.Decoder(IN_RATE, 1)
        self._encoder = opuslib.Encoder(OUT_RATE, 1, opuslib.APPLICATION_VOIP)
        self._pending = b""
        self._on_control = on_control

    async def serialize(self, frame: Frame) -> str | bytes | None:
        if self.should_ignore_frame(frame):
            return None  # Pipecat のクライアント向けの通知（RTVI）は、本体には送らない
        if isinstance(frame, InterruptionFrame):
            if time.time() < self.keep_until:
                return None  # 相づちの最中：相手が話し続けるのは当然なので、止めない
            # 相手に遮られた：たまっている音を捨てて、本体の再生を止める
            self._pending = b""
            return json.dumps({"type": "tts", "state": "stop"})
        if isinstance(frame, OutputAudioRawFrame):
            self._pending += frame.audio
            size = OUT_FRAME_SAMPLES * 2
            if len(self._pending) < size:
                return None
            chunk, self._pending = self._pending[:size], self._pending[size:]
            return self._encoder.encode(chunk, OUT_FRAME_SAMPLES)
        if isinstance(frame, (OutputTransportMessageFrame, OutputTransportMessageUrgentFrame)):
            return json.dumps(frame.message, ensure_ascii=False)
        return None

    async def deserialize(self, data: str | bytes) -> Frame | None:
        if isinstance(data, bytes):
            try:
                pcm = self._decoder.decode(data, IN_RATE * FRAME_MS // 1000)
            except opuslib.OpusError as e:
                logger.warning(f"opus decode: {e}")
                return None
            return InputAudioRawFrame(audio=pcm, sample_rate=IN_RATE, num_channels=1)
        try:
            self._on_control(json.loads(data))
        except Exception as e:  # noqa: BLE001
            logger.warning(f"control message: {e}")
        return None


class EchoSafeStartStrategy(BaseUserTurnStartStrategy):
    """話し始めの判定。スピーカーの音がマイクに戻る本体でも、その子が自分の声で止まらないようにする。

    - その子が黙っているとき：声がしたら、すぐ聞き始める（ふつうの VAD と同じ）
    - その子が話しているとき：声がしただけでは止めない。聞き取った言葉が min_chars 文字以上になったら止める
    """

    def __init__(self, *, min_chars: int, **kwargs):
        super().__init__(**kwargs)
        self._min_chars = min_chars
        self._bot_speaking = False

    async def process_frame(self, frame: Frame):
        if isinstance(frame, BotStartedSpeakingFrame):
            self._bot_speaking = True
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self._bot_speaking = False
        elif isinstance(frame, VADUserStartedSpeakingFrame):
            if not self._bot_speaking:
                await self.report_user_turn_started()
        elif isinstance(frame, (TranscriptionFrame, InterimTranscriptionFrame)):
            # 文字起こしで始めるのは、その子が話している最中（割り込み）だけ
            if self._bot_speaking and count_spoken_words(frame.text) >= self._min_chars:
                self._bot_speaking = False
                await self.report_user_turn_started()


class BackchannelingStopStrategy(TurnAnalyzerUserTurnStopStrategy):
    """話し終わりの判定に、相づちのきっかけを足したもの。

    相手が息をついたとき、Smart Turn が「まだ続く」とはっきり判断したら on_incomplete を呼ぶ。
    「話し終わった」と判断したとき、どちらとも言えないときは呼ばない（話し終わりのあとに相づちが出るのを防ぐ）。
    """

    def __init__(self, *, on_incomplete, max_probability: float, **kwargs):
        super().__init__(**kwargs)
        self._on_incomplete = on_incomplete
        self._max_probability = max_probability
        self._last_probability = 1.0
        analyze = self._turn_analyzer.analyze_end_of_turn

        async def remember():
            state, prediction = await analyze()
            # prediction.probability：話し終わっている確からしさ（0〜1）
            self._last_probability = getattr(prediction, "probability", 1.0) if prediction is not None else 1.0
            return state, prediction

        self._turn_analyzer.analyze_end_of_turn = remember

    async def _handle_vad_user_stopped_speaking(self, frame):
        await super()._handle_vad_user_stopped_speaking(frame)
        logger.info(f"話し終わりの確からしさ {self._last_probability:.2f}（{'終わり' if self._turn_complete else '続く'}）")
        if not self._turn_complete and self._last_probability <= self._max_probability:
            await self._on_incomplete()


class XiaozhiSpeechState(FrameProcessor):
    """本体に「話し始めた／話し終えた」を知らせる（本体はこれで、話す・聞くを切り替える）。"""

    def __init__(self, serializer: "XiaozhiSerializer"):
        super().__init__()
        self.speaking = False
        self._serializer = serializer

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)
        if isinstance(frame, TTSStartedFrame) and not self.speaking:
            self.speaking = True
            await self.push_frame(OutputTransportMessageUrgentFrame(message={"type": "tts", "state": "start"}))
        elif isinstance(frame, BotStoppedSpeakingFrame) and direction == FrameDirection.UPSTREAM and self.speaking:
            self.speaking = False
            await self.push_frame(
                OutputTransportMessageUrgentFrame(message={"type": "tts", "state": "stop"}), FrameDirection.DOWNSTREAM
            )
        elif isinstance(frame, InterruptionFrame) and time.time() >= self._serializer.keep_until:
            self.speaking = False  # 止める合図は serializer が送る（相づちの最中は止めない）
        await self.push_frame(frame, direction)


async def core(session: aiohttp.ClientSession, method: str, path: str, **kw):
    """voice サーバーの窓口を呼ぶ。失敗しても会話は止めない。"""
    if not CORE_URL:
        return None
    try:
        async with session.request(method, f"{CORE_URL}{path}", headers={"x-agent-token": AGENT_TOKEN}, timeout=aiohttp.ClientTimeout(total=15), **kw) as r:
            if r.status != 200:
                logger.warning(f"core {path}: {r.status} {await r.text()}")
                return None
            return await r.json()
    except Exception as e:  # noqa: BLE001
        logger.warning(f"core {path}: {e}")
        return None


def make_tts(voice: str, gender: str, http: aiohttp.ClientSession):
    """声。キャラの声が Fish（fish:<id>）か ElevenLabs（el:<id>）なら、それを使う。"""
    kind = os.environ.get("TTS", "fish")
    if voice.startswith("el:"):
        kind = "elevenlabs"
    elif voice.startswith("fish:"):
        kind = "fish"
    if kind == "elevenlabs":
        from pipecat.services.elevenlabs.tts import ElevenLabsHttpTTSService, ElevenLabsTTSService

        voice_id = voice[3:] if voice.startswith("el:") else ("j210dv0vWm7fCknyQpbA" if gender == "m" else "G3EZ8O36A0x9lmeOtr0f")
        model = os.environ.get("ELEVENLABS_MODEL", "eleven_v4_turbo")
        # 言語を指定しないと、漢字を日本語として読まず、カタコトになる
        if model.startswith("eleven_v3") or model.startswith("eleven_v4"):
            # v3・v4 系は、つなぎっぱなしの方式（WebSocket）が使えないので、文ごとに HTTP で頼む
            return ElevenLabsHttpTTSService(
                api_key=os.environ["ELEVENLABS_API_KEY"],
                voice_id=voice_id,
                aiohttp_session=http,
                model=model,
                sample_rate=OUT_RATE,
                settings=ElevenLabsHttpTTSService.Settings(language=Language.JA),
            )
        return ElevenLabsTTSService(
            api_key=os.environ["ELEVENLABS_API_KEY"],
            voice_id=voice_id,
            model=model,
            sample_rate=OUT_RATE,
            settings=ElevenLabsTTSService.Settings(language=Language.JA),
        )
    from pipecat.services.fish.tts import FishAudioTTSService

    ref = voice[5:] if voice.startswith("fish:") else ("46745543e52548238593a3962be77e3a" if gender == "m" else "5161d41404314212af1254556477c17d")
    return FishAudioTTSService(
        api_key=os.environ["FISH_API_KEY"],
        reference_id=ref,
        model_id=os.environ.get("FISH_MODEL", "s3-pro"),
        sample_rate=OUT_RATE,
        settings=FishAudioTTSService.Settings(language="ja", latency="balanced"),
    )


async def run_bot(ws: WebSocket, device_id: str):
    async with aiohttp.ClientSession() as http:
        ctx = await core(http, "GET", f"/internal/context?device={device_id}") or {
            "instructions": os.environ.get("TEST_INSTRUCTIONS", "あなたは「ハル」。相手の部屋にいる、明るい友だち。日本語で、くだけた話し言葉で話す。"),
            "gender": "f",
            "voice": "",
            "name": "ハル",
        }
        logger.info(f"{device_id}: context {len(ctx['instructions'])} chars, voice {ctx.get('voice')!r}")

        task: PipelineTask | None = None
        state = {"last_active": time.time(), "listening": False}

        def on_control(msg: dict):
            # 本体からの制御：聞き始めた／聞くのをやめた、など
            if msg.get("type") == "listen":
                state["listening"] = msg.get("state") == "start"
                state["last_active"] = time.time()
                logger.info(f"{device_id}: listen {msg.get('state')} {msg.get('mode', '')}")

        serializer = XiaozhiSerializer(on_control)
        transport = FastAPIWebsocketTransport(
            websocket=ws,
            params=FastAPIWebsocketParams(
                serializer=serializer,
                audio_in_enabled=True,
                audio_out_enabled=True,
                audio_out_10ms_chunks=FRAME_MS // 10,
            ),
        )
        stt = SonioxSTTService(
            api_key=os.environ["SONIOX_API_KEY"],
            settings=SonioxSTTService.Settings(
                model=os.environ.get("SONIOX_MODEL", "stt-rt-v6"),
                language_hints=[Language.JA],
                language_hints_strict=True,
                # その子が話している文を Soniox に伝えて、マイクに戻ってきた自分の声を聞き取りから除かせる
                enable_echo_cancellation=os.environ.get("ECHO_CANCEL", "1") == "1",
            ),
        )
        llm = AnthropicLLMService(
            api_key=os.environ["ANTHROPIC_API_KEY"],
            settings=AnthropicLLMService.Settings(
                model=os.environ.get("LLM_MODEL", "claude-haiku-5-5"),
                system_instruction=ctx["instructions"],
                enable_prompt_caching=True,
                max_tokens=400,
                thinking=AnthropicThinkingConfig(type="disabled"),  # 会話は速さ優先
            ),
        )
        tts = make_tts(ctx.get("voice") or "", ctx.get("gender", "f"), http)
        speech = XiaozhiSpeechState(serializer)

        # 相づち：相手が話の途中で息をついたら、短く「うん」と入れる。
        # 続けて入れすぎないように間隔をあける。返事ではないので、会話の記録には入れない
        aizuchi = [a for a in os.environ.get("AIZUCHI", "うん,うんうん,うん…,へえ,ふんふん").split(",") if a]
        last_aizuchi = [0.0]

        async def backchannel():
            now = time.time()
            if not aizuchi or not task or speech.speaking or now - last_aizuchi[0] < float(os.environ.get("AIZUCHI_GAP_SECS", "4")):
                return
            last_aizuchi[0] = now
            serializer.keep_until = now + 2.0
            word = random.choice(aizuchi)
            logger.info(f"{device_id} 相づち：{word}")
            await task.queue_frame(BotBackchannelFrame(text=word))

        context = LLMContext()
        pair = LLMContextAggregatorPair(
            context,
            user_params=LLMUserAggregatorParams(
                vad_analyzer=SileroVADAnalyzer(),
                user_idle_timeout=LISTEN_IDLE_SECS,
                # 話し終わりの判定：声の調子から「まだ続きそうか」を学習済みのモデル（Smart Turn v3）が判断する。
                # 続きそうと判断しても、黙ったまま SMART_TURN_STOP_SECS たったら話し終わりとみなす
                user_turn_strategies=UserTurnStrategies(
                    # 割り込み：その子が話している間は、声がしただけでは止めない（スピーカーの音がマイクに戻るため）。
                    # 聞き取った言葉が BARGE_MIN_CHARS 文字以上になったら止める。話していないときは、1文字で聞き始める
                    start=None if os.environ.get("START") == "default" else [EchoSafeStartStrategy(min_chars=int(os.environ.get("BARGE_MIN_CHARS", "4")))],
                    stop=[
                        BackchannelingStopStrategy(
                            on_incomplete=backchannel,
                            max_probability=float(os.environ.get("AIZUCHI_MAX_PROB", "0.2")),
                            turn_analyzer=LocalSmartTurnAnalyzerV3(
                                params=SmartTurnParams(stop_secs=float(os.environ.get("SMART_TURN_STOP_SECS", "2.0")))
                            )
                        )
                    ]
                ),
            ),
        )
        user_agg, assistant_agg = pair.user(), pair.assistant()

        @user_agg.event_handler("on_user_turn_stopped")
        async def _user_turn(_agg, _strategy, message):
            state["last_active"] = time.time()
            if message.content:
                logger.info(f"{device_id} 相手：{message.content}")
                await core(http, "POST", "/internal/turn", json={"device": device_id, "role": "user", "text": message.content})

        @assistant_agg.event_handler("on_assistant_turn_stopped")
        async def _assistant_turn(_agg, message):
            state["last_active"] = time.time()
            if message.content:
                if os.environ.get("DEBUG_CONTEXT"):
                    logger.info(f"context: {context.get_messages()}")
                text = message.content + ("…" if message.interrupted else "")
                logger.info(f"{device_id} {ctx.get('name', 'キャラ')}{'（遮られた）' if message.interrupted else ''}：{text}")
                await core(http, "POST", "/internal/turn", json={"device": device_id, "role": "assistant", "text": text})

        @user_agg.event_handler("on_user_turn_idle")
        async def _idle(_agg):
            # だれも話さないまま時間がたった：本体を待機に戻す（次に声がしたら、本体がまた聞き始める）
            if state["listening"] and not speech.speaking and task:
                state["listening"] = False
                logger.info(f"{device_id}: idle, back to standby")
                await task.queue_frame(OutputTransportMessageUrgentFrame(message={"type": "listen_end"}))

        latency = UserBotLatencyObserver()

        @latency.event_handler("on_latency_measured")
        async def _latency(_obs, secs: float):
            logger.info(f"{device_id}: 話し終わり→話し始め {secs * 1000:.0f}ms")

        pipeline = Pipeline([transport.input(), stt, user_agg, llm, tts, speech, transport.output(), assistant_agg])
        task = PipelineTask(
            pipeline,
            params=PipelineParams(audio_in_sample_rate=IN_RATE, audio_out_sample_rate=OUT_RATE, enable_metrics=True),
            observers=[latency],
        )

        # 声の送り方：本体は届いた音をそのまま鳴らすので、ぴったり実時間で送ると、通信のゆらぎで音が途切れる。
        # 話し始めに LEAD_SECS 分だけ先に送って、本体に余裕を持たせる
        out = transport.output()
        lead = float(os.environ.get("LEAD_SECS", "0.3"))

        async def paced_sleep():
            now = time.monotonic()
            if out._next_send_time < now - 0.5:  # 新しい発話の始まり
                out._next_send_time = now - lead
            out._next_send_time += out._send_interval
            wait = out._next_send_time - now
            if wait > 0:
                await asyncio.sleep(wait)

        out._write_audio_sleep = paced_sleep

        @transport.event_handler("on_client_disconnected")
        async def _bye(_t, _ws):
            await task.cancel()

        try:
            await PipelineRunner(handle_sigint=False).run(task)
        finally:
            await core(http, "POST", "/internal/end", json={"device": device_id})
            logger.info(f"{device_id}: disconnected")


app = FastAPI()


@app.get("/health")
async def health():
    return {"ok": True}


@app.websocket("/xiaozhi/v1/")
@app.websocket("/xiaozhi/v1")
async def device(ws: WebSocket):
    await ws.accept()
    device_id = (ws.headers.get("device-id") or "unknown").lower()
    # 最初に本体が hello を送ってくる。音声の形式を答えてから、会話を始める
    try:
        while True:
            m = await asyncio.wait_for(ws.receive(), timeout=15)
            if m.get("text") and json.loads(m["text"]).get("type") == "hello":
                break
            if m.get("type") == "websocket.disconnect":
                return
    except Exception as e:  # noqa: BLE001
        logger.warning(f"{device_id}: no hello ({e})")
        return
    await ws.send_text(
        json.dumps(
            {
                "type": "hello",
                "transport": "websocket",
                "session_id": device_id,
                "audio_params": {"format": "opus", "sample_rate": OUT_RATE, "channels": 1, "frame_duration": FRAME_MS},
            }
        )
    )
    logger.info(f"{device_id}: connected")
    await run_bot(ws, device_id)


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "8790")))
