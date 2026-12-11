// 人を導く（支え合い 第1.5段）の計算部品。仕様は design/care_spec.md、文と数値は design/lead_draft.xlsx。
// 仲間の癖・問題行動・良い行動・対処・成熟・防げない出来事。状態は care.people[id].lead に入る。
import LEAD from './lead.generated.json';
import { rel, stageOf, airOf, fillText } from './care_engine.js';

export const LEAD_DATA = LEAD;
const num = (k, d) => {
  const v = Number(LEAD.numbers?.[k]);
  return Number.isFinite(v) ? v : d;
};
export const LEAD_RULES = {
  battleCap: num('問題行動:1回の戦闘での最大数', 2),
  stageGrowth: num('問題行動:段階による増え方（1段階ごと）', 0.5),
  defiantDays: num('問題行動:反発したあと起きやすくなる日数', 3),
  defiantMult: 1.5,
  improveDamp: num('対処:改めたときの癖の減り', 0.8),
  shockEveryDays: num('防げない出来事:起きる間隔の目安', 7),
  incidentScale: num('問題行動:全体の起きやすさ（倍）', 0.35), // シミュレーターで調整：序盤1日3件ほど
  growthMission: 0.15, // 依頼を共にこなすたびの成長点
  growthDice: 0.5, // 判定役で成功したときの成長点
  playerCost: { scold: 4, coach: 3, trust: 2, bench: 2, cover: 2, ignore: 0 },
};
const R = LEAD_RULES;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rnd = (rng) => (rng ? rng() : Math.random());
const pick = (arr, rng) => arr[Math.floor(rnd(rng) * arr.length)];

export const FLAW_BY_ID = Object.fromEntries(LEAD.flaws.map((f) => [f.id, f]));
export const INCIDENT_BY_ID = Object.fromEntries(LEAD.incidents.map((i) => [i.id, i]));
export const GOOD_BY_ID = Object.fromEntries(LEAD.goods.map((g) => [g.id, g]));

