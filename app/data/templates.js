// 支払い・手続きテンプレート（データ）。
// 数式（いつ発生するか・いつ通知するか）は js/schedule.js 側に置き、
// ここには「年度・制度で変わり得る値」だけを置く。制度改正時はこのファイルだけ直せば済むようにするため。
//
// ■ 項目の形
//   id             : 変更しない固定ID（チェック状態・個別設定のキーになる）
//   category       : 分類（CATEGORIES のキー。保険／車／住まい／その他のどれか1つ）。絵文字は分類ごとに付ける
//   attrs          : 属性（ATTRS のどれか。複数持てる。例：自動車税＝税金＋車両）
//   pick           : 最初の質問（data/intake.js）の答えで候補に出す条件。答えから立つ属性（employee・car など）を並べ、
//                    全部を満たせば候補（AND）。配列の中の配列はどれか1つでよい（OR）。'!furusato' は「ふるさと納税をしていない」。
//                    無い項目は候補に出さない（転職・引っ越しなど。「登録」タブから足す）
//   when           : v1 の診断の答えとの一致条件（v1 のデータを移すときだけに使う。キーごとに AND。配列はどれか1つに一致）
//   kind           : 通知の型（NOTIFY_PRESETS のキー）。tag は一覧に出す種別名を変えたいときだけ
//   schedule       : fixed（毎年決まった月日） / user（月と周期を利用者が設定） / event（転職・引っ越しの日付から計算）
//                    fixed の d が null なら「その月のどこか」。event は offsetDays か offsetMonths（負なら前）
//   roll           : true なら期限が土日祝日・年末年始のとき翌開庁日に延ばす（法定の期限だけに付ける）
//   editable       : true なら fixed の月日を利用者が直せる（自治体・勤務先で違うもの）
//   contractBased  : true なら周期・時期は契約による（一覧に「契約による」と出す）
//   applicableOnly : 該当者だけの項目（期限超過の件数に数えない）
//   who            : 該当者だけの項目の「該当する人」（一覧に1行で出す）。todo・tip にある条件だけを短くする（新しい条件は足さない）
//   selfPlanned    : 制度の期限ではなく、自分で決める目安（車の買い替えなど）。出典を持たない
//   todo / tip     : やること / お得メモ（1行）
//   sources        : 出典（政府・自治体の一次情報の個別ページ）
//   review         : ok（照合済み・修正なし） / fixed（照合で直した） / unverified（一部が未確認）
//
// ■ 照合：2026-12-05 Museレビュー（PR #3 コメント）の項目別照合を反映。unverified の項目は再確認が要る。

export const TEMPLATE_META = {
  asOf: '2026-12-05',
  reviewStatus: 'reviewed', // 項目ごとの状態は review を見る
  reviewRef: 'PR #3 Museレビュー',
};

// 通知の型。daysBefore は「期限の何日前に知らせるか」（0 = 当日）。
// 未チェックのまま最後の通知日を迎えると、それが「期限前のもう1回」になる。
// 手続型のうち「出来事の後に期限が来るもの」は、schedule.js で「出来事の日＋期限3日前」に置き換える（SPEC：発生直後＋期限前）
export const NOTIFY_PRESETS = {
  deadline:  { label: '締切',      daysBefore: [30, 7] },  // 締切型：1か月前＋1週間前
  payment:   { label: '納付',      daysBefore: [21, 7] },  // 納付型：納付書が届く頃＋期限1週間前
  renewal:   { label: '更新・予約', daysBefore: [60, 30] }, // 更新・予約型：2か月前＋1か月前
  procedure: { label: '手続',      daysBefore: [14, 3] },  // 手続型（出来事の前に期限が来るもの）
};
export const PROCEDURE_BEFORE_DUE = 3; // 手続型で「期限前」に知らせる日数

// カスタム項目で選べる通知タイプ（SPEC「カスタム項目の通知タイプはプリセットから選ぶ」）
export const CUSTOM_PRESETS = {
  standard: { label: '標準',     daysBefore: [7, 1] },
  early:    { label: '早め',     daysBefore: [60, 30, 7] },
  strict:   { label: '締切厳守', daysBefore: [30, 7, 0] },
};

const src = (label, url) => ({ label, url });

// 分類（最初の質問のあとの候補の画面で、この順・この絵文字で並べる）。どの項目もちょうど1つに入る（テストで確認）
export const CATEGORIES = [
  { key: 'insurance', label: '保険', emoji: '🛡️' },
  { key: 'car', label: '車', emoji: '🚗' },
  { key: 'home', label: '住まい', emoji: '🏠' },
  { key: 'other', label: 'その他', emoji: '📋' },
];

