/**
 * 名前で起こす（ウェイクワードの代わり）。
 *
 * 待機中は、名前で呼ばれた発話にだけ反応する。決まった言い回し（「Hey Siri」型）ではなく、
 * 名前が文のどこかに呼びかけとして入っていればよい：「ハル、今日さ」「ねえハル」「…だよね、ハルちゃん」。
 * 一度話し始めたら、しばらくは名前なしで続けられる（device.ts の ENGAGED_MS）。
 *
 * 名前がふつうの言葉と同じ音のとき（ハル＝春・貼る、レン＝連、ミオ＝澪）は、聞き取りで漢字になることがある。
 * 漢字のときは、呼びかけの位置（文の頭・終わり、または「ねえ」「おーい」のあと、読点・「ちゃん」の前）に
 * あるときだけ数える。「春になったね」では起きない。
 */

/** カタカナ → ひらがな */
const toHira = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
/** ひらがな → カタカナ */
const toKata = (s: string) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

/** 名前と同じ音の漢字（聞き取りで化けやすいもの）。キャラが増えたら足す */
const HOMOPHONES: Record<string, string[]> = {
  はる: ["春", "晴る", "貼る", "張る", "遥", "陽"],
  みお: ["澪", "美緒", "未央"],
  れん: ["蓮", "連", "恋", "廉"],
};

/** 呼びかけの前に来やすい言葉 */
const CALL_BEFORE = /(ねえ|ねぇ|ね|おーい|おい|あのさ|あの|ちょっと|やあ|よう|おはよう|ただいま|こんにちは|こんばんは)$/;
/** 呼びかけのあとに来やすいもの（読点・敬称・終助詞） */
const CALL_AFTER = /^([、,，!！?？…ー〜~]|ちゃん|くん|さん|っち|たん|さ$|ね$|よ$|$)/;

export type CallMatch = { called: boolean; how?: "name" | "homophone" };

/** 名前の表記ゆれ（カタカナ・ひらがな・敬称つき）。STT に「この言葉が出やすい」と伝えるのにも使う */
export function nameTerms(name: string): string[] {
  const kata = toKata(name);
  const hira = toHira(name);
  const base = [...new Set([name, kata, hira])];
  return [...base, ...base.flatMap((n) => [`${n}ちゃん`, `ねえ${n}`])];
}

/** 聞き取った文に、名前での呼びかけが入っているか */
export function isCalling(text: string, name: string): CallMatch {
  if (!name) return { called: false };
  const t = text.replace(/\s/g, "");
  const hiraName = toHira(name);
  // 名前の表記（カタカナ）がそのまま出ていれば、位置を問わず呼ばれたとみなす
  if (t.includes(name) || t.includes(toKata(name))) return { called: true, how: "name" };
  // ひらがな・漢字（同じ音のふつうの言葉。れんらく、春 など）は、呼びかけの位置にあるときだけ
  for (const h of [hiraName, ...(HOMOPHONES[hiraName] ?? [])]) {
    let i = t.indexOf(h);
    while (i >= 0) {
      const before = t.slice(0, i).replace(/[、,，。.!！?？…]+$/, "");
      const after = t.slice(i + h.length);
      const atStart = before === "" || CALL_BEFORE.test(toHira(before));
      const atEnd = CALL_AFTER.test(after);
      if (atStart && atEnd) return { called: true, how: "homophone" };
      i = t.indexOf(h, i + 1);
    }
  }
  return { called: false };
}
