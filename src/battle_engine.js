// カウントタイムバトルの計算部品（画面を持たない）。仕様は design/battle_spec.md。
// 戦闘の状態 state はただのデータ（セーブにそのまま保存できる）。関数は state を書き換え、表示用の出来事（events）を返す。
// 隊列の補正・セリフ・乱数など、ゲーム本体に属するものは env で渡す：
//   env = { formation: FORMATION_META, voice: { attack, support, evade, hit, comment, enemy }, rng }

export const BATTLE_TUNING = {
  ctBase: 1000, // 待ち時間＝ctBase ÷（素早さ＋speedOffset）
  speedOffset: 10,
  attackCost: 5, // 通常攻撃の消費（SPまたはMP）
  exhaustedMult: 0.5, // 資源が足りないときの通常攻撃の威力
  normalStatFactor: 1.7,
  skillStatFactor: 1.65,
  damageSpread: 0.06, // 味方の与ダメージの揺れ（±）
  critBase: 0.08,
  critPerLuk: 0.004,
  critMult: 1.45,
  defendMult: 2, // 防御中の物理・魔法防御
  defendRecover: 0.1, // 防御でSP・MPを最大値のこの割合だけ回復
  fleeBase: 0.5,
  fleePerAgi: 0.02,
  fleeMin: 0.2,
  fleeMax: 0.9,
  stunPerLuk: 1, // 気絶の確率：幸運の差1につき+1%
  bossStunMult: 0.5,
  healMndFactor: 0.3,
  aoeMult: 0.7,
  physMitigation: 0.6, // 味方の物理の軽減＝耐久×係数
  magMitigation: 0.55, // 味方の魔法の軽減＝精神×係数
  comboTrust: 150,
  comboRate: 0.25,
  coverTrust: 50,
  coverRate: 0.35,
  undyingTrust: 500,
};
const T = BATTLE_TUNING;

