// 支払い・手続きテンプレート（データ）。
// 数式（いつ発生するか・いつ通知するか）は js/schedule.js 側に置き、
// ここには「年度・制度で変わり得る値」だけを置く。制度改正時はこのファイルだけ直せば済むようにするため。
//
// ■ 項目の形
//   id        : 変更しない固定ID（チェック状態・個別設定のキーになる）
//   when      : 診断の答えとの一致条件（キーごとに AND。配列はどれか1つに一致）
//   kind      : 通知の型（NOTIFY_PRESETS のキー）
//   tag       : 一覧に出す種別名を型名から変えたいときだけ指定
//   schedule  : fixed（毎年決まった月日） / user（月と周期を利用者が設定） / event（転職・引っ越しの日付から逆算）
//                fixed の d が null なら「その月のどこか（自治体等による）」
//   todo      : やること / tip : お得メモ（1行） / applicableOnly : 該当者のみの項目
//   source    : 出典（政府一次情報）。URL はトップページのみ。個別ページへのリンクはレビュー後に差し替える
//
// ■ 状態：下書き。内容は作成者（Claude）の知識ベースで、一次情報との照合は未了（Museレビュー待ち）。

export const TEMPLATE_META = {
  asOf: '2026-12-05',
  reviewStatus: 'draft', // draft → reviewed に変えるのはMuseの照合が済んでから
};

// 通知の型。daysBefore は「期限の何日前に知らせるか」（0 = 当日）。
// 未チェックのまま最後の通知日を迎えると、それが「期限前のもう1回」になる。
export const NOTIFY_PRESETS = {
  deadline:  { label: '締切',      daysBefore: [30, 7] },  // 締切型：1か月前＋1週間前
  payment:   { label: '納付',      daysBefore: [21, 7] },  // 納付型：納付書が届く頃＋期限1週間前
  renewal:   { label: '更新・予約', daysBefore: [60, 30] }, // 更新・予約型：2か月前＋1か月前
  procedure: { label: '手続',      daysBefore: [14, 3] },  // 手続型：発生直後＋期限前（期限は発生日＋14日が多いため）
};

// カスタム項目で選べる通知タイプ（SPEC「カスタム項目の通知タイプはプリセットから選ぶ」）
export const CUSTOM_PRESETS = {
  standard: { label: '標準',     daysBefore: [7, 1] },
  early:    { label: '早め',     daysBefore: [60, 30, 7] },
  strict:   { label: '締切厳守', daysBefore: [30, 7, 0] },
};

const NTA = { label: '国税庁', url: 'https://www.nta.go.jp/' };
const SOUMU = { label: '総務省（ふるさと納税・地方税）', url: 'https://www.soumu.go.jp/' };
const NENKIN = { label: '日本年金機構', url: 'https://www.nenkin.go.jp/' };
const MHLW = { label: '厚生労働省', url: 'https://www.mhlw.go.jp/' };
const NPA = { label: '警察庁', url: 'https://www.npa.go.jp/' };
const MLIT = { label: '国土交通省', url: 'https://www.mlit.go.jp/' };
const LOCAL = { label: 'お住まいの自治体', url: null };

