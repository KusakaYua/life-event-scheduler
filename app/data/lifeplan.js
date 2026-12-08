// 簡易ライフプラン表の前提（データ）。集計の式は js/lifeplan.js、天引き（税・社会保険料）・年金の増減率の値は data/params/（年版）。
// ここは「年度・判断で変わる値」のうち、物価・賃金などの見通しと、入力の帯（幅）だけ。
// 画面にはこの値・根拠・出典をそのまま出す（前提の可視化）。値を変えたら asOf と根拠も直す。
//
// ■ 方針
//   - 機械計算のみ（AIは使わない）。結果は「目安」として出す
//   - 一次情報で確かめられた値だけを「出典」に書く。置いた値（判断）は「置き方」として理由を書く
//   - 迷ったら利用者に不利にならない側（収入は少なめ・支出は多めになる側）に置く
//   - 前提の細かい調整・複数シナリオは有料側（いまは「準備中」）。無料版は固定値

import { paramsFor, LATEST_PARAM_YEAR } from './params/index.js';

const src = (label, url) => ({ label, url });

export const LIFEPLAN_META = {
  asOf: '2026-12-06',
  horizonAge: 90,        // 本人が何歳になる年まで表を伸ばすか
  pastYears: 2,          // 左に出す過去の年数（年齢・出来事だけ。お金は計算しない）
};

// 前提（年率）。rate は小数（0.02 = 2%）
export const ASSUMPTIONS = [
  {
    key: 'inflation', label: '物価上昇率', rate: 0.02,
    appliesTo: '生活費・年1回の支払い・イベントの費用（今の値段で入れた額を毎年この率で増やす）',
    basis: '日本銀行の「物価安定の目標」（消費者物価の前年比上昇率2％）に合わせた',
    sources: [src('日本銀行 2％の「物価安定の目標」', 'https://www.boj.or.jp/mopo/outline/target.htm')],
    review: 'ok',
  },
  {
    key: 'wageGrowth', label: '賃金上昇率', rate: 0.02,
    appliesTo: '働いている間の収入（給与の額面・個人事業と副業の利益）',
    basis: '物価上昇率と同じ率に置いた（実質賃金は横ばい＝物価が上がった分だけ給料も上がる、という控えめな置き方）。将来の見通しの数字ではない',
    sources: [src('厚生労働省 財政検証（将来の経済前提は複数ケースで幅がある）', 'https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/nenkin/nenkin/zaisei-kensyo/index.html')],
    review: 'unverified', // 置いた値。財政検証の各ケースの数値は未照合
  },
  {
    key: 'savingsReturn', label: '運用利回り', rate: 0,
    appliesTo: '貯蓄残高',
    basis: '運用益は見込まない（預貯金のまま、利息も0として控えめに置いた）',
    sources: [],
    review: 'ok',
  },
  {
    key: 'pensionGrowth', label: '年金額の伸び', rate: 0,
    appliesTo: '入力した年金の見込額',
    basis: '入力した額のまま増やさない（物価が上がっても年金は同じ額＝控えめな置き方）。ねんきん定期便の65歳時点の見込額（額面）を入れる前提。受給開始年齢による増減（繰上げ・繰下げ）は別に自動で計算する',
    sources: [],
    review: 'unverified', // 置いた値
  },
];

export const ASSUMPTION = Object.fromEntries(ASSUMPTIONS.map(a => [a.key, a.rate]));

// 帯（幅）入力。rep は計算に使う代表値（円）。閉じた帯は中央、開いた帯（〜未満・以上）は rep を明示して置く。
// 代表値は画面に出す（隠さない）。正確な額への差し替えは詳細ページ側
const band = (value, label, rep) => ({ value, label, rep });

// 主業の給与（額面・税込みの年収。賞与を含む）
export const SALARY_BANDS = [
  band('u100', '100万円未満', 500_000),
  band('100-200', '100〜200万円', 1_500_000),
  band('200-300', '200〜300万円', 2_500_000),
  band('300-400', '300〜400万円', 3_500_000),
  band('400-500', '400〜500万円', 4_500_000),
  band('500-650', '500〜650万円', 5_750_000),
  band('650-800', '650〜800万円', 7_250_000),
  band('800-1000', '800〜1000万円', 9_000_000),
  band('1000-1500', '1000〜1500万円', 12_500_000),
  band('o1500', '1500万円以上', 17_500_000),
];

// 副業の給与（額面）・個人事業と副業の利益（売上−経費）。年額
export const SIDE_BANDS = [
  band('u20', '20万円未満', 100_000),
  band('20-50', '20〜50万円', 350_000),
  band('50-100', '50〜100万円', 750_000),
  band('100-200', '100〜200万円', 1_500_000),
  band('200-300', '200〜300万円', 2_500_000),
  band('300-500', '300〜500万円', 4_000_000),
  band('500-800', '500〜800万円', 6_500_000),
  band('o800', '800万円以上', 10_000_000),
];

// 収入源（年金は別に「年額（万円）＋受給開始年齢」で持つ）。
// 個人事業と副業は当面の仮区分。どちらも売上・経費ではなく「利益」で入れる
export const INCOME_KINDS = [
  { key: 'salaryMain', label: '主業給与', amountLabel: '年収（額面・税込み）', bands: SALARY_BANDS },
  { key: 'salarySide', label: '副業給与', amountLabel: '年収（額面）', bands: SIDE_BANDS },
  { key: 'business',   label: '個人事業', amountLabel: '利益（売上−経費）', bands: SIDE_BANDS },
  { key: 'sideMisc',   label: '副業（雑所得・仮）', amountLabel: '利益（売上−経費）', bands: SIDE_BANDS },
];
export const PENSION_KIND = { key: 'pension', label: '年金' };

