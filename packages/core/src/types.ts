/** キャラの設定。研究にもとづく5層（素性・性格・関係・話し方・声）。 */
export type Profile = {
  identity: {
    name: string;
    /** 見た目の年齢感。例：「20代前半」「年齢不詳」 */
    age: string;
    /** 例：「女の子」「男の子」「性別なし」「ぬいぐるみの妖精」 */
    kind: string;
    /** ひとことの背景 */
    background: string;
    /** この子らしさ：口ぐせ、好き嫌い、癖、やらないこと。はっきり書くほど、無難な相づち役にならない */
    signature?: string;
    /**
     * 作り話の範囲。
     * none＝記録にあることだけ話す／world＝世間のことは自由に話す（自分の体験としては言わない。既定）／
     * self＝自分の体験や思い出も、その場で語ってよい（言ったことは「自分について言ったこと」に残り、以後の事実になる）
     */
    fiction?: "none" | "world" | "self";
  };
  /**
   * キャラの芯。あれば、性格の5段階のつまみの代わりに、こちらで性格を伝える。
   * 根拠（2026-12-14 の調査）：強さは「全部」ではなく「核の1〜2点」を、言葉と声でそろえて振り切ると伝わる。
   * 明るさ（外向性）は言葉でも声でも最も伝わる軸。温かさ×主導は対人円環の2軸。話し方の型は役割語。
   */
  core?: {
    /** 軸ごとの値：-3（反対側に振り切る）〜 0（ふつう）〜 +3（振り切る） */
    axes: {
      /** 明るい（＋）⇔ 暗い（−） */
      bright: number;
      /** 相手思い（＋）⇔ マイペース（−）。2026-12-18 に「温かい⇔冷たい」から改名（キーは warm のまま） */
      warm: number;
      /** 引っぱる（＋）⇔ 合わせる（−） */
      lead: number;
      /** 落ち着いている（＋）⇔ 揺れやすい（−） */
      steady: number;
    };
    /** 話し方の型（役割語）。例：カタコトの外国人、お嬢さま、武士。空なら型なし */
    type: string;
    /** こだわり：何を欲しがり、何に夢中か */
    want: string;
    /** 欠点・弱み */
    flaw: string;
    /** 意外な一面（ふだんは隠れていて、ときどき出る） */
    gap: string;
    /** 台詞の見本（設定から自動で作る。会話が進んでも無難に戻らないための支え） */
    lines: string[];
    /** 性格に合う声の説明（日本語。見せる用） */
    voiceDesc: string;
    /** 性格に合う声の説明（英語。声を作る用） */
    voicePrompt: string;
  };
  personality: {
    /** やさしさ 1〜5（対人円環の温かさ） */
    warmth: number;
    /** ひっぱり度 1〜5（対人円環の支配性） */
    lead: number;
    /** 好奇心 1〜5 */
    curiosity: number;
    /** 自由記述の足し書き */
    notes: string;
  };
  relationship: {
    role: "friend" | "partner" | "family" | "lover" | "mentor" | "listener";
    /** 距離の近さ 1〜5 */
    closeness: number;
    /** 上下 */
    hierarchy: "equal" | "above" | "below";
  };
  speech: {
    firstPerson: string;
    /** 利用者の呼び方。空なら利用者の名前に「さん」 */
    callUser: string;
    politeness: "casual" | "mixed" | "polite";
    /** 語尾のくせ。例：「〜だよ」「〜っす」 */
    endings: string;
    dialect: string;
    /** 口数 1〜5 */
    talkativeness: number;
    /** ユーモア 1〜5 */
    humor: number;
    /** 話し方を固定するための例文 */
    samples: string[];
  };
  voice: {
    /** Azure の音声名。例：ja-JP-NanamiNeural */
    name: string;
    /** 話す速さ（%）。0 が標準 */
    rate: number;
    /** 高さ（%）。0 が標準 */
    pitch: number;
    /** Nanami のみ：chat / cheerful / customerservice */
    style?: string;
    /**
     * 訛り・話しぶり（ElevenLabs の声だけ）。
     * "katakoto"＝言語を指定せずに読ませる（日本語がカタコトになる）。
     * それ以外の文字＝その訛りで読ませる（英語で書く。例：French、Kansai、Chinese）。空＝ふつう
     */
    accent?: string;
    /** 声の安定度 0〜1（ElevenLabs の声だけ）。低いほど感情の幅が大きく、ぶれも大きい */
    stability?: number;
  };
};

export type CharacterState = {
  /** 関係の段階 0〜4（出会い→知り合い→なじみ→仲良し→相棒） */
  stage?: number;
  talkDays?: number;
  lastTalkedAt?: string;
  totalTurns?: number;
  /** 生活：今の気分（キャラ自身の状態。ユーザーの不在では下げない） */
  mood?: { label: string; why: string };
  /** 生活：今していること */
  doing?: { what: string; where: string };
  /** 生活：どの世界時刻まで生活を進めたか（旧版。使わない） */
  lifeUntil?: string;
  /** 部屋：最後に外から出来事が来た時刻と種類 */
  worldEvent?: { at: string; kind: string };
  /** 自律：最後に起きた時刻（ISO） */
  heartbeatAt?: string;
  /** 内側の状態（体・心・関係）。inner.ts が動かす */
  inner?: import("./inner").Inner;
};

export type Character = {
  id: string;
  name: string;
  preset: string | null;
  profile: Profile;
  state: CharacterState;
};

export type TurnMetrics = {
  model: string;
  /** 依頼してから最初の文字まで（ms） */
  firstTokenMs: number;
  /** 最初の1文ができるまで（ms） */
  firstSentenceMs: number;
  totalMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  /** 音声側で足す値 */
  sttMs?: number;
  ttsFirstAudioMs?: number;
  /** 本体：話し終わりの合図から、最初の音を本体に送るまで（体感の待ち時間） */
  heardToAudioMs?: number;
  /** 本体：自分への話しかけかの判定にかかった時間 */
  addresseeMs?: number;
};
