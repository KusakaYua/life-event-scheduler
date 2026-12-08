// 初回診断と「定期払いの確認」の質問（データ）。short は設定の答えの一覧で使う短い見出し。答えの value は data/templates.js の when 条件と同じキー・値を使う。
// 質問を増やすときは、ここに足してテンプレート側の when で参照するだけでよい。
//
// ■ 方針（早くホームに着けるように）
//   - 初回診断（QUESTIONS）は、リストの骨組みが決まる最小限だけ聞く（お仕事・住まい）
//   - 車・免許・ふるさと納税・保険・転職・引っ越し・年収帯は、診断では聞かない。ホームの「定期払いの確認」で
//     1問ずつ聞く（PAYMENT_CHECKS）。「資産の登録」ではなく「この支払いはありますか」という聞き方にする
//   - 金額は任意。帯（幅）で選んでも、円で入れてもよい。入れた額は該当する項目（templateId）の金額になる

// 初回診断：最小限
export const QUESTIONS = [
  { key: 'work', short: 'お仕事', label: 'お仕事は', options: [
    { value: 'employee', label: '会社員・公務員' }, { value: 'self', label: '個人事業・フリーランス' }] },
  { key: 'housing', short: '住まい', label: '住まいは', options: [
    { value: 'rent', label: '賃貸' }, { value: 'own', label: '持ち家' }, { value: 'family', label: '実家' }] },
];

const YES_NO = [{ value: true, label: 'ある' }, { value: false, label: 'ない' }];

// 定期払いの確認：診断のあと、ホームで1問ずつ（あとで答えてもよい）
//   count  ：「ある」のとき続けて聞く数（車の台数）。profile[count.key] に入る
//   amount ：「ある」のとき続けて聞く金額（任意）。帯の rep か円の入力を settings[templateId].amount に入れる
//            perUnit: true なら帯は1台あたりで、台数をかけて入れる
//   eventKey：「ある」のとき続けて聞く日付（任意）。profile.eventDates[eventKey] に入る
export const PAYMENT_CHECKS = [
  { key: 'car', short: '車・バイク', label: '車・バイクの税金や車検の支払いはありますか', options: YES_NO,
    count: { key: 'carCount', label: '何台分ですか', options: [{ value: 1, label: '1台' }, { value: 2, label: '2台' }, { value: 3, label: '3台以上' }] },
    amount: { templateId: 'car-tax', label: '自動車税の年額（1台あたり・任意）', perUnit: true, bands: [
      { value: 'kei', label: '軽自動車（1万円前後）', rep: 10_800 },
      { value: 'u1500', label: '〜1,500cc（3万円前後）', rep: 30_500 },
      { value: 'u2500', label: '1,500〜2,500cc（4万円前後）', rep: 43_500 },
      { value: 'o2500', label: '2,500cc超（5万円以上）', rep: 57_000 }],
      note: '2019年10月以後に登録した自家用乗用車の税額の目安。正確な額は5月に届く納税通知書で直せます' } },
  { key: 'license', short: '運転免許', label: '運転免許の更新はありますか', options: YES_NO },
  { key: 'furusato', short: 'ふるさと納税', label: 'ふるさと納税の支払いはありますか', options: [{ value: true, label: 'する' }, { value: false, label: 'しない' }] },
  { key: 'insurance', short: '年払いの保険', label: '年に1回払う保険料はありますか', options: YES_NO,
    note: '生命保険・医療保険・火災保険などを年払いにしている場合',
    amount: { templateId: 'insurance-annual', label: '年払いの保険料（合計・任意）', bands: [
      { value: 'u3', label: '3万円未満', rep: 20_000 },
      { value: '3-10', label: '3〜10万円', rep: 65_000 },
      { value: '10-30', label: '10〜30万円', rep: 200_000 },
      { value: 'o30', label: '30万円以上', rep: 300_000 }] } },
  { key: 'jobchange', short: '転職の予定', label: '近いうちに転職の予定はありますか', options: YES_NO,
    note: '退職・入社のときの保険・年金・住民税の手続きを足します',
    eventKey: 'jobchange', eventLabel: '退職日（未定なら空欄）' },
  { key: 'move', short: '引っ越しの予定', label: '近いうちに引っ越しの予定はありますか', options: YES_NO,
    note: '住所変更・敷金精算などの手続きを足します',
    eventKey: 'move', eventLabel: '引っ越し日（未定なら空欄）' },
  // 年収帯は簡易ライフプラン表の初期値に使う（表の側で変えられる）。端末の外には送らない
  { key: 'income', short: '年収帯', label: '年収帯（ざっくり）', optional: true,
    note: 'ライフプラン表の見通し（目安）の初期値に使います。この端末の中だけに保存し、外には送りません。', options: [
    { value: 'u300', label: '300万円未満' }, { value: '300-500', label: '300〜500万円' },
    { value: '500-800', label: '500〜800万円' }, { value: 'o800', label: '800万円以上' }] },
];

// 設定の「答えの一覧」・テンプレートの整合チェック用（診断＋定期払いの確認）
export const ALL_QUESTIONS = [...QUESTIONS, ...PAYMENT_CHECKS];
