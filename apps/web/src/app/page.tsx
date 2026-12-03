import Link from "next/link";

const empathy = [
  { t: "お迎えした子と、話してみたい", b: "毎日眺めて、声もかけている。でも、返事が返ってきたことはない。" },
  { t: "帰ったら、「おかえり」って言ってほしい", b: "一人の部屋に帰る毎日。スマホの中の相手は、開くまで待っている。" },
  { t: "話すロボットは、高くて選べない", b: "見た目も性格もメーカーが決めたもの。自分の好きな子にはできない。" },
];

const features = [
  { n: "01", t: "姿は、好きな子のまま", b: "フィギュアの台座、ぬいぐるみの背中、アクスタのスタンドに付けるだけ。見た目は何も変わらない。", ph: "フィギュア、ぬいぐるみ、アクスタにコアを付けて並べた写真" },
  { n: "02", t: "性格と声は、あなた好みに", b: "名前、関係、性格、話し方、声を選ぶ。言葉で書き足して、自分だけの子にする。", ph: "アプリで性格と声を選ぶ画面" },
  { n: "03", t: "話すほど、仲良くなる", b: "あなたの毎日を少しずつ知って、昨日の続きから話す。だんだん、向こうから話しかけてくるようになる。", ph: "朝、棚の子が話しかける写真" },
];

const scenes = [
  { time: "7:10　朝", line: "「今日は発表の日でしょ。昨日不安って言ってたけど、直せた？」", ph: "朝の棚" },
  { time: "12:30　昼休み", line: "「やった、うまくいったんだ。帰ったら詳しく聞かせて」", ph: "かばんに下げた持ち歩き用" },
  { time: "土曜　お出かけ", line: "「このケーキ、前に来たときも頼んでたね」", ph: "カフェでぬいぐるみと" },
  { time: "23:30　寝る前", line: "「ライブまで、あと6日だね。セトリの予想、まだ聞いてないよ」", ph: "枕元のぬいぐるみ" },
];

const lineup = [
  { t: "コア単体", b: "そのままでも見栄えのする外装。人形やぬいぐるみに直接付けられる。", price: "価格未定", strong: true },
  { t: "コア＋器のセット", b: "今ある好きな子に付けたい人に。ペンダント風、フィギュア台、ぬいぐるみポーチから選ぶ。", price: "価格未定", strong: true },
  { t: "器（単品）", b: "フィギュア台、アクスタスタンド、ぬいぐるみポーチ、持ち歩き用。", price: "価格未定" },
  { t: "月額プラン", b: "長く覚えている、向こうから話しかける、複数の子と話す。", price: "価格未定" },
];

const faq = [
  { q: "アプリは要りますか？", a: "最初の設定、キャラ作り、覚えたことの確認、買い足しに使います。毎日の会話には使いません。" },
  { q: "覚えたことは消せますか？", a: "アプリで一覧を見て、消したり直したりできます。" },
  { q: "好きなアニメのキャラにできますか？", a: "名前や性格、話し方は自分で決められます。作品の公式のキャラと声は、作品の会社と組んで正式に出します。" },
  { q: "好きな声優さんの声にできますか？", a: "特定の人に似せた声は出しません。声優さんの声は、本人と作品の許諾を得た公式の声として出します。" },
  { q: "話した内容は誰が見ますか？", a: "何を保存し、誰が見られるかを先に決めて、分かりやすく示します（試作では、あなた本人だけが見られます）。" },
];

