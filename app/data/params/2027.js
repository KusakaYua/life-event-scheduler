// 天引き概算の前提：2027年（令和9年）版。式は js/deduction.js・js/pension.js、ここは「この年の値」だけ。
// 2026年版を一式コピーし、公表済みの改正を下書きとして反映した。
//
// ■ 下書き（status: 'draft'）
//   AIが公表済みの値から作った下書き。未確定・未照合の値は review: 'unverified' と理由（note）を付けている。
//   年度の料率（協会けんぽ・介護・支援金・雇用保険）は例年2〜3月に公表されるので、公表後に照合して 'ok' にする。
//   照合と承認が済んだら status を 'frozen' にし、tests/params.test.js に指紋を足す。
//
// ■ scheduled（決まっている先の改正）
//   この版が最新のうちは、2028年以後の表にもこの版を使う。そのとき from の年から差し替える値を scheduled に持たせる
//   （例：基礎控除の令和10年分以後）。2028年版を作ったら、その中身に取り込んで scheduled は消す。
//
// ■ 年版の決まり（params/index.js の冒頭にも同じことを書いている）
//   - 年ごとに一式をコピーして、その年版の中だけで値を変える。項目の新設・廃止もその年版の中で行う
//   - 一次情報で確かめた値は review: 'ok'。読めなかった・置いた値は 'unverified' とし、理由を note に書く
//   - 年齢の区切り（65歳・40〜64歳・20〜59歳など）も ages に集め、計算コードに直書きしない

const src = (label, url) => ({ label, url });

