// 初回診断の質問（データ）。答えの value は data/templates.js の when 条件と同じキー・値を使う。
// 質問を増やすときは、ここに足してテンプレート側の when で参照するだけでよい。

export const QUESTIONS = [
  { key: 'car', label: '車を持っていますか', options: [{ value: true, label: 'ある' }, { value: false, label: 'ない' }] },
  // 車がなくても免許の更新・住所変更は要るため、車とは別に聞く
  { key: 'license', label: '運転免許を持っていますか', options: [{ value: true, label: 'ある' }, { value: false, label: 'ない' }] },
  { key: 'housing', label: '住まいは', options: [
    { value: 'rent', label: '賃貸' }, { value: 'own', label: '持ち家' }, { value: 'family', label: '実家' }] },
  { key: 'work', label: 'お仕事は', options: [
    { value: 'employee', label: '会社員・公務員' }, { value: 'self', label: '個人事業・フリーランス' }] },
  { key: 'furusato', label: 'ふるさと納税をしますか', options: [{ value: true, label: 'する' }, { value: false, label: 'しない' }] },
  { key: 'insurance', label: '年払いの保険がありますか', options: [{ value: true, label: 'ある' }, { value: false, label: 'ない' }] },
  // 年収帯はv1では計算に使っていない（ふるさと納税の目安表示で使う予定）。端末の外には送らない
  { key: 'income', label: '年収帯（ざっくり）', optional: true,
    note: 'いまは保存だけで、計算には使っていません。ふるさと納税の目安を出すときに使う予定です。', options: [
    { value: 'u300', label: '300万円未満' }, { value: '300-500', label: '300〜500万円' },
    { value: '500-800', label: '500〜800万円' }, { value: 'o800', label: '800万円以上' }] },
  { key: 'jobchange', label: '近いうちに転職の予定は', eventKey: 'jobchange', eventLabel: '退職日（未定なら空欄）', options: [
    { value: true, label: 'ある' }, { value: false, label: 'ない' }] },
  { key: 'move', label: '近いうちに引っ越しの予定は', eventKey: 'move', eventLabel: '引っ越し日（未定なら空欄）', options: [
    { value: true, label: 'ある' }, { value: false, label: 'ない' }] },
];