// 属性（1つの項目に複数付けてよい）。分類と違って重なってよい：自動車税は「税金」でもあり「車両」でもある
export const ATTRS = ['税金', '社会保険', '保険', '車両', '住まい', '手続き', 'ふるさと納税'];

// 「テンプレートから選ぶ」画面の分類（Issue #21）。どの項目もちょうど1つの分類に入る（テストで確認）。
// 分類ごとに「まとめて足す」ができる。when（旧・診断の条件）は、v1 のデータを移すときだけに使う
export const TEMPLATE_GROUPS = [
  { key: 'employee', label: '会社員の税金・手続き', note: '会社から給与をもらっている人',
    ids: ['year-end-adjustment', 'resident-tax-notice-employee', 'tax-return-employee', 'insurance-certificate'] },
  { key: 'self', label: '個人事業の税金・手続き', note: '個人事業・フリーランスの人',
    ids: ['tax-return-self', 'consumption-tax-self', 'prepaid-income-tax', 'business-tax', 'resident-tax-self', 'nhi-notice-self', 'pension-prepay-self'] },
  { key: 'furusato', label: 'ふるさと納税', ids: ['furusato-review', 'furusato-deadline', 'furusato-onestop', 'furusato-check-resident-tax'] },
  { key: 'insurance', label: '保険', ids: ['insurance-annual'] },
  { key: 'car', label: '車・免許', ids: ['car-tax', 'car-inspection', 'car-insurance', 'car-replacement', 'license-renewal'] },
  { key: 'own', label: '住まい（持ち家）', ids: ['property-tax', 'home-fire-insurance'] },
  { key: 'rent', label: '住まい（賃貸）', ids: ['rent-renewal', 'rent-fire-insurance'] },
  { key: 'jobchange', label: '転職・退職するとき', note: '退職日を入れると、期限を計算します',
    ids: ['job-resident-tax', 'job-withholding-slip', 'job-health-dependent', 'job-health-nhi', 'job-health-voluntary', 'job-pension', 'job-unemployment'] },
  { key: 'move', label: '引っ越すとき', note: '引っ越し日を入れると、期限を計算します',
    ids: ['move-out-notice', 'move-in-notice', 'move-mail-forwarding', 'move-rent-notice', 'move-license', 'move-car-registration'] },
];