export const EFFECT_LABELS = {
  atk: '攻撃',
  def: '防御',
  spd: '素早さ',
  hit: '命中',
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rnd = (env) => (env && env.rng ? env.rng() : Math.random());
const pick = (env, arr) => arr[Math.floor(rnd(env) * arr.length)];
const isAlive = (u) => u.hp > 0;
const allies = (s) => s.units.filter((u) => u.side === 'ally');
const enemies = (s) => s.units.filter((u) => u.side === 'enemy');
export const unitById = (s, id) => s.units.find((u) => u.id === id);
const aliveFoes = (s) => enemies(s).filter(isAlive);
export function weakestFoe(s) {
  return [...aliveFoes(s)].sort((a, b) => a.hp - b.hp)[0] || null;
}
function strongestFoe(s) {
  return [...aliveFoes(s)].sort((a, b) => (b.isBoss ? 1 : 0) - (a.isBoss ? 1 : 0) || Math.max(b.atk, b.mag) - Math.max(a.atk, a.mag))[0] || null;
}
// 指定の敵が生きていればその敵、いなければHPが最も少ない敵
function enemyTarget(s, targetId) {
  const t = unitById(s, targetId);
  return t && t.side === 'enemy' && isAlive(t) ? t : weakestFoe(s);
}
const formationOf = (env, u) => (env.formation && env.formation[u.formation]) || { hateWeight: 1, meleeMult: 1, rangedMult: 1, coverBonus: 0, comboBonus: 0, evadeBonus: 0 };

// ---------------------------------------------------------------------------
// スキルの数値（スキルLvで伸びる）
export function skillPower(sk) {
  return (sk.power || 1) + (sk.powerGrowth || 0) * ((sk.level || 1) - 1);
}
export function skillAmount(sk) {
  return (sk.amount || 0) + (sk.amountGrowth || 0) * ((sk.level || 1) - 1);
}
export function skillChance(sk) {
  return (sk.chance || 0) + (sk.chanceGrowth || 0) * ((sk.level || 1) - 1);
}
// 攻撃系：ダメージ・ダメージ＋気絶・溜め・ダメージ＋弱体（damage_debuff_atk など）
const OFFENSIVE = new Set(['damage', 'damage_stun', 'charge']);
export const isOffensiveSkill = (sk) => OFFENSIVE.has(sk.effect) || String(sk.effect || '').startsWith('damage_debuff_');

// ---------------------------------------------------------------------------
// 効果（強化・弱体）
function effectMult(u, type) {
  let m = 1;
  for (const e of u.effects || []) if (e.type === type) m *= 1 + (e.sign * e.pct) / 100;
  return Math.max(0.1, m);
}
function addEffect(u, type, sign, pct, turns, s = null) {
  const before = type === 'spd' ? waitOf(u) : 0;
  u.effects = (u.effects || []).filter((e) => !(e.type === type && e.sign === sign));
  u.effects.push({ type, sign, pct: Math.round(pct), turns });
  // 素早さが変わったら、次の番までの残り時間も縮める／延ばす（行動順がその場で入れ替わる）
  if (s && type === 'spd' && u.id !== s.actorId && u.next > s.time) {
    u.next = s.time + (u.next - s.time) * (waitOf(u) / before);
  }
}
function tickEffects(u) {
  u.effects = (u.effects || []).map((e) => ({ ...e, turns: e.turns - 1 })).filter((e) => e.turns > 0);
  if (u.taunt > 0) u.taunt -= 1;
}

// ---------------------------------------------------------------------------
// 行動順
export function speedOf(u) {
  return Math.max(1, (u.attr.agi || 1) * effectMult(u, 'spd') * (u.speedMult || 1));
}
// 回避・逃走に使う素早さ（敵の「1ターン複数回行動」の速さは含めない）
export function agilityOf(u) {
  return Math.max(1, (u.attr.agi || 1) * effectMult(u, 'spd'));
}
export function waitOf(u) {
  return T.ctBase / (speedOf(u) + T.speedOffset);
}

function pickNextActor(s) {
  const alive = s.units.filter(isAlive);
  alive.sort((a, b) => a.next - b.next || (a.side === b.side ? 0 : a.side === 'ally' ? -1 : 1));
  return alive[0] || null;
}

// これから行動する順（今の番の人が先頭）。count 人分
export function forecastOrder(s, count = 9) {
  const sim = s.units.filter(isAlive).map((u) => ({ id: u.id, side: u.side, next: u.next, wait: waitOf(u) }));
  const out = [];
  if (s.actorId && sim.some((x) => x.id === s.actorId)) {
    out.push(s.actorId);
    const cur = sim.find((x) => x.id === s.actorId);
    cur.next += cur.wait;
  }
  while (out.length < count && sim.length) {
    sim.sort((a, b) => a.next - b.next || (a.side === b.side ? 0 : a.side === 'ally' ? -1 : 1));
    out.push(sim[0].id);
    sim[0].next += sim[0].wait;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 出来事（画面に1つずつ出す）。各出来事にその時点の全員のHPを添える
function snapshot(s) {
  const hp = {};
  for (const u of s.units) hp[u.id] = u.hp;
  return hp;
}
function emit(s, out, ev) {
  s.seq = (s.seq || 0) + 1;
  out.push({ id: s.seq, ...ev, hp: snapshot(s) });
}
function say(s, env, out, speaker, text) {
  if (text) emit(s, out, { kind: 'speech', speaker: speaker.id || null, speakerName: speaker.name, text });
}

// ---------------------------------------------------------------------------
// 戦闘を作る
// allies/enemies：戦う人のデータ（下の形）。fx：ダイスの効果。ctx：その戦闘の条件（作戦・調子など）
//   ally  = { id, name, portrait, isPlayer, gender, firstPerson, combatRole, stance, trust, formation, weaponType,
//             attr, hp, maxHp, sp, maxSp, mp, maxMp, skills:[スキル（level付き）], passives:{ crit, heal, duration } }
//   enemy = { id, name, level, archetype, isBoss, attr, hp, maxHp, atk, mag, physDef, magDef, magicRate, aoeRate, speedMult }
export function createBattle({ allies: allyList, enemies: enemyList, fx = {}, ctx = {} }) {
  const units = [
    ...allyList.map((a) => ({
      side: 'ally',
      effects: [],
      passives: { crit: 0, heal: 0, duration: 0 },
      ...a,
      defending: false,
      charge: null,
      stunned: false,
      stunGuard: false,
      taunt: 0,
      undyingUsed: false,
    })),
    ...enemyList.map((e) => ({ side: 'enemy', effects: [], ...e, defending: false, stunned: false, stunGuard: false, charge: null, taunt: 0 })),
  ];
  const s = {
    v: 1,
    units,
    time: 0,
    seq: 0,
    actorId: null,
    outcome: null,
    auto: false,
    actions: 0,
    fx: {
      enemyDelayed: Boolean(fx.firstStrike),
      enemyFirst: Boolean(fx.shaken),
      allyAttackMult: fx.shaken ? 0.9 : 1,
      evadeBonus: fx.terrain ? 0.1 : 0,
      skillCostPlus: fx.fatigue ? 2 : 0,
      freeSkillUnitId: fx.freeSkillUnitId || null,
    },
    ctx: {
      tactics: { priority: 'balanced', healThreshold: 0.55, retreatHpThreshold: 0.18 },
      condPowerMult: 1,
      moodCrit: 0,
      dailyBuff: null,
      laterMissions: 0,
      escort: null,
      ...ctx,
    },
    logs: [],
    keyMoments: [],
    tracker: {},
    memo: {},
  };
  for (const u of units) u.next = waitOf(u);
  // 先手必勝：敵の最初の番を遅らせる／動揺：敵が先に動く
  for (const e of enemies(s)) {
    if (s.fx.enemyDelayed) e.next += waitOf(e);
    if (s.fx.enemyFirst) e.next = 0;
  }
  const names = allies(s)
    .map((a) => `${a.name}[${(ctx.formationLabels && ctx.formationLabels[a.formation]) || a.formation}]`)
    .join('・');
  s.logs.push(`【開戦】${names} が「${enemies(s).map((e) => e.name).join('・')}」と対峙した！`);
  return s;
}

// 戦闘の最初の出来事（開戦の語り）と、最初の番の人を決める
export function startBattle(s, env) {
  const out = [];
  const foes = enemies(s);
  emit(s, out, { kind: 'narration', text: `${foes.map((e) => e.name).join('、')}と対峙した！` });
  if (s.fx.enemyDelayed) emit(s, out, { kind: 'narration', text: `先手必勝！ ${foes[0].name}は不意を突かれた！` });
  if (s.fx.enemyFirst) emit(s, out, { kind: 'narration', text: '動揺したパーティは敵に先手を取られた！' });
  if (s.ctx.escort) emit(s, out, { kind: 'narration', text: `${s.ctx.escort.name}は後方から戦況を見守っている。` });
  beginNextTurn(s, env, out);
  return out;
}

// ---------------------------------------------------------------------------
// 今の番の人が入力を待っているか（味方・手動・気絶や溜めの自動行動でない）
export function needsInput(s) {
  if (s.outcome || !s.actorId) return false;
  const u = unitById(s, s.actorId);
  return Boolean(u && u.side === 'ally' && !s.auto && !u.charge && !u.stunned && !u.frozen);
}

export function skillCost(s, u, sk) {
  if (u.freeSkillOnce) return 0;
  if (s.fx.freeSkillUnitId && s.fx.freeSkillUnitId === u.id && !u.freeSkillUsed) return 0;
  return (sk.cost || 0) + (s.fx.skillCostPlus || 0);
}

// スキルが今使えるか。使えなければ理由を返す
export function skillUsability(s, u, sk) {
  const res = sk.resource === 'mp' ? 'mp' : 'sp';
  if (isOffensiveSkill(sk)) {
    const need = res === 'mp' ? 'magic' : 'physical';
    if ((u.weaponType || 'physical') !== need) return { ok: false, reason: need === 'magic' ? '魔法の武器が必要' : '物理の武器が必要' };
  }
  const cost = skillCost(s, u, sk);
  if (u[res] < cost) return { ok: false, reason: `${res.toUpperCase()}が足りない` };
  return { ok: true, cost };
}

// 画面用：今の番の人が選べること
export function commandsFor(s, unitId) {
  const u = unitById(s, unitId);
  if (!u) return null;
  const res = u.weaponType === 'magic' ? 'mp' : 'sp';
  return {
    attack: { resource: res, cost: T.attackCost, exhausted: u[res] < T.attackCost },
    skills: (u.skills || []).map((sk) => ({ skill: sk, ...skillUsability(s, u, sk), cost: skillCost(s, u, sk) })),
    fleeChance: fleeChance(s),
  };
}

export function fleeChance(s) {
  const al = allies(s).filter(isAlive);
  const avg = al.reduce((t, u) => t + agilityOf(u), 0) / Math.max(1, al.length);
  const foe = Math.max(...enemies(s).filter(isAlive).map((e) => agilityOf(e)), 1);
  return clamp(T.fleeBase + (avg - foe) * T.fleePerAgi, T.fleeMin, T.fleeMax);
}

// ---------------------------------------------------------------------------
// 1手進める。command は味方の手動入力（{ type: 'attack'|'skill'|'defend'|'flee', skillId, targetId }）。
// 敵の番・オート・気絶・溜めの自動行動では command は不要。戻り値は表示用の出来事の配列。
export function step(s, env, command = null) {
  const out = [];
  if (s.outcome) return out;
  if (!s.actorId) {
    beginNextTurn(s, env, out);
    return out;
  }
  const u = unitById(s, s.actorId);
  if (u.side === 'ally' && needsInput(s) && !command) return out;
  if (u.frozen) {
    u.frozen = false;
    emit(s, out, { kind: 'status', targetId: u.id, text: `${u.name}は一瞬、体が固まって動けなかった……` });
    s.keyMoments.push(`${u.name}が限界のあまり動けなくなった`);
    finishTurn(s, env, u, out);
    return out;
  }
  if (u.stunned) {
    emit(s, out, { kind: 'status', targetId: u.id, text: `${u.name}は気絶して動けない！` });
    u.stunned = false;
    u.stunGuard = true;
    finishTurn(s, env, u, out, { keepStunGuard: true });
    return out;
  }
  if (u.charge) {
    releaseCharge(s, env, u, out);
  } else if (u.side === 'enemy') {
    enemyAct(s, env, u, out);
  } else {
    u.turns = (u.turns || 0) + 1;
    const cmd = leadOverride(s, env, u, command || autoCommand(s, env, u), out);
    if (cmd) runCommand(s, env, u, cmd, out);
  }
  finishTurn(s, env, u, out);
  return out;
}

export function setAuto(s, on) {
  s.auto = Boolean(on);
}

// ---------------------------------------------------------------------------
// 人を導く：仲間が指示どおりに動かない（問題行動）／指示を待たずに良い動きをする（良い行動）
// u.lead = { incident: { id, atTurn, narration, line, done }, goodSupport, goodCover, goodTexts, grudges: [id] }
function leadOverride(s, env, u, cmd, out) {
  const L = u.lead;
  if (!L) return cmd;
  const team = allies(s).filter(isAlive);
  const nameOf = (id) => (unitById(s, id) || {}).name || '';
  // 良い行動（成熟）：危ない仲間を、指示を待たずに支える
  if (L.goodSupport && cmd.type !== 'skill') {
    const weak = team.filter((a) => a.id !== u.id && a.hp / a.maxHp < 0.35).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    const heal = (u.skills || []).find((sk) => sk.effect === 'heal' && sk.target !== 'self' && skillUsability(s, u, sk).ok);
    if (weak && heal && rnd(env) < L.goodSupport) {
      const t = L.goodTexts?.['G-2'] || {};
      emit(s, out, { kind: 'narration', actorId: u.id, text: (t.narration || '{名前}が{相手}の危機に気づいた！').replace('{名前}', u.name).replace('{相手}', weak.name) });
      say(s, env, out, u, t.line || '');
      s.goods = [...(s.goods || []), { unitId: u.id, goodId: 'G-2' }];
      return { type: 'skill', skillId: heal.id, targetId: weak.id };
    }
  }
  // 特性（表と裏）：戦闘の始めに決めた番に出る。条件がそろわなければ次の番へ持ち越す
  // 1回の戦闘で最大2つ。番が来ていて、まだ出ていないものから
  const plan = (L.plans || (L.plan ? [L.plan] : [])).find((pl) => !pl.done && (u.turns || 0) >= pl.atTurn);
  if (!plan) return cmd;
  // 条件付きの裏（支援を拒む・怪我を隠す）は、条件がそろわないまま持ち越しが過ぎたら、条件なしの裏に切り替える
  if ((plan.id === 'B-5' || plan.id === 'B-6') && plan.fallback && (u.turns || 0) >= plan.atTurn + (plan.carry || 2)) {
    Object.assign(plan, plan.fallback, { fallback: null });
  }
  const sk0 = cmd.type === 'skill' ? (u.skills || []).find((x) => x.id === cmd.skillId) : null;
  const offensive = cmd.type === 'attack' || (sk0 && isOffensiveSkill(sk0));
  let next = cmd;
  let other = '';
  let announce = true;
  switch (plan.id) {
    // ---- 表 ----
    case 'L-1': // 先陣の一撃
      if (!offensive) return cmd;
      u.dmgBoostOnce = 1.5 * (plan.power || 1);
      break;
    case 'L-2': // 見切り
      u.dodgeBonus = 0.35 * (plan.power || 1);
      break;
    case 'L-3': // 機転
      next = autoCommand(s, env, u);
      if (next.type === 'flee') next = { type: 'attack' };
      u.freeSkillOnce = true;
      break;
    case 'L-4': {
      // 奮い立つ
      const hurt = allies(s).some((a) => a.id !== u.id && (a.hp <= 0 || a.hp / a.maxHp < 0.5));
      if (!offensive || !hurt) return cmd;
      u.dmgBoostOnce = 1.4 * (plan.power || 1);
      break;
    }
    case 'L-5': // 軽口
      team.forEach((a) => {
        a.sp = Math.min(a.maxSp, a.sp + Math.round(a.maxSp * 0.05 * (plan.power || 1)));
        a.mp = Math.min(a.maxMp, a.mp + Math.round(a.maxMp * 0.05 * (plan.power || 1)));
      });
      break;
    case 'L-6': // 落ち着き
      u.quickNext = true;
      break;
    case 'L-7': // 踏みとどまる（実際に倒れそうになったときに知らせる）
      u.gritOnce = { narration: plan.narration, line: plan.line };
      announce = false;
      break;
    // ---- 裏 ----
    case 'B-1':
      next = autoCommand(s, env, u);
      if (next.type === 'flee') next = { type: 'attack' };
      break;
    case 'B-2': {
      const big = (u.skills || []).filter((x) => isOffensiveSkill(x) && x.effect !== 'charge' && skillUsability(s, u, x).ok).sort((a, b) => skillPower(b) - skillPower(a))[0];
      if (!big) return cmd;
      next = { type: 'skill', skillId: big.id };
      break;
    }
    case 'B-3':
      next = null;
      break;
    case 'B-4':
      next = { type: 'defend' };
      break;
    case 'B-5': {
      const supportive = sk0 && (sk0.effect === 'heal' || sk0.effect.startsWith('buff_'));
      const targetId = sk0 && sk0.target === 'ally' ? cmd.targetId : null;
      const grudged = (L.grudges || []).find((g) => (targetId ? g === targetId : sk0 && sk0.target === 'allies' && team.some((a) => a.id === g)));
      if (!supportive || !grudged) return cmd;
      other = nameOf(grudged);
      next = { type: 'attack' };
      break;
    }
    case 'B-6': {
      const careful = cmd.type === 'defend' || cmd.type === 'flee' || (sk0 && sk0.effect === 'heal');
      if (u.hp / u.maxHp >= 0.3 || !careful) return cmd;
      next = { type: 'attack' };
      break;
    }
    case 'B-7': // 油断
      if (!offensive) return cmd;
      u.dmgBoostOnce = 0.5;
      break;
    case 'B-8': {
      // 激昂：一番強い敵に突っ込み、次の自分の番まで無防備になる
      const big = strongestFoe(s);
      next = { type: 'attack', targetId: big && big.id };
      u.exposed = true;
      break;
    }
    case 'P-VAN': {
      // 先陣を切る（主人公）：一番強い敵へ真っ先に向かう
      const big = strongestFoe(s);
      next = { type: 'attack', targetId: big && big.id };
      break;
    }
    case 'B-9': {
      // ムキになる：一番強い敵に挑みかかる
      const big = strongestFoe(s);
      next = { type: 'attack', targetId: big && big.id };
      break;
    }
    default:
      return cmd;
  }
  plan.done = true;
  if (announce) {
    s.traitEvents = [...(s.traitEvents || []), { unitId: u.id, manifestId: plan.id, side: plan.side, traitId: plan.traitId }];
    const fill = (t) => String(t || '').replace(/\{名前\}/g, u.name).replace(/\{相手\}/g, other);
    emit(s, out, { kind: 'narration', actorId: u.id, trait: plan.side, text: fill(plan.narration) });
    say(s, env, out, u, fill(plan.line));
    s.keyMoments.push(fill(plan.narration));
  }
  return next;
}

function finishTurn(s, env, u, out, { keepStunGuard = false } = {}) {
  s.actions += 1;
  if (!keepStunGuard) u.stunGuard = false;
  tickEffects(u);
  u.next = s.time + waitOf(u) * (u.quickNext ? 0.5 : 1);
  u.quickNext = false;
  u.dmgBoostOnce = undefined;
  u.freeSkillOnce = false;
  checkOutcome(s, out);
  if (!s.outcome) beginNextTurn(s, env, out);
  else s.actorId = null;
}

function beginNextTurn(s, env, out) {
  const next = pickNextActor(s);
  if (!next) return;
  s.time = Math.max(s.time, next.next);
  s.actorId = next.id;
  if (next.defending) next.defending = false; // 防御は「次の自分の番まで」
  next.dodgeBonus = 0; // 見切りも「次の自分の番まで」
  next.exposed = false; // 激昂の無防備も「次の自分の番まで」
  // 心身が限界の人は、番が来ても固まることがある
  next.frozen = Boolean(next.side === 'ally' && next.freezeChance && !next.stunned && !next.charge && rnd(env) < next.freezeChance);
}

function checkOutcome(s, out) {
  if (s.outcome) return;
  if (enemies(s).every((e) => !isAlive(e))) {
    s.outcome = 'victory';
    const names = enemies(s).map((e) => e.name).join('・');
    s.logs.push(`【勝利】激闘の末、「${names}」を打ち倒した！`);
    emit(s, out, { kind: 'narration', text: `${names}を打ち倒した！`, final: true });
  } else if (allies(s).every((a) => !isAlive(a))) {
    s.outcome = 'defeat';
    s.logs.push('【敗北】パーティ全員が力尽き、意識を失った……。');
    emit(s, out, { kind: 'narration', text: 'パーティ全員が力尽き、意識を失った……', final: true });
  }
}

// ---------------------------------------------------------------------------
// 味方の行動
function runCommand(s, env, u, cmd, out) {
  const target = enemyTarget(s, cmd.targetId);
  if (cmd.type === 'defend') return doDefend(s, env, u, out);
  if (cmd.type === 'flee') return doFlee(s, env, u, out);
  if (cmd.type === 'skill') {
    const sk = (u.skills || []).find((x) => x.id === cmd.skillId);
    if (sk && skillUsability(s, u, sk).ok) return doSkill(s, env, u, sk, cmd.targetId, out);
  }
  return doAttack(s, env, u, target, out);
}

function attackPower(s, env, u, isMagic, mult) {
  const f = formationOf(env, u);
  const stat = isMagic ? u.attr.int : u.attr.str;
  const daily = (isMagic && s.ctx.dailyBuff === 'magic_boost') || (!isMagic && s.ctx.dailyBuff === 'phys_boost') ? 1.12 : 1;
  const personal = (u.isPlayer ? s.ctx.condPowerMult : 1) * s.fx.allyAttackMult;
  return stat * mult * (isMagic ? f.rangedMult : f.meleeMult) * daily * personal * effectMult(u, 'atk') * (u.careAtk || 1) * (u.dmgBoostOnce || 1);
}

function enemyDefense(target, isMagic) {
  return (isMagic ? target.magDef : target.physDef) * effectMult(target, 'def');
}

function critChance(s, u) {
  return (
    T.critBase +
    u.attr.luk * T.critPerLuk +
    (u.isPlayer ? (s.ctx.moodCrit || 0) * 0.01 : 0) +
    (s.ctx.dailyBuff === 'ambush_edge' ? 0.12 : 0) +
    ((u.passives && u.passives.crit) || 0) / 100
  );
}

// 味方→敵のダメージ（会心込み）。戻り値 { dmg, crit }
function hitEnemy(s, env, u, target, isMagic, mult, minDmg) {
  const spread = 1 + (rnd(env) * 2 - 1) * T.damageSpread;
  let dmg = Math.max(minDmg, Math.round(attackPower(s, env, u, isMagic, mult) * spread - enemyDefense(target, isMagic)));
  const crit = rnd(env) < critChance(s, u);
  if (crit) dmg = Math.round(dmg * T.critMult);
  return { dmg, crit };
}

// speak=false のときはセリフを出さない（全体攻撃の2体目以降など）
function reportHit(s, env, u, target, skill, dmg, crit, out, label, speak = true, onHit = null) {
  if (speak) say(s, env, out, u, env.voice && env.voice.attack ? env.voice.attack(u, skill, crit, s.memo) : '');
  target.hp = Math.max(0, target.hp - dmg);
  emit(s, out, {
    kind: 'damage',
    targetId: target.id,
    amount: dmg,
    crit,
    text: `${crit ? '会心の一撃！ ' : ''}${target.name}に${dmg}ダメージ！`,
  });
  s.logs.push(`${u.name}の${label}！ ${crit ? '【会心】' : ''}${target.name}に ${dmg} ダメージ（残HP ${target.hp}/${target.maxHp}）`);
  if (crit || skill) s.keyMoments.push(`${u.name}の${crit ? '会心の' : ''}${label}（${dmg}ダメージ）`);
  if (onHit) onHit(); // 気絶・弱体など、当たった直後の効果（声援・連携追撃より先に出す）
  if (!isAlive(target)) enemyDown(s, target, out);
  if (crit && isAlive(target) && rnd(env) < 0.5) {
    const others = allies(s).filter((a) => isAlive(a) && a.id !== u.id);
    const cheer = others.length ? pick(env, others) : s.ctx.escort;
    if (cheer && env.voice && env.voice.comment) say(s, env, out, cheer, env.voice.comment(cheer, u, 'ally_cheer', s.memo));
  }
  combo(s, env, u, target, out);
}

function enemyDown(s, t, out) {
  t.effects = [];
  t.stunned = false;
  t.charge = null;
  if (aliveFoes(s).length > 0) {
    emit(s, out, { kind: 'status', targetId: t.id, down: true, text: `${t.name}を倒した！` });
    s.logs.push(`${t.name}を倒した。`);
  }
}

// 信頼の厚い仲間の攻撃に、主人公が息を合わせて追撃する
function combo(s, env, u, target, out) {
  const player = allies(s).find((a) => a.isPlayer);
  if (!player || u.isPlayer || !isAlive(player) || !isAlive(target) || (u.trust || 0) < T.comboTrust) return;
  if (rnd(env) >= T.comboRate + formationOf(env, u).comboBonus) return;
  const dmg =
    player.weaponType === 'magic'
      ? Math.max(3, Math.round(player.attr.int * 0.8 - target.magDef))
      : Math.max(3, Math.round(player.attr.str * 0.7 + player.attr.agi * 0.4 - target.physDef));
  s.keyMoments.push(`${u.name}と${player.name}の連携追撃`);
  s.logs.push(`　↳ 【連携追撃】${player.name}が息を合わせて ${dmg} 追加ダメージ！`);
  emit(s, out, { kind: 'narration', text: `${player.name}の連携追撃！` });
  say(s, env, out, player, `今だ、${u.name}！ 息を合わせて畳み掛けるぞっ！`);
  target.hp = Math.max(0, target.hp - dmg);
  emit(s, out, { kind: 'damage', targetId: target.id, amount: dmg, crit: false, text: `${target.name}に${dmg}の追撃ダメージ！` });
  if (!isAlive(target)) enemyDown(s, target, out);
}

function doAttack(s, env, u, target, out) {
  const isMagic = u.weaponType === 'magic';
  const res = isMagic ? 'mp' : 'sp';
  const exhausted = u[res] < T.attackCost;
  if (!exhausted) u[res] -= T.attackCost;
  else s.tracker.exhaustedAttacks = (s.tracker.exhaustedAttacks || 0) + 1;
  const name = isMagic ? '魔力弾' : '攻撃';
  emit(s, out, {
    kind: 'narration',
    actorId: u.id,
    text: exhausted ? `${u.name}の${name}！（${res.toUpperCase()}切れ：威力半減）` : `${u.name}の${name}！`,
  });
  const { dmg, crit } = hitEnemy(s, env, u, target, isMagic, T.normalStatFactor * (exhausted ? T.exhaustedMult : 1), 2);
  reportHit(s, env, u, target, null, dmg, crit, out, exhausted ? `${res.toUpperCase()}切れの${name}` : name);
}

function doDefend(s, env, u, out) {
  u.defending = true;
  const sp = Math.min(u.maxSp - u.sp, Math.round(u.maxSp * T.defendRecover));
  const mp = Math.min(u.maxMp - u.mp, Math.round(u.maxMp * T.defendRecover));
  u.sp += sp;
  u.mp += mp;
  emit(s, out, {
    kind: 'status',
    actorId: u.id,
    targetId: u.id,
    text: `${u.name}は身を守っている。${sp + mp > 0 ? `（SP+${sp}・MP+${mp}）` : ''}`,
  });
  s.logs.push(`${u.name}は防御の構えをとった。`);
}

function doFlee(s, env, u, out) {
  const chance = fleeChance(s);
  emit(s, out, { kind: 'narration', actorId: u.id, text: `${u.name}たちは逃走を試みた！` });
  if (rnd(env) < chance) {
    s.outcome = 'retreat';
    s.logs.push(`【撤退】${u.name}の判断で、パーティは戦場から離脱した。`);
    say(s, env, out, u, 'ここは引くぞ、みんな！');
    emit(s, out, { kind: 'narration', text: 'パーティは戦場から離脱した……', final: true });
  } else {
    emit(s, out, { kind: 'narration', text: '回り込まれた！ 逃げられない！' });
  }
}

function payCost(s, u, sk) {
  const cost = skillCost(s, u, sk);
  if (cost === 0 && s.fx.freeSkillUnitId === u.id) u.freeSkillUsed = true;
  const res = sk.resource === 'mp' ? 'mp' : 'sp';
  u[res] -= cost;
  if (u.isPlayer) {
    const key = res === 'mp' ? 'magicSkillsUsed' : 'physicalSkillsUsed';
    s.tracker[key] = (s.tracker[key] || 0) + 1;
  }
}

function durationOf(u, sk) {
  return (sk.turns || 3) + ((u.passives && u.passives.duration) || 0);
}

function doSkill(s, env, u, sk, targetId, out) {
  payCost(s, u, sk);
  emit(s, out, { kind: 'narration', actorId: u.id, text: `${u.name}の《${sk.name}》！` });
  const foes = enemies(s).filter(isAlive);
  const team = allies(s).filter(isAlive);
  const isMagic = sk.resource === 'mp';
  const eff = sk.effect;

  if (eff === 'damage' || eff === 'damage_stun' || eff.startsWith('damage_debuff_')) {
    const debuffType = eff.startsWith('damage_debuff_') ? eff.slice('damage_debuff_'.length) : null;
    const targets = sk.target === 'enemies' ? foes : [enemyTarget(s, targetId)];
    targets.forEach((t, i) => {
      if (!isAlive(t)) return;
      const { dmg, crit } = hitEnemy(s, env, u, t, isMagic, T.skillStatFactor * skillPower(sk), 4);
      reportHit(s, env, u, t, sk, dmg, crit, out, `《${sk.name}》`, i === 0, () => {
        if (eff === 'damage_stun' && isAlive(t)) tryStun(s, env, u, t, sk, out);
        if (debuffType && isAlive(t)) {
          const turns = durationOf(u, sk);
          addEffect(t, debuffType, -1, skillAmount(sk), turns, s);
          emit(s, out, {
            kind: 'status',
            targetId: t.id,
            debuff: debuffType,
            text: `${t.name}の${EFFECT_LABELS[debuffType]}が下がった！（-${Math.round(skillAmount(sk))}%・${turns}回）`,
          });
        }
      });
    });
    return;
  }
  if (eff === 'charge') {
    u.charge = { name: sk.name, mult: skillPower(sk), isMagic, skillId: sk.id, targetId: enemyTarget(s, targetId)?.id || null };
    emit(s, out, { kind: 'status', targetId: u.id, text: `${u.name}は力を溜めている……（次の番に《${sk.name}》を放つ）` });
    say(s, env, out, u, env.voice && env.voice.charge ? env.voice.charge(u, sk, s.memo) : '');
    s.logs.push(`${u.name}は《${sk.name}》のために力を溜めた。`);
    return;
  }
  if (eff === 'heal') {
    const chosen = unitById(s, targetId);
    const targets =
      sk.target === 'allies' ? team : sk.target === 'self' ? [u] : [chosen && chosen.side === 'ally' && isAlive(chosen) ? chosen : mostInjured(team)];
    for (const t of targets) {
      const amount = Math.round(
        (t.maxHp * skillAmount(sk)) / 100 * (1 + ((u.passives && u.passives.heal) || 0) / 100) + u.attr.mnd * T.healMndFactor
      );
      if (env.voice && env.voice.support && t === targets[0]) say(s, env, out, u, env.voice.support(u, targets.length > 1 ? { ...u, id: '_all', name: 'みんな' } : t, sk, s.memo));
      const healed = Math.min(t.maxHp - t.hp, amount);
      if (healed <= 0) {
        // 満タンの人：全体回復では何も出さず、1人への回復ではそう伝える
        if (targets.length === 1) emit(s, out, { kind: 'status', targetId: t.id, text: `${t.name}のHPは満タンだ。` });
        continue;
      }
      t.hp += healed;
      emit(s, out, { kind: 'heal', targetId: t.id, amount: healed, text: `${t.name}のHPが${healed}回復！` });
      s.logs.push(`${u.name}の《${sk.name}》で${t.name}のHPが ${healed} 回復。`);
    }
    return;
  }
  if (eff.startsWith('buff_') || eff === 'taunt') {
    const chosen = unitById(s, targetId);
    const targets =
      sk.target === 'allies' ? team : sk.target === 'self' || eff === 'taunt' ? [u] : [chosen && chosen.side === 'ally' && isAlive(chosen) ? chosen : u];
    const turns = durationOf(u, sk);
    if (env.voice && env.voice.support) say(s, env, out, u, env.voice.support(u, targets[0], sk, s.memo));
    for (const t of targets) {
      if (eff === 'taunt') {
        t.taunt = turns;
        emit(s, out, { kind: 'status', targetId: t.id, text: `${t.name}は敵の注意を引きつけた！（${turns}回）` });
      } else {
        const type = eff.slice(5);
        addEffect(t, type, 1, skillAmount(sk), turns, s);
        emit(s, out, {
          kind: 'status',
          targetId: t.id,
          buff: type,
          text: `${t.name}の${EFFECT_LABELS[type]}が上がった！（+${Math.round(skillAmount(sk))}%・${turns}回）`,
        });
      }
    }
    s.logs.push(`${u.name}の《${sk.name}》。`);
    return;
  }
  if (eff.startsWith('debuff_')) {
    const type = eff.slice(7);
    const targets = sk.target === 'enemies' ? foes : [enemyTarget(s, targetId)];
    const turns = durationOf(u, sk);
    say(s, env, out, u, env.voice && env.voice.debuff ? env.voice.debuff(u, targets[0], sk, s.memo) : '');
    for (const t of targets) {
      addEffect(t, type, -1, skillAmount(sk), turns, s);
      emit(s, out, {
        kind: 'status',
        targetId: t.id,
        debuff: type,
        text: `${t.name}の${EFFECT_LABELS[type]}が下がった！（-${Math.round(skillAmount(sk))}%・${turns}回）`,
      });
    }
    s.logs.push(`${u.name}の《${sk.name}》で${targets.map((t) => t.name).join('・')}が弱った。`);
  }
}

function mostInjured(team) {
  return [...team].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
}

function tryStun(s, env, u, t, sk, out) {
  if (t.stunGuard || t.stunned) {
    emit(s, out, { kind: 'status', targetId: t.id, text: `${t.name}は気絶に耐えた！` });
    return;
  }
  let chance = skillChance(sk) + (u.attr.luk - t.attr.luk) * T.stunPerLuk;
  if (t.isBoss) chance *= T.bossStunMult;
  if (rnd(env) * 100 < chance) {
    t.stunned = true;
    emit(s, out, { kind: 'status', targetId: t.id, stun: true, text: `${t.name}は気絶した！ 次の番は動けない！` });
    s.keyMoments.push(`${u.name}の《${sk.name}》で${t.name}が気絶した`);
  }
}

function releaseCharge(s, env, u, out) {
  const c = u.charge;
  u.charge = null;
  const t = enemyTarget(s, c.targetId);
  emit(s, out, { kind: 'narration', actorId: u.id, text: `${u.name}の溜めた《${c.name}》が炸裂する！` });
  if (!t) return;
  const { dmg, crit } = hitEnemy(s, env, u, t, c.isMagic, T.skillStatFactor * c.mult, 4);
  reportHit(s, env, u, t, { name: c.name, effect: 'charge' }, dmg, crit, out, `《${c.name}》`);
}

// ---------------------------------------------------------------------------
// 敵の行動
// ボスの特殊技：{ name, kind: 'stun_hit'|'self_buff'|'party_debuff', power, chance, type, amount, turns }
function pickEnemySpecial(s, env, e) {
  if (!(e.specials || []).length || rnd(env) >= (e.specialRate || 0)) return null;
  const team = allies(s).filter(isAlive);
  const usable = e.specials.filter((sp) => {
    if (sp.kind === 'self_buff') return !(e.effects || []).some((x) => x.type === sp.type && x.sign > 0);
    if (sp.kind === 'party_debuff') return team.filter((u) => !(u.effects || []).some((x) => x.type === sp.type && x.sign < 0)).length >= Math.ceil(team.length / 2);
    return true;
  });
  return usable.length ? pick(env, usable) : null;
}

function enemySpecial(s, env, e, sp, out, pickTarget, mitigation, atkBase) {
  emit(s, out, { kind: 'narration', actorId: e.id, text: `${e.name}の《${sp.name}》！` });
  s.keyMoments.push(`${e.name}の《${sp.name}》`);
  const team = allies(s).filter(isAlive);
  if (sp.kind === 'self_buff') {
    addEffect(e, sp.type, 1, sp.amount, sp.turns, s);
    emit(s, out, { kind: 'status', targetId: e.id, buff: sp.type, text: `${e.name}の${EFFECT_LABELS[sp.type]}が上がった！（+${sp.amount}%・${sp.turns}回）` });
    return;
  }
  if (sp.kind === 'party_debuff') {
    for (const u of team) {
      addEffect(u, sp.type, -1, sp.amount, sp.turns, s);
      emit(s, out, { kind: 'status', targetId: u.id, debuff: sp.type, text: `${u.name}の${EFFECT_LABELS[sp.type]}が下がった！（-${sp.amount}%・${sp.turns}回）` });
    }
    return;
  }
  // stun_hit：強打して気絶を狙う（回避はできない）
  const target = pickTarget();
  const dmg = Math.max(2, Math.round(atkBase * (sp.power || 1.2) * (0.9 + rnd(env) * 0.25) - mitigation(target)));
  damageAlly(s, env, target, dmg, out);
  if (!isAlive(target)) return;
  if (target.stunGuard || target.stunned) {
    emit(s, out, { kind: 'status', targetId: target.id, text: `${target.name}は踏みとどまった！` });
    return;
  }
  const chance = (sp.chance || 25) + (e.attr.luk - target.attr.luk) * T.stunPerLuk;
  if (rnd(env) * 100 < chance) {
    target.stunned = true;
    target.charge = null;
    emit(s, out, { kind: 'status', targetId: target.id, stun: true, text: `${target.name}は気絶した！ 次の番は動けない！` });
  }
}

function enemyAct(s, env, e, out) {
  const team = allies(s).filter(isAlive);
  if (!team.length) return;
  const useMag = rnd(env) < (e.magicRate || 0);
  const atkBase = (useMag ? e.mag : e.atk) * effectMult(e, 'atk');
  const hitDown = (e.effects || []).filter((x) => x.type === 'hit' && x.sign < 0).reduce((t, x) => t + x.pct, 0) / 100;
  const voice = env.voice && env.voice.enemy ? env.voice.enemy(e, useMag, s.memo) : '';

  const mitigation = (u) => {
    const base = useMag ? u.attr.mnd * T.magMitigation : u.attr.vit * T.physMitigation;
    return base * effectMult(u, 'def') * (u.defending ? T.defendMult : 1);
  };

  // 狙い：挑発中の味方がいればその人、いなければ隊列の狙われやすさで抽選
  const pickTarget = () => {
    const taunter = team.find((u) => u.taunt > 0);
    if (taunter) return taunter;
    const total = team.reduce((t, u) => t + formationOf(env, u).hateWeight, 0);
    let roll = rnd(env) * total;
    for (const u of team) {
      roll -= formationOf(env, u).hateWeight;
      if (roll <= 0) return u;
    }
    return team[0];
  };

  const special = pickEnemySpecial(s, env, e);
  if (special) {
    say(s, env, out, e, voice);
    return enemySpecial(s, env, e, special, out, pickTarget, mitigation, atkBase);
  }

  if (team.length > 1 && rnd(env) < (e.aoeRate || 0)) {
    emit(s, out, { kind: 'narration', actorId: e.id, text: `${e.name}の全体${useMag ? '魔導' : ''}攻撃！` });
    say(s, env, out, e, voice);
    for (const u of team) {
      const evade = 1 - (1 - clamp(0.04 + (agilityOf(u) - agilityOf(e)) * 0.008 + s.fx.evadeBonus, 0.02, 0.35)) * (1 - hitDown);
      if (rnd(env) < evade) {
        emit(s, out, { kind: 'miss', targetId: u.id, text: `${u.name}は回避！` });
        continue;
      }
      const dmg = Math.max(1, Math.round((atkBase * (0.9 + rnd(env) * 0.25) - mitigation(u)) * T.aoeMult));
      damageAlly(s, env, u, dmg, out);
    }
    s.logs.push(`${e.name}の全体攻撃！`);
    return;
  }

  let target = pickTarget();
  emit(s, out, { kind: 'narration', actorId: e.id, text: `${e.name}の${useMag ? '魔導攻撃' : '攻撃'}！` });
  say(s, env, out, e, voice);

  // 良い行動：育った仲間が、指示を待たずに弱った仲間の前に出る
  if (target.hp / target.maxHp < 0.45) {
    const guard = team.find((a) => a.id !== target.id && a.lead?.goodCover && a.hp / a.maxHp > 0.4 && rnd(env) < a.lead.goodCover);
    if (guard) {
      const t = guard.lead.goodTexts?.['G-1'] || {};
      emit(s, out, { kind: 'narration', text: (t.narration || '{名前}が{相手}の前に飛び出した！').replace('{名前}', guard.name).replace('{相手}', target.name) });
      say(s, env, out, guard, t.line || '');
      s.goods = [...(s.goods || []), { unitId: guard.id, goodId: 'G-1' }];
      s.keyMoments.push(`${guard.name}が指示を待たず${target.name}を庇った`);
      target = guard;
    }
  }
  // 庇う：弱った主人公の前に信頼する仲間が割り込む
  if (target.isPlayer && target.hp / target.maxHp < 0.45) {
    const protector = team.find((u) => !u.isPlayer && (u.trust || 0) >= T.coverTrust && u.hp / u.maxHp > 0.4);
    if (protector && rnd(env) < T.coverRate + formationOf(env, protector).coverBonus) {
      s.keyMoments.push(`${protector.name}が身を挺して${target.name}を庇った`);
      s.logs.push(`　↳ 【庇う】${protector.name}が${target.name}の前に割り込んだ！`);
      emit(s, out, { kind: 'narration', text: `${protector.name}が身を挺して${target.name}を庇った！` });
      say(s, env, out, protector, `危ない、${target.name}！ ここは${protector.firstPerson || '私'}が受け止める！`);
      target = protector;
    }
  }

  const evadeBase = clamp(
    0.06 + (agilityOf(target) - agilityOf(e)) * 0.012 + formationOf(env, target).evadeBonus * 0.01 + s.fx.evadeBonus + (target.dodgeBonus || 0),
    0.04,
    0.55
  );
  if (rnd(env) < 1 - (1 - evadeBase) * (1 - hitDown)) {
    if (target.isPlayer) s.tracker.evasions = (s.tracker.evasions || 0) + 1;
    emit(s, out, { kind: 'miss', targetId: target.id, text: `${target.name}は紙一重で回避！` });
    say(s, env, out, target, env.voice && env.voice.evade ? env.voice.evade(target, s.memo) : '');
    s.logs.push(`${e.name}の攻撃を${target.name}は回避した。`);
    return;
  }
  const dmg = Math.max(2, Math.round(atkBase * (0.9 + rnd(env) * 0.25) - mitigation(target)));
  damageAlly(s, env, target, dmg, out);
  s.logs.push(`${e.name}の${useMag ? '魔導攻撃' : '強襲'}！ ${target.name}は ${dmg} ダメージ（残HP ${target.hp}/${target.maxHp}）`);
  if (isAlive(target)) {
    const others = team.filter((u) => u.id !== target.id && isAlive(u));
    const pool = [...others, ...(s.ctx.escort ? [s.ctx.escort] : [])];
    if (pool.length && rnd(env) < 0.6 && env.voice && env.voice.comment) {
      const c = pick(env, pool);
      say(s, env, out, c, env.voice.comment(c, target, 'ally_hurt', s.memo));
    } else if (rnd(env) < 0.6 && env.voice && env.voice.hit) {
      say(s, env, out, target, env.voice.hit(target, s.memo));
    }
  }
}

function damageAlly(s, env, u, rawDmg, out) {
  const dmg = Math.max(1, Math.round(rawDmg * (u.careDmg || 1) * (u.exposed ? 1.3 : 1)));
  u.hp = Math.max(0, u.hp - dmg);
  if (u.isPlayer) s.tracker.damageTaken = (s.tracker.damageTaken || 0) + dmg;
  emit(s, out, { kind: 'damage', targetId: u.id, amount: dmg, text: `${u.name}に${dmg}のダメージ！` });
  if (u.hp > 0) return;
  if (u.gritOnce) {
    const g = u.gritOnce;
    u.gritOnce = null;
    u.hp = 1;
    const fill = (t) => String(t || '').replace(/\{名前\}/g, u.name);
    emit(s, out, { kind: 'heal', targetId: u.id, amount: 0, trait: 'light', text: fill(g.narration) });
    say(s, env, out, u, fill(g.line));
    s.traitEvents = [...(s.traitEvents || []), { unitId: u.id, manifestId: 'L-7', side: 'light', traitId: 'F-7' }];
    return;
  }
  // 不屈の絆：信頼の厚い仲間の呼びかけで主人公がHP1で踏みとどまる（1戦闘1回）
  if (u.isPlayer) {
    const bond = allies(s).find((a) => !a.isPlayer && isAlive(a) && (a.trust || 0) >= T.undyingTrust && !a.undyingUsed);
    if (bond) {
      bond.undyingUsed = true;
      u.hp = 1;
      s.keyMoments.push(`${bond.name}の呼びかけで${u.name}がHP1で踏みとどまった`);
      say(s, env, out, bond, `諦めるな、${u.name}！！ まだ終わらせないっ！！`);
      emit(s, out, { kind: 'heal', targetId: u.id, amount: 0, text: `${u.name}は不屈の絆でHP1で踏みとどまった！` });
      return;
    }
  }
  u.charge = null;
  u.effects = [];
  u.taunt = 0;
  u.defending = false;
  emit(s, out, { kind: 'status', targetId: u.id, down: true, text: `${u.name}は倒れた……` });
}

// ---------------------------------------------------------------------------
// オート：作戦設定に従って行動を選ぶ（主人公・仲間とも）
const RESERVE_PER_MISSION = { balanced: 0.3, conserve: 0.4, aggressive: 0 };

export function autoCommand(s, env, u) {
  const tactics = s.ctx.tactics || {};
  const team = allies(s).filter(isAlive);
  const foes = enemies(s).filter(isAlive);
  const foe = weakestFoe(s); // 単体攻撃は弱った敵から倒して、敵の手数を減らす
  const style = u.stance === 'aggressive' || tactics.priority === 'aggressive' ? 'aggressive' : u.stance === 'conserve' || tactics.priority === 'conserve' ? 'conserve' : 'balanced';
  const isBossFight = foes.some((e) => e.isBoss);
  const reserveFrac = Math.min(0.9, RESERVE_PER_MISSION[style] * (s.ctx.laterMissions || 0)) * (isBossFight ? 0.85 : 1);
  const affordable = (sk) => {
    const us = skillUsability(s, u, sk);
    if (!us.ok) return false;
    const res = sk.resource === 'mp' ? 'mp' : 'sp';
    const max = res === 'mp' ? u.maxMp : u.maxSp;
    return u[res] - us.cost >= max * reserveFrac;
  };
  const skills = (u.skills || []).filter(affordable);

  // 主人公が危険域なら逃走（オート時のみ）
  if (u.isPlayer && u.hp / u.maxHp <= (tactics.retreatHpThreshold || 0.18) && s.actions >= 2) return { type: 'flee' };

  // 回復
  const healTh = tactics.healThreshold || 0.55;
  const injured = team.filter((a) => a.hp / a.maxHp <= healTh);
  if (injured.length) {
    const heals = skills.filter((sk) => sk.effect === 'heal' && (sk.target !== 'self' || injured.includes(u)));
    const group = heals.find((sk) => sk.target === 'allies');
    if (group && injured.length >= 2) return { type: 'skill', skillId: group.id };
    const single = heals.find((sk) => sk.target === 'ally') || heals.find((sk) => sk.target === 'self') || group;
    if (single) return { type: 'skill', skillId: single.id, targetId: single.target === 'self' ? u.id : mostInjured(injured).id };
  }

  // 挑発：前に立つ者は、仲間が弱っていて誰も引きつけていなければ
  const taunt = skills.find((sk) => sk.effect === 'taunt');
  if (taunt && !team.some((a) => a.taunt > 0) && team.some((a) => a !== u && a.hp / a.maxHp < 0.6) && rnd(env) < 0.6) {
    return { type: 'skill', skillId: taunt.id };
  }

  // 強化・弱体：まだかかっていなければ時々使う
  const supportRate = style === 'aggressive' ? 0.25 : 0.45;
  if (rnd(env) < supportRate) {
    for (const sk of skills) {
      if (sk.effect.startsWith('buff_')) {
        const type = sk.effect.slice(5);
        const lacking = team.filter((a) => !(a.effects || []).some((e) => e.type === type && e.sign > 0));
        if (sk.target === 'allies' && lacking.length >= 2) return { type: 'skill', skillId: sk.id };
        if (sk.target === 'self' && lacking.includes(u)) return { type: 'skill', skillId: sk.id };
        if (sk.target === 'ally' && lacking.length) {
          // 攻撃強化は攻撃役に、それ以外は前に立つ人から
          const pref = [...lacking].sort((a, b) => (type === 'atk' ? b.attr.str + b.attr.int - (a.attr.str + a.attr.int) : (formationOf(env, b).hateWeight || 1) - (formationOf(env, a).hateWeight || 1)));
          return { type: 'skill', skillId: sk.id, targetId: pref[0].id };
        }
      }
      if (sk.effect.startsWith('debuff_') && foe) {
        // 弱体は手強い敵（ボス）から
        const type = sk.effect.slice(7);
        const lackingFoes = foes.filter((f) => !(f.effects || []).some((e) => e.type === type && e.sign < 0));
        const tgt = lackingFoes.includes(strongestFoe(s)) ? strongestFoe(s) : lackingFoes[0];
        if (tgt && (sk.target === 'enemies' ? lackingFoes.length >= 2 : true)) return { type: 'skill', skillId: sk.id, targetId: tgt.id };
      }
    }
  }

  // 攻撃スキル（いちばん威力の高いもの。溜めは敵のHPが多いときだけ）
  const preferSkill = style === 'aggressive' ? 0.95 : 0.8;
  if (foe && rnd(env) < preferSkill) {
    // 溜めは手強い敵のHPが多いとき、全体攻撃は敵が多いときほど値打ちが上がる
    const big = strongestFoe(s);
    const score = (sk) =>
      skillPower(sk) * (sk.effect === 'charge' ? 0.55 : 1) * (sk.target === 'enemies' ? foes.length * 0.85 : 1);
    const offensive = skills
      .filter((sk) => isOffensiveSkill(sk))
      .filter((sk) => sk.effect !== 'charge' || (big && big.hp / big.maxHp > 0.35))
      .sort((a, b) => score(b) - score(a));
    if (offensive.length) {
      const sk = offensive[0];
      return { type: 'skill', skillId: sk.id, targetId: (sk.effect === 'charge' ? big : foe).id };
    }
  }

  // 資源が尽きていれば防御して回復、そうでなければ通常攻撃
  const res = u.weaponType === 'magic' ? 'mp' : 'sp';
  if (u[res] < T.attackCost && (res === 'mp' ? u.maxMp : u.maxSp) >= T.attackCost) return { type: 'defend' };
  return { type: 'attack', targetId: foe && foe.id };
}

// ---------------------------------------------------------------------------
// 戦闘を最後まで自動で進める（バランス検証・テスト用）
export function runToEnd(s, env, maxSteps = 2000) {
  s.auto = true;
  const events = [...startBattle(s, env)];
  for (let i = 0; i < maxSteps && !s.outcome; i++) events.push(...step(s, env));
  if (!s.outcome) s.outcome = 'retreat';
  return events;
}

// 今の戦闘の結果を、従来の戦闘結果（simulatePartyCombat の戻り値）と同じ形にする
export function toCombatResult(s) {
  return {
    enemyName: (() => {
      const list = enemies(s);
      const lead = list.find((e) => e.isBoss) || list[0];
      return list.length > 1 ? `${lead.name}ら${list.length}体` : lead.name;
    })(),
    outcome: s.outcome,
    logs: s.logs,
    chatEvents: [],
    keyMoments: s.keyMoments,
    alliesAfter: allies(s).map((a) => ({ ...a })),
    updatedTracker: s.tracker,
    actions: s.actions,
  };
}
