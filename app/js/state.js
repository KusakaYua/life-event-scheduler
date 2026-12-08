// 保存データの形と読み書き。v1は端末内（localStorage）保存。
// サーバー保存に移るときは load/save の中身だけ差し替えれば済むよう、画面側はこの2関数しか使わない。

import { PAYMENT_CHECKS } from '../data/diagnosis.js';

export const STORAGE_KEY = 'okane-no-shitsuji:v1';
export const BACKUP_APP = 'okane-no-shitsuji';
export const SCHEMA_VERSION = 1;

export function defaultProfile() {
  return {
    done: false,
    startedAt: null, // 最初に診断した日。これより前の期限は「期限超過」に数えない
    housing: null, work: null,                 // 初回診断（data/diagnosis.js の QUESTIONS）
    // 定期払いの確認（PAYMENT_CHECKS）。null は「まだ答えていない」。答えたキーは paymentChecks に答えた日を入れる
    car: null, carCount: null, license: null, furusato: null, insurance: null,
    income: null, jobchange: null, move: null,
    paymentChecks: {},
    eventDates: { jobchange: null, move: null },
  };
}

// 簡易ライフプラン表の入力。金額は帯（幅）で持ち、正確な額は聞かない（正確な額への差し替えは詳細ページ側）。年金の見込額だけは円の整数（任意）
//   people : [{ id, name, birth:'YYYY-MM-DD', relation:'self'|'spouse'|'child'|'other', retireAge,
//              incomes:{ salaryMain, salarySide, business, sideMisc }（帯の値。data/lifeplan.js の INCOME_KINDS）,
//              pension:{ perYear(円・額面), startAge }, prefecture（協会けんぽの都道府県）, spouseDeduction, dependents }]
//   events : [{ id, year, label, amount(円・今の値段), personId }]
export function defaultLifeplan() {
  return { people: [], livingBand: null, savingsBand: null, events: [] };
}

export function defaultState() {
  return {
    v: SCHEMA_VERSION,
    profile: defaultProfile(),
    settings: {},   // テンプレート項目ごとの個別設定 { [id]: { month, day, every, baseYear, amount, todo, hidden } }
    customs: [],    // カスタム項目 { id, title, todo, freq, month, day, year, preset, amount }
    checks: {},     // 払った（済んだ）チェック { [occurrenceKey]: 'YYYY-MM-DD' }
    furusato: [],   // { id, city, amount, item, date, onestop }
    payments: [],   // 支払いメモ { id, date, amount, note }
    lifeplan: defaultLifeplan(), // 簡易ライフプラン表の入力（js/lifeplan.js の buildPlan の input）
    plan: 'free',
  };
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

// 定期払いの確認ができる前（診断で全部聞いていたころ）に診断を終えた人は、確認を「答え済み」とみなす
// （答えは診断のときのものが profile に入っているため、同じことを聞き直さない）
function normalizeProfile(raw, d) {
  const p = isObj(raw) ? raw : {};
  const out = { ...d, ...p, eventDates: { ...d.eventDates, ...(isObj(p.eventDates) ? p.eventDates : {}) } };
  if (!isObj(p.paymentChecks)) {
    out.paymentChecks = p.done ? Object.fromEntries(PAYMENT_CHECKS.map(q => [q.key, p.startedAt || true])) : {};
  }
  return out;
}

// 読み込んだデータを既定の形に合わせる（壊れた・古い形のデータで画面が落ちないように）
export function normalize(raw) {
  const d = defaultState();
  if (!isObj(raw)) return d;
  return {
    v: SCHEMA_VERSION,
    profile: normalizeProfile(raw.profile, d.profile),
    settings: isObj(raw.settings) ? raw.settings : {},
    customs: Array.isArray(raw.customs) ? raw.customs : [],
    checks: isObj(raw.checks) ? raw.checks : {},
    furusato: Array.isArray(raw.furusato) ? raw.furusato : [],
    payments: Array.isArray(raw.payments) ? raw.payments : [],
    plan: typeof raw.plan === 'string' ? raw.plan : 'free',
    lifeplan: normalizeLifeplan(raw.lifeplan),
  };
}

export function load(storage) {
  try {
    const s = storage.getItem(STORAGE_KEY);
    return s ? normalize(JSON.parse(s)) : defaultState();
  } catch {
    return defaultState();
  }
}

// 保存に失敗したら false（プライベートモード等）。画面側で警告を出す
export function save(storage, state) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; } catch { return false; }
}

// 「データを全て削除」：この端末に保存したこのアプリのデータを全部消す（同じ保存先にある他サイト・他アプリのデータには触らない）。
// 今は STORAGE_KEY の1件だけだが、将来キーが増えても消し漏れないよう、アプリ名で始まるキーをまとめて消す。消せなかったら false
export function wipe(storage) {
  try {
    const keys = [STORAGE_KEY];
    for (let i = 0; i < (storage.length ?? 0); i++) {
      const k = storage.key(i);
      if (k && k.startsWith(`${BACKUP_APP}:`)) keys.push(k);
    }
    for (const k of new Set(keys)) storage.removeItem(k);
    return storage.getItem(STORAGE_KEY) === null;
  } catch {
    return false;
  }
}

export function toBackup(state, now = new Date()) {
  return { app: BACKUP_APP, v: SCHEMA_VERSION, exportedAt: now.toISOString(), state };
}

// バックアップの形式チェック。別アプリのJSONや試作版のJSONを読み込んで上書きする事故を防ぐ
export function fromBackup(obj) {
  if (!isObj(obj) || obj.app !== BACKUP_APP || !isObj(obj.state)) throw new Error('形式が違います');
  if (typeof obj.v !== 'number' || obj.v > SCHEMA_VERSION) throw new Error('新しい版のデータです');
  return normalize(obj.state);
}

export const newId = (prefix = '') => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const INCOME_KEYS = ['salaryMain', 'salarySide', 'business', 'sideMisc'];
function normalizeLifeplan(raw) {
  const d = defaultLifeplan();
  if (!isObj(raw)) return d;
  const str = v => (typeof v === 'string' ? v : null);
  const int = v => (Number.isInteger(v) ? v : null);
  return {
    people: (Array.isArray(raw.people) ? raw.people : []).filter(isObj).map(p => ({
      id: str(p.id) || newId(), name: str(p.name) || '', birth: str(p.birth),
      relation: ['self', 'spouse', 'child', 'other'].includes(p.relation) ? p.relation : 'other',
      retireAge: int(p.retireAge),
      incomes: Object.fromEntries(INCOME_KEYS.map(k => [k, str(p.incomes?.[k])])),
      pension: { perYear: int(p.pension?.perYear), startAge: int(p.pension?.startAge) },
      prefecture: str(p.prefecture),
      spouseDeduction: p.spouseDeduction === true,
      dependents: Number.isInteger(p.dependents) && p.dependents > 0 ? p.dependents : 0,
    })),
    livingBand: str(raw.livingBand), savingsBand: str(raw.savingsBand),
    events: (Array.isArray(raw.events) ? raw.events : []).filter(e => isObj(e) && Number.isInteger(e.year)).map(e => ({
      id: str(e.id) || newId(), year: e.year, label: str(e.label) || '', amount: int(e.amount), personId: str(e.personId),
    })),
  };
}
