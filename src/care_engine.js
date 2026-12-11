// 支え合い（チームケア）の計算部品（画面を持たない）。仕様は design/care_spec.md、文と数値は design/care_draft.xlsx。
// 状態 care はただのデータ（セーブに入る）。プレイヤーに数値は見せず、兆候・反応・指摘の「文」だけを返す。
import CARE from './care.generated.json';

export const CARE_DATA = CARE;
const N = (key, fallback) => {
  const v = Number(CARE.numbers?.[key]);
  return Number.isFinite(v) ? v : fallback;
};
export const CARE_RULES = {
  tense: N('段階:張りつめになる値', 40),
  limit: N('段階:限界になる値', 70),
  brink: N('段階:崩れの淵になる値', 90),
  brinkNights: N('段階:崩れの淵が何晩続くと崩れるか', 3),
  recoverDays: N('崩れ（第1段の簡易版）:療養の日数', 3),
  noticeBase: N('兆候:気づく基本の確率', 50) / 100,
  hideVisibility: N('兆候:「隠す」人の見えやすさ', 50) / 100,
  specificMax: N('兆候:具体的な文が出る最大の確率', 85) / 100,
  maxSignsPerDay: N('兆候:1日に見える兆候の最大数', 3),
  peerHitBase: N('見立て（仲間同士）:当たる確率の基本', 30) / 100,
  peerCareMax: N('自律ケア:1晩に起きる仲間同士の支え合いの最大数', 2),
  sharedMissionU: N('理解度:一緒に依頼に出たとき', 0.15),
  airStart: N('空気:はじめの値', 30),
  airAccept: N('空気:指摘を受け入れる', 5),
  airPush: N('空気:押し切る', -5),
  airLean: N('空気:頼る（任せて休む）', 5),
  battleTensePct: N('戦闘:張りつめ：攻撃／受けるダメージ', 5) / 100,
  battleLimitSpeedPct: N('戦闘:限界：速さ', -15) / 100,
  freezeChance: N('戦闘:限界：番が来ても固まる確率', 10) / 100,
  sensMult: 1.5,
  // ここから先は仕様書の補足（Excelにない調整値）
  startUnderstandingPlayer: 15,
  startUnderstandingPeers: 5,
  startTrust: 20,
  noiseChance: 0.15,
  mealAmount: 5,
  mealAir: 3,
  acceptRelief: { e: -10, r: -6 },
  pushStrain: 3,
  isolationDays: 5,
  pointTenseFactor: 0.15,
};
const R = CARE_RULES;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rnd = (rng) => (rng ? rng() : Math.random());
const pick = (arr, rng) => arr[Math.floor(rnd(rng) * arr.length)];
export const CAUSES = ['e', 'r', 'w'];
export const CAUSE_LABELS = { e: '消耗', r: 'ささくれ', w: '揺らぎ' };
export const WAYS = ['listen', 'help', 'advise', 'praise'];
const VENTS = ['say', 'hide', 'lash'];
const SENS = ['failure', 'isolation', 'burden', 'violence', 'loss'];

export function fillText(text, names = {}) {
  return String(text || '').replace(/\{(名前|主人公|A|B)\}/g, (_, k) => names[k] ?? '');
}

// ---------------------------------------------------------------------------
// 状態
export function createCareState() {
  return { v: 1, day: 1, people: {}, rel: {}, air: R.airStart, signs: [], signDay: 0, pendingReports: [], pointedDay: 0, log: [] };
}

export function setCareDay(care, day) {
  care.day = day;
}

