// 指導のスタイル（主人公の器）の計算部品。仕様は design/care_spec.md の第1.7段、文と数値は design/leader_draft.xlsx。
// 主人公は冒険の最初にスタイルを宣言し、そのスタイルで声をかけるたびに経験が積もって選択肢を覚える。
// 覚えた選択肢はどのスタイルでも使えるが、今のスタイルとの相性（画面には出さない）で効き目と心身の手間が変わる。
// 状態は care.leader（主人公）と care.people[id].lead（pref・fear・promise・goal など）に入る。
import LDR from './leader.generated.json';
import { feedback, addGrowth, awarenessIndex, MANIFEST_BY_ID, LEAD_DATA } from './lead_engine.js';
import { rel } from './care_engine.js';

export const LEADER_DATA = LDR;
export const STYLE_BY_ID = Object.fromEntries(LDR.styles.map((s) => [s.id, s]));
export const OPTION_BY_ID = Object.fromEntries(LDR.options.map((o) => [o.id, o]));
const num = (k, d) => {
  const v = Number(LDR.numbers?.[k]);
  return Number.isFinite(v) ? v : d;
};
const list = (k, d) => {
  const v = String(LDR.numbers?.[k] ?? '').split(/[／/]/).map(Number).filter(Number.isFinite);
  return v.length ? v : d;
};
export const LEADER_RULES = {
  tiers: list('経験:スタイルの段階', [10, 30, 60]),
  xpGood: num('経験:声をかけて改めた／受け止めた', 2),
  xpNone: num('経験:声をかけて効かなかった', 1),
  xpBad: num('経験:声をかけて反発・萎縮された', 1),
  xpMatch: 1,
  likeShift: num('好み:響くときの改める', 10) / 100,
  dislikeShift: num('好み:苦手なときの改める', -10) / 100,
  hintCount: num('好み:ヒントが出るまでの回数', 3),
  quickDays: num('スタイル変更:ころころの日数', 7),
  quickTrust: num('スタイル変更:信頼の減り', 3),
  quickStrain: num('スタイル変更:心身', 5),
  fearScold: num('恐れ:叱る・罰で溜まる', 5),
  fearShow: num('恐れ:見せしめで溜まる', 15),
  fearDecay: num('恐れ:毎日の減り', 3),
  fearEase: num('恐れ:認める・褒美で減る', 5),
  fearHide: num('恐れ:隠す系が出やすくなる', 50),
  fearHate: num('恐れ:憎しみ', 80),
  hateLeaveDays: 5,
};
const R = LEADER_RULES;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rnd = (rng) => (rng ? rng() : Math.random());

// 選択肢 → 元になる対処（今の7つの効き方の表）
const BASE = {
  'M-1': 'scold', 'M-2': { shadow: 'coach', light: 'praise' }, 'M-3': { shadow: 'scold', light: 'praise' },
  'C-1': 'scold', 'C-2': 'scold', 'C-3': { shadow: 'coach', light: 'praise' },
  'T-1': 'coach', 'T-2': 'coach', 'T-3': 'coach',
  'L-1': 'trust', 'L-2': 'trust', 'L-3': 'cover',
  'V-1': 'trust', 'V-2': { shadow: 'trust', light: 'praise' }, 'V-3': { shadow: 'trust', light: 'praise' },
};
const baseOf = (optId, side) => (typeof BASE[optId] === 'object' ? BASE[optId][side] : BASE[optId] || optId);

export function ensureLeader(care) {
  if (!care.leader) care.leader = { style: null, xp: {}, total: 0, changedDay: -99, pending: {}, lastOpt: null, m3: 0, nightUsedDay: -1, safeUntil: 0 };
  return care.leader;
}

export function rankIndex(L) {
  let i = 0;
  LDR.ranks.forEach((r, k) => {
    if ((L?.total || 0) >= r.xp) i = k;
  });
  return i;
}
export const rankName = (L) => LDR.ranks[rankIndex(L)].name;

export function styleTier(L, sid) {
  const xp = L?.xp?.[sid] || 0;
  return R.tiers.filter((t) => xp >= t).length;
}

