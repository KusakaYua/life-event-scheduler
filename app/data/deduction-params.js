// 天引き概算の前提（料率・控除額・閾値）。式は js/deduction.js、ここは「年度で変わる値」だけ。
// 値ごとに「適用年」「出典」「確認の状態」を持たせ、画面（詳細ページ）にそのまま出せる形にしている。
//
// ■ 方針
//   - 一次情報で確かめた値は review: 'ok'。読めなかった・置いた値は 'unverified' とし、理由を note に書く
//   - 制度は「今の制度のまま」将来も続くとして計算する（将来の改正は見込まない）。適用年が切り替わることが
//     決まっている値（基礎控除の令和10年分以後など）は years で持つ
//   - 値を変えたら asOf と出典も直し、tests/deduction.test.js の期待値も直す

const src = (label, url) => ({ label, url });

export const DEDUCTION_META = { asOf: '2026-12-06' };

// ───── 所得税 ─────

// 給与所得控除。[収入の上限(以下), 率, 加算額]。控除額 = 収入 × 率 + 加算額（率0は定額）
export const SALARY_DEDUCTION = {
  label: '給与所得控除', years: '令和8年分・令和9年分',
  rows: [
    [2_200_000, 0, 740_000],
    [3_600_000, 0.3, 80_000],
    [6_600_000, 0.2, 440_000],
    [8_500_000, 0.1, 1_100_000],
    [Infinity, 0, 1_950_000],
  ],
  source: src('国税庁 No.1410 給与所得控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1410.htm'),
  review: 'ok',
  note: '令和8・9年分の表（最低保障74万円）を令和10年分以後にも使っている。令和10年分以後の最低保障額（69万円）の表は未反映。住民税も同じ表で計算している（住民税側の適用は未照合）',
};

// 基礎控除（所得税）。[合計所得の上限(以下), 控除額]。適用年で表が変わる
export const BASIC_DEDUCTION = {
  label: '基礎控除（所得税）', years: '令和8年分〜（年で表が変わる）',
  byYear: [
    { from: 2026, to: 2027, years: '令和8年分・令和9年分', rows: [
      [4_890_000, 1_040_000], [6_550_000, 670_000], [23_500_000, 620_000],
      [24_000_000, 480_000], [24_500_000, 320_000], [25_000_000, 160_000], [Infinity, 0]] },
    { from: 2028, to: Infinity, years: '令和10年分以後', rows: [
      [1_320_000, 990_000], [23_500_000, 620_000],
      [24_000_000, 480_000], [24_500_000, 320_000], [25_000_000, 160_000], [Infinity, 0]] },
  ],
  source: src('国税庁 No.1199 基礎控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1199.htm'),
  review: 'ok',
  note: '表の結合セル（rowspan）を読み取って年ごとに並べ直した',
};

