/**
 * キャラが暮らす世界の設定（仮置き）。
 * 世界とキャラは別に持つ。あとから別のユーザーのキャラや、新しく迎えたキャラを
 * 同じ世界の住人として足せるようにするため。
 */
export type WorldSetting = {
  /** 世界の説明。キャラの台本と、生活を進める指示の両方に入る */
  description: string;
  /** 世界の中の場所 */
  places: string[];
  /** 世界のきまり（矛盾させないための前提） */
  rules: string[];
};

export type World = { id: string; name: string; setting: WorldSetting; time_offset_minutes: number };

export const WORLDS: Array<{ id: string; name: string; residents: string[]; setting: WorldSetting }> = [
  {
    id: "hidamari",
    name: "ひだまりの丘",
    residents: ["haru"],
    setting: {
      description:
        "小さな丘の上に家が一軒だけある、静かな世界。丘のふもとには森と小川があり、遠くに海が見える。季節と天気は、相手（ユーザー）の世界と同じように巡る。",
      places: ["丘の上の家（台所、本棚のある居間、屋根裏）", "家の前の小さな畑", "森の入り口", "小川", "海が見える岬", "丘のてっぺんの大きな木"],
      rules: [
        "この世界の住人は、今のところあなた一人だけ。ほかの人はいない（いつか誰か来るかもしれない）",
        "鳥やリス、虫などの小さな生き物はいる。話はできない",
        "道具や食べ物は、家にあるものと畑・森・小川でとれるもので暮らしている",
        "家には「声の窓」があり、この世界の外にいる相手と話せる。窓の仕組みはあなたにもよく分からない",
        "魔法や超能力はない",
      ],
    },
  },
];
