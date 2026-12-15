// 絆（好感度・信頼度）・1on1・助け合いの計算部品。仕様は design/care_spec.md の第1.8段、文と数値は design/bond_draft.xlsx。
// 好感度（affection）と信頼度（trust）は仲間の値（save.party[].affection / trust、0〜1000）。
// 上がり方は高いほど鈍り、下がる場面では特性と成熟で下がり方が変わる。
import B from './bond.generated.json';
import { rel, stageOf, fillText, resolveCare } from './care_engine.js';
import { maturityIndex, MANIFEST_BY_ID } from './lead_engine.js';
import { ensureLeader, learnedOptions, optionsFor, applyOption, followUp, ensurePref, LEADER_DATA, rankIndex } from './leader_engine.js';

export const BOND_DATA = B;
const num = (k, d) => {
  const v = Number(B.numbers?.[k]);
  return Number.isFinite(v) ? v : d;
};
const list = (k, d) => {
  const v = String(B.numbers?.[k] ?? '').split(/[／/]/).map(Number).filter(Number.isFinite);
  return v.length ? v : d;
};
export const BOND_RULES = {
  minGain: num('上がり方:高いほど鈍る（最小の倍率）', 0.15),
  neglectDays: num('しばらく話していない:日数', 3),
  goodAt: num('1on1:良い手応えになる値', 2),
  trustHigh: num('1on1:信頼度が高いと打ち解けやすい', 500),
  trustLow: num('1on1:信頼度が低いと打ち解けにくい', 100),
  supportStage: list('支え:主人公の様子による倍率（落ち着き／張りつめ／限界／崩れの淵）', [0.7, 1, 1.5, 2]),
  supportMaturity: list('支え:成熟による倍率（新人／一人前／頼れる仲間／任せられる人）', [0.8, 1, 1.2, 1.4]),
  supportPerDay: num('支え:1日に起きる最大の回数', 2),
};
const R = BOND_RULES;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rnd = (rng) => (rng ? rng() : Math.random());
const pick = (arr, rng) => arr[Math.floor(rnd(rng) * arr.length)];
const memberOf = (save, id) => (save.party || []).find((m) => m.id === id);

// ---------------------------------------------------------------------------
// 好感度・信頼度
// 上げる：高いほど鈍る
export function bondGain(save, id, { aff = 0, trust = 0 } = {}) {
  const m = memberOf(save, id);
  if (!m) return { aff: 0, trust: 0 };
  const up = (cur, d) => (d > 0 ? Math.max(1, Math.round(d * Math.max(R.minGain, 1 - (cur || 0) / 1000))) : Math.round(d));
  const da = up(m.affection, aff);
  const dt = up(m.trust, trust);
  m.affection = clamp((m.affection || 0) + da, 0, 1000);
  m.trust = clamp((m.trust || 0) + dt, 0, 1000);
  if (save.care?.people?.[id] && dt) {
    const link = rel(save.care, id, 'player');
    link.t = clamp(link.t + dt / 10, 0, 100);
  }
  return { aff: da, trust: dt };
}

// 下がる場面の倍率：特性（持っている特性の平均）×成熟
export function dropMult(save, id, key) {
  const row = B.drops[key];
  const p = save.care?.people?.[id];
  const traits = Object.keys(p?.lead?.traits || {});
  const t = traits.length ? traits.reduce((s, tid) => s + (row?.traits?.[tid] ?? 1), 0) / traits.length : 1;
  const mi = p?.lead ? maturityIndex(p) : 1;
  return t * (B.maturity[mi] ?? 1);
}

// 下げる。scale で場面の強さを足せる。返り値：実際の値とその場面の名前
export function bondDrop(save, id, key, scale = 1) {
  const row = B.drops[key];
  const m = memberOf(save, id);
  if (!row || !m) return null;
  const k = dropMult(save, id, key) * scale;
  const da = Math.round(row.aff * k);
  const dt = Math.round(row.trust * k);
  if (!da && !dt) return null;
  m.affection = clamp((m.affection || 0) + da, 0, 1000);
  m.trust = clamp((m.trust || 0) + dt, 0, 1000);
  if (save.care?.people?.[id] && dt) {
    const link = rel(save.care, id, 'player');
    link.t = clamp(link.t + dt / 10, 0, 100);
  }
  return { id, name: m.name, aff: da, trust: dt, label: row.label };
}