// 覚えている選択肢（共通の7つ＋各スタイルで覚えたもの）
export function learnedOptions(L) {
  return LDR.options.filter((o) => !o.style || styleTier(L, o.style) >= o.tier).map((o) => o.id);
}

// その場面で使える選択肢
export function optionsFor(L, side) {
  const got = new Set(learnedOptions(L));
  return LDR.options.filter((o) => got.has(o.id) && o.sides.includes(side));
}

// 仲間の好み：一番強い特性で決め、2割は人により入れ替える
export function ensurePref(p, rng) {
  if (!p?.lead) return null;
  if (p.lead.pref) return p.lead.pref;
  const ids = Object.entries(p.lead.traits || {}).sort((a, b) => (b[1].xp || 0) - (a[1].xp || 0)).map(([id]) => id);
  let tid = ids.find((id) => LDR.prefs[id]) || Object.keys(LDR.prefs)[0];
  if (rnd(rng) < 0.2) {
    const all = Object.keys(LDR.prefs);
    tid = all[Math.floor(rnd(rng) * all.length)];
  }
  p.lead.pref = { trait: tid, like: LDR.prefs[tid].like, dislike: LDR.prefs[tid].dislike, count: {} };
  return p.lead.pref;
}

export function declareStyle(care, sid, day = 0) {
  const L = ensureLeader(care);
  L.style = sid;
  L.changedDay = -99; // 宣言は「改めた」に数えない
  return L;
}

// 宿で夜を越すときにスタイルを改める。7日以内なら「ころころ変わる」
export function changeStyle(care, sid, day, memberIds = []) {
  const L = ensureLeader(care);
  if (!sid || sid === L.style) return null;
  const quick = day - (L.changedDay ?? -99) < R.quickDays;
  if (quick) {
    memberIds.forEach((id) => {
      const link = rel(care, id, 'player');
      link.t = clamp(link.t - R.quickTrust, 0, 100);
    });
    const pl = care.people.player;
    if (pl) pl.r = clamp(pl.r + R.quickStrain, 0, 100);
  }
  L.style = sid;
  L.changedDay = day;
  return { quick };
}

function lineFor(optId, scene) {
  const l = LDR.lines[optId];
  if (!l) return undefined;
  return l[scene] || l.default || Object.values(l)[0];
}

