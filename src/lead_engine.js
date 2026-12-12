// 人を導く（特性：表と裏）の計算部品。仕様は design/care_spec.md、文と数値は design/lead_draft.xlsx。
// 仲間の特性は、良く出れば表・悪く出れば裏。どちらが出るかは自覚・心身の状態・信頼で決まる。
// プレイヤーのフィードバック（裏には叱る・諭す…、表には認める）で自覚が育つ。状態は care.people[id].lead に入る。
import LEAD from './lead.generated.json';
import { rel, stageOf, fillText } from './care_engine.js';

export const LEAD_DATA = LEAD;
const num = (k, d) => {
  const v = Number(LEAD.numbers?.[k]);
  return Number.isFinite(v) ? v : d;
};
export const LEAD_RULES = {
  rates: {
    battle: num('頻度:戦闘：仲間1人が特性を表か裏で出す確率', 55) / 100,
    dice: num('頻度:ダイス：1行程で誰かが出す確率（1人あたり）', 15) / 100,
    mission: num('頻度:依頼の決着：1人あたり', 15) / 100,
    town: num('頻度:町：1人あたり', 25) / 100,
    rest: num('頻度:休息：1人あたり', 25) / 100,
    morning: num('頻度:朝の無駄遣い（楽天家の裏）：1人あたり', 8) / 100,
  },
  battleSecond: num('頻度:戦闘：同じ人が2回目を出す確率', 35) / 100,
  carryTurns: num('頻度:戦闘：条件付きの裏（支援を拒む・怪我を隠す）が条件待ちで持ち越す番の数', 2),
  fallback: { 'B-5': 'B-8', 'B-6': 'B-9' },
  defiantDays: num('反発:反発したあと裏に出やすくなる日数', 3),
  cockyDays: 2,
  masteredPower: 1.2,
  growthMission: 0.15,
  growthDice: 0.5,
  growthFeedback: num('成長:フィードバックが届いたときの成長点', 2),
  playerCost: { scold: 4, coach: 3, trust: 2, bench: 2, cover: 2, ignore: 0, praise: 0 },
};
const R = LEAD_RULES;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rnd = (rng) => (rng ? rng() : Math.random());
const pick = (arr, rng) => arr[Math.floor(rnd(rng) * arr.length)];

export const TRAIT_BY_ID = Object.fromEntries(LEAD.traits.map((t) => [t.id, t]));
export const MANIFEST_BY_ID = Object.fromEntries(LEAD.manifests.map((m) => [m.id, m]));
export const GOOD_BY_ID = Object.fromEntries(LEAD.goods.map((g) => [g.id, g]));