export const TEMPLATES = [
  // ───── 税金（会社員）─────
  {
    id: 'tax-return-employee', title: '確定申告（該当者のみ）', kind: 'deadline',
    category: 'other', attrs: ['税金'], pick: ['employee'],
    who: '給与・退職所得以外の所得が合計20万円を超える人、医療費控除などで還付を受ける人',
    when: { work: 'employee' }, applicableOnly: true, roll: true,
    schedule: { type: 'fixed', dates: [{ m: 3, d: 15 }] },
    todo: '給与・退職所得以外の所得が合計20万円を超える人、医療費控除などで還付を受ける人は申告する（例年2/16〜3/15）',
    tip: '還付申告だけなら翌年1月1日から5年間出せる。20万円以下の副業所得も、還付申告をするなら合わせて申告する',
    sources: [
      src('国税庁 No.1900 給与所得者で確定申告が必要な人', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1900.htm'),
      src('国税庁 No.2030 還付申告', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/2030.htm'),
    ],
    review: 'fixed',
  },
  {
    id: 'year-end-adjustment', title: '年末調整の書類提出', kind: 'deadline',
    category: 'other', attrs: ['税金'], pick: [['employee', 'side']],
    when: { work: 'employee' }, editable: true,
    schedule: { type: 'fixed', dates: [{ m: 11, d: null }] },
    todo: '勤務先の締切（11月が多い）までに、控除証明書を添えて提出する。勤務先の締切日がわかったら日付を直す',
    tip: '控除証明書は電子データでも出せる（勤務先が対応している場合）',
    sources: [src('国税庁 年末調整のしかた', 'https://www.nta.go.jp/publication/pamph/gensen/nencho2026/pdf/107.pdf')],
    review: 'fixed',
  },
  {
    id: 'resident-tax-notice-employee', title: '住民税の決定通知を受け取る', kind: 'deadline', tag: 'お知らせ',
    category: 'other', attrs: ['税金'], pick: [['employee', 'side'], '!furusato'],
    when: { work: 'employee', furusato: [false, null] }, editable: true, // ふるさと納税を「まだ答えていない」人にも出す
    schedule: { type: 'fixed', dates: [{ m: 6, d: null }] },
    notifyDaysBefore: [0],
    todo: '5〜6月に勤務先から配られる。6月から翌5月までの給与天引き額を確認する',
    tip: null,
    sources: [src('総務省 個人住民税', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/individual-inhabitant-tax.html')],
    review: 'fixed',
  },

  // ───── 税金（個人事業）─────
  {
    id: 'tax-return-self', title: '確定申告（所得税）', kind: 'deadline',
    category: 'other', attrs: ['税金'], pick: [['self', 'side']],
    when: { work: 'self' }, roll: true,
    schedule: { type: 'fixed', dates: [{ m: 3, d: 15 }] },
    todo: '申告書を提出し、納付する（例年2/16〜3/15）',
    tip: '振替納税にしておくと引き落としが例年4月下旬になる',
    sources: [src('国税庁 確定申告の期限と振替納税', 'https://www.nta.go.jp/publication/pamph/koho/campaign/r8/Feb/01.htm')],
    review: 'fixed',
  },
  {
    id: 'consumption-tax-self', title: '消費税の確定申告（該当者のみ）', kind: 'deadline',
    category: 'other', attrs: ['税金'], pick: ['self'],
    who: 'インボイス発行事業者、基準期間（2年前）や特定期間の課税売上高が1,000万円超、課税事業者を選んだ人など',
    when: { work: 'self' }, applicableOnly: true, roll: true,
    schedule: { type: 'fixed', dates: [{ m: 3, d: 31 }] },
    todo: '課税事業者は申告・納付する',
    tip: '対象：インボイス発行事業者、基準期間（2年前）や特定期間の課税売上高が1,000万円超、課税事業者を選んだ人など',
    sources: [src('国税庁 消費税の申告・納付', 'https://www.nta.go.jp/publication/pamph/koho/campaign/r8/Feb/02.htm')],
    review: 'fixed',
  },
  {
    id: 'prepaid-income-tax', title: '所得税の予定納税（該当者のみ）', kind: 'payment',
    category: 'other', attrs: ['税金'], pick: ['self'],
    who: '6/15までに税務署から通知が届いた人（予定納税基準額が15万円以上の人）',
    when: { work: 'self' }, applicableOnly: true, roll: true,
    schedule: { type: 'fixed', dates: [{ m: 7, d: 31, label: '第1期' }, { m: 11, d: 30, label: '第2期' }] },
    todo: '6/15までに税務署から通知が届いた人だけ。通知の金額を納付する',
    tip: '予定納税基準額が15万円以上の人が対象。各期は基準額の3分の1',
    sources: [src('国税庁 No.2040 予定納税', 'http://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/2040.htm')],
    review: 'fixed',
  },
  {
    id: 'business-tax', title: '個人事業税（該当者のみ）', kind: 'payment',
    category: 'other', attrs: ['税金'], pick: ['self'],
    who: '都道府県から納税通知書が届いた人',
    when: { work: 'self' }, applicableOnly: true, editable: true,
    schedule: { type: 'fixed', dates: [{ m: 8, d: null, label: '第1期' }, { m: 11, d: null, label: '第2期' }] },
    todo: '都道府県から納税通知書が届いた人だけ。通知書の納期で納付する',
    tip: '法定業種の事業所得（不動産所得を含む場合あり）から事業主控除290万円を引いて課税。年税額1万円以下は8月に全額の自治体もある',
    sources: [src('大阪府 個人事業税（例）', 'https://www.pref.osaka.lg.jp/o050040/zei/alacarte/kojnjgyo.html')],
    review: 'fixed',
  },
  {
    id: 'resident-tax-self', title: '住民税（普通徴収）', kind: 'payment',
    category: 'other', attrs: ['税金'], pick: [['self', 'side']],
    when: { work: 'self' }, editable: true,
    schedule: { type: 'fixed', dates: [
      { m: 6, d: null, label: '第1期' }, { m: 8, d: null, label: '第2期' },
      { m: 10, d: null, label: '第3期' }, { m: 1, d: null, label: '第4期' },
    ] },
    todo: '6月に届く納税通知書で金額と納期を確認して納付する。納期がわかったら日付を直す',
    tip: '均等割だけの人は年1回のこともある',
    sources: [src('総務省 個人住民税', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/individual-inhabitant-tax.html')],
    review: 'ok',
  },
  {
    id: 'nhi-notice-self', title: '国民健康保険料の通知（年額と納期の確認）', kind: 'payment',
    category: 'other', attrs: ['社会保険'], pick: ['self'],
    when: { work: 'self' }, editable: true,
    schedule: { type: 'fixed', dates: [{ m: 6, d: null }] },
    todo: '通知書で年額と納期ごとの期限を確認する。期限ごとに知らせてほしい場合は「自分の項目」に足すか、口座振替にする',
    tip: '国保料は、その年に実際に払った分が社会保険料控除の対象',
    sources: [src('松戸市 国民健康保険料の決定（例）', 'https://www.city.matsudo.chiba.jp/kurashi/hoken_nenkin/kokuho/ryounosantei/ryoukettei.html')],
    review: 'fixed',
  },
  {
    id: 'pension-prepay-self', title: '国民年金保険料の前納の申込（該当者のみ）', kind: 'deadline', tag: 'お知らせ',
    category: 'other', attrs: ['社会保険'], pick: ['self'],
    who: '口座振替・クレジットカードで前納（まとめて前払い）したい人',
    when: { work: 'self' }, applicableOnly: true,
    // 口座振替・クレジットカードで前納する場合の申込期限。現金（納付書）前納の納付期限（4月末・10月末）とは別
    schedule: { type: 'fixed', dates: [
      { m: 2, d: null, label: '4月分からの前納・2月末まで' },
      { m: 8, d: null, label: '10月分からの6か月前納・8月末まで' },
    ] },
    notifyDaysBefore: [0],
    todo: '口座振替・クレジットカードで前納するなら、この月の末日までに申し込む（申込先は日本年金機構の案内を確認）。現金で前納する場合は申込不要で、納付書の期限（4月末・10月末）までに払う',
    tip: 'まとめて前払いすると保険料の割引がある',
    sources: [src('日本年金機構 国民年金保険料の前納のご案内（PDF）', 'https://www.nenkin.go.jp/oshirase/taisetu/2022/202201/012707.files/Kansyo2.pdf')],
    review: 'fixed',
  },

  // ───── ふるさと納税 ─────
  {
    id: 'furusato-review', title: 'ふるさと納税の今年の枠を見直す', kind: 'deadline', tag: 'お知らせ',
    category: 'other', attrs: ['税金', 'ふるさと納税'], pick: ['furusato'],
    when: { furusato: true },
    schedule: { type: 'fixed', dates: [{ m: 9, d: null }] },
    notifyDaysBefore: [0],
    todo: '制度上の期限ではなく見直しの目安。年収の見込みが見えてくる時期に、あといくら寄附できそうか確認する',
    tip: '上限の核は「住民税の特例分が住民税所得割額の2割まで」。年収・家族構成・他の控除で変わる',
    sources: [src('総務省 ふるさと納税 控除の仕組み', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/furusato/mechanism/deduction.html')],
    review: 'fixed',
  },
  {
    id: 'furusato-deadline', title: 'ふるさと納税の年内締切', kind: 'deadline',
    category: 'other', attrs: ['税金', 'ふるさと納税'], pick: ['furusato'],
    when: { furusato: true },
    schedule: { type: 'fixed', dates: [{ m: 12, d: 31 }] },
    todo: '1/1〜12/31の寄附がその年の分。決済・入金の基準日は自治体・サイトで違うので早めに',
    tip: '受領証明書は確定申告に使うので保管',
    sources: [src('総務省 ふるさと納税 よくある質問', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/furusato/faq/index.html')],
    review: 'ok',
  },
  {
    id: 'furusato-onestop', title: 'ワンストップ特例の申請期限（該当者のみ）', kind: 'deadline',
    category: 'other', attrs: ['税金', 'ふるさと納税'], pick: ['furusato', 'employee'],
    who: '確定申告が不要な給与所得者等で、寄附先が5団体以内の人',
    when: { furusato: true, work: 'employee' }, applicableOnly: true,
    schedule: { type: 'fixed', dates: [{ m: 1, d: 10 }] },
    todo: '前年に寄附した自治体へ申請書を出す（1/10必着）。申請後に住所が変わったら変更届も1/10まで。1/10が土日祝日の年は郵便が前の平日までに届くよう早めに出す（受付の扱いは寄附先の案内を確認）',
    tip: '確定申告が不要な給与所得者等で、寄附先が5団体以内の人だけ。確定申告や住民税の申告をすると無効になる',
    sources: [
      src('総務省 ふるさと納税 よくある質問', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/furusato/faq/index.html'),
      src('総務省 ふるさと納税の手続き', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/furusato/mechanism/procedure.html'),
    ],
    // 1/10 が土日祝日のときに延びるかは政府の一次情報で確認できていない。延ばさない（必着として安全側）。
    // 2027年の1/10は日曜で、郵送は実質1/8（金）到着が必要になる
    review: 'unverified',
  },
  {
    id: 'furusato-check-resident-tax', title: '住民税の決定通知で控除を確認', kind: 'deadline', tag: 'お知らせ',
    category: 'other', attrs: ['税金', 'ふるさと納税'], pick: ['furusato'],
    when: { furusato: true }, editable: true,
    schedule: { type: 'fixed', dates: [{ m: 6, d: null }] },
    notifyDaysBefore: [0],
    todo: '住民税の決定通知書（会社員は5〜6月に勤務先から配られる）で、寄附金の控除が反映されているか確認する。欄の名前は自治体によって違う',
    tip: null,
    sources: [src('総務省 ふるさと納税 控除の仕組み', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/furusato/mechanism/deduction.html')],
    review: 'fixed',
  },

  // ───── 保険 ─────
  {
    id: 'insurance-annual', title: '保険料の年払い', kind: 'payment',
    category: 'insurance', attrs: ['保険'], pick: ['insurance'],
    when: { insurance: true }, contractBased: true,
    schedule: { type: 'user', every: 1 },
    todo: '引き落とし口座の残高を確認する',
    tip: '生命保険料控除は契約の種類で対象と上限が決まる（保険期間5年未満の貯蓄保険などは対象外）',
    sources: [src('国税庁 生命保険料控除', 'https://www.nta.go.jp/publication/pamph/koho/kurashi/pdf/10.pdf')],
    review: 'fixed',
  },
  {
    id: 'insurance-certificate', title: '保険料控除証明書が届く（該当者のみ）', kind: 'deadline', tag: 'お知らせ',
    category: 'insurance', attrs: ['保険', '税金'], pick: ['insurance', ['employee', 'side', 'self']],
    who: '生命保険・地震保険などに入っている人',
    when: { work: ['employee', 'self'] }, applicableOnly: true,
    schedule: { type: 'fixed', dates: [{ m: 10, d: null }] },
    notifyDaysBefore: [0],
    todo: '生命保険・地震保険などに入っている人。10月中旬以降に順次届く（年払いは払込後、電子交付で紙が届かない場合も）。一か所にまとめて年末調整・確定申告で使う',
    tip: '紛失したら保険会社に再発行を頼める',
    sources: [src('国税庁 生命保険料控除', 'https://www.nta.go.jp/publication/pamph/koho/kurashi/pdf/10.pdf')],
    review: 'unverified',
  },

  // ───── 車・免許 ─────
  {
    id: 'car-tax', title: '自動車税の納付', kind: 'payment',
    category: 'car', attrs: ['税金', '車両'], pick: ['car'],
    when: { car: true }, roll: true, editable: true,
    schedule: { type: 'fixed', dates: [{ m: 5, d: 31 }] },
    notifyDaysBefore: [25, 7],
    todo: '5月上旬に届く納税通知書で納付する。納期は都道府県の条例による（青森・秋田は6/30）。軽自動車税は市区町村から届く',
    tip: '2026年4月から名称が「自動車税（種別割）」→「自動車税」に変わった',
    sources: [
      src('総務省 自動車税', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/149767_13.html'),
      src('東京都主税局 自動車税 Q&A', 'https://www.tax.metro.tokyo.lg.jp/kazei/automobiles/shubetsu/syu_qa'),
    ],
    review: 'fixed',
  },
  {
    id: 'car-inspection', title: '車検', kind: 'renewal',
    category: 'car', attrs: ['車両'], pick: ['car'],
    when: { car: true },
    schedule: { type: 'user', every: 2 },
    todo: '整備工場・ディーラーに予約する。車検証で有効期間の満了日を確認して、月と日を入れる',
    tip: '自家用の乗用車・軽乗用は初回3年、以降2年。軽貨物は2年ごと、貨物車は初回2年・以降1年。自賠責は車検の有効期間を満たす期間で入る',
    sources: [src('国土交通省 自動車検査証の有効期間', 'https://www.jidoushatouroku-portal.mlit.go.jp/jidousha/kensatoroku/about/inspect/validity-period/index.html')],
    review: 'fixed',
  },
  {
    id: 'car-insurance', title: '自動車保険（任意保険）の更新', kind: 'renewal',
    category: 'car', attrs: ['保険', '車両'], pick: ['car'],
    when: { car: true }, contractBased: true,
    schedule: { type: 'user', every: 1 },
    todo: '更新案内が届いたら、補償内容と保険料を見直す。周期は契約に合わせて直す（1年契約が多い）',
    tip: null,
    sources: [],
    review: 'unverified',
  },
  {
    // 制度の期限ではなく、自分で決める見直しの目安。v1 の診断には無かったので when は持たない（移行で勝手に足さない）
    id: 'car-replacement', title: '車の買い替え', kind: 'renewal',
    category: 'car', attrs: ['車両'], pick: ['car'],
    schedule: { type: 'user', every: 7 }, selfPlanned: true,
    todo: '次に買い替える年と月を入れる。周期は乗り方に合わせて直す。予算の目安を金額に入れておくと、その年のグラフに入る',
    tip: null,
    sources: [],
    review: 'ok',
  },
  {
    id: 'license-renewal', title: '運転免許の更新', kind: 'renewal',
    category: 'car', attrs: ['手続き'],
    when: { license: true },
    schedule: { type: 'user', every: 5 },
    todo: '免許証の有効期限の年と、誕生日の月を入れる。更新期間は誕生日の1か月前〜1か月後（末日が休日なら延長）',
    tip: '有効期間は優良・一般5年、初回・違反あり3年、70歳4年・71歳以上3年。周期は詳細から変えられる',
    sources: [
      src('滋賀県警察 免許更新', 'https://www.pref.shiga.lg.jp/police/pa24/16033.html'),
      src('茨城県警察 免許更新', 'https://www.pref.ibaraki.jp/kenkei/a03_license/tetsuzuki/koushin.html'),
    ],
    review: 'fixed',
  },

  // ───── 住まい ─────
  {
    id: 'rent-renewal', title: '賃貸契約の更新', kind: 'renewal',
    category: 'home', attrs: ['住まい'], pick: ['rent'],
    when: { housing: 'rent' }, contractBased: true,
    schedule: { type: 'user', every: 2 },
    todo: '契約書で満了日・更新料（特約による）・解約予告の期間を確認する。定期借家は更新がない',
    tip: null,
    sources: [src('国土交通省 定期借家制度', 'https://www.mlit.go.jp/jutakukentiku/house/teishaku/tc03-030.html')],
    review: 'unverified',
  },
  {
    id: 'rent-fire-insurance', title: '火災保険（借家人賠償）の更新', kind: 'renewal',
    category: 'home', attrs: ['保険', '住まい'], pick: ['rent'],
    when: { housing: 'rent' }, contractBased: true,
    schedule: { type: 'user', every: 2 },
    todo: '保険証券で満期を確認する。周期は契約に合わせて直す',
    tip: null,
    sources: [],
    review: 'unverified',
  },
  {
    id: 'property-tax', title: '固定資産税・都市計画税', kind: 'payment',
    category: 'home', attrs: ['税金', '住まい'], pick: ['own'],
    when: { housing: 'own' }, editable: true,
    schedule: { type: 'fixed', dates: [
      { m: 4, d: null, label: '第1期' }, { m: 7, d: null, label: '第2期' },
      { m: 12, d: null, label: '第3期' }, { m: 2, d: null, label: '第4期' },
    ] },
    todo: '春に届く納税通知書で金額と納期を確認し、日付を直す（納期・通知の月は自治体による）',
    tip: '例：堺市は5/31・7/31・12/25・翌2月末',
    sources: [src('堺市 固定資産税（例）', 'https://www.city.sakai.lg.jp/kurashi/zei/shizei/koteishi/koteishisanzei.html')],
    review: 'fixed',
  },
  {
    id: 'home-fire-insurance', title: '火災保険・地震保険の更新', kind: 'renewal',
    category: 'home', attrs: ['保険', '住まい'], pick: ['own'],
    when: { housing: 'own' }, contractBased: true,
    schedule: { type: 'user', every: 1 },
    todo: '保険証券で満期を確認し、周期を契約に合わせて直す（火災保険の最長は5年。1年契約もある）',
    tip: '地震保険料控除は地震等の損害部分の保険料だけが対象',
    sources: [
      src('金融庁 火災保険の契約期間', 'https://www.fsa.go.jp/news/r4/hoken/20230630-2/02.pdf'),
      src('国税庁 No.1145 地震保険料控除', 'https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1145.htm'),
    ],
    review: 'fixed',
  },

  // ───── 転職（日付＝退職日）─────
  {
    id: 'job-resident-tax', title: '住民税の払い方を確認', kind: 'procedure',
    category: 'other', attrs: ['手続き', '税金'],
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetDays: -14 },
    todo: '退職月で決まる：6〜12月退職は原則普通徴収（希望すれば最後の給与で一括）、1〜4月退職は原則一括徴収、5月退職は切り替えなし',
    tip: null,
    sources: [src('総務省 個人住民税', 'https://www.soumu.go.jp/main_sosiki/jichi_zeisei/czaisei/czaisei_seido/individual-inhabitant-tax.html')],
    review: 'fixed',
  },
  {
    id: 'job-health-dependent', title: '家族の健康保険の扶養に入る（該当者のみ）', kind: 'procedure',
    category: 'other', attrs: ['手続き', '社会保険'],
    who: '次の入社まで空き、家族の扶養に入る人',
    when: { jobchange: true }, applicableOnly: true,
    schedule: { type: 'event', event: 'jobchange', offsetDays: 6 },
    todo: '次の入社まで空き、家族の扶養に入る場合。家族の勤務先経由で、資格喪失日（退職日の翌日）から原則5日以内に届け出る',
    tip: null,
    sources: [src('厚生労働省 退職後の医療保険', 'https://www.mhlw.go.jp/stf/newpage_21539.html')],
    review: 'fixed',
  },
  {
    id: 'job-health-nhi', title: '国民健康保険に入る（該当者のみ）', kind: 'procedure',
    category: 'other', attrs: ['手続き', '社会保険'],
    who: '次の入社まで空き、国保に入る人',
    when: { jobchange: true }, applicableOnly: true,
    schedule: { type: 'event', event: 'jobchange', offsetDays: 15 },
    todo: '次の入社まで空き、国保に入る場合。市区町村で、資格喪失日（退職日の翌日）から14日以内に届け出る',
    tip: null,
    sources: [src('厚生労働省 退職後の医療保険', 'https://www.mhlw.go.jp/stf/newpage_21539.html')],
    review: 'fixed',
  },
  {
    id: 'job-health-voluntary', title: '健康保険の任意継続（該当者のみ）', kind: 'procedure',
    category: 'other', attrs: ['手続き', '社会保険'],
    who: '次の入社まで空き、任意継続にする人（被保険者期間が継続して2か月以上あることなどが条件）',
    when: { jobchange: true }, applicableOnly: true,
    schedule: { type: 'event', event: 'jobchange', offsetDays: 21 },
    todo: '次の入社まで空き、任意継続にする場合。資格喪失日（退職日の翌日）から20日以内に申し出る',
    tip: '被保険者期間が継続して2か月以上あることなどが条件',
    sources: [src('厚生労働省 退職後の医療保険', 'https://www.mhlw.go.jp/stf/newpage_21539.html')],
    review: 'fixed',
  },
  {
    id: 'job-pension', title: '国民年金への切り替え（該当者のみ）', kind: 'procedure',
    category: 'other', attrs: ['手続き', '社会保険'],
    who: '次の入社まで空く20〜60歳の人',
    when: { jobchange: true }, applicableOnly: true,
    schedule: { type: 'event', event: 'jobchange', offsetDays: 15 },
    todo: '次の入社まで空く20〜60歳の人。退職日の翌日から14日以内に市区町村で第1号への切り替えを届け出る。配偶者の扶養（第3号）になる場合は配偶者の勤務先へ',
    tip: '保険料の免除・猶予を申請できる場合がある',
    sources: [src('日本年金機構 退職したときの手続き', 'https://www.nenkin.go.jp/service/pamphlet/seido-shikumi.files/taishoku08.pdf')],
    review: 'fixed',
  },
  {
    id: 'job-withholding-slip', title: '源泉徴収票を受け取る', kind: 'procedure',
    category: 'other', attrs: ['手続き', '税金'],
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetMonths: 1 },
    todo: '退職後1か月以内に前の会社から交付される。届かなければ催促する。年内に再就職したら転職先の年末調整に出す',
    tip: '年内に再就職しなかった場合、確定申告が要るかは所得と源泉徴収の状況による',
    sources: [src('国税庁 源泉徴収のあらまし', 'https://www.nta.go.jp/publication/pamph/gensen/aramashi2023/pdf/13.pdf')],
    review: 'fixed',
  },
  {
    id: 'job-unemployment', title: '離職票が届いたら失業給付を判断（該当者のみ）', kind: 'procedure', tag: 'お知らせ',
    category: 'other', attrs: ['手続き', '社会保険'],
    who: '次の入社まで空く人',
    when: { jobchange: true }, applicableOnly: true,
    schedule: { type: 'event', event: 'jobchange', offsetDays: 14 },
    todo: '次の入社まで空く場合。会社の手続の後に離職票が届くので、ハローワークで手続するか決める（この日付は目安で、法定の期限ではない）',
    tip: '受給できる期間は原則、離職日の翌日から1年（病気・妊娠・育児・介護などで延長できる）',
    sources: [src('厚生労働省 雇用保険の基本手当', 'https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/0000139508.html')],
    review: 'fixed',
  },

  // ───── 引っ越し（日付＝引っ越し日）─────
  {
    id: 'move-rent-notice', title: '賃貸の解約予告', kind: 'procedure',
    category: 'home', attrs: ['手続き', '住まい'],
    when: { move: true, housing: 'rent' }, contractBased: true,
    schedule: { type: 'event', event: 'move', offsetMonths: -2 },
    todo: '契約書の解約予告期間（法定の一律期限はない）までに管理会社へ連絡する。予告期間が違えば早めに動く',
    tip: '国の標準契約書では少なくとも30日前',
    sources: [src('国土交通省 賃貸住宅標準契約書', 'https://www.mlit.go.jp/jutakukentiku/house/content/001493363.pdf')],
    review: 'unverified',
  },
  {
    id: 'move-mail-forwarding', title: '郵便の転送届', kind: 'procedure',
    category: 'other', attrs: ['手続き'],
    when: { move: true },
    schedule: { type: 'event', event: 'move', offsetDays: -14 },
    todo: '郵便局かe転居で届け出る。登録に3〜7営業日かかるので早めに。転送期間は届出日から1年',
    tip: '「転送不要」の郵便物は転送されない',
    sources: [src('日本郵便 転居・転送サービス', 'https://www.post.japanpost.jp/question/100.html')],
    review: 'fixed',
  },
  {
    id: 'move-out-notice', title: '転出届（引っ越し前）', kind: 'procedure',
    category: 'other', attrs: ['手続き'],
    when: { move: true },
    schedule: { type: 'event', event: 'move', offsetDays: -1 },
    todo: '別の市区町村へ移る場合、引っ越し前に旧住所の役所へ届け出る。同じ市区町村内なら転居届（引っ越し後14日以内）',
    tip: '政令指定都市の区をまたぐ場合は、市によって扱いが違う',
    sources: [src('総務省 住民基本台帳の届出', 'https://www.soumu.go.jp/main_content/000753608.pdf')],
    review: 'fixed',
  },
  {
    id: 'move-in-notice', title: '転入届', kind: 'procedure',
    category: 'other', attrs: ['手続き'],
    when: { move: true },
    schedule: { type: 'event', event: 'move', offsetDays: 14 },
    todo: '新住所の役所へ転入日から14日以内に届け出る。マイナンバーカードを持参して住所変更も。国保・国民年金の人はその住所変更も',
    tip: null,
    sources: [src('総務省 転入届とマイナンバーカード', 'https://www.soumu.go.jp/main_content/000986796.pdf')],
    review: 'fixed',
  },
  {
    id: 'move-license', title: '運転免許証の住所変更', kind: 'procedure', tag: 'お知らせ',
    category: 'car', attrs: ['手続き'],
    when: { move: true, license: true },
    schedule: { type: 'event', event: 'move', offsetDays: 14 },
    todo: '新住所の警察署・運転免許センターで記載事項の変更をする（法定の日数ではなく「速やかに」。この日付は目安）',
    tip: null,
    sources: [src('警察庁 免許証の記載事項変更', 'https://www.npa.go.jp/policies/application/license_renewal/japan.html')],
    review: 'fixed',
  },
  {
    id: 'move-car-registration', title: '車の住所変更登録', kind: 'procedure',
    category: 'car', attrs: ['手続き', '車両'],
    when: { move: true, car: true },
    schedule: { type: 'event', event: 'move', offsetDays: 15 },
    todo: '車検証の住所を変える（変更から15日以内）。軽自動車は軽自動車検査協会で記録事項の変更',
    tip: null,
    sources: [src('国土交通省 変更登録', 'https://www.mlit.go.jp/page/kanbo01_hy_008963.html')],
    review: 'ok',
  },
];