// 声をかける。ev = { memberId, manifestId, traitId, side, harmYen }
// 返り値：feedback の結果に、mark（相性・画面には出さない）、xp、覚えた選択肢、器の段階、ヒント、お金の出入りなどを足したもの
// boost：1on1で打ち解けているほど効きやすい（improve・bad の倍率）
export function applyOption(care, ev, optId, { day = 0, observers = [], names = {}, rng, boost = null } = {}) {
  const L = ensureLeader(care);
  const id = ev.memberId;
  const p = care.people[id];
  const opt = OPTION_BY_ID[optId];
  const style = L.style || 'S-2';
  const mark = LDR.affinity[optId]?.[style] || '○';
  const fx = LDR.affFx[mark] || LDR.affFx['○'];
  const ri = rankIndex(L);
  const rank = LDR.ranks[ri];
  const pref = ensurePref(p, rng);
  const m = { ...MANIFEST_BY_ID[ev.manifestId], traitId: ev.traitId };
  const base = baseOf(optId, ev.side);
  const link = rel(care, id, 'player');
  const mods = {
    improve: fx.improve * rank.improve * (mark === '◎' && ri >= 4 ? 1.1 : 1),
    bad: fx.bad * rank.bad,
    cost: Math.round((opt?.cost || 0) * fx.cost),
    line: opt?.style ? lineFor(optId, m.scene) : undefined,
  };
  if (boost) {
    mods.improve *= boost.improve ?? 1;
    mods.bad *= boost.bad ?? 1;
  }
  if (pref?.like === style) mods.shift = R.likeShift;
  if (pref?.dislike === style) mods.shift = R.dislikeShift;
  if ((p.lead.fear || 0) >= R.fearHate) mods.defy = 2;
  const out = { mark, notes: [], yen: 0, useNight: false };
  const learnedBefore = new Set(learnedOptions(L));
  const rankBefore = ri;

  switch (optId) {
    case 'M-1':
      mods.improve *= 1.4;
      mods.shrink = 1.5;
      break;
    case 'M-3':
      L.m3 = L.lastOpt === 'M-3' ? (L.m3 || 0) + 1 : 1;
      if (L.m3 >= 3) mods.improve *= 1.2;
      if (ev.side === 'shadow') mods.improve *= 1.3;
      break;
    case 'C-1':
      mods.defy = (mods.defy || 1) * 0.5;
      mods.shrink = 0.5;
      break;
    case 'C-2':
      mods.defy = 0;
      mods.shrink = 0;
      out.useNight = true;
      break;
    case 'T-1':
      mods.xp = 2;
      mods.noneXp = 0.5;
      break;
    case 'L-2':
      mods.force = 'pending';
      mods.memberLine = '（{名前}は、黙って{主人公}の背中を見ていた）';
      break;
    case 'L-3':
      mods.improve *= 1.2;
      break;
    case 'V-1': {
      const aw = awarenessIndex(p, ev.traitId);
      if (aw >= 2) mods.improve *= 1.5;
      if (aw === 0) mods.force = 'none';
      break;
    }
    case 'V-3':
      mods.force = 'team';
      mods.memberLine = '（皆の顔が、少しだけほどけた）';
      out.useNight = true;
      break;
    default:
  }

  const res = feedback(care, id, m, base, { day, observers, names, rng, mods });
  Object.assign(out, res);

  // 相性×：らしくないと怪しまれる
  if (fx.trust) link.t = clamp(link.t - fx.trust, 0, 100);
  // 恐れ（君主の道）
  if (style === 'S-1' && ['scold', 'bench'].includes(optId)) p.lead.fear = clamp((p.lead.fear || 0) + R.fearScold, 0, 100);
  if (['praise', 'M-2'].includes(optId) || (base === 'praise' && optId !== 'M-1')) p.lead.fear = clamp((p.lead.fear || 0) - R.fearEase, 0, 100);

  // 選択肢ごとの後の効果
  switch (optId) {
    case 'M-1':
      [id, ...observers].forEach((o) => {
        const q = care.people[o];
        if (!q?.lead) return;
        q.lead.fear = clamp((q.lead.fear || 0) + R.fearShow, 0, 100);
        if (o !== id) q.lead.awedUntil = day + 3;
      });
      out.notes.push('居合わせた仲間は、しばらく気を引き締めるだろう');
      break;
    case 'M-2':
      p.lead.promise = { amount: 500 * (ev.rank || 1) };
      out.notes.push(`次に持ち味を見せたら ${p.lead.promise.amount}円 を渡す約束をした`);
      break;
    case 'M-3':
      L.pending.roller = { memberId: id, mode: ev.side === 'light' ? 'fix' : 'exclude', growth: 2, trust: 0 };
      out.notes.push(ev.side === 'light' ? '次の依頼では判定役を任せる' : '次の依頼では判定役から外す');
      break;
    case 'C-2':
      out.notes.push('今夜の関わりは、この話に使った');
      break;
    case 'C-3':
      L.pending.expect = { memberId: id };
      out.notes.push('次の戦い、期待に応えようとするだろう');
      break;
    case 'T-2':
      L.pending.demo = { memberId: id, traitId: ev.traitId };
      out.notes.push('次の戦いで、手本を見せる');
      break;
    case 'T-3':
      p.lead.goal = { traitId: ev.traitId, until: day + 3 };
      out.notes.push('3日のうちに持ち味を見せられるか、本人が決めた目標だ');
      break;
    case 'L-1':
      L.pending.vanguard = { memberId: id };
      out.notes.push('次の戦い、自分が先頭に立つ');
      break;
    case 'L-2':
      L.pending.watch = { memberId: id, traitId: ev.traitId, manifestId: ev.manifestId };
      out.notes.push('次の戦いを倒れずに勝ち抜けば、きっと伝わる');
      break;
    case 'L-3':
      link.t = clamp(link.t + 8, 0, 100);
      if (ev.harmYen) out.yen += Math.round(ev.harmYen / 2);
      out.notes.push('この件の責めは自分が負うことにした');
      break;
    case 'V-1':
      if (ev.harmYen) out.yen += Math.round(ev.harmYen / 2);
      break;
    case 'V-2':
      L.pending.roller = { memberId: id, mode: 'fix', growth: 3, trust: 5 };
      out.notes.push('次の依頼の判定役と段取りを任せる');
      break;
    case 'V-3':
      L.safeUntil = day + 3;
      out.notes.push('しばらく、皆が言いにくいことも口にしやすくなる');
      break;
    default:
  }
  if (out.useNight) L.nightUsedDay = day;

  // 指導の経験（見逃すは経験にならない）
  if (optId !== 'ignore') {
    const good = ['improve', 'accept'].includes(res.result);
    const bad = ['defy', 'shrink', 'cocky'].includes(res.result);
    const gain = (good ? R.xpGood : bad ? R.xpBad : R.xpNone) + (mark === '◎' ? R.xpMatch : 0);
    L.xp[style] = (L.xp[style] || 0) + gain;
    L.total = (L.total || 0) + gain;
    out.xp = gain;
  }
  L.lastOpt = optId;
  out.learned = learnedOptions(L).filter((o) => !learnedBefore.has(o)).map((o) => OPTION_BY_ID[o].name);
  out.rankUp = rankIndex(L) > rankBefore ? rankName(L) : null;

  // 好みのヒント
  if (pref && optId !== 'ignore') {
    pref.count[style] = (pref.count[style] || 0) + 1;
    const th = ri >= 3 ? R.hintCount - 1 : R.hintCount;
    const tip = (kind, text) => {
      if (pref.count[style] >= th && !p.known.includes(`pref:${kind}`)) {
        p.known.push(`pref:${kind}`);
        out.hint = text;
      }
    };
    if (pref.like === style) tip('like', LDR.prefs[pref.trait].hintLike);
    if (pref.dislike === style) tip('dislike', LDR.prefs[pref.trait].hintDislike);
  }
  return out;
}