// 仲間に癖を付ける（性格の文の言葉→なければランダム）。1〜2つ
export function ensureLead(p, text = '', rng) {
  if (!p || p.isPlayer) return null;
  if (p.lead) return p.lead;
  const scored = LEAD.flaws
    .map((f) => ({ id: f.id, score: f.keywords.filter((k) => text.includes(k)).length }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((f) => f.id);
  const count = rnd(rng) < 0.5 ? 1 : 2;
  const flaws = scored.slice(0, count);
  while (flaws.length < count) {
    const f = pick(LEAD.flaws, rng).id;
    if (!flaws.includes(f)) flaws.push(f);
  }
  p.lead = { flaws: Object.fromEntries(flaws.map((f) => [f, 1])), points: 0, defiantUntil: 0, benched: false, hiddenInjury: false };
  return p.lead;
}

export function maturityIndex(p) {
  const pts = p?.lead?.points || 0;
  let idx = 0;
  LEAD.maturity.forEach((m, i) => {
    if (pts >= m.points) idx = i;
  });
  return idx;
}
export const maturityName = (p) => LEAD.maturity[maturityIndex(p)].name;

export function addGrowth(p, pts) {
  if (!p?.lead) return null;
  const before = maturityIndex(p);
  p.lead.points = Math.max(0, p.lead.points + pts);
  const after = maturityIndex(p);
  return after > before ? LEAD.maturity[after].name : null;
}

// 問題行動の起きやすさ
export function incidentChance(care, id, incident, { day = 0, bossFight = false } = {}) {
  const p = care.people[id];
  if (!p?.lead) return 0;
  const damp = Math.max(0, ...incident.flaws.map((f) => p.lead.flaws[f] || 0));
  if (!damp) return 0;
  const trust = rel(care, id, 'player').t;
  const mat = LEAD.maturity[maturityIndex(p)].incidentMult;
  let chance =
    incident.base *
    (1 + stageOf(p) * R.stageGrowth) *
    (1 - trust / 200) *
    mat *
    (1.2 - airOf(care) / 250) *
    damp *
    R.incidentScale;
  if (p.lead.defiantUntil && day < p.lead.defiantUntil) chance *= R.defiantMult;
  if (bossFight && incident.id === 'B-4') chance *= 1.5;
  return clamp(chance, 0, 0.9);
}

// その場面で起きる問題行動を1つ（なければ null）。filter で場面ごとの条件を足せる
export function rollIncident(care, id, scene, ctx = {}, rng, filter = null) {
  const list = LEAD.incidents.filter((i) => i.scene === scene && (!filter || filter(i)));
  for (const inc of list.sort(() => rnd(rng) - 0.5)) {
    if (rnd(rng) < incidentChance(care, id, inc, ctx)) return inc;
  }
  return null;
}

// 良い行動の起きやすさ：頼れる仲間以上（値切りは一人前以上）。克服した癖に結びつく行動ほど出やすい
export function goodChance(care, id, goodId) {
  const p = care.people[id];
  if (!p?.lead) return 0;
  const idx = maturityIndex(p);
  const need = goodId === 'G-5' ? 1 : 2;
  if (idx < need) return 0;
  const base = LEAD.maturity[idx].goodChance;
  const linked = LEAD.flaws.some((f) => f.goods.includes(goodId) && p.lead.flaws[f.id] !== undefined && p.lead.flaws[f.id] <= R.improveDamp);
  return clamp(base * (linked ? 1.5 : 0.8), 0, 0.6);
}
export function rollGood(care, id, scene, rng) {
  const list = LEAD.goods.filter((g) => g.scene === scene);
  for (const g of list) if (rnd(rng) < goodChance(care, id, g.id)) return g;
  return null;
}

// 問題行動の文（語りと本人の台詞）
export function incidentTexts(care, id, incident, names) {
  const p = care.people[id];
  const vent = p?.traits?.vent || 'say';
  return {
    narration: fillText(incident.narration, names),
    line: fillText(incident.lines[vent] || '', names),
  };
}

// 対処：結果（改める／反発する／萎縮する／効かない）と、その影響
export function respond(care, id, incident, response, { day = 0, observers = [], names = {}, rng } = {}) {
  const p = care.people[id];
  const idx = maturityIndex(p);
  const probs = { ...LEAD.responses[response][idx] };
  const trust = rel(care, id, 'player').t;
  probs.improve *= 0.7 + trust / 100;
  if (response === 'scold' && p.w >= 50) probs.shrink *= 1.5;
  const result = Object.entries(probs).reduce(
    (acc, [k, w]) => {
      acc.roll -= w;
      if (acc.pick === null && acc.roll <= 0) acc.pick = k;
      return acc;
    },
    { roll: rnd(rng) * Object.values(probs).reduce((t, w) => t + w, 0), pick: null }
  ).pick || 'none';

  const link = rel(care, id, 'player');
  const flawId = incident.flaws.find((f) => p.lead.flaws[f] !== undefined) || incident.flaws[0];
  let grew = null;
  if (result === 'improve') {
    if (p.lead.flaws[flawId] !== undefined) p.lead.flaws[flawId] *= R.improveDamp;
    grew = addGrowth(p, 3);
    link.t = clamp(link.t + 3, 0, 100);
  } else if (result === 'defy') {
    link.t = clamp(link.t - 8, 0, 100);
    p.r = clamp(p.r + 10, 0, 100);
    p.lead.defiantUntil = day + R.defiantDays;
  } else if (result === 'shrink') {
    p.w = clamp(p.w + 12, 0, 100);
  }
  // 対処そのものの影響
  if (response === 'bench') {
    p.lead.benchNext = true;
    care.air = clamp(care.air + 3, 0, 100);
    link.t = clamp(link.t - 5, 0, 100);
  }
  if (response === 'cover') {
    link.t = clamp(link.t + 10, 0, 100);
    observers.forEach((o) => (rel(care, o, 'player').t = clamp(rel(care, o, 'player').t - 2, 0, 100)));
  }
  if (response === 'ignore') {
    if (p.lead.flaws[flawId] !== undefined) p.lead.flaws[flawId] = Math.min(1.5, p.lead.flaws[flawId] * 1.1);
    observers.forEach((o) => (rel(care, o, 'player').t = clamp(rel(care, o, 'player').t - 1, 0, 100)));
  }
  const pl = care.people.player;
  if (pl) pl.r = clamp(pl.r + (R.playerCost[response] || 0), 0, 100);
  // 癖が分かる（人物メモ）
  if (!p.known.includes(`flaw:${flawId}`)) p.known.push(`flaw:${flawId}`);

  const vent = p.traits?.vent || 'say';
  return {
    result,
    grew,
    playerLine: fillText(LEAD.responseLines.player[response] || '', names),
    memberLine: fillText(LEAD.responseLines.result[result]?.[vent] || '', names),
  };
}

// 防げない出来事（7日に1回ほど、誰かに）
export function rollShock(care, ids, rng) {
  if (!ids.length || rnd(rng) >= 1 / R.shockEveryDays) return null;
  const id = pick(ids, rng);
  const shock = pick(LEAD.shocks, rng);
  const p = care.people[id];
  if (!p) return null;
  ['e', 'r', 'w'].forEach((c) => (p[c] = clamp(p[c] + (shock[c] || 0), 0, 100)));
  return { id, shock };
}

// 人物メモに出す癖の文
export function flawMemo(key) {
  const f = FLAW_BY_ID[key.replace('flaw:', '')];
  return f ? `癖：${f.name}（${f.desc}）` : null;
}