export default function Landing() {
  return (
    <div className="flex flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-paper/90 px-5 py-3 backdrop-blur">
        <span className="font-mont text-lg font-black tracking-[0.2em] text-ink">CORE</span>
        <div className="flex items-center gap-2">
          <Link href="/home" className="text-sm text-sub underline-offset-4 hover:underline">ログイン</Link>
          <Link href="/signup" className="btn !px-4 !py-2 !text-sm">はじめる</Link>
        </div>
      </header>

      {/* ヒーロー */}
      <section className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-14 md:grid-cols-2 md:items-center md:py-24">
        <div>
          <p className="label mb-4">AI COMPANION CORE（試作）</p>
          <h1 className="text-[44px] font-black leading-[1.15] text-ink md:text-[64px]">好きな子が、<br />話しはじめる。</h1>
          <p className="mt-6 text-[17px] leading-8">フィギュアにも、ぬいぐるみにも、アクスタにも。小さなコアを付けるだけで、あなたの好きな子が、あなたを覚えて話す相手になる。</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn">はじめる</Link>
            <a href="#how" className="btn btn-ghost">使い方を見る</a>
          </div>
        </div>
        <div className="ph aspect-[4/3] w-full">キービジュアル：夜の部屋。棚のフィギュアの台座にコア。帰ってきた持ち主に「おかえり」と話しかけている</div>
      </section>

      {/* 共感 */}
      <section className="bg-paper2 px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <p className="label mb-3">EMPATHY</p>
          <h2 className="mb-8 text-3xl font-black text-ink">こんなこと、ありませんか</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {empathy.map((e) => (
              <div key={e.t} className="card">
                <p className="mb-2 text-lg font-bold text-ink">「{e.t}」</p>
                <p className="text-sm leading-7">{e.b}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 text-lg font-bold text-ink">コアは、あなたがもう持っている好きな子を、そのまま話し相手にします。</p>
        </div>
      </section>

      {/* 特長 */}
      <section className="px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <p className="label mb-3">FEATURES</p>
          <h2 className="mb-8 text-3xl font-black text-ink">好きな子のまま。あなた好みに。話すほど、仲良く。</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {features.map((f) => (
              <div key={f.n}>
                <div className="ph mb-4 aspect-[4/3]">写真：{f.ph}</div>
                <p className="font-mont text-sm font-black text-accent">{f.n}</p>
                <h3 className="mb-2 text-xl font-bold text-ink">{f.t}</h3>
                <p className="text-sm leading-7">{f.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 利用シーン */}
      <section className="bg-paper2 px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <p className="label mb-3">SCENES</p>
          <h2 className="mb-8 text-3xl font-black text-ink">朝も、出かける日も、寝る前も。</h2>
          <div className="grid gap-4 md:grid-cols-4">
            {scenes.map((s) => (
              <div key={s.time}>
                <div className="ph mb-3 aspect-square">写真：{s.ph}</div>
                <p className="text-xs text-sub">{s.time}</p>
                <p className="mt-1 text-sm leading-7 text-ink">{s.line}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 選べる楽しさ */}
      <section className="px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <p className="label mb-3">CUSTOMIZE</p>
          <h2 className="mb-8 text-3xl font-black text-ink">キャラ、声、器。組み合わせて、自分だけの子に。</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {[
              { t: "キャラ", items: ["関係：友だち、相棒、家族、恋人、先輩", "性格：やさしさ、ひっぱり度、好奇心", "話し方：一人称、呼び方、語尾、方言"] },
              { t: "声", items: ["7種類の声から選ぶ", "速さと高さを変える", "その場で試し聞き"] },
              { t: "器", items: ["フィギュア台", "アクスタスタンド", "ぬいぐるみポーチ", "持ち歩き用"] },
            ].map((c) => (
              <div key={c.t} className="card">
                <h3 className="mb-3 text-lg font-bold text-ink">{c.t}</h3>
                <ul className="space-y-2 text-sm">
                  {c.items.map((i) => (
                    <li key={i}>・{i}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ラインナップ */}
      <section className="bg-paper2 px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <p className="label mb-3">LINEUP</p>
          <h2 className="mb-8 text-3xl font-black text-ink">コア単体と、器とのセット。</h2>
          <div className="grid gap-4 md:grid-cols-4">
            {lineup.map((l) => (
              <div key={l.t} className={`card ${l.strong ? "!border-ink" : ""}`}>
                <div className="ph mb-4 aspect-square">写真：{l.t}</div>
                <h3 className="text-lg font-bold text-ink">{l.t}</h3>
                <p className="mt-2 text-sm leading-7">{l.b}</p>
                <p className="mt-3 font-mont text-sm font-bold text-accent">{l.price}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-sm text-sub">2027年8月、Makuake で先行販売予定（試作の表示です）</p>
        </div>
      </section>

      {/* 使い方 */}
      <section id="how" className="px-5 py-16">
        <div className="mx-auto max-w-6xl">
          <p className="label mb-3">HOW IT WORKS</p>
          <h2 className="mb-8 text-3xl font-black text-ink">付ける、決める、話す。</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { n: "1", t: "付ける", b: "器にコアを入れ、好きな子に付ける", ph: "フィギュアの台座に付ける手元" },
              { n: "2", t: "決める", b: "アプリでつなぎ、名前、性格、声を決める", ph: "キャラを決める画面" },
              { n: "3", t: "話す", b: "あとはスマホなしで、話しかけるだけ", ph: "好きな子に話しかけている様子" },
            ].map((s) => (
              <div key={s.n}>
                <div className="ph mb-3 aspect-[4/3]">写真：{s.ph}</div>
                <p className="font-mont text-2xl font-black text-ink">{s.n}</p>
                <h3 className="text-lg font-bold text-ink">{s.t}</h3>
                <p className="text-sm leading-7">{s.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* よくある質問 */}
      <section className="bg-paper2 px-5 py-16">
        <div className="mx-auto max-w-3xl">
          <p className="label mb-3">FAQ</p>
          <h2 className="mb-6 text-3xl font-black text-ink">よくある質問</h2>
          <div className="divide-y divide-line border-y border-line">
            {faq.map((f) => (
              <details key={f.q} className="group py-4">
                <summary className="cursor-pointer list-none font-bold text-ink">
                  <span className="mr-2 text-accent">Q</span>
                  {f.q}
                </summary>
                <p className="mt-3 text-sm leading-7">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 締め */}
      <section className="bg-ink px-5 py-20 text-center">
        <h2 className="text-3xl font-black text-paper md:text-4xl">あなたの好きな子と、話してみよう。</h2>
        <Link href="/signup" className="btn mt-8 !bg-paper !text-ink">はじめる</Link>
        <p className="mt-10 text-xs text-[#9FB1BA]">これは企画検証のための試作です。価格・仕様は未定です。</p>
      </section>
    </div>
  );
}