// 1on1の締めの約束（声をかけたときの後の効果だけを入れる）
export function followUp(care, ev, optId, day = 0) {
  const L = ensureLeader(care);
  const id = ev.memberId;
  const p = care.people[id];
  if (!p?.lead) return null;
  switch (optId) {
    case 'M-2':
      p.lead.promise = { amount: 500 * (ev.rank || 1) };
      return `次に持ち味を見せたら ${p.lead.promise.amount}円 を渡す約束をした`;
    case 'C-3':
      L.pending.expect = { memberId: id };
      return '次の戦い、期待に応えようとするだろう';
    case 'T-3':
      p.lead.goal = { traitId: ev.traitId, until: day + 3 };
      return '3日のうちに持ち味を見せられるか、本人が決めた目標だ';
    case 'L-1':
      L.pending.vanguard = { memberId: id };
      return '次の戦い、自分が先頭に立つ';
    case 'V-2':
      L.pending.roller = { memberId: id, mode: 'fix', growth: 3, trust: 5 };
      return '次の依頼の判定役と段取りを任せる';
    default:
      return null;
  }
}

// 表が出たとき：褒美の約束と、自分で決めた目標
export function onLight(care, id, traitId, day) {
  const p = care.people[id];
  if (!p?.lead) return {};
  const out = {};
  if (p.lead.promise) {
    out.pay = p.lead.promise.amount;
    p.lead.promise = null;
  }
  const g = p.lead.goal;
  if (g && g.traitId === traitId && day <= g.until) {
    const t = p.lead.traits[traitId];
    if (t) t.xp += 2;
    out.grew = addGrowth(p, 3);
    out.goal = true;
    p.lead.goal = null;
  }
  return out;
}

// 約束の金を払えなかった
export function promiseBroken(care, id) {
  const link = rel(care, id, 'player');
  link.t = clamp(link.t - 10, 0, 100);
}

// 戦闘の前：期待・先陣で本人の表が出やすく
export function battleLightBonus(care, id) {
  const P = care.leader?.pending || {};
  return (P.expect?.memberId === id ? 0.2 : 0) + (P.vanguard?.memberId === id ? 0.2 : 0);
}