function weighted(entries, rng) {
  const total = entries.reduce((t, [, w]) => t + w, 0);
  let roll = rnd(rng) * total;
  for (const [k, w] of entries) {
    roll -= w;
    if (roll <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

// 性格の文からケアの作法を決める（言葉の点数→職種の既定）
function styleFromText(text, roleLabel) {
  let best = null;
  let bestScore = 0;
  CARE.styles.forEach((st) => {
    const score = st.keywords.filter((k) => text.includes(k)).length;
    if (score > bestScore) {
      best = st.name;
      bestScore = score;
    }
  });
  if (best) return best;
  const byRole = CARE.styles.find((st) => roleLabel && st.roles.includes(roleLabel));
  return (byRole || CARE.styles[0]).name;
}

// 人を加える（いなければ）。仲間は性格の文から作法を決める。主人公のらしさはプレイヤーにも知らせない
export function ensurePerson(care, id, { isPlayer = false, text = '', roleLabel = '' } = {}, rng) {
  if (care.people[id]) return care.people[id];
  const sensCount = rnd(rng) < 0.5 ? 1 : 2;
  const sens = [];
  while (sens.length < sensCount) {
    const s = pick(SENS, rng);
    if (!sens.includes(s)) sens.push(s);
  }
  const p = {
    e: 10,
    r: 10,
    w: 10,
    traits: {
      support: pick(WAYS, rng),
      vent: isPlayer ? weighted([['say', 25], ['hide', 50], ['lash', 25]], rng) : weighted([['say', 35], ['hide', 40], ['lash', 25]], rng),
      sens,
    },
    style: isPlayer ? null : styleFromText(text, roleLabel),
    clumsy: !isPlayer && CARE.clumsyKeywords.some((k) => text.includes(k)),
    crit: 0,
    recoverUntil: 0,
    lastCared: 0,
    relieved: false,
    known: [],
    isPlayer,
  };
  care.people[id] = p;
  return p;
}

// パーティにいない人を外す（主人公は残す）
export function syncPeople(care, ids) {
  Object.keys(care.people).forEach((id) => {
    if (id !== 'player' && !ids.includes(id)) delete care.people[id];
  });
  Object.keys(care.rel).forEach((k) => {
    const [a, b] = k.split('>');
    if (!care.people[a] || !care.people[b]) delete care.rel[k];
  });
}

export function rel(care, a, b) {
  const key = `${a}>${b}`;
  if (!care.rel[key]) {
    const withPlayer = a === 'player' || b === 'player';
    care.rel[key] = { u: withPlayer ? R.startUnderstandingPlayer : R.startUnderstandingPeers, t: R.startTrust, g: 0 };
  }
  return care.rel[key];
}

export function stageOf(p) {
  if (!p) return 0;
  const m = Math.max(p.e, p.r, p.w);
  return m >= R.brink ? 3 : m >= R.limit ? 2 : m >= R.tense ? 1 : 0;
}
export const STAGE_LABELS = ['落ち着き', '張りつめ', '限界', '崩れの淵'];

function topCause(p) {
  return CAUSES.reduce((best, c) => (p[c] > p[best] ? c : best), 'e');
}

export function isRecovering(care, id, day) {
  const p = care.people[id];
  return Boolean(p && p.recoverUntil && day < p.recoverUntil);
}

// 空気：基本の値に、仲間同士の信頼とわだかまりを足し引きする
export function airOf(care) {
  const pairs = Object.entries(care.rel).filter(([k]) => !k.startsWith('player>') && !k.endsWith('>player'));
  const avgTrust = pairs.length ? pairs.reduce((t, [, r]) => t + r.t, 0) / pairs.length : R.startTrust;
  const grudge = pairs.reduce((t, [, r]) => t + r.g, 0);
  return clamp(care.air + (avgTrust - R.startTrust) * 0.3 - grudge * 2, 0, 100);
}
const airFactor = (care) => 0.7 + (airOf(care) / 100) * 0.6;

// ---------------------------------------------------------------------------
// 出来事：札に当たると1.5倍
export function applyEvent(care, id, key, mult = 1) {
  const p = care.people[id];
  const ev = CARE.events[key];
  if (!p || !ev) return;
  const sensHit = ev.tags.some((t) => p.traits.sens.includes(t));
  const m = mult * (sensHit && (ev.e > 0 || ev.r > 0 || ev.w > 0) ? R.sensMult : 1);
  CAUSES.forEach((c) => {
    p[c] = clamp(p[c] + ev[c] * m, 0, 100);
  });
}

// 一緒に依頼に出た：互いの理解度が少し伸びる
export function sharedMission(care, ids) {
  ids.forEach((a) =>
    ids.forEach((b) => {
      if (a !== b) rel(care, a, b).u = clamp(rel(care, a, b).u + R.sharedMissionU, 0, 100);
    })
  );
}

// ---------------------------------------------------------------------------
// 関わり：見立て（e/r/w/leave）×関わり方（listen/help/advise/praise）
const EFFECT = {
  deep: CARE.effects[0],
  good: CARE.effects[1],
  little: CARE.effects[2],
  miss: CARE.effects[3],
  leaveOk: CARE.effects[4],
  leaveBad: CARE.effects[5],
};

function reactionText(result, vent, name) {
  const pool = CARE.reactions.filter((r) => r.result === result && (!r.vent || r.vent === vent));
  return fillText(pool.length ? pick(pool).text : '', { 名前: name });
}

function revealTrait(care, targetId, prefer, rng) {
  const p = care.people[targetId];
  const order = [prefer, `vent:${p.traits.vent}`, ...p.traits.sens.map((s) => `sens:${s}`), `support:${p.traits.support}`].filter(Boolean);
  const next = order.find((k) => !p.known.includes(k));
  if (!next) return null;
  p.known.push(next);
  return CARE.memo[next] || null;
}

// opts: { mult: 効き目の倍率, uMult: 理解度の伸びの倍率, names: { 名前 }, rng }
export function resolveCare(care, actorId, targetId, hyp, way, opts = {}) {
  const p = care.people[targetId];
  const a = care.people[actorId];
  if (!p) return null;
  const mult = opts.mult ?? 1;
  const uMult = opts.uMult ?? 1;
  const stage = stageOf(p);
  const cause = topCause(p);
  let result;
  let hit = false;
  let fit = false;
  if (hyp === 'leave' || way === 'leave') {
    result = stage <= 1 ? 'leaveOk' : 'leaveBad';
  } else {
    hit = hyp === cause;
    fit = way === p.traits.support;
    result = hit ? (fit ? 'deep' : 'good') : fit ? 'little' : 'miss';
  }
  const row = EFFECT[result];
  const boost = hit && a?.clumsy ? 1.2 : 1;
  if (row.cause) {
    const target = result === 'little' ? cause : hyp;
    if (CAUSES.includes(target)) p[target] = clamp(p[target] + row.cause * mult * boost, 0, 100);
  }
  if (row.r) p.r = clamp(p.r + row.r * (row.r < 0 ? mult : 1), 0, 100);
  const link = rel(care, actorId, targetId);
  link.u = clamp(link.u + row.u * uMult, 0, 100);
  link.t = clamp(link.t + row.t, 0, 100);
  link.g = clamp(link.g + row.g, 0, 10);
  rel(care, targetId, actorId).u = clamp(rel(care, targetId, actorId).u + 0.5, 0, 100);
  p.lastCared = care.day || 0;
  if (result === 'deep' || result === 'good') p.relieved = true;
  if (actorId === 'player') applyEvent(care, 'player', 'caregiver');
  // 分かったこと：関わるほど少しずつ人物メモに書かれる
  let reveal = null;
  if (rnd(opts.rng) < 0.25 + link.u / 200) reveal = revealTrait(care, targetId, fit ? `support:${p.traits.support}` : null, opts.rng);
  const name = opts.names?.名前 || '';
  return {
    result,
    hit,
    fit,
    cause,
    text: reactionText(result, p.traits.vent, name),
    hint: result === 'little' || result === 'miss' ? fillText(CARE.hints[cause], { 名前: name }) : '',
    reveal,
    trustDelta: row.t,
  };
}

// 皆で食卓を囲む：全員に少しずつ
export function familyMeal(care, ids) {
  ids.forEach((id) => {
    const p = care.people[id];
    if (!p) return;
    p.e = clamp(p.e - R.mealAmount, 0, 100);
    p.r = clamp(p.r - R.mealAmount, 0, 100);
    p.lastCared = care.day || 0;
  });
  care.air = clamp(care.air + R.mealAir, 0, 100);
}

// 仲間の見立て：理解度で当たりやすく、不器用だと外しやすい
function peerHypothesis(care, actorId, targetId, rng) {
  const a = care.people[actorId];
  const p = care.people[targetId];
  const u = rel(care, actorId, targetId).u;
  const hitChance = clamp(R.peerHitBase + u * 0.006 - (a.clumsy ? 0.1 : 0), 0.05, 0.85);
  const cause = topCause(p);
  if (rnd(rng) < hitChance) return cause;
  return pick(CAUSES.filter((c) => c !== cause), rng);
}
function peerWay(care, actorId, rng) {
  const st = CARE.styles.find((s) => s.name === care.people[actorId].style) || CARE.styles[0];
  return weighted(Object.entries(st.ways).filter(([, w]) => w > 0), rng);
}

// 頼る：主人公を最もよく理解している仲間が、その人のやり方で主人公に関わる
export function leanOn(care, memberIds, names, rng) {
  const avail = memberIds.filter((id) => care.people[id]);
  if (!avail.length) return null;
  const actorId = [...avail].sort((x, y) => rel(care, y, 'player').u - rel(care, x, 'player').u)[0];
  const way = peerWay(care, actorId, rng);
  const hyp = way === 'leave' ? 'leave' : peerHypothesis(care, actorId, 'player', rng);
  care.air = clamp(care.air + R.airLean, 0, 100);
  const res = resolveCare(care, actorId, 'player', hyp, way, { names: { 名前: names.player }, rng });
  return { actorId, ...res };
}

// 夜：仲間同士の支え合い（気づいた人が自分のやり方で関わる）
export function nightlyPeerCare(care, memberIds, names, rng) {
  const reports = [];
  const order = [...memberIds].sort(() => rnd(rng) - 0.5);
  for (const m of order) {
    if (reports.length >= R.peerCareMax) break;
    const targets = memberIds.filter((t) => t !== m && stageOf(care.people[t]) >= 1).sort((x, y) => stageOf(care.people[y]) - stageOf(care.people[x]));
    for (const t of targets) {
      const notice = (rel(care, m, t).u / 100) * airFactor(care) + 0.1;
      if (rnd(rng) >= notice) continue;
      const way = peerWay(care, m, rng);
      const hyp = way === 'leave' ? 'leave' : peerHypothesis(care, m, t, rng);
      const res = resolveCare(care, m, t, hyp, way, { names: { 名前: names[t] }, rng });
      const ok = ['deep', 'good', 'little', 'leaveOk'].includes(res.result);
      const pool = CARE.relSigns.filter((s) => s.kind === (ok ? 'careOk' : 'careMiss'));
      reports.push({ actorId: m, targetId: t, result: res.result, text: fillText(pick(pool, rng).text, { A: names[m], B: names[t] }) });
      break;
    }
  }
  care.pendingReports = [...(care.pendingReports || []), ...reports].slice(-4);
  return reports;
}

// ---------------------------------------------------------------------------
// 兆候
function signText(cause, vent, stage, specific, rng) {
  const base = CARE.signs.filter((s) => s.causes.includes(cause) && s.vents.includes(vent) && s.stage <= Math.max(stage, cause === 'none' ? 1 : 0));
  const spec = base.filter((s) => s.specific);
  const pool = specific && spec.length ? spec : base.filter((s) => !s.specific).length ? base.filter((s) => !s.specific) : base;
  return pool.length ? pick(pool, rng) : null;
}

// その日の兆候を足す（1日最大3つ）。slot：'morning'|'expedition'|'night'
export function addSigns(care, { day, memberIds, names, slot, want = 1 }, rng) {
  if (care.signDay !== day) {
    care.signDay = day;
    care.signs = [];
  }
  const room = Math.min(want, R.maxSignsPerDay - care.signs.length);
  if (room <= 0) return [];
  const added = [];
  const push = (s) => {
    if (added.length >= room) return;
    const sign = { key: `${day}_${care.signs.length + added.length}`, day, slot, ...s };
    added.push(sign);
  };
  // 夜のうちの支え合いの報告（朝に1つまで）
  if (slot === 'morning' && care.pendingReports?.length) {
    const r = care.pendingReports.shift();
    push({ kind: 'rel', personId: r.targetId, actorId: r.actorId, text: r.text });
  }
  const shown = new Set(care.signs.map((s) => `${s.personId}:${s.text}`));
  const candidates = [];
  memberIds.forEach((id) => {
    const p = care.people[id];
    if (!p) return;
    const stage = stageOf(p);
    let cause = null;
    if (stage >= 1) {
      cause = weighted(CAUSES.map((c) => [c, p[c] >= 30 ? p[c] : 0.01]), rng);
    } else if (rnd(rng) < R.noiseChance) {
      cause = 'none';
    }
    if (!cause) return;
    const u = rel(care, 'player', id).u;
    let chance = R.noticeBase * (1 + u / 100) * airFactor(care);
    if (p.traits.vent === 'hide' && stage < 2) chance *= R.hideVisibility;
    if (rnd(rng) >= Math.min(0.95, chance)) return;
    const specific = cause !== 'none' && rnd(rng) < Math.min(R.specificMax, u / 100);
    const s = signText(cause, p.traits.vent, stage, specific, rng);
    if (!s || shown.has(`${id}:${fillText(s.text, { 名前: names[id] })}`)) return;
    candidates.push({ kind: 'sign', personId: id, cause, stage, text: fillText(s.text, { 名前: names[id] }), weight: stage + (cause === 'none' ? 0.3 : 1) });
  });
  // 仲間が他の仲間の異変を教えてくれる
  memberIds.forEach((m) => {
    memberIds.forEach((t) => {
      if (m === t || stageOf(care.people[t]) < 1 || !care.people[m]) return;
      const notice = (rel(care, m, t).u / 100) * airFactor(care);
      const speak = { say: 0.8, lash: 0.6, hide: 0.35 }[care.people[m].traits.vent];
      if (rnd(rng) >= notice * speak) return;
      const pool = CARE.points.filter((pt) => pt.about === 'member' && pt.vent === care.people[m].traits.vent);
      if (!pool.length) return;
      candidates.push({ kind: 'point', personId: t, actorId: m, cause: topCause(care.people[t]), text: `${names[m]}「${fillText(pick(pool, rng).text, { B: names[t] })}」`, weight: 2.5 });
    });
  });
  candidates.sort((x, y) => y.weight - x.weight);
  candidates.forEach((c) => push(c));
  // 関係の兆候（育っている／こじれている）を時々
  if (added.length < room && rnd(rng) < 0.25) {
    const pairs = Object.entries(care.rel).filter(([k]) => !k.includes('player'));
    const sour = pairs.filter(([, r]) => r.g >= 3);
    const grow = pairs.filter(([, r]) => r.u >= 40 && r.t >= 30 && r.g < 2);
    const usePool = sour.length ? ['sour', sour] : grow.length ? ['grow', grow] : null;
    if (usePool) {
      const [k] = pick(usePool[1], rng);
      const [a, b] = k.split('>');
      if (names[a] && names[b]) push({ kind: 'rel', personId: b, actorId: a, text: fillText(pick(CARE.relSigns.filter((s) => s.kind === usePool[0]), rng).text, { A: names[a], B: names[b] }) });
    }
  }
  care.signs.push(...added);
  return added;
}

// 主人公の欄に出る、本人の言い分（本当の段階で言い回しが少し変わる）
export function selfTalk(care, day = 0) {
  const st = stageOf(care.people.player);
  const pool = CARE.selfTalk.filter((s) => s.stage === st);
  return pool.length ? pool[day % pool.length].text : 'まだやれる。';
}

// ---------------------------------------------------------------------------
// 仲間の指摘（主人公へ）。1日1回まで
export function checkPointing(care, memberIds, names, day, rng) {
  const pl = care.people.player;
  if (!pl || stageOf(pl) < 1 || care.pointedDay === day) return null;
  const cause = topCause(pl);
  for (const m of [...memberIds].sort(() => rnd(rng) - 0.5)) {
    const p = care.people[m];
    if (!p || (p.shyUntil && day < p.shyUntil)) continue;
    const link = rel(care, m, 'player');
    // 張りつめのうちは気づかれにくい。限界になるとはっきり分かる
    const notice = (link.u / 100) * airFactor(care) * (stageOf(pl) >= 2 ? 1 : R.pointTenseFactor) + (stageOf(pl) >= 2 ? 0.15 : 0);
    const speak = { say: 0.9, lash: 0.7, hide: 0.45 }[p.traits.vent] * (0.6 + link.t / 250);
    if (rnd(rng) >= notice * speak) continue;
    const pool = CARE.points.filter((pt) => pt.about === 'player' && pt.vent === p.traits.vent && (!pt.cause || pt.cause === cause));
    if (!pool.length) continue;
    care.pointedDay = day;
    return { speakerId: m, cause, text: fillText(pick(pool, rng).text, { 主人公: names.player }) };
  }
  return null;
}

export function pointReply(care, choice, speakerVent, rng) {
  const playerLine = CARE.pointReplies.filter((r) => r.choice === choice && r.who === 'player');
  const memberLine = CARE.pointReplies.filter((r) => r.choice === choice && r.who === 'member' && r.vent === speakerVent);
  return { player: playerLine.length ? pick(playerLine, rng).text : '', member: memberLine.length ? pick(memberLine, rng).text : '' };
}

export function applyPointResponse(care, speakerId, choice, day) {
  const pl = care.people.player;
  const link = rel(care, speakerId, 'player');
  if (choice === 'accept') {
    pl.e = clamp(pl.e + R.acceptRelief.e, 0, 100);
    pl.r = clamp(pl.r + R.acceptRelief.r, 0, 100);
    care.air = clamp(care.air + R.airAccept, 0, 100);
    link.t = clamp(link.t + 5, 0, 100);
    link.u = clamp(link.u + 2, 0, 100);
  } else {
    care.air = clamp(care.air + R.airPush, 0, 100);
    link.t = clamp(link.t - 3, 0, 100);
    pl.r = clamp(pl.r + R.pushStrain, 0, 100);
    if (care.people[speakerId]) care.people[speakerId].shyUntil = day + 3;
  }
}

// ---------------------------------------------------------------------------
// 夜の終わり：崩れの淵が続いた人は崩れる（第1段：療養）。孤立の判定
export function nightEnd(care, day, ids) {
  const collapsed = [];
  ids.forEach((id) => {
    const p = care.people[id];
    if (!p) return;
    if (day - (p.lastCared || 0) >= R.isolationDays && id !== 'player') {
      applyEvent(care, id, 'isolation');
      p.lastCared = day;
    }
    if (stageOf(p) >= 3 && !p.relieved) p.crit += 1;
    else p.crit = 0;
    if (p.crit >= R.brinkNights) {
      p.crit = 0;
      p.recoverUntil = day + 1 + R.recoverDays;
      p.e = 55;
      p.r = 45;
      p.w = 45;
      collapsed.push(id);
    }
    p.relieved = false;
  });
  return collapsed;
}

// 療養が終わった日に呼ぶ必要はない（isRecovering が日付で判定する）

// ---------------------------------------------------------------------------
// 戦闘とダイスへの影響
export function careBattleMods(care, id) {
  const st = stageOf(care?.people?.[id]);
  return {
    atkMult: st >= 1 ? 1 + R.battleTensePct : 1,
    dmgTakenMult: st >= 1 ? 1 + R.battleTensePct : 1,
    speedMult: st >= 2 ? 1 + R.battleLimitSpeedPct : 1,
    freezeChance: st >= 2 ? R.freezeChance : 0,
  };
}
export function careDiceMod(care, id) {
  return -stageOf(care?.people?.[id]);
}

// 人物メモ（分かったことの文）
export function memoLines(care, id) {
  const p = care.people[id];
  if (!p) return [];
  return p.known.map((k) => CARE.memo[k]).filter(Boolean);
}
