/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { PRODUCTS, TEMPLATES, yen } from "@/lib/catalog";

const features = [
  { t: "姿は、好きな子のまま", b: "フィギュアにも、ぬいぐるみにも、アクスタにも。Sotto はそばに置くだけ。見た目は何も変わりません。", img: "/img/shelf.jpg" },
  { t: "性格と声は、あなた好みに", b: "言葉で伝えるだけでも、テンプレートからでも、ゼロから細かくでも。名前、関係、話し方、声まで、あなたの子に。", img: "/img/t_osaka.jpg" },
  { t: "その子にも、毎日がある", b: "同じ空の下で天気を見て、気になったことを調べ、話したいことをためて待っている。話すほど、あなたのことも覚えていく。", img: "/img/life.jpg" },
];

const day = [
  ["15:56", "気づく", "日の入りまであと30分。冬の夕方は急ぎ足だな"],
  ["16:01", "調べる", "日の入り　一番早い　12月上旬　冬至　なぜ"],
  ["16:01", "話したいことをためる", "日の入りが一番早いのは冬至じゃなくて、今ごろなんだって！"],
  ["16:28", "何もしない", "ノートは整理したばかり。暗くなる空をそのまま眺める"],
];

const scenes = [
  { time: "7:10　朝", line: "「今日、発表の日でしょ。そういえば日の入り、今が一年でいちばん早いんだって」", img: "/img/scene-morning.jpg" },
  { time: "12:30　昼休み", line: "外ではアプリに届く。「発表、終わった？ 帰ったら聞かせて」", img: "/img/scene-lunch.jpg" },
  { time: "土曜　カフェ", line: "「このケーキ、前に来たときも頼んでたね」", img: "/img/scene-cafe.jpg" },
  { time: "23:30　寝る前", line: "「ライブまで、あと6日だね。セトリの予想、まだ聞いてないよ」", img: "/img/scene-night.jpg" },
];

const ways = [
  { t: "言葉で伝える", b: "「料理好きで関西弁の幼なじみ」と書くだけ。性格・話し方・声をまとめて決める。" },
  { t: "テンプレートから", b: "Sotto やクリエイターが作った子、公式コラボの子から選ぶ。" },
  { t: "ゼロから細かく", b: "名前、性格、関係、話し方、声を、ひとつずつ。" },
];

const trust = [
  { t: "覚えていることは、見て消せる", b: "その子が覚えたあなたのことは、アプリで一覧にして、いつでも消せます。" },
  { t: "引き止めない", b: "さびしがって引き止めたり、罪悪感を持たせたりはしません。気分はあっても、それを道具にしません。" },
  { t: "実在のキャラクターは、公式だけ", b: "作品のキャラクターと声優さんの声は、作品の会社と本人の許諾を得たものだけを届けます。" },
  { t: "子どもが使うときは", b: "セーフティーモードで、話さない話題と使う時間を保護者が決められます。" },
];

const faq = [
  { q: "Sotto がなくても使えますか？", a: "はい。アプリだけでキャラクターを作って話せます。Sotto をつなぐと、好きな子のそばで声で話せます。記憶と暮らしは、そのまま続きます。" },
  { q: "勝手に話しかけてきて、うるさくないですか？", a: "夜は話しかけません。1日の回数に上限があり、返事がなければ重ねません。" },
  { q: "放っておいたらどうなりますか？", a: "その子は自分の毎日を過ごしています。来なかったことを責めたり、すねて気を引いたりはしません。" },
  { q: "好きなアニメのキャラにできますか？", a: "雰囲気を参考にした自分用の子は作れます。作品のキャラクターそのものは、公式コラボとしてだけ届けます。" },
  { q: "話した内容は誰が見ますか？", a: "あなた本人だけです。何を保存しているかは、アプリでいつでも確かめられます。" },
];