// 手本を見せる：その特性の、戦闘での表の現れ方
export function demoManifest(care) {
  const d = care.leader?.pending?.demo;
  if (!d) return null;
  return LEAD_DATA.manifests.find((m) => m.scene === 'battle' && m.side === 'light' && m.traits.includes(d.traitId)) || null;
}

// 戦闘のあと：背中で示す・手本・期待の結果。traitEvents は battle の s.traitEvents
export function afterBattle(care, { victory, playerAlive, traitEvents = [], day = 0, names = {} }) {
  const L = ensureLeader(care);
  const P = L.pending;
  const notes = [];
  if (P.watch) {
    const w = P.watch;
    if (victory && playerAlive && care.people[w.memberId]) {
      const m = { ...MANIFEST_BY_ID[w.manifestId], traitId: w.traitId };
      feedback(care, w.memberId, m, 'trust', { day, names, mods: { force: 'improve', cost: 0, line: '' } });
      notes.push(`${names[w.memberId] || '仲間'}は、あなたの背中から何かを受け取ったようだ`);
    } else {
      notes.push(`${names[w.memberId] || '仲間'}に、背中で示すことはできなかった`);
    }
  }
  if (P.demo) {
    const d = P.demo;
    if (traitEvents.some((e) => e.unitId === 'player') && care.people[d.memberId]?.lead?.traits?.[d.traitId]) {
      care.people[d.memberId].lead.traits[d.traitId].xp += 1;
      notes.push(`${names[d.memberId] || '仲間'}は、あなたの手本をじっと見ていた`);
    }
  }
  if (P.expect) {
    const id = P.expect.memberId;
    if (traitEvents.some((e) => e.unitId === id && e.side === 'shadow')) {
      const link = rel(care, id, 'player');
      link.t = clamp(link.t - 5, 0, 100);
      notes.push(`${names[id] || '仲間'}は、期待に応えられず目を伏せた`);
    }
  }
  ['watch', 'demo', 'expect', 'vanguard'].forEach((k) => delete P[k]);
  return notes;
}

// 判定役：任せる（fix）・外す（exclude）
export function rollerRule(care) {
  return care?.leader?.pending?.roller || null;
}
export function rollerDone(care, success) {
  const L = ensureLeader(care);
  const r = L.pending.roller;
  if (!r) return null;
  delete L.pending.roller;
  if (r.mode !== 'fix' || !success) return null;
  const p = care.people[r.memberId];
  if (!p) return null;
  const grew = addGrowth(p, r.growth || 0);
  if (r.trust) {
    const link = rel(care, r.memberId, 'player');
    link.t = clamp(link.t + r.trust, 0, 100);
  }
  return { memberId: r.memberId, grew };
}

// 1日の終わり：恐れが少し引く。憎しみが続くと去る
export function leaderDaily(care, memberIds, rng) {
  const out = { leaving: null };
  memberIds.forEach((id) => {
    const p = care.people[id];
    if (!p?.lead) return;
    const fear = p.lead.fear || 0;
    if (fear >= R.fearHate) {
      const link = rel(care, id, 'player');
      link.t = clamp(link.t - 2, 0, 100);
      p.lead.hateDays = (p.lead.hateDays || 0) + 1;
      if (p.lead.hateDays >= R.hateLeaveDays && !out.leaving && rnd(rng) < 0.3) out.leaving = id;
    } else {
      p.lead.hateDays = 0;
    }
    p.lead.fear = Math.max(0, fear - R.fearDecay);
  });
  return out;
}

// 人物メモ：好みのヒントと恐れ
export function leaderMemo(p) {
  if (!p?.lead) return [];
  const lines = [];
  const pref = p.lead.pref;
  if (pref && p.known?.includes('pref:like')) lines.push(LDR.prefs[pref.trait].hintLike);
  if (pref && p.known?.includes('pref:dislike')) lines.push(LDR.prefs[pref.trait].hintDislike);
  if ((p.lead.fear || 0) >= R.fearHate) lines.push('{名前}の目に、あなたへの憎しみが見える');
  else if ((p.lead.fear || 0) >= R.fearHide) lines.push('{名前}は、あなたの前で口数が減った');
  return lines;
}