// 診断の年収帯（data/diagnosis.js の income）→ はじめの入力の初期値。帯の下の側に寄せる（収入は少なめに置く）
export const DIAGNOSIS_INCOME_TO_BAND = { u300: '200-300', '300-500': '300-400', '500-800': '500-650', o800: '800-1000' };

export const LIVING_BANDS = [ // 毎月の生活費（家賃・ローン・月払いの保険料なども含む。年1回の支払いは含めない）
  { value: 'u15',   label: '15万円未満',   rep: 125_000 },
  { value: '15-20', label: '15〜20万円',   rep: 175_000 },
  { value: '20-25', label: '20〜25万円',   rep: 225_000 },
  { value: '25-30', label: '25〜30万円',   rep: 275_000 },
  { value: '30-40', label: '30〜40万円',   rep: 350_000 },
  { value: 'o40',   label: '40万円以上',   rep: 450_000 },
];

export const SAVINGS_BANDS = [ // 今の貯蓄（預貯金。すぐ使えるお金）
  { value: 'u100',      label: '100万円未満',     rep: 500_000 },
  { value: '100-300',   label: '100〜300万円',    rep: 2_000_000 },
  { value: '300-500',   label: '300〜500万円',    rep: 4_000_000 },
  { value: '500-1000',  label: '500〜1000万円',   rep: 7_500_000 },
  { value: '1000-2000', label: '1000〜2000万円',  rep: 15_000_000 },
  { value: 'o2000',     label: '2000万円以上',    rep: 25_000_000 },
];

export const DEFAULTS = {
  retireAge: 65,        // 退職する年齢（利用者が直せる）。高年齢者雇用確保措置は65歳まで（定年65歳の義務ではない）
  // 年金を受け取り始める年齢の既定（利用者が直せる）。増減のない年齢＝年版の pensionTiming.baseAge（65歳）
  pensionStartAge: paramsFor(LATEST_PARAM_YEAR).items.pensionTiming.baseAge,
};

export const RETIRE_SOURCE = src('厚生労働省 高年齢者雇用安定法の改正（65歳までの雇用確保措置）', 'https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/koyou_roudou/koyou/koureisha/topics/tp120903-1.html');

// 子どもの入学（生年月日から自動で置く）。小学校は学校教育法17条「満六歳に達した日の翌日以後における最初の学年の初め」。
// 年齢は誕生日の前日に満了する（年齢計算ニ関スル法律・民法143条）ため、1/1〜4/1生まれは「6歳になる年」の4月、
// 4/2〜12/31生まれはその翌年の4月に入学する。中学以降は小学校入学の6・9・12年後（標準の修業年限）
export const SCHOOL_EVENTS = [
  { key: 'elementary', label: '小学校入学', afterElementary: 0 },
  { key: 'junior',     label: '中学校入学', afterElementary: 6 },
  { key: 'high',       label: '高校入学',   afterElementary: 9 },
  { key: 'college',    label: '大学等入学', afterElementary: 12 },
];
export const SCHOOL_SOURCE = src('e-Gov法令検索 学校教育法（第17条）', 'https://laws.e-gov.go.jp/law/322AC0000000026');

// 表のカテゴリ（開閉する行）。スケジューラーのテンプレート ID の頭で振り分ける。どれにも当たらなければ「その他」
export const CATEGORIES = [
  { key: 'tax',       label: '税金・年金（登録した支払い）',     prefixes: ['tax-', 'year-end', 'resident-tax', 'consumption-tax', 'prepaid-income-tax', 'business-tax', 'nhi-', 'pension-'] },
  { key: 'furusato',  label: 'ふるさと納税',   prefixes: ['furusato-'] },
  { key: 'insurance', label: '保険',           prefixes: ['insurance-'] },
  { key: 'car',       label: '車両',           prefixes: ['car-', 'license-'] },
  { key: 'home',      label: '住まい',         prefixes: ['rent-', 'property-', 'home-'] },
  { key: 'job',       label: '転職',           prefixes: ['job-'] },
  { key: 'move',      label: '引っ越し',       prefixes: ['move-'] },
  { key: 'event',     label: 'ライフイベント', prefixes: [] }, // 表で足したイベントの費用
  { key: 'other',     label: 'その他（自分の項目）', prefixes: [] },
];

// 天引き概算・国保の概算と重なる登録項目（スケジューラー側）。二重に数えないよう、表ではこの金額を使わない。
// 実際の額に合わせたいときは、詳細ページで概算を入力額に差し替える（準備中）
export const REPLACED_BY_ESTIMATE = [
  { id: 'resident-tax-self', reason: '住民税は天引き概算で計算しているため' },
  { id: 'prepaid-income-tax', reason: '所得税は天引き概算で計算しているため' },
  { id: 'nhi-notice-self', reason: '国民健康保険料は概算（標準前提）で計算しているため' },
  { id: 'pension-prepay-self', reason: '国民年金保険料は概算で計算しているため（前納の金額を入れると二重になる）' },
];