export const TEMPLATES = [
  // ───── 税金（会社員）─────
  {
    id: 'tax-return-employee', title: '確定申告（該当者のみ）', kind: 'deadline',
    when: { work: 'employee' }, applicableOnly: true,
    schedule: { type: 'fixed', dates: [{ m: 3, d: 15 }] },
    todo: '医療費控除・副業の所得・ワンストップ特例を使わない寄附などがある人は申告する（例年2/16〜3/15、曜日で前後）',
    tip: '還付申告だけなら1月から5年間出せる',
    source: NTA,
  },
  {
    id: 'year-end-adjustment', title: '年末調整の書類提出', kind: 'deadline',
    when: { work: 'employee' },
    schedule: { type: 'fixed', dates: [{ m: 11, d: null }] },
    todo: '勤務先の締切までに、控除証明書を添えて提出する',
    tip: '保険料控除証明書・iDeCoの証明書は、届いたら捨てずにまとめておく',
    source: NTA,
  },

  // ───── 税金（個人事業）─────
  {
    id: 'tax-return-self', title: '確定申告（所得税）', kind: 'deadline',
    when: { work: 'self' },
    schedule: { type: 'fixed', dates: [{ m: 3, d: 15 }] },
    todo: '申告書を提出し、納付する（例年2/16〜3/15、曜日で前後）',
    tip: '振替納税にしておくと引き落としが4月下旬になる',
    source: NTA,
  },
  {
    id: 'consumption-tax-self', title: '消費税の確定申告（該当者のみ）', kind: 'deadline',
    when: { work: 'self' }, applicableOnly: true,
    schedule: { type: 'fixed', dates: [{ m: 3, d: 31 }] },
    todo: '課税事業者（インボイス登録をした人を含む）は申告・納付する',
    tip: null,
    source: NTA,
  },
  {
    id: 'prepaid-income-tax', title: '所得税の予定納税（該当者のみ）', kind: 'payment',
    when: { work: 'self' }, applicableOnly: true,
    schedule: { type: 'fixed', dates: [{ m: 7, d: 31, label: '第1期' }, { m: 11, d: 30, label: '第2期' }] },
    todo: '税務署から通知が届いた人だけ。通知の金額を納付する',
    tip: '前年の申告納税額が一定額以上の人に通知が届く',
    source: NTA,
  },
  {
    id: 'business-tax', title: '個人事業税（該当者のみ）', kind: 'payment',
    when: { work: 'self' }, applicableOnly: true,
    schedule: { type: 'fixed', dates: [{ m: 8, d: null, label: '第1期' }, { m: 11, d: null, label: '第2期' }] },
    todo: '都道府県から納税通知書が届いた人だけ。納付する（納期は都道府県による）',
    tip: '事業所得が一定額を超え、対象業種の人に課税される',
    source: LOCAL,
  },
  {
    id: 'resident-tax-self', title: '住民税（普通徴収）', kind: 'payment',
    when: { work: 'self' },
    schedule: { type: 'fixed', dates: [
      { m: 6, d: null, label: '第1期' }, { m: 8, d: null, label: '第2期' },
      { m: 10, d: null, label: '第3期' }, { m: 1, d: null, label: '第4期' },
    ] },
    todo: '6月に届く納税通知書で金額と納期を確認して納付する（納期は自治体による）',
    tip: null,
    source: LOCAL,
  },
  {
    id: 'nhi-notice-self', title: '国民健康保険料の通知', kind: 'payment',
    when: { work: 'self' },
    schedule: { type: 'fixed', dates: [{ m: 6, d: null }] },
    todo: '年額と納期を確認する。口座振替なら残高を確認',
    tip: '国保料は社会保険料控除の対象。払った額を控えておく',
    source: LOCAL,
  },

  // ───── ふるさと納税 ─────
  {
    id: 'furusato-review', title: 'ふるさと納税の今年の枠を見直す', kind: 'deadline', tag: 'お知らせ',
    when: { furusato: true },
    schedule: { type: 'fixed', dates: [{ m: 9, d: null }] },
    notifyDaysBefore: [0],
    todo: '年収の見込みが見えてくる時期。あといくら寄附できそうか確認する',
    tip: '上限は年収・家族構成・他の控除で変わる',
    source: SOUMU,
  },
  {
    id: 'furusato-deadline', title: 'ふるさと納税の年内締切', kind: 'deadline',
    when: { furusato: true },
    schedule: { type: 'fixed', dates: [{ m: 12, d: 31 }] },
    todo: '今年分にしたい寄附は年内に手続と決済を済ませる（受付の締切時刻はサイトによる）',
    tip: '受領証明書は確定申告に使うので保管',
    source: SOUMU,
  },
  {
    id: 'furusato-onestop', title: 'ワンストップ特例の申請期限', kind: 'deadline',
    when: { furusato: true, work: 'employee' },
    schedule: { type: 'fixed', dates: [{ m: 1, d: 10 }] },
    todo: '前年に寄附した自治体へ申請書を出す（翌年1/10必着）',
    tip: '寄附先が6自治体以上、または確定申告をする年は使えない',
    source: SOUMU,
  },
  {
    id: 'furusato-check-resident-tax', title: '住民税の決定通知で控除を確認', kind: 'deadline', tag: 'お知らせ',
    when: { furusato: true },
    schedule: { type: 'fixed', dates: [{ m: 6, d: null }] },
    notifyDaysBefore: [0],
    todo: '住民税の決定通知書の「寄附金税額控除」欄で、ふるさと納税が反映されているか確認する',
    tip: null,
    source: SOUMU,
  },

  // ───── 保険 ─────
  {
    id: 'insurance-annual', title: '保険料の年払い', kind: 'payment',
    when: { insurance: true },
    schedule: { type: 'user', every: 1 },
    todo: '引き落とし口座の残高を確認する',
    tip: '生命保険料は年末調整・確定申告で控除の対象',
    source: null,
  },
  {
    id: 'insurance-certificate', title: '保険料控除証明書が届く', kind: 'deadline', tag: 'お知らせ',
    when: { insurance: true },
    schedule: { type: 'fixed', dates: [{ m: 10, d: null }] },
    notifyDaysBefore: [0],
    todo: '届いたら一か所にまとめる。年末調整・確定申告で使う',
    tip: '紛失したら保険会社に再発行を頼める',
    source: NTA,
  },

  // ───── 車 ─────
  {
    id: 'car-tax', title: '自動車税（種別割）の納付', kind: 'payment',
    when: { car: true },
    schedule: { type: 'fixed', dates: [{ m: 5, d: 31 }] },
    notifyDaysBefore: [25, 7],
    todo: '5月上旬に届く納税通知書で納付する（軽自動車は市区町村から届く）',
    tip: '納付が遅れると、車検の手続で納付確認が取れないことがある',
    source: LOCAL,
  },
  {
    id: 'car-inspection', title: '車検', kind: 'renewal',
    when: { car: true },
    schedule: { type: 'user', every: 2 },
    todo: '整備工場・ディーラーに予約する。車検証で満了日を確認',
    tip: '新車は初回のみ3年。自賠責保険も車検と一緒に更新する',
    source: MLIT,
  },
  {
    id: 'car-insurance', title: '自動車保険（任意保険）の更新', kind: 'renewal',
    when: { car: true },
    schedule: { type: 'user', every: 1 },
    todo: '更新案内が届いたら、補償内容と保険料を見直す',
    tip: null,
    source: null,
  },
  {
    id: 'license-renewal', title: '運転免許の更新', kind: 'renewal',
    when: { car: true },
    schedule: { type: 'user', every: 3 },
    todo: '誕生日の前後1か月が更新期間。更新連絡書が届く',
    tip: '優良運転者は5年ごと。周期は詳細から変えられる',
    source: NPA,
  },

  // ───── 住まい ─────
  {
    id: 'rent-renewal', title: '賃貸契約の更新', kind: 'renewal',
    when: { housing: 'rent' },
    schedule: { type: 'user', every: 2 },
    todo: '更新料・更新手数料の有無を契約書で確認する',
    tip: '引っ越すなら解約予告の期限（1〜2か月前が多い）に注意',
    source: null,
  },
  {
    id: 'rent-fire-insurance', title: '火災保険（借家人賠償）の更新', kind: 'renewal',
    when: { housing: 'rent' },
    schedule: { type: 'user', every: 2 },
    todo: '賃貸の更新と同じ時期のことが多い。更新案内を確認する',
    tip: null,
    source: null,
  },
  {
    id: 'property-tax', title: '固定資産税・都市計画税', kind: 'payment',
    when: { housing: 'own' },
    schedule: { type: 'fixed', dates: [
      { m: 4, d: null, label: '第1期' }, { m: 7, d: null, label: '第2期' },
      { m: 12, d: null, label: '第3期' }, { m: 2, d: null, label: '第4期' },
    ] },
    todo: '4月頃に届く納税通知書で金額と納期を確認する（納期は自治体による）',
    tip: null,
    source: LOCAL,
  },
  {
    id: 'home-fire-insurance', title: '火災保険・地震保険の更新', kind: 'renewal',
    when: { housing: 'own' },
    schedule: { type: 'user', every: 5 },
    todo: '補償内容と保険料を見直す。周期は契約に合わせて詳細から変える',
    tip: '地震保険料は控除の対象（控除証明書を保管）',
    source: null,
  },

  // ───── 転職（日付＝退職日）─────
  {
    id: 'job-resident-tax', title: '住民税の払い方を会社に確認', kind: 'procedure',
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetDays: -14 },
    todo: '最後の給与で一括徴収するか、自分で払う普通徴収に切り替えるか確認する',
    tip: null,
    source: LOCAL,
  },
  {
    id: 'job-health-insurance', title: '健康保険の切り替え', kind: 'procedure',
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetDays: 14 },
    todo: '次の入社まで空く場合：国保に入る／任意継続／家族の扶養のどれにするか決めて手続する',
    tip: '国保は資格喪失日（退職日の翌日）から14日以内、任意継続は20日以内',
    source: MHLW,
  },
  {
    id: 'job-pension', title: '年金の切り替え（国民年金へ）', kind: 'procedure',
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetDays: 14 },
    todo: '次の入社まで空く場合：市区町村で国民年金（第1号）への切り替えを届け出る',
    tip: '保険料の免除・猶予を申請できる場合がある',
    source: NENKIN,
  },
  {
    id: 'job-withholding-slip', title: '源泉徴収票を受け取る', kind: 'procedure',
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetDays: 30 },
    todo: '前の会社の源泉徴収票を受け取り、転職先の年末調整に出す（年内に入社しない場合は確定申告）',
    tip: '退職後1か月以内に交付される決まり',
    source: NTA,
  },
  {
    id: 'job-unemployment', title: '離職票の確認・失業給付の判断', kind: 'procedure',
    when: { jobchange: true },
    schedule: { type: 'event', event: 'jobchange', offsetDays: 14 },
    todo: '次の入社まで空く場合：離職票が届いたらハローワークで手続するか決める',
    tip: '受給できる期間は原則、離職日の翌日から1年',
    source: MHLW,
  },

  // ───── 引っ越し（日付＝引っ越し日）─────
  {
    id: 'move-rent-notice', title: '賃貸の解約予告', kind: 'procedure',
    when: { move: true, housing: 'rent' },
    schedule: { type: 'event', event: 'move', offsetDays: -60 },
    todo: '契約書の解約予告期限（1〜2か月前が多い）までに管理会社へ連絡する',
    tip: null,
    source: null,
  },
  {
    id: 'move-mail-forwarding', title: '郵便の転送届', kind: 'procedure',
    when: { move: true },
    schedule: { type: 'event', event: 'move', offsetDays: -7 },
    todo: '郵便局かe転居で届け出る。旧住所あての郵便が1年間転送される',
    tip: null,
    source: null,
  },
  {
    id: 'move-out-notice', title: '転出届', kind: 'procedure',
    when: { move: true },
    schedule: { type: 'event', event: 'move', offsetDays: 0 },
    todo: '別の市区町村へ移る場合、引っ越し前に旧住所の役所へ届け出る（同じ市区町村内なら転居届）',
    tip: null,
    source: LOCAL,
  },
  {
    id: 'move-in-notice', title: '転入届', kind: 'procedure',
    when: { move: true },
    schedule: { type: 'event', event: 'move', offsetDays: 14 },
    todo: '新住所の役所へ14日以内に届け出る。マイナンバーカード・国保・年金の住所変更も同時に',
    tip: null,
    source: LOCAL,
  },
  {
    id: 'move-license', title: '運転免許証の住所変更', kind: 'procedure',
    when: { move: true, car: true },
    schedule: { type: 'event', event: 'move', offsetDays: 14 },
    todo: '新住所の警察署・運転免許センターで記載事項の変更をする',
    tip: null,
    source: NPA,
  },
  {
    id: 'move-car-registration', title: '車の住所変更登録', kind: 'procedure',
    when: { move: true, car: true },
    schedule: { type: 'event', event: 'move', offsetDays: 15 },
    todo: '車検証の住所を変える（引っ越しから15日以内）。軽自動車は軽自動車検査協会',
    tip: null,
    source: MLIT,
  },
];