// 仲間に特性を付ける（性格の文の言葉→なければランダム）。1〜2つ。以前の「癖」（減り具合）は自覚に引き継ぐ
export function ensureLead(p, text = '', rng) {
  if (!p || p.isPlayer) return null;
  if (p.lead?.traits) return p.lead;
  if (p.lead?.flaws) {
    const traits = {};
    Object.entries(p.lead.flaws).forEach(([id, damp]) => {
      if (TRAIT_BY_ID[id]) traits[id] = { xp: damp <= 0.65 ? 5 : damp <= 0.85 ? 2 : 0 };
    });
    p.lead = { ...p.lead, traits };
    delete p.lead.flaws;
    return p.lead;
  }
  const scored = LEAD.traits
    .map((t) => ({ id: t.id, score: t.keywords.filter((k) => text.includes(k)).length }))
    .filter((t) => t.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((t) => t.id);
  const count = rnd(rng) < 0.5 ? 1 : 2;
  const ids = scored.slice(0, count);
  while (ids.length < count) {
    const t = pick(LEAD.traits, rng).id;
    if (!ids.includes(t)) ids.push(t);
  }
  p.lead = { traits: Object.fromEntries(ids.map((t) => [t, { xp: 0 }])), points: 0, defiantUntil: 0, benched: false, hiddenInjury: false };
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

export function awarenessIndex(p, traitId) {
  const xp = p?.lead?.traits?.[traitId]?.xp || 0;
  let idx = 0;
  LEAD.awareness.forEach((a, i) => {
    if (xp >= a.xp) idx = i;
  });
  return idx;
}

// 表が出る割合：自覚の段階が基本。張りつめるほど裏、信頼が厚いほど表。反発中・調子に乗っている間は裏に傾く
export function lightChance(care, id, traitId, day = 0) {
  const p = care.people[id];
  if (!p?.lead?.traits?.[traitId]) return 0;
  const t = p.lead.traits[traitId];
  let c = LEAD.awareness[awarenessIndex(p, traitId)].lightPct;
  c -= stageOf(p) * 0.1;
  c += (rel(care, id, 'player').t - 20) / 300;
  c += (1 - LEAD.maturity[maturityIndex(p)].incidentMult) * 0.2;
  if (p.lead.defiantUntil && day < p.lead.defiantUntil) c -= 0.2;
  if (t.cockyUntil && day < t.cockyUntil) c -= 0.2;
  return clamp(c, 0.05, 0.95);
}

// その場面で、特性が表か裏で出るか。出なければ null
// opts.rate で確率を上書き、opts.filter で現れ方を絞れる
const isHide = (m) => /隠|拒/.test(m.name);
export function rollManifest(care, id, scene, { day = 0, rate = null, filter = null, bossFight = false, lightBonus = 0 } = {}, rng) {
  const p = care.people[id];
  if (!p?.lead?.traits) return null;
  let chance = rate ?? R.rates[scene] ?? 0;
  if (rnd(rng) >= chance) return null;
  const owned = Object.keys(p.lead.traits).filter((tid) => LEAD.manifests.some((m) => m.scene === scene && m.traits.includes(tid) && (!filter || filter(m))));
  if (!owned.length) return null;
  const traitId = pick(owned, rng);
  let light = lightChance(care, id, traitId, day);
  if (bossFight && traitId === 'F-6') light -= 0.15; // 慎重な人は強敵の前ですくみやすい
  // 指導のスタイル：褒美の約束・見せしめを見た・期待をかけられた
  light += lightBonus + (p.lead.promise ? 0.15 : 0) + (p.lead.awedUntil > day ? 0.1 : 0);
  const side = rnd(rng) < light ? 'light' : 'shadow';
  const pool = LEAD.manifests.filter((m) => m.scene === scene && m.side === side && m.traits.includes(traitId) && (!filter || filter(m)));
  if (!pool.length) return null;
  let m = pick(pool, rng);
  if (side === 'shadow') {
    // 恐れが溜まると「隠す・拒む」に寄り、場を整えた後はそれが出にくい
    const hidePool = pool.filter(isHide);
    if (!isHide(m) && hidePool.length && (p.lead.fear || 0) >= 50 && rnd(rng) < 0.15) m = pick(hidePool, rng);
    if (isHide(m) && care.leader?.safeUntil > day && rnd(rng) < 0.15) return null;
  }
  if (!p.known.includes(`trait:${traitId}`)) p.known.push(`trait:${traitId}`);
  return { ...m, traitId, power: awarenessIndex(p, traitId) >= 3 && side === 'light' ? R.masteredPower : 1 };
}

// 現れ方の文（語りと本人の台詞）
export function manifestTexts(care, id, m, names) {
  const vent = care.people[id]?.traits?.vent || 'say';
  const line = m.side === 'light' ? m.lines.say : m.lines[vent] || m.lines.say;
  return { narration: fillText(m.narration, names), line: fillText(line || '', names) };
}

// 良い行動（成熟）：頼れる仲間から
export function goodChance(care, id) {
  const p = care.people[id];
  if (!p?.lead) return 0;
  const idx = maturityIndex(p);
  return idx >= 2 ? LEAD.maturity[idx].goodChance : 0;
}

function weightedPick(probs, rng) {
  const total = Object.values(probs).reduce((t, w) => t + w, 0);
  let roll = rnd(rng) * total;
  for (const [k, w] of Object.entries(probs)) {
    roll -= w;
    if (roll <= 0) return k;
  }
  return Object.keys(probs).pop();
}

// フィードバック：裏には scold/coach/trust/bench/cover/ignore、表には praise（認める）
// mods（指導のスタイル）：improve/defy/shrink の倍率、accept の倍率、cost（心身の手間）、force（結果を決める）、line（主人公の台詞）、xp（自覚の経験の倍率）
export function feedback(care, id, m, response, { day = 0, observers = [], names = {}, rng, mods = {} } = {}) {
  const p = care.people[id];
  const idx = maturityIndex(p);
  const traitId = m.traitId || m.traits.find((t) => p.lead.traits[t]) || m.traits[0];
  const trait = p.lead.traits[traitId] || (p.lead.traits[traitId] = { xp: 0 });
  const link = rel(care, id, 'player');
  const beforeAware = awarenessIndex(p, traitId);
  let result;
  let grew = null;
  if (response === 'praise') {
    const probs = { ...LEAD.praise[idx] };
    probs.accept *= (0.7 + link.t / 100) * (mods.improve ?? 1);
    if (mods.bad != null) probs.cocky *= mods.bad;
    result = mods.force || weightedPick(probs, rng);
    if (result === 'accept') {
      trait.xp += 1 * (mods.xp ?? 1);
      grew = addGrowth(p, R.growthFeedback);
      link.t = clamp(link.t + 4, 0, 100);
    } else if (result === 'cocky') {
      trait.cockyUntil = day + R.cockyDays;
    }
  } else {
    const probs = { ...LEAD.responses[response][idx] };
    probs.improve *= (0.7 + link.t / 100) * (mods.improve ?? 1);
    if (response === 'scold' && p.w >= 50) probs.shrink *= 1.5;
    probs.defy *= (mods.bad ?? 1) * (mods.defy ?? 1);
    probs.shrink *= (mods.bad ?? 1) * (mods.shrink ?? 1);
    if (mods.shift) {
      // 好み：効かない から 改める へ（負なら逆、反発にも足す）
      const d = Math.min(probs.none, Math.max(-probs.improve, mods.shift * 100));
      probs.improve += d;
      probs.none -= d;
      if (mods.shift < 0) probs.defy += -mods.shift * 100;
    }
    result = mods.force || weightedPick(probs, rng);
    if (result === 'improve') {
      trait.xp += 1 * (mods.xp ?? 1);
      grew = addGrowth(p, R.growthFeedback);
      link.t = clamp(link.t + 3, 0, 100);
    } else if (result === 'defy') {
      link.t = clamp(link.t - 8, 0, 100);
      p.r = clamp(p.r + 10, 0, 100);
      p.lead.defiantUntil = day + R.defiantDays;
    } else if (result === 'shrink') {
      p.w = clamp(p.w + 12, 0, 100);
    } else if (result === 'none' && mods.noneXp) {
      trait.xp += mods.noneXp;
    }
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
      trait.xp = Math.max(0, trait.xp - 0.5);
      observers.forEach((o) => (rel(care, o, 'player').t = clamp(rel(care, o, 'player').t - 1, 0, 100)));
    }
  }
  const pl = care.people.player;
  if (pl) pl.r = clamp(pl.r + (mods.cost ?? R.playerCost[response] ?? 0), 0, 100);
  const afterAware = awarenessIndex(p, traitId);
  const vent = p.traits?.vent || 'say';
  return {
    result,
    grew,
    awareUp: afterAware > beforeAware ? LEAD.awareness[afterAware].memo[traitId] : null,
    playerLine: mods.line != null ? fillText(mods.line, names) : fillText(LEAD.responseLines.player[response]?.[m.scene] || LEAD.responseLines.player[response]?.default || Object.values(LEAD.responseLines.player[response] || {})[0] || '', names),
    memberLine: mods.memberLine != null ? fillText(mods.memberLine, names) : fillText(LEAD.responseLines.result[result]?.[vent] || '', names),
  };
}

// 防げない出来事（7日に1回ほど、誰かに）
export function rollShock(care, ids, rng) {
  const every = num('防げない出来事:起きる間隔の目安', 7);
  if (!ids.length || rnd(rng) >= 1 / every) return null;
  const id = pick(ids, rng);
  const shock = pick(LEAD.shocks, rng);
  const p = care.people[id];
  if (!p) return null;
  ['e', 'r', 'w'].forEach((c) => (p[c] = clamp(p[c] + (shock[c] || 0), 0, 100)));
  return { id, shock };
}

// 人物メモ：表に出たことのある特性について、今の自覚の段階の文
export function traitMemo(p) {
  if (!p?.lead?.traits) return [];
  return Object.keys(p.lead.traits)
    .filter((tid) => p.known.includes(`trait:${tid}`))
    .map((tid) => {
      const a = LEAD.awareness[awarenessIndex(p, tid)];
      return `【${TRAIT_BY_ID[tid].name}】${a.memo[tid]}（${a.name}）`;
    });
}
