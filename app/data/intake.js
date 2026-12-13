// 最初の質問（入口のヒアリング）。1画面に1問ずつ出す（全部を一度に見せない）。
// 答えから「属性」（employee・car など）が立ち、テンプレートの pick がそれを満たす項目が候補（スイッチ On）になる。
// 計算は js/intake.js。候補に出す条件は data/templates.js の各項目の pick に書く。
//
// ■ 決めたこと（2026-12-13）
//   - ローンは最初には聞かない（あとで聞く）
//   - 配偶者・子どもは答えを残すだけで、候補はまだ出さない（あとでライフプラン表の家族の初期値に使う）
//   - 保険は「人の保険」だけを聞く。車の保険は車の答え、火災保険は住まいの答えから候補に出す（同じことを二度聞かない）
//   - どの質問も1つだけ選び、選んだらすぐ次へ進む（「次へ」ボタンは置かない）。
//     住まいも1つ（今住んでいる所）。持ち家と賃貸の両方がある人（単身赴任など）は、もう片方を「登録」タブから足す

const YES_NO = [{ value: true, label: 'はい' }, { value: false, label: 'いいえ' }];
// 配偶者・子ども：いまは候補に使わない。あとで使うために聞いていることを、そのまま伝える
const LATER = 'いまは支払いの候補には使いません。あとでライフプラン表（家族の見通し）を作るときに使うため、先に聞いています';

// short は設定の「答えの一覧」で使う短い見出し。
// 答えの値 → 立つ属性。work と housing は選んだ値そのものが属性（'other' は何も立てない）。はい／いいえは「はい」でキー名が立つ
export const INTAKE_QUESTIONS = [
  { key: 'work', short: 'お仕事', label: 'お仕事は？', note: '「副業している」は、会社員で副業の収入もある人です', options: [
    { value: 'employee', label: '会社員' }, { value: 'side', label: '副業している' },
    { value: 'self', label: '自営業' }, { value: 'other', label: 'それ以外' }] },
  { key: 'housing', short: '住まい', label: '住まいは？', options: [
    { value: 'own', label: '持ち家' }, { value: 'rent', label: '賃貸' },
    { value: 'family', label: '実家' }, { value: 'other', label: 'その他' }] },
  { key: 'car', short: '車', label: '車を持っていますか？', options: YES_NO },
  { key: 'spouse', short: '配偶者', label: '配偶者はいますか？', note: LATER, options: YES_NO },
  { key: 'child', short: '子ども', label: '子どもはいますか？', note: LATER, options: YES_NO },
  { key: 'insurance', short: '保険（人）', label: '生命保険・医療保険に入っていますか？', note: '車・家の保険は除きます（車・住まいの答えから候補に出します）', options: YES_NO },
  { key: 'furusato', short: 'ふるさと納税', label: 'ふるさと納税をしていますか？', options: YES_NO },
];

// 答えから立つ属性の一覧（pick に書いてよい名前。テストで pick の綴り間違いを見つけるため）
export const INTAKE_ATTRS = ['employee', 'side', 'self', 'own', 'rent', 'family', 'car', 'spouse', 'child', 'insurance', 'furusato'];