export default function Landing() {
  const accessories = PRODUCTS.filter((p) => p.kind === "accessory");
  return (
    <div className="flex flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-line/60 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Link href="/" className="font-mont text-lg font-black tracking-[0.2em] text-ink">
            SOTTO<span className="ml-1 align-top text-[10px] font-bold tracking-normal text-note">仮</span>
          </Link>
          <nav className="hidden gap-8 text-sm text-body md:flex">
            <a href="#how">しくみ</a>
            <a href="#characters">キャラクター</a>
            <a href="#shop">ショップ</a>
            <a href="#price">料金</a>
          </nav>
          <div className="flex items-center gap-3">
            <Link href="/login" className="text-sm text-body">ログイン</Link>
            <Link href="/signup" className="btn !px-5 !py-2.5 !text-sm">はじめる</Link>
          </div>
        </div>
      </header>

      {/* ヒーロー */}
      <section className="relative">
        <img src="/img/hero.jpg" alt="夕暮れの窓辺に、うさぎのぬいぐるみと Sotto" className="h-[78dvh] min-h-[520px] max-h-[860px] w-full object-cover object-[35%_72%]" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/10 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 mx-auto max-w-6xl px-5 pb-14 text-white">
          <p className="text-sm font-bold opacity-80">Sotto（仮）・試作</p>
          <h1 className="mt-3 text-[44px] font-black leading-[1.1] tracking-tight md:text-[72px]">好きな子が、<br />話しはじめる。</h1>
          <p className="mt-5 max-w-xl text-[16px] leading-8 opacity-95">小さな Sotto を、好きな子のそばに置くだけ。あなたと同じ空の下で自分の毎日を過ごし、あなたを覚えて話す相手になります。</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="btn !bg-white !text-ink">はじめる</Link>
            <Link href="/home" className="btn !border !border-white/60 !bg-transparent">アプリで試してみる</Link>
          </div>
        </div>
      </section>

      {/* 製品 */}
      <section className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:grid-cols-2 md:items-center">
        <div>
          <p className="eyebrow">WHAT IS SOTTO</p>
          <h2 className="h-display mt-3 text-3xl md:text-5xl">手のひらの、<br />話し相手の芯。</h2>
          <p className="mt-6 text-[16px] leading-8 text-body">Sotto には、マイク、スピーカー、通信が入っています。好きな子のそばに置けば、その子が声で話す相手になります。見た目と人格は、あなたが選びます。</p>
          <p className="mt-4 text-sm text-sub">sotto はイタリア語で「そっと」。名前はまだ仮です。</p>
        </div>
        <img src="/img/product.jpg" alt="" className="aspect-[4/5] w-full rounded-3xl object-cover" />
      </section>

      {/* 特長 */}
      <section id="how" className="bg-paper py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="h-display text-3xl md:text-5xl">好きな子のまま。<br className="md:hidden" />あなた好みに。<br />その子にも、毎日がある。</h2>
          <div className="mt-12 grid gap-8 md:grid-cols-3">
            {features.map((f) => (
              <div key={f.t}>
                <img src={f.img} alt="" className="aspect-[4/3] w-full rounded-3xl object-cover" />
                <h3 className="mt-5 text-xl font-black text-ink">{f.t}</h3>
                <p className="mt-2 text-[15px] leading-7 text-body">{f.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 暮らし */}
      <section className="bg-ink py-20 text-paper">
        <div className="mx-auto grid max-w-6xl gap-12 px-5 md:grid-cols-2">
          <div>
            <p className="text-xs font-bold tracking-[0.15em] opacity-60">ITS OWN DAY</p>
            <h2 className="mt-3 text-3xl font-black leading-tight md:text-5xl">あなたがいない間も、<br />その子は過ごしている。</h2>
            <p className="mt-6 text-[15px] leading-8 opacity-80">30分ごとに目を覚まし、本物の時刻と天気を見て、自分ですることを選びます。話しかけると、していたことの途中として出てきます。外にいるときは、話しかけがアプリに届きます。</p>
          </div>
          <div className="space-y-4">
            {day.map(([t, k, v]) => (
              <div key={t + k} className="flex gap-4 border-b border-white/10 pb-4">
                <span className="w-12 shrink-0 font-mont text-sm opacity-60">{t}</span>
                <div>
                  <p className="text-xs font-bold opacity-60">{k}</p>
                  <p className="mt-1 text-[15px] leading-7">{v}</p>
                </div>
              </div>
            ))}
            <p className="text-xs opacity-50">試作のキャラクター「ハル」が、2026年12月3日に実際に残した記録</p>
          </div>
        </div>
      </section>

      {/* キャラクター */}
      <section id="characters" className="py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="h-display text-3xl md:text-5xl">どんな子と話したい？</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {ways.map((w, i) => (
              <div key={w.t} className={`rounded-3xl p-7 ${i === 0 ? "bg-ink text-paper" : "bg-paper"}`}>
                <p className={`font-mont text-sm font-black ${i === 0 ? "opacity-60" : "text-accent"}`}>0{i + 1}</p>
                <p className="mt-2 text-xl font-black">{w.t}</p>
                <p className={`mt-2 text-sm leading-7 ${i === 0 ? "opacity-80" : "text-body"}`}>{w.b}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="no-scrollbar mx-auto mt-10 flex max-w-6xl gap-5 overflow-x-auto px-5">
          {TEMPLATES.map((t) => (
            <Link key={t.id} href={`/explore/${t.id}`} className="w-56 shrink-0">
              <img src={t.image} alt="" className="aspect-square w-56 rounded-3xl object-cover" />
              <p className="mt-3 font-bold text-ink">{t.name}{t.category === "official" && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 align-middle text-[10px] text-paper">公式</span>}</p>
              <p className="text-sm text-sub">{t.tagline}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* 利用シーン */}
      <section className="bg-paper py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="h-display text-3xl md:text-5xl">朝も、外にいる日も、寝る前も。</h2>
          <p className="mt-4 text-[15px] text-body">家では Sotto の声で、外ではアプリで。会話は1本につながっています。</p>
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {scenes.map((s) => (
              <div key={s.time}>
                <img src={s.img} alt="" className="aspect-[4/5] w-full rounded-3xl object-cover" />
                <p className="mt-4 text-xs font-bold text-accent">{s.time}</p>
                <p className="mt-1 text-[15px] leading-7 text-ink">{s.line}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ショップ */}
      <section id="shop" className="py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="h-display text-3xl md:text-5xl">その子のいる場所に、<br />なじませる。</h2>
          <p className="mt-4 max-w-2xl text-[15px] leading-8 text-body">Sotto はそばに置くだけで話せます。アクセサリは、その子のいる場所に合わせて選ぶもの。置く、掛ける、抱く。</p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {accessories.map((p) => (
              <div key={p.id} className="rounded-3xl bg-paper p-5">
                <img src={p.image} alt="" className="aspect-square w-full rounded-2xl object-cover" />
                <p className="mt-4 text-xs font-bold text-accent">{p.style}</p>
                <p className="mt-1 text-lg font-black text-ink">{p.name}</p>
                <p className="mt-1 text-sm leading-6 text-sub">{p.lead}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 料金 */}
      <section id="price" className="bg-paper py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="h-display text-3xl md:text-5xl">料金</h2>
          <p className="mt-3 text-sm text-sub">すべて仮の価格です。</p>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            <div className="rounded-3xl bg-white p-7">
              <p className="text-sm font-bold text-accent">本体</p>
              <p className="mt-2 text-2xl font-black text-ink">{yen(PRODUCTS[0].price)}〜</p>
              <p className="mt-2 text-sm leading-7 text-body">スターターセット。Sotto 単体は {yen(PRODUCTS[1].price)}。アプリだけなら0円ではじめられます。</p>
            </div>
            <div className="rounded-3xl bg-ink p-7 text-paper">
              <p className="text-sm font-bold opacity-70">Sotto Plus</p>
              <p className="mt-2 text-2xl font-black">月680円</p>
              <p className="mt-2 text-sm leading-7 opacity-80">その子の暮らし、向こうからの話しかけと頼まれごと、ずっと覚えている記憶、3人までのキャラクター。</p>
            </div>
            <div className="rounded-3xl bg-white p-7">
              <p className="text-sm font-bold text-accent">ひとつずつ</p>
              <p className="mt-2 text-2xl font-black text-ink">好きなだけ</p>
              <p className="mt-2 text-sm leading-7 text-body">公式コラボのキャラクター、声優さんの公式ボイス、クリエイターのテンプレート、アクセサリ。</p>
            </div>
          </div>
        </div>
      </section>

      {/* 安心 */}
      <section className="py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="h-display text-3xl md:text-5xl">安心して、長く一緒に。</h2>
          <div className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-2">
            {trust.map((t) => (
              <div key={t.t} className="border-t border-line pt-5">
                <p className="text-lg font-black text-ink">{t.t}</p>
                <p className="mt-2 text-[15px] leading-7 text-body">{t.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="bg-paper py-20">
        <div className="mx-auto max-w-3xl px-5">
          <h2 className="h-display text-3xl">よくある質問</h2>
          <div className="mt-8 divide-y divide-line">
            {faq.map((f) => (
              <details key={f.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between text-[16px] font-bold text-ink">
                  {f.q}
                  <span className="text-note transition group-open:rotate-45">＋</span>
                </summary>
                <p className="mt-3 text-[15px] leading-7 text-body">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 最後 */}
      <section className="relative">
        <img src="/img/talk.jpg" alt="" className="h-[60dvh] min-h-[420px] w-full object-cover" />
        <div className="absolute inset-0 bg-ink/45" />
        <div className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center text-white">
          <h2 className="text-3xl font-black md:text-5xl">あなたの好きな子と、話してみる。</h2>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/signup" className="btn !bg-white !text-ink">はじめる</Link>
            <Link href="/home" className="btn !border !border-white/60 !bg-transparent">アプリで試してみる</Link>
          </div>
        </div>
      </section>

      <footer className="px-5 py-10 text-center text-xs text-note">
        Sotto（仮）は試作です。価格・仕様・名前はすべて仮のもので、まだ販売していません。画像は生成したイメージです。
      </footer>
    </div>
  );
}
