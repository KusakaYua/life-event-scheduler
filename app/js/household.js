// 共通形式（世帯ドキュメント）の形と、ライフプラン集計への受け渡し。形の正は spec/common-format.md。
// お金の執事とAIFP（ライフプラン詳細）は、どちらもこの1つのドキュメントを読み書きする（主担当は分けるが制限なし）。
// DOM・保存先に触れない純関数だけにしている（Node のテストで検算できるように）。保存先の読み書きは別に置く。
//
// ■ 決まり
//   金額       ：円の整数。月額は …Monthly、年額は …Annual。今の値段・今の額で入れる
//   未入力     ：null。0（入力済みの0円）と区別する。null の項目は計算で0として扱い、画面に「仮置き」と出す（buildPlan の warnings）
//   給与       ：income.salaryMonthly ＋ income.salaryMode（'gross' 額面 / 'net' 手取り）。保存値は変換しない
//               （手取り→額面の逆算は一意でないため）。計算側がモードを見て、gross は天引き概算（js/deduction.js）を通し、net はそのまま使う
//   計算       ：js/lifeplan.js の buildPlan だけ。簡易表示も詳細表示も同じ結果を要約・展開する（近似計算を別に持たない）

export const STORE_NAME = 'okane-store';   // 端末内ストアの名前
export const HOUSEHOLD_KEY = 'household';  // 世帯ドキュメントのキー（1件）
export const HOUSEHOLD_SCHEMA = 1;
export const WRITERS = ['okane-no-shitsuji', 'aifp']; // meta.updatedBy に入れる名前
export const SALARY_MODES = ['gross', 'net'];
export const RELATIONS = ['self', 'spouse', 'child'];

export function defaultHousehold() {
  return {
    schema: HOUSEHOLD_SCHEMA,
    meta: { updatedAt: null, updatedBy: null },
    people: [],     // [{ id, relation, birthYear, birthDate }]
    income: { salaryMonthly: null, salaryMode: 'gross', bonusAnnual: null, businessMonthly: null },
    expense: { livingMonthly: null, housingMonthly: null },
    assets: { savings: null },
    events: [],     // [{ id, year, label, amount }]
    recurring: [],  // [{ id, label, amountAnnual }]
  };
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const yen = v => (Number.isInteger(v) && v >= 0 ? v : null);
const str = v => (typeof v === 'string' && v ? v : null);
const int = v => (Number.isInteger(v) ? v : null);
const isoDate = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// 読み込んだドキュメントを既定の形に合わせる。金額に入っていた負数・小数・文字は null（未入力）に戻す（推測で直さない）
export function normalizeHousehold(raw) {
  const d = defaultHousehold();
  if (!isObj(raw)) return d;
  const inc = isObj(raw.income) ? raw.income : {};
  const exp = isObj(raw.expense) ? raw.expense : {};
  const meta = isObj(raw.meta) ? raw.meta : {};
  return {
    schema: HOUSEHOLD_SCHEMA,
    meta: { updatedAt: str(meta.updatedAt), updatedBy: WRITERS.includes(meta.updatedBy) ? meta.updatedBy : null },
    people: (Array.isArray(raw.people) ? raw.people : []).filter(isObj).map((p, i) => {
      const birthDate = isoDate(p.birthDate);
      return {
        id: str(p.id) || `p${i + 1}`,
        relation: RELATIONS.includes(p.relation) ? p.relation : 'child',
        birthYear: int(p.birthYear) ?? (birthDate ? Number(birthDate.slice(0, 4)) : null),
        birthDate,
      };
    }),
    income: {
      salaryMonthly: yen(inc.salaryMonthly),
      salaryMode: SALARY_MODES.includes(inc.salaryMode) ? inc.salaryMode : 'gross',
      bonusAnnual: yen(inc.bonusAnnual),
      businessMonthly: yen(inc.businessMonthly),
    },
    expense: { livingMonthly: yen(exp.livingMonthly), housingMonthly: yen(exp.housingMonthly) },
    assets: { savings: yen(isObj(raw.assets) ? raw.assets.savings : null) },
    events: (Array.isArray(raw.events) ? raw.events : []).filter(e => isObj(e) && Number.isInteger(e.year)).map((e, i) => ({
      id: str(e.id) || `e${i + 1}`, year: e.year, label: str(e.label) || '', amount: yen(e.amount),
    })),
    recurring: (Array.isArray(raw.recurring) ? raw.recurring : []).filter(isObj).map((r, i) => ({
      id: str(r.id) || `r${i + 1}`, label: str(r.label) || '', amountAnnual: yen(r.amountAnnual),
    })),
  };
}

// 書き込むときに meta を付ける（書いた側が呼ぶ）
export function stampHousehold(household, updatedBy, now = new Date()) {
  if (!WRITERS.includes(updatedBy)) throw new Error(`updatedBy は ${WRITERS.join(' / ')} のどれか`);
  return { ...household, meta: { updatedAt: now.toISOString(), updatedBy } };
}

// 年額にする（どちらも null なら null＝未入力。片方だけ入っていればその分だけ）
const annualOf = (monthly, annual = null) => (monthly == null && annual == null ? null : (monthly ?? 0) * 12 + (annual ?? 0));

/**
 * 世帯ドキュメント → js/lifeplan.js の buildPlan の input
 * 生年月日が年だけのときは、その年の1月1日として渡す（年齢は「年 − 生まれ年」なので結果は変わらない。子の入学年だけは月日で変わるので注意を出す）
 * @returns {{ input: object, notes: string[] }} notes は画面に出す「仮置き」の注意（buildPlan の warnings に足して出す）
 */
export function householdToPlanInput(raw) {
  const hh = normalizeHousehold(raw);
  const notes = [];
  const { income } = hh;
  const salaryAnnual = annualOf(income.salaryMonthly, income.bonusAnnual);
  const birthOf = p => p.birthDate || (p.birthYear != null ? `${p.birthYear}-01-01` : null);
  const people = hh.people.map(p => {
    if (p.relation === 'child' && !p.birthDate && p.birthYear != null) notes.push('子どもの生年月日が年だけなので、1月1日生まれとして入学の年を置いています');
    const base = {
      id: p.id, name: p.relation === 'self' ? '本人' : p.relation === 'spouse' ? '配偶者' : '子ども',
      birth: birthOf(p), relation: p.relation, retireAge: null,
      incomes: {}, pension: { perYear: null, startAge: null }, prefecture: null, spouseDeduction: false, dependents: 0,
    };
    if (p.relation !== 'self') return base;
    return {
      ...base,
      // 共通形式の収入は本人の分。null は未入力のまま渡す（buildPlan が0円で計算した旨を出す）
      incomesYen: { salaryMain: salaryAnnual, business: annualOf(income.businessMonthly) },
      salaryNet: income.salaryMode === 'net',
    };
  });
  return {
    input: {
      people,
      livingMonthly: hh.expense.livingMonthly,
      housingMonthly: hh.expense.housingMonthly,
      savings: hh.assets.savings,
      events: hh.events.map(e => ({ id: e.id, year: e.year, label: e.label, amount: e.amount, personId: null })),
      recurring: hh.recurring,
    },
    notes: [...new Set(notes)],
  };
}