// 所得税の速算表。[課税所得の上限(未満), 税率, 控除額]
export const INCOME_TAX_TABLE = {
  label: '所得税の税率（速算表）', years: '令和8年分（現行）',
  rows: [
    [1_950_000, 0.05, 0],
    [3_300_000, 0.10, 97_500],
    [6_950_000, 0.20, 427_500],
    [9_000_000, 0.23, 636_000],
    [18_000_000, 0.33, 1_536_000],
    [40_000_000, 0.40, 2_796_000],
    [Infinity, 0.45, 4_796_000],
  ],
  source: src('国税庁 No.2260 所得税の税率', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/2260.htm'),
  review: 'ok',
};

export const RECONSTRUCTION_TAX = {
  label: '復興特別所得税', rate: 0.021, years: '令和8年分（令和9年以後も同じ率で計算）',
  source: INCOME_TAX_TABLE.source,
  review: 'unverified',
  note: '令和8年分は2.1%（確認済み）。令和8年度改正で令和9年以後の率が変わるが、改正後の率は未照合のため2.1%のまま計算している',
};

// 配偶者控除（一般の控除対象配偶者）。[本人の合計所得の上限(以下), 所得税の控除額, 住民税の控除額]
export const SPOUSE_DEDUCTION = {
  label: '配偶者控除', years: '令和8年分',
  rows: [[9_000_000, 380_000, 330_000], [9_500_000, 260_000, 220_000], [10_000_000, 130_000, 110_000], [Infinity, 0, 0]],
  source: src('国税庁 No.1191 配偶者控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1191.htm'),
  review: 'unverified',
  note: '所得税の額（38・26・13万円）と配偶者の所得要件（合計所得62万円以下）は確認済み。住民税の33万円は総務省のページで確認、22・11万円は未照合。配偶者特別控除・老人控除対象配偶者は詳細ツール側',
};

// 扶養控除（一般の控除対象扶養親族・16歳以上）。1人あたり
export const DEPENDENT_DEDUCTION = {
  label: '扶養控除（一般）', incomeTax: 380_000, residentTax: 330_000, years: '令和8年分',
  source: src('国税庁 No.1180 扶養控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1180.htm'),
  review: 'unverified',
  note: '所得税の38万円は確認済み。住民税の33万円は未照合。特定扶養・老人扶養などの区分は詳細ツール側',
};

// 公的年金等控除（公的年金等以外の合計所得1,000万円以下の場合）。[収入の上限(未満), 率, 加算額]
export const PENSION_DEDUCTION = {
  label: '公的年金等控除',
  over65: [[3_300_000, 0, 1_100_000], [4_100_000, 0.25, 275_000], [7_700_000, 0.15, 685_000], [10_000_000, 0.05, 1_455_000], [Infinity, 0, 1_955_000]],
  under65: [[1_300_000, 0, 600_000], [4_100_000, 0.25, 275_000], [7_700_000, 0.15, 685_000], [10_000_000, 0.05, 1_455_000], [Infinity, 0, 1_955_000]],
  years: '令和2年分以後',
  source: src('国税庁 No.1600 公的年金等の課税関係', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1600.htm'),
  review: 'unverified',
  note: '表は画像で読めず未照合。ページの計算例（65歳以上・収入350万円 → 所得235万円）とは合う',
};

// ───── 住民税 ─────
export const RESIDENT_TAX = {
  label: '個人住民税', rate: 0.10, basic: 430_000, perCapita: 5_000,
  years: '現行（同年の天引きとして概算）',
  source: src('総務省 個人住民税', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/150790_06.html'),
  review: 'ok',
  note: '所得割10%・基礎控除43万円・均等割4,000円＋森林環境税1,000円。実際は前年所得をもとに翌年に課税される。調整控除・非課税限度額・自治体ごとの税率の違いは見込まない',
};

// ───── 社会保険（主業の給与。協会けんぽ・厚生年金・雇用保険） ─────

// 協会けんぽの健康保険料率（令和8年3月分から）。%
export const KENPO_RATES = {
  北海道: 10.28, 青森: 9.85, 岩手: 9.51, 宮城: 10.10, 秋田: 10.01, 山形: 9.75, 福島: 9.50, 茨城: 9.52, 栃木: 9.82,
  群馬: 9.68, 埼玉: 9.67, 千葉: 9.73, 東京: 9.85, 神奈川: 9.92, 新潟: 9.21, 富山: 9.59, 石川: 9.70, 福井: 9.71,
  山梨: 9.55, 長野: 9.63, 岐阜: 9.80, 静岡: 9.61, 愛知: 9.93, 三重: 9.77, 滋賀: 9.88, 京都: 9.89, 大阪: 10.13,
  兵庫: 10.12, 奈良: 9.91, 和歌山: 10.06, 鳥取: 9.86, 島根: 9.94, 岡山: 10.05, 広島: 9.78, 山口: 10.15,
  徳島: 10.24, 香川: 10.02, 愛媛: 9.98, 高知: 10.05, 福岡: 10.11, 佐賀: 10.55, 長崎: 10.06, 熊本: 10.08,
  大分: 10.08, 宮崎: 9.77, 鹿児島: 10.13, 沖縄: 9.44,
};
export const PREFECTURES = Object.keys(KENPO_RATES);
// 都道府県を選ばないときの標準前提：47都道府県の料率の単純平均（小数第2位で四捨五入）
export const KENPO_STANDARD_RATE = Math.round(Object.values(KENPO_RATES).reduce((a, b) => a + b, 0) / PREFECTURES.length * 100) / 100;

export const SOCIAL_INSURANCE = {
  health: {
    label: '健康保険料率（協会けんぽ）', years: '令和8年度（令和8年3月分から）',
    source: src('協会けんぽ 令和8年度 都道府県単位保険料率', 'https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/rate_prefectures/r08'),
    review: 'ok',
    note: `都道府県を選ばないときは47都道府県の単純平均（${KENPO_STANDARD_RATE}%）で計算する。協会けんぽの公表する平均保険料率ではない`,
  },
  care: {
    label: '介護保険料率（40〜64歳）', rate: 0.0162, years: '令和8年度（令和8年3月分から）',
    source: src('協会けんぽ 介護保険料率', 'https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/002'),
    review: 'ok', note: '年齢はその年の12月31日時点で判定する（実際は40歳になる月から）',
  },
  childSupport: {
    label: '子ども・子育て支援金率', rate: 0.0023, years: '令和8年4月分から',
    source: src('協会けんぽ 子ども・子育て支援金率', 'https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/003'),
    review: 'ok', note: '令和9年度以後の率の引上げは見込まない',
  },
  pension: {
    label: '厚生年金保険料率', rate: 0.183, monthlyCap: 650_000, years: '平成29年9月から固定',
    source: src('日本年金機構 厚生年金保険料額表', 'https://www.nenkin.go.jp/service/kounen/hokenryo/ryogaku/ryogakuhyo/'),
    review: 'ok', note: '標準報酬月額の上限65万円（年収÷12 で判定し、賞与の扱いは見込まない）',
  },
  employment: {
    label: '雇用保険料率（労働者負担・一般の事業）', rate: 0.005, years: '令和8年度',
    source: src('厚生労働省 令和8年度の雇用保険料率（PDF）', 'https://www.mhlw.go.jp/content/001692566.pdf'),
    review: 'ok',
  },
  employeeShare: {
    label: '本人負担の割合（健康保険・介護・支援金・厚生年金）', rate: 0.5, years: '現行',
    source: null,
    review: 'unverified', note: '労使折半として本人負担を2分の1にしている（法令の条文は未照合）',
  },
};

// ───── 国民健康保険・国民年金（支出側に入れる） ─────

// 国保は自治体ごとに料率が違うため、標準前提として「置いた値」。詳細ページで入力額に差し替える前提
export const NHI_STANDARD = {
  label: '国民健康保険料（標準前提）',
  basic: 430_000,            // 所得割の基準：合計所得 − 43万円
  incomeRate: 0.10,          // 所得割（医療分＋後期高齢者支援金分）
  perCapita: 50_000,         // 均等割（医療分＋支援金分）1人あたり
  cap: 920_000,              // 上限（医療分＋支援金分）
  careIncomeRate: 0.02,      // 介護分の所得割（40〜64歳）
  carePerCapita: 16_000,     // 介護分の均等割
  careCap: 170_000,          // 介護分の上限
  years: '置いた値',
  source: null,
  review: 'unverified',
  note: '自治体で料率・均等割・平等割が違うため、全国共通の値はない。ここでは控えめ（高め）の目安として置いた。軽減（7・5・2割）、平等割、子どもの均等割、子ども・子育て支援金分、75歳以上の後期高齢者医療は見込まない',
};

export const NATIONAL_PENSION = {
  label: '国民年金保険料', monthly: 17_920, years: '令和8年度',
  source: src('日本年金機構 国民年金保険料', 'https://www.nenkin.go.jp/service/kokunen/hokenryo/hokenryo.html'),
  review: 'ok', note: '20〜59歳で会社の厚生年金に入っていない人（第3号被保険者を除く）。将来の改定は見込まない',
};

// 配偶者の社会保険の扶養に入れる収入の目安（年収）。これ未満なら国保・国民年金を払わない（第3号）とする
export const DEPENDENT_INCOME_LIMIT = {
  label: '社会保険の扶養の収入要件（目安）', amount: 1_300_000, years: '現行',
  source: null, review: 'unverified',
  note: '年収130万円未満を目安にした（条文・通知は未照合。60歳以上などの例外は見込まない）',
};

// 画面（詳細ページ・前提欄）で一覧にするための並び
export const DEDUCTION_PARAMS = [
  SALARY_DEDUCTION, BASIC_DEDUCTION, INCOME_TAX_TABLE, RECONSTRUCTION_TAX, SPOUSE_DEDUCTION, DEPENDENT_DEDUCTION,
  PENSION_DEDUCTION, RESIDENT_TAX,
  SOCIAL_INSURANCE.health, SOCIAL_INSURANCE.care, SOCIAL_INSURANCE.childSupport, SOCIAL_INSURANCE.pension,
  SOCIAL_INSURANCE.employment, SOCIAL_INSURANCE.employeeShare,
  NHI_STANDARD, NATIONAL_PENSION, DEPENDENT_INCOME_LIMIT,
];
