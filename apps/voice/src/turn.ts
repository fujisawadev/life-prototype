import { addTurnMetrics, getCharacter, opening, reply, type OpeningScene, type ReplyEvent } from "@cp/core";
import { synth, ttsAvailable } from "./tts";

/** 声の合成を同時にいくつまで走らせるか（Soniox の上限に合わせる） */
const TTS_CONCURRENCY = Number(process.env.TTS_CONCURRENCY || 1);
let running = 0;
const waiters: Array<() => void> = [];
async function withTtsSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= TTS_CONCURRENCY) await new Promise<void>((r) => waiters.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiters.shift()?.();
  }
}

export type TurnSink = {
  onUserText?: (text: string) => void;
  onSentence: (text: string, index: number) => void;
  /** 合成した音声（PCM 16bit モノラル）。sentence の順に届く */
  onAudio?: (pcm: Buffer, index: number) => void | Promise<void>;
  onSentenceAudioEnd?: (index: number) => void | Promise<void>;
  onDone: (text: string, metrics: Record<string, unknown>) => void;
};

/**
 * 1回のやりとり：返事を文ごとに受け取り、文ごとに音声合成して順番に流す。
 * 合成は1つずつ順番に行い、待っている文はまとめて作る。
 */
export { withTtsSlot };

export async function runTurn(args: {
  sessionId: number;
  characterId: string;
  userText: string | null;
  sink: TurnSink;
  sampleRate?: 16000 | 24000;
  sttMs?: number;
  withAudio?: boolean;
  /** userText が null のときの場面（来た／持ち上げられた） */
  scene?: OpeningScene;
  /** 返事を出してよいかの判定。待たずに返事を作り始め、false なら何も出さない */
  gate?: Promise<boolean>;
  /** 相手に遮られたら、返事づくりと声づくりを止める */
  signal?: AbortSignal;
}) {
  const { sessionId, characterId, sink } = args;
  const character = await getCharacter(characterId);
  if (!character) throw new Error("キャラが見つかりません");
  const useTts = (args.withAudio ?? true) && ttsAvailable();
  const t0 = Date.now();
  let firstAudioMs = -1;

  // 声にする係：1つずつ順番に作る（同時に作れる数に上限があるため）。
  // 待っている文はまとめて1回で作る。
  const pending: Array<{ text: string; index: number }> = [];
  let finishedProducing = false;
  let wake: (() => void) | undefined;
  const nudge = () => {
    const w = wake;
    wake = undefined;
    w?.();
  };
  const speaker = async () => {
    while (true) {
      if (args.signal?.aborted) return;
      if (!pending.length) {
        if (finishedProducing) return;
        await new Promise<void>((r) => {
          wake = r;
          if (pending.length || finishedProducing) r();
        });
        continue;
      }
      const batch = pending.splice(0, pending.length);
      const text = batch.map((b) => b.text).join("");
      const lastIndex = batch[batch.length - 1].index;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await withTtsSlot(async () => {
            for await (const pcm of synth(text, character.profile.voice, args.sampleRate ?? 24000)) {
              if (args.signal?.aborted) break;
              if (firstAudioMs < 0) firstAudioMs = Date.now() - t0;
              await sink.onAudio?.(pcm, lastIndex);
            }
          });
          break;
        } catch (e) {
          const busy = e instanceof Error && /429/.test(e.message);
          console.error("TTS error", e instanceof Error ? e.message : e);
          if (!busy || attempt === 3) break;
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        }
      }
      await sink.onSentenceAudioEnd?.(lastIndex);
    }
  };
  const speakerDone = useTts ? speaker() : Promise.resolve();

  const gen: AsyncGenerator<ReplyEvent> = args.userText
    ? reply(sessionId, characterId, args.userText, undefined, args.gate, args.signal)
    : opening(sessionId, characterId, args.scene, args.signal);
  let index = 0;
  let finalText = "";
  let metrics: Record<string, unknown> = {};
  for await (const ev of gen) {
    if (ev.type === "sentence") {
      sink.onSentence(ev.text, index);
      if (useTts) {
        pending.push({ text: ev.speech, index });
        nudge();
      }
      index++;
    } else {
      finalText = ev.text;
      metrics = { ...ev.metrics };
    }
  }
  finishedProducing = true;
  nudge();
  await speakerDone;
  const extra: Record<string, number> = {};
  if (args.sttMs !== undefined) extra.sttMs = args.sttMs;
  if (firstAudioMs >= 0) extra.ttsFirstAudioMs = firstAudioMs;
  if (Object.keys(extra).length) await addTurnMetrics(sessionId, extra);
  sink.onDone(finalText, { ...metrics, ...extra });
}