export default {
  year: 2027,
  label: '2027年（令和9年）版',
  asOf: '2026-12-07',
  status: 'draft',
  items: {
    // ───── 所得税 ─────

    // 給与所得控除。[収入の上限(以下), 率, 加算額]。控除額 = 収入 × 率 + 加算額（率0は定額）
    salaryDeduction: {
      label: '給与所得控除', years: '令和9年分',
      rows: [
        [2_200_000, 0, 740_000],
        [3_600_000, 0.3, 80_000],
        [6_600_000, 0.2, 440_000],
        [8_500_000, 0.1, 1_100_000],
        [Infinity, 0, 1_950_000],
      ],
      source: src('国税庁 No.1410 給与所得控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1410.htm'),
      review: 'ok',
      note: '令和8・9年分の表（最低保障74万円）。令和10年分以後の最低保障額（69万円）の表は未反映。住民税も同じ表で計算している（住民税側の適用は未照合）',
    },

    // 基礎控除（所得税）。[合計所得の上限(以下), 控除額]
    basicDeduction: {
      label: '基礎控除（所得税）', years: '令和9年分',
      rows: [
        [4_890_000, 1_040_000], [6_550_000, 670_000], [23_500_000, 620_000],
        [24_000_000, 480_000], [24_500_000, 320_000], [25_000_000, 160_000], [Infinity, 0]],
      source: src('国税庁 No.1199 基礎控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1199.htm'),
      review: 'ok',
      note: '令和8・9年分の表。令和10年分以後は scheduled の表に切り替わる',
      scheduled: [
        { from: 2028, years: '令和10年分以後', rows: [
          [1_320_000, 990_000], [23_500_000, 620_000],
          [24_000_000, 480_000], [24_500_000, 320_000], [25_000_000, 160_000], [Infinity, 0]] },
      ],
    },

    // 所得税の速算表。[課税所得の上限(未満), 税率, 控除額]
    incomeTaxTable: {
      label: '所得税の税率（速算表）', years: '令和9年分',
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
    },

    // 所得税額に上乗せする税（付加税）。surtax: true の項目の率を足して計算する
    reconstructionTax: {
      label: '復興特別所得税', surtax: true, rate: 0.011, years: '令和9年分〜令和29年分',
      source: src('財務省 令和8年度税制改正の大綱（防衛力強化に係る財源確保のための税制措置）', 'https://www.mof.go.jp/tax_policy/tax_reform/outline/fy2026/08taikou_06.htm'),
      review: 'unverified',
      note: '令和8年度改正で令和9年分から2.1%→1.1%に下がり、期間が令和29年分まで延びる（同時に防衛特別所得税1%を新設、合計2.1%は同じ）。財務省の改正の大綱で確認、国税庁の個別ページとの照合は未',
      scheduled: [{ from: 2048, removed: true }], // 令和29年（2047年）分まで
    },

    // 令和9年分から新設（2026年版には無い項目。無い年は0として計算する）
    defenseTax: {
      label: '防衛特別所得税', surtax: true, rate: 0.01, years: '令和9年分から（当分の間）',
      source: src('財務省 令和8年度税制改正の大綱（防衛力強化に係る財源確保のための税制措置）', 'https://www.mof.go.jp/tax_policy/tax_reform/outline/fy2026/08taikou_06.htm'),
      review: 'unverified',
      note: '所得税額の1%。改正の大綱で確認。国税庁の個別ページ・法令との照合は未',
    },

    // 配偶者控除（一般の控除対象配偶者）。[本人の合計所得の上限(以下), 所得税の控除額, 住民税の控除額]
    spouseDeduction: {
      label: '配偶者控除', years: '令和9年分',
      rows: [[9_000_000, 380_000, 330_000], [9_500_000, 260_000, 220_000], [10_000_000, 130_000, 110_000], [Infinity, 0, 0]],
      source: src('国税庁 No.1191 配偶者控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1191.htm'),
      review: 'unverified',
      note: '所得税の額（38・26・13万円）と配偶者の所得要件（合計所得62万円以下）は確認済み。住民税の33万円は総務省のページで確認、22・11万円は未照合。配偶者特別控除・老人控除対象配偶者は詳細ツール側',
    },

    // 扶養控除（一般の控除対象扶養親族・16歳以上）。1人あたり
    dependentDeduction: {
      label: '扶養控除（一般）', incomeTax: 380_000, residentTax: 330_000, years: '令和9年分',
      source: src('国税庁 No.1180 扶養控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1180.htm'),
      review: 'unverified',
      note: '所得税の38万円は確認済み。住民税の33万円は未照合。特定扶養・老人扶養などの区分は詳細ツール側',
    },

    // 公的年金等控除（公的年金等以外の合計所得1,000万円以下の場合）。[収入の上限(未満), 率, 加算額]
    // 65歳以上かどうかの区切りは ages.pensionDeductionElderly
    pensionDeduction: {
      label: '公的年金等控除',
      over65: [[3_300_000, 0, 1_100_000], [4_100_000, 0.25, 275_000], [7_700_000, 0.15, 685_000], [10_000_000, 0.05, 1_455_000], [Infinity, 0, 1_955_000]],
      under65: [[1_300_000, 0, 600_000], [4_100_000, 0.25, 275_000], [7_700_000, 0.15, 685_000], [10_000_000, 0.05, 1_455_000], [Infinity, 0, 1_955_000]],
      years: '令和2年分以後',
      source: src('国税庁 No.1600 公的年金等の課税関係', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1600.htm'),
      review: 'unverified',
      note: '表は画像で読めず未照合。ページの計算例（65歳以上・収入350万円 → 所得235万円）とは合う',
    },

    // ───── 住民税 ─────
    residentTax: {
      label: '個人住民税', rate: 0.10, basic: 430_000, perCapita: 5_000,
      years: '現行（同年の天引きとして概算）',
      source: src('総務省 個人住民税', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/150790_06.html'),
      review: 'ok',
      note: '所得割10%・基礎控除43万円・均等割4,000円＋森林環境税1,000円。実際は前年所得をもとに翌年に課税される。調整控除・非課税限度額・自治体ごとの税率の違いは見込まない',
    },

    // ───── 社会保険（主業の給与。協会けんぽ・厚生年金・雇用保険） ─────

    // 協会けんぽの健康保険料率。rates は %。選ばないときの標準前提は params/index.js で47都道府県の単純平均を出す
    health: {
      label: '健康保険料率（協会けんぽ）', years: '令和9年度（未公表・令和8年度の率を仮置き）',
      rates: {
        北海道: 10.28, 青森: 9.85, 岩手: 9.51, 宮城: 10.10, 秋田: 10.01, 山形: 9.75, 福島: 9.50, 茨城: 9.52, 栃木: 9.82,
        群馬: 9.68, 埼玉: 9.67, 千葉: 9.73, 東京: 9.85, 神奈川: 9.92, 新潟: 9.21, 富山: 9.59, 石川: 9.70, 福井: 9.71,
        山梨: 9.55, 長野: 9.63, 岐阜: 9.80, 静岡: 9.61, 愛知: 9.93, 三重: 9.77, 滋賀: 9.88, 京都: 9.89, 大阪: 10.13,
        兵庫: 10.12, 奈良: 9.91, 和歌山: 10.06, 鳥取: 9.86, 島根: 9.94, 岡山: 10.05, 広島: 9.78, 山口: 10.15,
        徳島: 10.24, 香川: 10.02, 愛媛: 9.98, 高知: 10.05, 福岡: 10.11, 佐賀: 10.55, 長崎: 10.06, 熊本: 10.08,
        大分: 10.08, 宮崎: 9.77, 鹿児島: 10.13, 沖縄: 9.44,
      },
      source: src('協会けんぽ 令和8年度 都道府県単位保険料率', 'https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/rate_prefectures/r08'),
      review: 'unverified',
      note: '令和9年度の率は未公表（例年2月ごろ）。令和8年度の率をそのまま置いた。都道府県を選ばないときは47都道府県の単純平均で計算する。協会けんぽの公表する平均保険料率ではない',
    },
    care: {
      label: '介護保険料率（40〜64歳）', rate: 0.0162, years: '令和9年度（未公表・令和8年度の率を仮置き）',
      source: src('協会けんぽ 介護保険料率', 'https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/002'),
      review: 'unverified', note: '令和9年度の率は未公表。令和8年度の率をそのまま置いた。年齢の範囲は ages.careInsurance。年齢はその年の12月31日時点で判定する（実際は40歳になる月から）',
    },
    childSupport: {
      label: '子ども・子育て支援金率', rate: 0.0023, years: '令和9年度（未公表・令和8年度の率を仮置き）',
      source: src('協会けんぽ 子ども・子育て支援金率', 'https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/003'),
      review: 'unverified', note: '令和9年度の率は未公表。支援金の総額の目安は令和8年度の約6,000億円から令和9年度は約8,000億円に増えるため、率は上がる見込み。率が出るまで令和8年度の0.23%を置いた',
    },
    pension: {
      label: '厚生年金保険料率', rate: 0.183, monthlyCap: 680_000, annualCap: 7_920_000, years: '料率は平成29年9月から固定。上限は令和9年9月から68万円',
      source: src('厚生労働省 年金制度改正法（標準報酬月額の上限の段階的引上げ）', 'https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000147284_00024.html'),
      review: 'unverified',
      note: '標準報酬月額の上限は1〜8月が65万円、9月から68万円（令和7年の年金制度改正法）。annualCap＝65万円×8か月＋68万円×4か月。政令・保険料額表での照合は未。年収÷12 で判定し、賞与の扱いは見込まない',
      scheduled: [
        { from: 2028, monthlyCap: 710_000, annualCap: 8_280_000 },  // 68万円×8＋71万円×4（令和10年9月から71万円）
        { from: 2029, monthlyCap: 750_000, annualCap: 8_680_000 },  // 71万円×8＋75万円×4（令和11年9月から75万円）
        { from: 2030, monthlyCap: 750_000, annualCap: 9_000_000 },  // 75万円×12
      ],
    },
    employment: {
      label: '雇用保険料率（労働者負担・一般の事業）', rate: 0.005, years: '令和9年度（未公表・令和8年度の率を仮置き）',
      source: src('厚生労働省 令和8年度の雇用保険料率（PDF）', 'https://www.mhlw.go.jp/content/001692566.pdf'),
      review: 'unverified', note: '令和9年度の率は未公表（例年1〜3月）。令和8年度の率をそのまま置いた',
    },
    employeeShare: {
      label: '本人負担の割合（健康保険・介護・支援金・厚生年金）', rate: 0.5, years: '現行',
      source: null,
      review: 'unverified', note: '労使折半として本人負担を2分の1にしている（法令の条文は未照合）',
    },

    // ───── 国民健康保険・国民年金（支出側に入れる） ─────

    // 国保は自治体ごとに料率が違うため、標準前提として「置いた値」。詳細ページで入力額に差し替える前提
    nhi: {
      label: '国民健康保険料（標準前提）',
      basic: 430_000,            // 所得割の基準：合計所得 − 43万円
      incomeRate: 0.10,          // 所得割（医療分＋後期高齢者支援金分）
      perCapita: 50_000,         // 均等割（医療分＋支援金分）1人あたり
      cap: 920_000,              // 上限（医療分＋支援金分）
      careIncomeRate: 0.02,      // 介護分の所得割（年齢の範囲は ages.careInsurance）
      carePerCapita: 16_000,     // 介護分の均等割
      careCap: 170_000,          // 介護分の上限
      years: '置いた値',
      source: null,
      review: 'unverified',
      note: '自治体で料率・均等割・平等割が違うため、全国共通の値はない。ここでは控えめ（高め）の目安として置いた。軽減（7・5・2割）、平等割、子どもの均等割、子ども・子育て支援金分、75歳以上の後期高齢者医療は見込まない',
    },

    nationalPension: {
      label: '国民年金保険料', monthly: 18_290, years: '令和9年度',
      source: src('厚生労働省 令和8年度の年金額改定・国民年金保険料額', 'https://www.mhlw.go.jp/stf/houdou/0000190457_00019.html'),
      review: 'unverified', note: '令和9年度は月18,290円（自治体の案内で確認。厚生労働省・日本年金機構のページとの照合は未）。1〜3月は令和8年度の17,920円だが、年の途中の切り替えは見込まない。年齢の範囲は ages.nationalPension。会社の厚生年金に入っていない人（第3号被保険者を除く）。将来の改定は見込まない',
    },

    // 配偶者の社会保険の扶養に入れる収入の目安（年収）。これ未満なら国保・国民年金を払わない（第3号）とする
    dependentIncomeLimit: {
      label: '社会保険の扶養の収入要件（目安）', amount: 1_300_000, years: '現行',
      source: null, review: 'unverified',
      note: '年収130万円未満を目安にした（条文・通知は未照合。60歳以上などの例外は見込まない）',
    },

    // ───── 年齢の区切り（計算コードに直書きしない） ─────
    ages: {
      label: '年齢の区切り', years: '現行',
      pensionDeductionElderly: 65,          // 公的年金等控除の「65歳以上」の表を使う年齢
      careInsurance: { from: 40, to: 64 },  // 介護保険料（第2号被保険者）を健康保険・国保といっしょに払う年齢
      nationalPension: { from: 20, to: 59 },// 国民年金の第1号被保険者として保険料を払う年齢
      source: src('日本年金機構 国民年金の加入対象', 'https://www.nenkin.go.jp/service/kokunen/kanyu/20140710.html'),
      review: 'unverified',
      note: '年齢はその年の12月31日時点で判定する（実際は誕生日・誕生月で切り替わる）。介護・公的年金等控除の区切りは各項目の出典による。加入対象ページとの照合は未',
    },

    // ───── 年金の受給開始時期（繰上げ・繰下げ） ─────
    // 65歳時点の見込額 × (1 + 増減率)。増減率 = (受給開始の月 − 65歳の月) × 月あたりの率
    pensionTiming: {
      label: '年金の繰上げ・繰下げ（増減率）', years: '令和4年4月から',
      baseAge: 65,                 // 増減のない受給開始年齢
      earliestAge: 60,             // 繰上げできる最も早い年齢
      latestAge: 75,               // 繰下げできる最も遅い年齢
      earlyRatePerMonth: 0.004,    // 繰上げ：1か月あたりの減額率
      lateRatePerMonth: 0.007,     // 繰下げ：1か月あたりの増額率
      // 生まれた日による経過措置。bornBefore より前に生まれた人はこちらの値を使う
      earlyOld: { bornBefore: '1962-04-02', ratePerMonth: 0.005 },
      latestOld: { bornBefore: '1952-04-02', age: 70 },
      source: src('日本年金機構 年金の繰下げ受給', 'https://www.nenkin.go.jp/service/jukyu/roureinenkin/kuriage-kurisage/20140421-02.html'),
      review: 'unverified',
      note: '繰上げ0.4%・繰下げ0.7%（1か月あたり）、60〜75歳の範囲。経過措置（昭和37年4月1日以前生まれは繰上げ0.5%、昭和27年4月1日以前生まれは繰下げ70歳まで）。出典ページとの照合は未。受給開始は年齢（年）単位で計算し、加給年金・在職老齢年金・振替加算は見込まない',
    },
  },
};