// 下がったことの文（「セドリック：好感度−12」）
export function dropText(d) {
  if (!d) return '';
  const parts = [];
  if (d.aff) parts.push(`好感度${d.aff}`);
  if (d.trust) parts.push(`信頼度${d.trust}`);
  return `${d.name}：${d.label}（${parts.join('・')}）`;
}

// 主人公の負担
export function burden(care, key, n = 1) {
  const b = B.burden[key];
  const pl = care?.people?.player;
  if (!b || !pl || n <= 0) return;
  ['e', 'r', 'w'].forEach((c) => (pl[c] = clamp(pl[c] + (b[c] || 0) * n, 0, 100)));
}

// しばらく話していない：毎晩
export function nightlyNeglect(save, ids, day) {
  const care = save.care;
  const out = [];
  ids.forEach((id) => {
    const p = care?.people?.[id];
    if (!p) return;
    if (p.lastTalk == null) p.lastTalk = day;
    if (day - p.lastTalk > R.neglectDays) {
      const d = bondDrop(save, id, 'neglect');
      if (d) out.push(d);
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// 1on1
// 直近3日に出た表・裏（戦闘も含む）。一度話した出来事は消える
export function logTrait(care, ev) {
  const day = ev.day || care.day || 0;
  care.traitLog = [...(care.traitLog || []).filter((e) => e.day >= day - 2), { ...ev, day, key: `${day}:${ev.memberId}:${ev.manifestId}:${(care.traitLog || []).length}` }];
}
export function talkTopics(care, id, day) {
  const seen = new Set();
  return (care.traitLog || [])
    .filter((e) => e.memberId === id && e.day >= day - 2 && !e.discussed)
    .reverse()
    .filter((e) => (seen.has(e.manifestId) ? false : seen.add(e.manifestId)))
    .slice(0, 4);
}
export function markDiscussed(care, key) {
  (care.traitLog || []).forEach((e) => {
    if (e.key === key) e.discussed = true;
  });
}

const learnedSet = (care) => new Set(learnedOptions(ensureLeader(care)));
export function openerOptions(care) {
  const got = learnedSet(care);
  return B.openers.filter((o) => !o.requires || got.has(o.requires));
}
export function closerOptions(care) {
  const got = learnedSet(care);
  return B.closers.filter((o) => !o.requires || got.has(o.requires));
}
// 本題で使える声のかけ方（皆の前でするものは除く）
const PUBLIC = new Set(['M-1', 'bench', 'ignore', 'V-3']);
export function coreOptions(care, side) {
  return optionsFor(ensureLeader(care), side).filter((o) => !PUBLIC.has(o.id));
}

const rating = (d) => (d >= R.goodAt ? 'good' : d >= 1 ? 'ok' : 'bad');

// 切り出し・締めの手応え
function approachDelta(save, id, ap, round) {
  const care = save.care;
  const p = care.people[id];
  const m = memberOf(save, id);
  const vent = p?.traits?.vent || 'say';
  let d = (ap.base || 0) + (ap.vent?.[vent] || 0);
  const traits = Object.keys(p?.lead?.traits || {});
  if ((ap.traits || []).some((t) => traits.includes(t))) d += 1;
  // 覚えたスタイルの手法：相手の好みに合えば+1、苦手なら−1
  const req = ap.requires && LEADER_DATA.options.find((o) => o.id === ap.requires);
  const pref = p?.lead ? ensurePref(p) : null;
  if (req?.style && pref) {
    if (pref.like === req.style) d += 1;
    if (pref.dislike === req.style) d -= 1;
  }
  if ((m?.trust || 0) >= R.trustHigh) d += 1;
  if ((m?.trust || 0) < R.trustLow) d -= 1;
  if (round === 'open' && stageOf(p) >= 2 && !['O-1', 'O-3', 'O-5'].includes(ap.id)) d -= 1;
  return d;
}
const reply = (round, res, vent, names) => fillText(B.replies[round]?.[res]?.[vent] || '', names);

// 1回目：切り出し
export function talkOpen(save, id, apId, names) {
  const ap = B.openers.find((o) => o.id === apId);
  const d = approachDelta(save, id, ap, 'open');
  const vent = save.care.people[id]?.traits?.vent || 'say';
  const res = rating(d);
  return { delta: d, res, playerLine: fillText(ap.line, names), memberLine: reply('open', res, vent, names) };
}

// 2回目（表・裏の話題）：声のかけ方。打ち解けているほど効く
export function talkCoreTrait(save, id, ev, optId, open, { day, names, rank }) {
  const care = save.care;
  const boost = { improve: 1 + 0.15 * Math.max(0, open), bad: Math.max(0.4, 1 - 0.1 * open) };
  const res = applyOption(care, { ...ev, rank }, optId, { day, observers: [], names, boost });
  const d = { improve: 2, accept: 2, none: 0, pending: 1, team: 0, cocky: 0, defy: -2, shrink: -1 }[res.result] ?? 0;
  return { delta: d, res };
}

// 2回目（調子の話題）：見立て
export function talkCoreHyp(save, id, hyp, names, rng) {
  const p = save.care.people[id];
  const vent = p?.traits?.vent || 'say';
  const top = ['e', 'r', 'w'].reduce((b, c) => (p[c] > p[b] ? c : b), 'e');
  let res;
  let d;
  if (hyp === 'leave') {
    res = 'leave';
    d = 1;
  } else if (hyp === top) {
    res = vent === 'hide' && rnd(rng) < 0.5 ? 'deny' : 'hit';
    d = res === 'hit' ? 2 : 1;
  } else {
    res = 'miss';
    d = -1;
  }
  return { delta: d, res, playerLine: fillText(B.hypLines[hyp] || '', names), memberLine: reply('hyp', res, vent, names) };
}

// 3回目（表・裏の話題）：締め。約束は次の戦い・依頼に効く
export function talkCloseTrait(save, id, ev, apId, coreGood, { day, names, rank }) {
  const ap = B.closers.find((o) => o.id === apId);
  const care = save.care;
  const d = approachDelta(save, id, ap, 'close');
  const vent = care.people[id]?.traits?.vent || 'say';
  const res = rating(d);
  let note = null;
  if (ap.follow) note = followUp(care, { ...ev, rank }, ap.follow, day);
  if (ap.id === 'X-2' && coreGood) {
    const t = care.people[id]?.lead?.traits?.[ev.traitId];
    if (t) {
      t.xp += 0.5;
      note = '次にどうするか、自分の言葉で決めた';
    }
  }
  return { delta: d, res, note, playerLine: fillText(ap.line, names), memberLine: reply('close', res, vent, names) };
}

// 3回目（調子の話題）：関わり方
export function talkCloseWay(save, id, hyp, way, open, { mult = 1, uMult = 1, names }) {
  const care = save.care;
  const r = resolveCare(care, 'player', id, hyp === 'leave' ? 'leave' : hyp, hyp === 'leave' ? 'leave' : way, {
    mult: mult * (1 + 0.15 * Math.max(0, open)),
    uMult,
    names,
  });
  const d = { deep: 2, good: 1, little: 0, miss: -1, leaveOk: 1, leaveBad: -1 }[r.result] ?? 0;
  return { delta: d, res: r, playerLine: fillText(hyp === 'leave' ? '' : B.wayLines[way] || '', names), memberLine: r.text };
}

// 結果：打ち解け度の合計で決まる
export function talkFinish(save, id, total, { day, mult = 1 } = {}) {
  const care = save.care;
  const row = B.results.find((r) => total >= r.min) || B.results[B.results.length - 1];
  const p = care.people[id];
  if (p) p.lastTalk = day;
  let bond;
  if (row.id === 'bad') bond = bondDrop(save, id, 'talkBad');
  else bond = bondGain(save, id, { aff: row.aff * mult, trust: row.trust * mult });
  const link = rel(care, 'player', id);
  link.u = clamp(link.u + row.u * mult, 0, 100);
  // 指導の経験（今のスタイル）
  const L = ensureLeader(care);
  const before = rankIndex(L);
  const style = L.style || 'S-2';
  L.xp[style] = (L.xp[style] || 0) + row.xp;
  L.total = (L.total || 0) + row.xp;
  return { result: row.id, label: row.label, bond, rankUp: rankIndex(L) > before };
}

// ---------------------------------------------------------------------------
// 助け合い：仲間が主人公を支える
function supportFactor(save, id) {
  const care = save.care;
  const m = memberOf(save, id);
  const p = care.people[id];
  if (!m || !p) return 0;
  const mi = p.lead ? maturityIndex(p) : 1;
  const u = rel(care, id, 'player').u;
  return (0.2 + (m.trust || 0) / 1250) * (0.4 + (m.affection || 0) / 1650) * (1 + u / 100) * (R.supportMaturity[mi] ?? 1) * 2.5;
}

// place: afterBattle / dice / march / town / night / review。ctx.excludeId（反発した人など）、ctx.other（{A}）
export function rollSupport(save, place, memberIds, { day, excludeId = null, other = null, names = {} } = {}, rng) {
  const care = save.care;
  const pl = care?.people?.player;
  if (!pl) return null;
  const sd = care.supportDay?.day === day ? care.supportDay : (care.supportDay = { day, count: 0, places: [] });
  if (sd.count >= R.supportPerDay || sd.places.includes(place)) return null;
  let scenes = B.scenes.filter((s) => s.place === place);
  if (place === 'night') scenes = scenes.filter((s) => (s.id === 'S-5' ? pl.e >= 35 : Math.max(pl.r, pl.w) >= 35));
  if (place === 'march' && stageOf(pl) < 1) return null;
  if (!scenes.length) return null;
  const scene = pick(scenes, rng);
  const st = R.supportStage[stageOf(pl)] ?? 1;
  for (const id of [...memberIds].filter((x) => x !== excludeId).sort(() => rnd(rng) - 0.5)) {
    const chance = Math.min(0.9, scene.chance * st * supportFactor(save, id));
    if (rnd(rng) >= chance) continue;
    const p = care.people[id];
    const traits = Object.keys(p?.lead?.traits || {});
    const tl = B.supportLines[scene.id] || {};
    const tid = traits.find((t) => tl[t]) || pick(Object.keys(tl), rng);
    const n = { ...names, 名前: names[id], 主人公: names.player || names.主人公 || '', A: other ? names[other] : '仲間' };
    sd.count += 1;
    sd.places.push(place);
    return { sceneId: scene.id, memberId: id, name: scene.name, narration: fillText(scene.narration, n), line: fillText(tl[tid] || '', n) };
  }
  return null;
}

// 支えに応える：受け取る（accept）／断る（decline）
export function answerSupport(save, s, choice) {
  const care = save.care;
  const pl = care.people.player;
  const scene = B.scenes.find((x) => x.id === s.sceneId);
  const out = { notes: [] };
  if (choice === 'accept') {
    ['e', 'r', 'w'].forEach((c) => (pl[c] = clamp(pl[c] - (scene[c] || 0), 0, 100)));
    if (scene.hp) {
      const hp = save.status.resources.hp;
      const add = Math.round(hp.max * scene.hp / 100);
      hp.current = Math.min(hp.max, hp.current + add);
      out.notes.push(`HPが${add}回復した`);
    }
    out.bond = bondGain(save, s.memberId, { aff: 8, trust: 5 });
    care.air = clamp((care.air || 0) + 3, 0, 100);
    rel(care, s.memberId, 'player').u = clamp(rel(care, s.memberId, 'player').u + 1, 0, 100);
    pl.lastCared = care.day || 0;
  } else {
    out.drop = bondDrop(save, s.memberId, 'supportDeclined');
    pl.r = clamp(pl.r + 2, 0, 100);
  }
  return out;
}

export function supportAnswerLine(choice) {
  return B.answers[choice]?.line || '';
}
export { MANIFEST_BY_ID };
