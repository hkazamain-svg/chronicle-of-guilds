import React, { useState, useEffect, useRef } from 'react';
import Anthropic from '@anthropic-ai/sdk';
// portraits/ フォルダの画像一覧（ビルド時に scripts/portraits_manifest.js が生成）
import PORTRAIT_MANIFEST from './portraits.generated.json';
// 物語の下書き（story/story_draft.xlsx から scripts/import_story.py で生成）
import STORY from './story.generated.json';
import SKILL_DATA from './skills.generated.json';
import {
  createBattle,
  startBattle,
  step as battleStep,
  needsInput,
  forecastOrder,
  commandsFor,
  setAuto,
  unitById,
  EFFECT_LABELS,
  isOffensiveSkill,
  skillAmount,
  skillPower,
  skillChance,
  toCombatResult,
} from './battle_engine.js';
import {
  CARE_DATA,
  createCareState,
  setCareDay,
  ensurePerson,
  syncPeople,
  rel as careRel,
  stageOf as careStageOf,
  isRecovering,
  applyEvent as careEvent,
  sharedMission as careSharedMission,
  resolveCare,
  familyMeal,
  leanOn,
  nightlyPeerCare,
  addSigns,
  selfTalk,
  checkPointing,
  pointReply,
  applyPointResponse,
  nightEnd as careNightEnd,
  careBattleMods,
  careDiceMod,
  memoLines,
  rel as careRelOf,
} from './care_engine.js';
import {
  LEAD_DATA,
  LEAD_RULES,
  ensureLead,
  maturityName,
  addGrowth,
  rollManifest,
  manifestTexts,
  goodChance,
  feedback as leadFeedback,
  rollShock,
  traitMemo,
  MANIFEST_BY_ID,
  GOOD_BY_ID,
} from './lead_engine.js';
import {
  LEADER_DATA,
  STYLE_BY_ID,
  OPTION_BY_ID,
  ensureLeader,
  rankIndex as leaderRankIndex,
  rankName as leaderRankName,
  styleTier,
  learnedOptions,
  optionsFor,
  declareStyle,
  changeStyle,
  applyOption,
  onLight,
  promiseBroken,
  battleLightBonus,
  demoManifest,
  afterBattle as leaderAfterBattle,
  rollerRule,
  rollerDone,
  leaderDaily,
  leaderMemo,
  LEADER_RULES,
} from './leader_engine.js';
import {
  BOND_DATA,
  bondGain,
  bondDrop,
  dropText,
  burden as playerBurden,
  nightlyNeglect,
  logTrait,
  talkTopics,
  markDiscussed,
  openerOptions,
  closerOptions,
  coreOptions,
  talkOpen,
  talkCoreTrait,
  talkCoreHyp,
  talkCloseTrait,
  talkCloseWay,
  talkFinish,
  rollSupport,
  answerSupport,
  supportAnswerLine,
} from './bond_engine.js';

// ============================================================================
// 1. マスターデータ・世界観定義（中世ヨーロッパ風ファンタジー・日本円基準）
// ============================================================================
const SAVE_KEY = 'chronicle_of_guilds_v5_save';
const LEGACY_SAVE_KEY = 'chronicle_of_guilds_v4_save'; // カウントタイムバトル以前のセーブ（読み込まない・消さない）
const BACKUP_KEYS = [
  'chronicle_of_guilds_v5_bak1',
  'chronicle_of_guilds_v5_bak2',
  'chronicle_of_guilds_v5_bak3',
  'chronicle_of_guilds_v5_bak4',
];

const RANK_LABELS = [
  'G3', 'G2', 'G1',
  'F3', 'F2', 'F1',
  'E3', 'E2', 'E1',
  'D3', 'D2', 'D1',
  'C3', 'C2', 'C1',
  'B3', 'B2', 'B1',
  'A3', 'A2', 'A1',
  'S3', 'S2', 'S1',
  'SS3', 'SS2', 'SSS',
];

const STAT_META = {
  str: { key: 'str', label: '筋力', short: '筋' },
  vit: { key: 'vit', label: '耐久', short: '耐' },
  agi: { key: 'agi', label: '敏捷', short: '敏' },
  int: { key: 'int', label: '知力', short: '知' },
  mnd: { key: 'mnd', label: '精神', short: '精' },
  luk: { key: 'luk', label: '幸運', short: '運' },
};

const GUILD_META = {
  subjugation: {
    id: 'subjugation',
    name: '討伐・開拓ギルド',
    short: '討伐',
    color: 'text-rose-300',
    desc: '魔獣の駆除・街道防衛・危険領域の開拓を担う武人の組合',
    master: {
      name: 'ギルド長バルザック',
      title: '元王宮重装騎士隊長',
      greeting: '剣の錆になりたくなければ、自分の技量と引き際を弁えることだ。',
    },
  },
  exploration: {
    id: 'exploration',
    name: '調査・遺跡ギルド',
    short: '調査',
    color: 'text-sky-300',
    desc: '古代遺跡の踏破・魔導異変の解明・未踏地の測量を行う組合',
    master: {
      name: 'ギルド長セシリア',
      title: '王立古文書館・名誉調査官',
      greeting: '古王国の遺物は知識ある者には宝を、無謀な者には呪いをもたらします。',
    },
  },
  commerce: {
    id: 'commerce',
    name: '流通・調達ギルド',
    short: '流通',
    color: 'text-amber-300',
    desc: '希少素材の調達・隊商護衛・交易路の維持を司る商人の組合',
    master: {
      name: 'ギルド長ロレンツォ',
      title: '城塞都市商業組合・筆頭会頭',
      greeting: '約束の期日と荷を守り抜く者には、それに見合うだけの金貨で報いよう。',
    },
  },
  mediation: {
    id: 'mediation',
    name: '調停・裏社会ギルド',
    short: '調停',
    color: 'text-purple-300',
    desc: '貴族間の密書運搬・紛争仲裁・裏路地の揉め事処理を請け負う組合',
    master: {
      name: 'ギルド長ノワール',
      title: '影の調停人・情報網の主',
      greeting: '表沙汰にできない仕事ほど、口の堅さと冷静な判断が値を決めるのさ。',
    },
  },
};

const ROLE_META = {
  tank: {
    id: 'tank',
    label: '重装盾兵',
    defaultFormation: 'front',
    weights: { str: 1.15, vit: 1.45, agi: 0.75, int: 0.7, mnd: 1.05, luk: 0.9 },
  },
  striker: {
    id: 'striker',
    label: '遊撃剣士',
    defaultFormation: 'front',
    weights: { str: 1.35, vit: 0.95, agi: 1.25, int: 0.75, mnd: 0.85, luk: 1.05 },
  },
  scout: {
    id: 'scout',
    label: '斥候弓手',
    defaultFormation: 'middle',
    weights: { str: 0.95, vit: 0.85, agi: 1.4, int: 0.9, mnd: 0.9, luk: 1.25 },
  },
  caster: {
    id: 'caster',
    label: '魔導士',
    defaultFormation: 'back',
    weights: { str: 0.65, vit: 0.75, agi: 0.95, int: 1.5, mnd: 1.25, luk: 0.95 },
  },
  healer: {
    id: 'healer',
    label: '治癒神官',
    defaultFormation: 'back',
    weights: { str: 0.7, vit: 0.9, agi: 0.9, int: 1.15, mnd: 1.45, luk: 1.0 },
  },
  enchanter: {
    id: 'enchanter',
    label: '付与術師',
    defaultFormation: 'back',
    weights: { str: 0.7, vit: 0.85, agi: 1.15, int: 1.2, mnd: 1.3, luk: 1.05 },
  },
};

const FORMATION_META = {
  front: {
    id: 'front',
    label: '前列',
    hateWeight: 2.4,
    meleeMult: 1.2,
    rangedMult: 0.85,
    coverBonus: 0.15,
    comboBonus: 0.05,
    evadeBonus: 0,
    desc: '狙われやすい（ヘイト2.4倍）・近接威力+20%・「庇う」発動率+15%',
  },
  middle: {
    id: 'middle',
    label: '中列',
    hateWeight: 1.0,
    meleeMult: 1.0,
    rangedMult: 1.0,
    coverBonus: 0.05,
    comboBonus: 0.15,
    evadeBonus: 10,
    desc: '標準ヘイト・連携追撃率+15%・回避率+10%',
  },
  back: {
    id: 'back',
    label: '後列',
    hateWeight: 0.4,
    meleeMult: 0.75,
    rangedMult: 1.2,
    coverBonus: 0,
    comboBonus: 0.08,
    evadeBonus: 5,
    desc: '狙われにくい（ヘイト0.4倍）・魔法/遠隔威力+20%・近接威力-25%',
  },
};

const TACTICS_PRIORITY_META = {
  balanced: { id: 'balanced', label: '臨機応変', desc: '攻守とリソースのバランスを保って戦う' },
  aggressive: { id: 'aggressive', label: '全力速攻', desc: '消費を惜しまず高威力スキルで短期決戦を狙う' },
  conserve: { id: 'conserve', label: '資源温存', desc: '連戦に備えてSP/MPを温存し通常攻撃を多用する' },
  support: { id: 'support', label: '生存・援護重視', desc: '回復と防御を優先し、危険域での撤退判断を早める' },
};

const UNIT_STANCE_META = {
  balanced: { id: 'balanced', label: '標準AI', desc: '状況に応じてスキルと通常攻撃を使い分ける' },
  aggressive: { id: 'aggressive', label: 'スキル積極', desc: '温存せず、コストが足りる限りスキルを使う（後の依頼で息切れしやすい）' },
  conserve: { id: 'conserve', label: '資源温存', desc: 'その日の残りの依頼に備えてSP/MPを多めに残し、通常攻撃を中心に戦う' },
  support: { id: 'support', label: '援護優先', desc: '仲間の負傷に敏感に反応し、回復や庇う行動を優先する' },
};

const CONDITION_META = {
  great: { id: 'great', label: '絶好調', badge: 'bg-emerald-950 border-emerald-400/50 text-emerald-200', regenMult: 1.25 },
  good: { id: 'good', label: '良好', badge: 'bg-sky-950 border-sky-400/40 text-sky-200', regenMult: 1.0 },
  tired: { id: 'tired', label: '疲労', badge: 'bg-amber-950 border-amber-400/50 text-amber-200', regenMult: 0.75 },
  exhausted: { id: 'exhausted', label: '衰弱', badge: 'bg-rose-950 border-rose-400/50 text-rose-200', regenMult: 0.5 },
};

const MOOD_META = {
  high: { id: 'high', label: '高揚', badge: 'bg-amber-950 border-amber-400/50 text-amber-200', critBonus: 8 },
  calm: { id: 'calm', label: '平穏', badge: 'bg-slate-900 border-slate-600 text-slate-200', critBonus: 0 },
  wary: { id: 'wary', label: '警戒', badge: 'bg-indigo-950 border-indigo-400/50 text-indigo-200', critBonus: 3 },
  gloomy: { id: 'gloomy', label: '憂鬱', badge: 'bg-purple-950 border-purple-400/50 text-purple-200', critBonus: -3 },
};

const EQUIPMENT_SLOT_META = {
  weapon: { id: 'weapon', label: '武器' },
  armor: { id: 'armor', label: '防具' },
  accessory: { id: 'accessory', label: '装飾品' },
};

const EQUIPMENT_RARITY_META = {
  common: { id: 'common', label: '並製', mult: 1.0, badge: 'bg-slate-800 border-slate-600 text-slate-300' },
  uncommon: { id: 'uncommon', label: '良質', mult: 1.25, badge: 'bg-emerald-950 border-emerald-500/50 text-emerald-200' },
  rare: { id: 'rare', label: '稀少', mult: 1.55, badge: 'bg-sky-950 border-sky-400/50 text-sky-200' },
  epic: { id: 'epic', label: '逸品', mult: 1.9, badge: 'bg-purple-950 border-purple-400/50 text-purple-200' },
  legendary: { id: 'legendary', label: '神話級', mult: 2.35, badge: 'bg-amber-950 border-amber-400/70 text-amber-200' },
};

// 通常素材（数千円）・レア素材（数万円）・Sレア素材（数十万円）の3段階経済スケール
const LOOT_MASTER = {
  iron_ore: { id: 'iron_ore', name: '黒鉄の粗鉱石', category: 'ore', rarity: 'normal', specialtySlot: 'weapon', baseValue: 1800 },
  mithril_ore: { id: 'mithril_ore', name: '蒼銀ミスリル鉱', category: 'ore', rarity: 'normal', specialtySlot: 'weapon', baseValue: 4800 },
  beast_fang: { id: 'beast_fang', name: '魔獣の鋭牙', category: 'fang', rarity: 'normal', specialtySlot: 'weapon', baseValue: 2200 },
  wyvern_claw: { id: 'wyvern_claw', name: '飛竜の黒鉤爪', category: 'fang', rarity: 'normal', specialtySlot: 'weapon', baseValue: 5600 },
  wolf_pelt: { id: 'wolf_pelt', name: '影狼の厚毛皮', category: 'pelt', rarity: 'normal', specialtySlot: 'armor', baseValue: 1900 },
  drake_scale: { id: 'drake_scale', name: '地竜の硬鱗', category: 'scale', rarity: 'normal', specialtySlot: 'armor', baseValue: 5200 },
  herb_moon: { id: 'herb_moon', name: '月光薬草の束', category: 'herb', rarity: 'normal', specialtySlot: 'armor', baseValue: 1600 },
  silk_thread: { id: 'silk_thread', name: '魔蚕の銀糸束', category: 'armor', rarity: 'normal', specialtySlot: 'armor', baseValue: 3800 },
  mana_shard: { id: 'mana_shard', name: '魔導結晶の欠片', category: 'relic', rarity: 'normal', specialtySlot: 'accessory', baseValue: 2600 },
  ancient_coin: { id: 'ancient_coin', name: '古王国の刻印金貨', category: 'relic', rarity: 'normal', specialtySlot: 'accessory', baseValue: 3400 },
  star_gem: { id: 'star_gem', name: '星詠みの蒼宝玉', category: 'relic', rarity: 'normal', specialtySlot: 'accessory', baseValue: 6400 },
  // レアドロップ（24,000〜42,000円）
  rare_wyvern_scale: { id: 'rare_wyvern_scale', name: '【レア】飛竜の逆鱗', category: 'scale', rarity: 'rare', specialtySlot: 'armor', baseValue: 24000 },
  rare_grimoire_page: { id: 'rare_grimoire_page', name: '【レア】封蝋された古魔導写本', category: 'relic', rarity: 'rare', specialtySlot: 'accessory', baseValue: 35000 },
  rare_mithril_ingot: { id: 'rare_mithril_ingot', name: '【レア】月光銀の純粋延べ棒', category: 'ore', rarity: 'rare', specialtySlot: 'weapon', baseValue: 42000 },
  // スーパーレアドロップ（150,000〜240,000円）
  sr_dragon_heart: { id: 'sr_dragon_heart', name: '【Sレア】古竜の結晶心臓', category: 'ore', rarity: 'super_rare', specialtySlot: 'weapon', baseValue: 150000 },
  sr_royal_crown: { id: 'sr_royal_crown', name: '【Sレア】失われた王家の宝冠', category: 'relic', rarity: 'super_rare', specialtySlot: 'accessory', baseValue: 240000 },
};

const NORMAL_LOOT_KEYS = Object.keys(LOOT_MASTER).filter((k) => LOOT_MASTER[k].rarity === 'normal');
const RARE_LOOT_KEYS = Object.keys(LOOT_MASTER).filter((k) => LOOT_MASTER[k].rarity === 'rare');
const SUPER_RARE_LOOT_KEYS = Object.keys(LOOT_MASTER).filter((k) => LOOT_MASTER[k].rarity === 'super_rare');

const GIFT_CATALOG = [
  { id: 'gift_ale', name: '赤獅子亭の麦酒ジョッキ', cost: 800, baseAffection: 10, desc: '香ばしい麦酒。酒好きや戦士の緊張をほぐす。' },
  { id: 'gift_meat', name: '香草焼きの厚切り干し肉', cost: 1800, baseAffection: 16, desc: '保存の効く上質な肉料理。旅の腹ごしらえに最適。' },
  { id: 'gift_tea', name: '修道院ブレンドの薬草茶葉', cost: 2500, baseAffection: 20, desc: '心を落ち着かせる香り高い茶葉。知性派や神官に好評。' },
  { id: 'gift_brooch', name: '銀細工の旅守りブローチ', cost: 6000, baseAffection: 32, desc: '職人が丁寧に彫り上げた小ぶりな銀のブローチ。' },
];

const STORY_THEMES = {
  no_story: {
    id: 'no_story',
    label: '手記を綴らない',
    short: '綴らない',
    desc: '物語を生成せず、ローディングなしで即座に翌朝へ進む',
  },
  human_drama: {
    id: 'human_drama',
    label: '人々の機微と交流',
    short: '交流・機微',
    desc: '仲間や同行者、宿の主人や街の人々との何気ない会話や感情の機微を描く',
  },
  daily_life: {
    id: 'daily_life',
    label: '冒険者の生活感',
    short: '生活・日常',
    desc: '武具の手入れ、湯気の立つスープ、硬貨を数える音など素朴な日常を描く',
  },
  reflection: {
    id: 'reflection',
    label: '旅路の追憶と志',
    short: '追憶・内省',
    desc: '今日一日の戦いや情勢を振り返り、自身の目標や二つ名に思いを馳せる',
  },
};

// 回復：宿も野営も、HP・SP・MPとも全快
const LODGING_SPOTS = [
  {
    id: 'inn_cheap_horse',
    name: '傾いた木馬亭（安宿大部屋）',
    cost: 1200,
    hpRate: 1.0,
    spRate: 1.0,
    mpRate: 1.0,
    buffLabel: 'なし（最低限の寝床と黒パン）',
    buffType: 'none',
    desc: '1泊1,200円。騒がしい大部屋だが雨風は凌げる。',
  },
  {
    id: 'inn_red_meat',
    name: '鉄鍋と赤身肉の宿',
    cost: 3500,
    hpRate: 1.0,
    spRate: 1.0,
    mpRate: 1.0,
    buffLabel: '翌日：最大SP+12%・物理威力強化',
    buffType: 'phys_boost',
    desc: '1泊3,500円。荒くれ冒険者に人気の肉料理が自慢の酒場宿。',
  },
  {
    id: 'inn_mage_tower',
    name: '蒼き星見の塔宿',
    cost: 4500,
    hpRate: 1.0,
    spRate: 1.0,
    mpRate: 1.0,
    buffLabel: '翌日：最大MP+12%・魔導威力強化',
    buffType: 'magic_boost',
    desc: '1泊4,500円。香草の薫る静寂な個室で魔力循環が整う。',
  },
  {
    id: 'inn_luxury_swan',
    name: '黄金の白鳥亭（高級宿）',
    cost: 12000,
    hpRate: 1.0,
    spRate: 1.0,
    mpRate: 1.0,
    minFame: 80,
    buffLabel: '翌日：全能力+6%・獲得知名度UP',
    buffType: 'royal_grace',
    desc: '1泊12,000円（要知名度80）。極上の寝具と料理で心身ともに絶好調へ。',
  },
  {
    id: 'camp_roadside',
    name: '街道脇の焚き火野営',
    cost: 500,
    hpRate: 1.0,
    spRate: 1.0,
    mpRate: 1.0,
    buffLabel: '翌日：探索ダイス判定+1（野戦の勘）',
    buffType: 'scout_sense',
    desc: '薪代500円。夜風にあたりながら火を囲む標準的な野営。',
  },
  {
    id: 'camp_stealth',
    name: '岩陰の無灯火警戒野営',
    cost: 0,
    hpRate: 1.0,
    spRate: 1.0,
    mpRate: 1.0,
    buffLabel: '翌日：会心率+12%（研ぎ澄まされた警戒心）',
    buffType: 'ambush_edge',
    desc: '費用0円。火を焚かず一睡もせず周囲を警戒する過酷な野営。',
  },
];

// 全キャラクター（主人公・酒場候補・街の店主）用の豊富な「専門/コネ」マスタープール
const SPECIALTY_CONNECTIONS_POOL = [
  '【武器鑑定・鍛冶組合顔役】刃物の産地と鍛造癖を瞬時に見抜き、職人の親方衆に顔が利く',
  '【裏路地の闇質屋ルート】表の市場に出回らない訳あり品の流通経路と情報屋に独自の伝手を持つ',
  '【王立図書館の司書見習い歴】禁書庫の目録と古王国の紋章学に精通しており、学芸員に友人が多い',
  '【港町の密輸船長との貸し借り】海運ギルドの荒くれ船乗りたちに命を救った恩があり、船便の手配が得意',
  '【辺境修道院の薬草調合術】野草の毒抜きと応急軟膏の調合に長け、各地の施療院に顔が利く',
  '【貴族サロンのお茶会常連】意外にも上流階級の夫人たちの噂話ネットワークに精通している',
  '【炭鉱夫組合の酒飲み仲間】坑道や地下遺跡の地盤・落盤の兆候を読む勘と、鉱山技師の人脈を持つ',
  '【旅芸人一座の元裏方】変装・声帯模写と各地の宿場町の裏事情に詳しく、芸人仲間の情報網がある',
  '【王都税関の元下級書記】通行手形の書式や関税の抜け道に精通し、役人たちの弱みを握っている',
  '【野良犬・使役獣の調教師】獣の威嚇行動と縄張り意識を熟知し、魔獣使いの隠者と交流がある',
  '【賭博場のイカサマ見破り師】確率計算と相手の視線の動きを読む観察眼に長け、裏社会の胴元と顔馴染み',
  '【廃墟マニア・鍵開け師】古い錠前や機械仕掛けの構造に目がなく、錠前師ギルドの古参と師弟関係にある',
  '【宮廷料理人の味見役経験】毒見の作法と高級食材の目利きができ、貴族邸の厨房スタッフと仲が良い',
  '【葬儀屋・墓守の静かな人脈】古い墓所や霊廟の構造に詳しく、街の墓守や神殿の従者と信頼関係がある',
  '【吟遊詩人協会のパトロン志望】大陸中の英雄譚とゴシップを記憶しており、酒場の楽師たちから慕われている',
  '【馬車組合の整備職人】車軸の修理と街道のぬかるみ回避に長け、御者たちの休憩所で重宝されている',
  '【魔導具のジャンク修理屋】壊れた魔導ランプや古代の歯車を直す技術を持ち、偏屈な魔導技師と知り合い',
  '【傭兵団の元会計係】食料・矢弾の原価計算と報酬交渉にシビアで、各地の傭兵仲介人と顔が利く',
  '【星詠み占星術の趣味人】夜空の星図から方角と天候の急変を予測でき、天文台の観測士と文通している',
  '【城壁衛兵隊の非番ボード仲間】衛兵たちの巡回シフトや警備の盲点を知り尽くしている',
  '【古地図コレクターの文通仲間】廃村や旧街道の抜け道に詳しく、各地の測量士と地図を交換している',
  '【王都地下水路の元掃除人】都市の地下構造や排水網の抜け穴を熟知し、裏の運び屋と顔馴染み',
  '【修道院の写本室アルバイト歴】古い契約書や聖印の真贋を見抜く目があり、神殿の書記官に知己が多い',
  '【辺境の猟師組合の客分】獣の足跡や風向きから天候・魔獣の移動を読む技術と山岳案内人の伝手を持つ',
  '【酒造ギルドの利き酒師見習い】各地の地酒と醸造所の事情に明るく、酒場店主たちとすぐに打ち解ける',
  '【貴族家のお家騒動調停アシスタント】紋章と家系図を暗記しており、執事や侍女たちの裏事情に通じている',
];

function pickRandomSpecialtyConnection() {
  return SPECIALTY_CONNECTIONS_POOL[Math.floor(Math.random() * SPECIALTY_CONNECTIONS_POOL.length)];
}

// ============================================================================
// 2. インラインSVGアイコン（外部依存エラー防止）
// ============================================================================
function StarIcon({ filled = false, className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function RefreshIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  );
}

function CompassIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </svg>
  );
}

function StoreIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  );
}

function ChatIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function UsersIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function MoonIcon({ className = 'w-4 h-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

// ============================================================================
// 3. 汎用ヘルパー・オートセーブ・AI（Claude API）連携
// ============================================================================
function safeClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function pickRandom(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

function formatYen(amount) {
  const num = Math.round(Number(amount) || 0);
  return `${num.toLocaleString('ja-JP')}円`;
}

function rollDropLoot(isBoss = false) {
  const r = Math.random();
  if (isBoss && r < 0.04) {
    return LOOT_MASTER[pickRandom(SUPER_RARE_LOOT_KEYS)];
  }
  if (r < (isBoss ? 0.22 : 0.08)) {
    return LOOT_MASTER[pickRandom(RARE_LOOT_KEYS)];
  }
  return LOOT_MASTER[pickRandom(NORMAL_LOOT_KEYS)];
}

// セーブは本体＋予備1か所に書く（以前は7か所に書いていたため、データが増えると重かった）。
// 読み込みは古い保存先も含めて順に試す
let legacyBackupsCleared = false;
function persistAllBackups(data) {
  try {
    const serialized = JSON.stringify(data);
    localStorage.setItem(SAVE_KEY, serialized);
    localStorage.setItem(BACKUP_KEYS[0], serialized);
    if (!legacyBackupsCleared) {
      legacyBackupsCleared = true;
      BACKUP_KEYS.slice(1).forEach((k) => localStorage.removeItem(k));
      try {
        sessionStorage.removeItem(SAVE_KEY);
        if (typeof window.name === 'string' && window.name.startsWith('COG_SAVE::')) window.name = '';
      } catch (_e) {
        // ignore
      }
    }
  } catch (_err) {
    // ストレージ容量制限時は無視
  }
}

function loadFromAnyBackup() {
  const keys = [SAVE_KEY, ...BACKUP_KEYS];
  for (const k of keys) {
    try {
      const raw = localStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        const clean = sanitizeSaveData(parsed);
        if (clean) return clean;
      }
    } catch (_err) {
      // 次のバックアップを試行
    }
  }
  try {
    const sRaw = sessionStorage.getItem(SAVE_KEY);
    if (sRaw) {
      const clean = sanitizeSaveData(JSON.parse(sRaw));
      if (clean) return clean;
    }
  } catch (_e) {
    // ignore
  }
  try {
    if (typeof window.name === 'string' && window.name.startsWith('COG_SAVE::')) {
      const wRaw = window.name.slice('COG_SAVE::'.length);
      const clean = sanitizeSaveData(JSON.parse(wRaw));
      if (clean) return clean;
    }
  } catch (_e) {
    // ignore
  }
  return null;
}

// ---------------------------------------------------------------------------
// AI設定（Claude API）
// キーはこのブラウザの localStorage にのみ保存し、セーブデータには含めない。
// 遊ぶ本人のキーでブラウザから直接 Claude API を呼ぶ（dangerouslyAllowBrowser）。
// ---------------------------------------------------------------------------
const AI_SETTINGS_KEY = 'chronicle_of_guilds_claude_settings';
const LEGACY_GEMINI_SETTINGS_KEY = 'chronicle_of_guilds_ai_settings';
// 最も安価で速い Claude Haiku 5.5 を既定にする
const DEFAULT_AI_MODEL = 'claude-haiku-5-5';
// ゲームの生成は短い文章なので、思考の深さは最小にして速さと費用を優先する
const AI_EFFORT = 'low';
const AI_MAX_TOKENS = 8192; // 思考の分もこの上限に含まれる
const AI_TIMEOUT_MS = 90000; // 夜の物語など長文の上限
const AI_LIST_TIMEOUT_MS = 20000; // モデル一覧の取得
const AI_SHORT_TIMEOUT_MS = 30000; // 接続テスト・会話劇など短い生成
// 画面に表示する版。ブラウザが古い版を表示していないか確認するために使う
const APP_BUILD = '2026-12-15 #35';

const aiListeners = new Set();
let aiStatus = { state: 'idle', message: '', at: null };
let legacyAiSettingsCleared = false;

function loadAiSettings() {
  try {
    // 以前の Gemini のキーは使わないので片付ける
    if (!legacyAiSettingsCleared) {
      legacyAiSettingsCleared = true;
      localStorage.removeItem(LEGACY_GEMINI_SETTINGS_KEY);
    }
    const raw = localStorage.getItem(AI_SETTINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_AI_MODEL,
      // 会話劇用モデル。空ならメインのモデルを使う
      dialogueModel: typeof parsed.dialogueModel === 'string' ? parsed.dialogueModel.trim() : '',
    };
  } catch (_e) {
    return { apiKey: '', model: DEFAULT_AI_MODEL, dialogueModel: '' };
  }
}

function notifyAiListeners() {
  aiListeners.forEach((fn) => fn());
}

// 渡した項目だけを更新する（未指定の項目は現在の値を保つ）。apiKey を空にすると設定ごと削除。
function saveAiSettings(partial) {
  const settings = { ...loadAiSettings(), ...partial };
  try {
    if (settings.apiKey) {
      localStorage.setItem(
        AI_SETTINGS_KEY,
        JSON.stringify({
          apiKey: settings.apiKey.trim(),
          model: (settings.model || DEFAULT_AI_MODEL).trim(),
          dialogueModel: (settings.dialogueModel || '').trim(),
        })
      );
    } else {
      localStorage.removeItem(AI_SETTINGS_KEY);
    }
  } catch (_e) {
    // ストレージ不可の環境では保存されない
  }
  aiStatus = { state: 'idle', message: '', at: null };
  notifyAiListeners();
}

function setAiStatus(next) {
  aiStatus = { ...next, at: new Date() };
  notifyAiListeners();
}

function useAiState() {
  const [, forceRender] = useState(0);
  useEffect(() => {
    const fn = () => forceRender((n) => n + 1);
    aiListeners.add(fn);
    return () => aiListeners.delete(fn);
  }, []);
  return { status: aiStatus, hasKey: Boolean(loadAiSettings().apiKey) };
}

function makeClaudeClient(apiKey) {
  // SDK が一時的なエラー（混雑・接続断など）を自動で2回まで再試行する
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
}

// ゲーム内の出力形式（type: 'OBJECT' などの書き方）を、Claude の構造化出力用 JSON Schema に変換する
function toClaudeJsonSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  if (schema.type) out.type = String(schema.type).toLowerCase();
  if (schema.enum) out.enum = schema.enum;
  if (schema.description) out.description = schema.description;
  if (out.type === 'object') {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties || {}).map(([k, v]) => [k, toClaudeJsonSchema(v)])
    );
    out.required = schema.required || Object.keys(out.properties);
    out.additionalProperties = false;
  }
  if (out.type === 'array' && schema.items) out.items = toClaudeJsonSchema(schema.items);
  return out;
}

function describeAiError(err) {
  if (err instanceof Anthropic.APIConnectionTimeoutError || err?.name === 'TimeoutError') {
    return `応答がタイムアウトしました（${(err?.timeoutMs || AI_TIMEOUT_MS) / 1000}秒）`;
  }
  if (err?.code === 'no_key') return 'APIキーが設定されていません';
  if (err?.code === 'refusal') return 'AIがこの内容への応答を控えました';
  if (err?.code === 'max_tokens') return '応答が長すぎて途中で切れました';
  const status = err?.status ?? err?.httpStatus;
  const detail = String(err?.message || '');
  if (status === 401) return 'APIキーが無効です。キーを確認してください';
  if (status === 403) return 'このAPIキーには権限がありません';
  if (status === 404) return 'モデルが見つかりません。「保存して接続テスト」で利用可能なモデルを選び直してください';
  if (status === 429) return '利用回数の上限（レート制限）に達しました。少し待ってから再度お試しください';
  if (status === 400 && /credit|balance|billing/i.test(detail)) {
    return 'APIの残高（クレジット）が不足しています。Claude Console の請求設定を確認してください';
  }
  if (status === 400) return `リクエストが拒否されました（${detail.slice(0, 80)}）`;
  if (status === 529 || status === 503) return 'Claudeが混雑していて応答できませんでした。少し時間をおいてお試しください';
  if (status >= 500) return `Claude側のエラーです（HTTP ${status}）`;
  if (
    err instanceof Anthropic.APIConnectionError ||
    err instanceof TypeError ||
    /Load failed|Failed to fetch|NetworkError|Connection error/i.test(detail)
  ) {
    return 'Claudeに接続できませんでした。ネットワークを確認するか、アプリ内プレビューではなくSafariやChromeで直接開いてください';
  }
  return detail || '不明なエラー';
}

// このキーで使えるモデルの一覧
async function fetchAvailableModels(apiKey) {
  const client = makeClaudeClient(apiKey);
  const models = [];
  for await (const m of client.models.list({ limit: 100 }, { timeout: AI_LIST_TIMEOUT_MS })) {
    if (String(m.id).startsWith('claude-')) models.push({ id: m.id, label: m.display_name || '' });
    if (models.length >= 100) break;
  }
  return models;
}

// 推奨モデル：既定の Haiku 5.5、なければ一覧の中の Haiku、なければ先頭
function pickRecommendedModel(models) {
  if (!models.length) return null;
  return (
    models.find((m) => m.id === DEFAULT_AI_MODEL)?.id ||
    models.find((m) => /haiku/.test(m.id))?.id ||
    models[0].id
  );
}

// Claude を1回呼び、応答そのものを返す（停止理由の確認込み）
async function callClaude(prompt, responseSchema, settings, timeoutMs, maxTokens = AI_MAX_TOKENS) {
  if (!settings.apiKey) {
    const e = new Error('APIキー未設定');
    e.code = 'no_key';
    throw e;
  }
  const client = makeClaudeClient(settings.apiKey);
  const params = {
    model: settings.model || DEFAULT_AI_MODEL,
    max_tokens: maxTokens,
    output_config: {
      effort: AI_EFFORT,
      ...(responseSchema ? { format: { type: 'json_schema', schema: toClaudeJsonSchema(responseSchema) } } : {}),
    },
    messages: [{ role: 'user', content: prompt }],
  };
  let response;
  try {
    response = await client.messages.create(params, { timeout: timeoutMs });
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) err.timeoutMs = timeoutMs;
    if (typeof err?.status === 'number') err.httpStatus = err.status;
    throw err;
  }
  if (response.stop_reason === 'refusal' || response.stop_reason === 'max_tokens') {
    const e = new Error(response.stop_reason);
    e.code = response.stop_reason;
    throw e;
  }
  return response;
}

// 応答の本文（JSON 指定なら解析したオブジェクト）を返す
async function requestAI(prompt, responseSchema, settings, timeoutMs = AI_TIMEOUT_MS) {
  const response = await callClaude(prompt, responseSchema, settings, timeoutMs);
  // 思考ブロックが先に来ることがあるので、種類で本文を探す
  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  if (!text) throw new Error('空の応答が返りました');
  if (!responseSchema) return text;
  try {
    return JSON.parse(text);
  } catch (_e) {
    throw new Error('応答のJSONを解析できませんでした');
  }
}

// モデルが見つからない（404）場合に、利用可能なモデルへ自動で切り替えて保存する。
// 切り替え先のモデル名を返す（見つからなければ null）。
async function recoverModelSetting(settings) {
  const models = await fetchAvailableModels(settings.apiKey);
  const next = pickRecommendedModel(models.filter((m) => m.id !== settings.model));
  if (!next) return null;
  saveAiSettings({ apiKey: settings.apiKey, model: next });
  return next;
}

// 一時的なサーバー側エラー（混雑など）
function isTransientAIError(err) {
  return [500, 502, 503, 504, 529].includes(err?.status ?? err?.httpStatus);
}

// 応答なし（タイムアウト）
function isTimeoutAIError(err) {
  return err instanceof Anthropic.APIConnectionTimeoutError || err?.name === 'TimeoutError';
}

// 再試行は SDK が行うので、そのまま呼ぶ
async function requestAIWithRetry(prompt, responseSchema, settings, timeoutMs = AI_TIMEOUT_MS) {
  return requestAI(prompt, responseSchema, settings, timeoutMs);
}

// 混雑時の代替モデル：割高なモデルに勝手に切り替えないよう、別の Haiku だけを候補にする
function pickOverloadFallbackModel(models, currentModel) {
  return models.find((m) => m.id !== currentModel && /haiku/.test(m.id))?.id || null;
}

// 復旧つきリクエスト
// - 404（モデル廃止）：利用可能なモデルを選び直して保存し、再試行
// - 混雑・応答なし：その回だけ別の Haiku で生成（設定は変えない）
async function requestAIWithModelRecovery(prompt, responseSchema, settings, timeoutMs = AI_TIMEOUT_MS) {
  try {
    const result = await requestAIWithRetry(prompt, responseSchema, settings, timeoutMs);
    return { result, model: settings.model, switchedFrom: null, temporary: false };
  } catch (err) {
    if (!settings.apiKey) throw err;
    if ((err?.status ?? err?.httpStatus) === 404) {
      const next = await recoverModelSetting(settings);
      if (!next) throw err;
      const result = await requestAIWithRetry(prompt, responseSchema, { ...settings, model: next }, timeoutMs);
      return { result, model: next, switchedFrom: settings.model, temporary: false };
    }
    if (isTransientAIError(err) || isTimeoutAIError(err)) {
      let fallback = null;
      try {
        fallback = pickOverloadFallbackModel(await fetchAvailableModels(settings.apiKey), settings.model);
      } catch (_e) {
        // 一覧が取れなければ元のエラーを返す
      }
      if (!fallback) throw err;
      const result = await requestAI(prompt, responseSchema, { ...settings, model: fallback }, timeoutMs);
      return { result, model: fallback, switchedFrom: settings.model, temporary: true };
    }
    throw err;
  }
}

async function callAIWithFallback(rawPrompt, responseSchema, fallbackFn) {
  const settings = loadAiSettings();
  const prompt = withWorldBible(rawPrompt);
  const startedAt = Date.now();
  const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}秒`;
  try {
    const { result, model, temporary } = await requestAIWithModelRecovery(prompt, responseSchema, settings);
    const modelLabel = temporary ? `${model}（${settings.model}が混雑・応答なしのため一時使用）` : model;
    setAiStatus({ state: 'ok', message: `${modelLabel}・${elapsed()}` });
    return result;
  } catch (err) {
    setAiStatus({
      state: settings.apiKey ? 'error' : 'nokey',
      message: settings.apiKey
        ? `${describeAiError(err)}（${settings.model}・${elapsed()}）`
        : 'APIキー未設定のため定型文を使用しました',
    });
    return fallbackFn();
  }
}

// ---------------------------------------------------------------------------
// 接続診断：段階・設定ごとに所要時間と結果を記録する（キーは結果に含めない）
// ---------------------------------------------------------------------------
const DIAG_TIMEOUT_MS = 20000;

function describeDiagEnvironment() {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const ua = String(nav.userAgent || '');
  const browser = /CriOS/.test(ua) ? 'Chrome(iOS)' : /FxiOS/.test(ua) ? 'Firefox(iOS)' : /Safari/.test(ua) && /iPhone|iPad/.test(ua) ? 'Safari(iOS)' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'その他';
  const os = (ua.match(/OS (\d+[_\d]*) like Mac OS X/) || [])[1];
  const standalone = nav.standalone === true || (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches);
  return [
    `版：${APP_BUILD}`,
    `ブラウザ：${browser}${os ? `（iOS ${os.replace(/_/g, '.')}）` : ''}`,
    `起動方法：${standalone ? 'ホーム画面から' : 'ブラウザで直接'}`,
    `オンライン：${nav.onLine === false ? 'いいえ' : 'はい'}`,
    `ページ：${typeof location !== 'undefined' ? location.host || location.protocol : '不明'}`,
  ];
}

// 1回分の生成テスト。結果は表示用の1行にまとめる
async function runDiagGeneration(apiKey, model, variant) {
  const label = { minimal: '最小', game: 'ゲーム設定（JSON形式）' }[variant];
  const schema =
    variant === 'game' ? { type: 'OBJECT', properties: { message: { type: 'STRING' } }, required: ['message'] } : null;
  const prompt = variant === 'game' ? '接続確認です。message に「接続成功」とだけ入れたJSONを返してください。' : '「OK」とだけ返してください。';
  const started = Date.now();
  const secs = () => `${((Date.now() - started) / 1000).toFixed(1)}秒`;
  try {
    const response = await callClaude(prompt, schema, { apiKey, model }, DIAG_TIMEOUT_MS, 2048);
    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const u = response.usage || {};
    return `○ ${model}［${label}］${secs()}｜終了:${response.stop_reason}｜入力${u.input_tokens || 0}/出力${u.output_tokens || 0}トークン｜「${text.slice(0, 24)}」`;
  } catch (err) {
    return `× ${model}［${label}］${secs()}｜${describeAiError(err)}`;
  }
}

// 「休息・情勢」タブに置くAI設定パネル
function AiSettingsPanel() {
  const { status, hasKey } = useAiState();
  const initial = loadAiSettings();
  const [keyInput, setKeyInput] = useState(initial.apiKey);
  const [modelInput, setModelInput] = useState(initial.model);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [availableModels, setAvailableModels] = useState([]);
  const [dialogueModelInput, setDialogueModelInput] = useState(initial.dialogueModel);

  const handleSaveAndTest = async (e) => {
    e.preventDefault();
    const apiKey = keyInput.trim();
    if (!apiKey) {
      setTestResult({ ok: false, text: 'APIキーを入力してください' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    // どの段階・どのモデルで止まったかをエラー表示に出す
    let stage = 'モデル一覧の取得';
    let stageModel = '';
    try {
      // 1. このキーで使えるモデル一覧を取得（キーの有効性確認も兼ねる）
      const models = await fetchAvailableModels(apiKey);
      setAvailableModels(models);
      const requested = modelInput.trim() || DEFAULT_AI_MODEL;
      const inList = models.some((m) => m.id === requested);
      const model = inList || models.length === 0 ? requested : pickRecommendedModel(models) || requested;
      const autoNote = model !== requested ? `「${requested}」は利用できないため「${model}」を自動選択しました。` : '';

      // 2. 保存してから実際に生成できるか確認
      const settings = { apiKey, model, dialogueModel: dialogueModelInput };
      saveAiSettings(settings);
      setModelInput(model);
      stage = 'テスト生成';
      stageModel = model;
      const { result: res, model: usedModel, switchedFrom, temporary } = await requestAIWithModelRecovery(
        '接続確認です。message に「接続成功」とだけ入れたJSONを返してください。',
        { type: 'OBJECT', properties: { message: { type: 'STRING' } }, required: ['message'] },
        settings,
        AI_SHORT_TIMEOUT_MS
      );
      if (switchedFrom && !temporary) setModelInput(usedModel);
      const switchNote = !switchedFrom
        ? ''
        : temporary
        ? `「${switchedFrom}」が混雑・応答なしのため、今回は「${usedModel}」で確認しました（設定は「${switchedFrom}」のまま）。`
        : `「${switchedFrom}」は応答しなかったため「${usedModel}」に切り替えました。`;
      setAiStatus({ state: 'ok', message: usedModel });
      // 会話劇用モデル（自動なら軽量モデルをここで決めて保存）
      const dialogueModel = await resolveDialogueModel(loadAiSettings());
      const dialogueNote = `会話劇用：${dialogueModel}${dialogueModelInput ? '' : '（自動選択）'}。`;
      setTestResult({
        ok: true,
        text: `${autoNote}${switchNote}保存して接続を確認しました（${usedModel}：${String(res?.message || 'OK').slice(0, 20)}）。${dialogueNote}`,
      });
    } catch (err) {
      const where = `${stage}${stageModel ? `・${stageModel}` : ''}`;
      const msg = `${describeAiError(err)}（${where}）`;
      setAiStatus({ state: 'error', message: msg });
      setTestResult({ ok: false, text: `保存しましたが接続に失敗しました：${msg}` });
    } finally {
      setTesting(false);
    }
  };

  const [diagRunning, setDiagRunning] = useState(false);
  const [diagLines, setDiagLines] = useState([]);
  const [diagCopied, setDiagCopied] = useState(false);

  const handleRunDiagnosis = async () => {
    const settings = loadAiSettings();
    if (!settings.apiKey) {
      setDiagLines(['APIキーを保存してから診断してください']);
      return;
    }
    setDiagRunning(true);
    setDiagCopied(false);
    const lines = ['【接続診断】', ...describeDiagEnvironment()];
    const push = (line) => {
      lines.push(line);
      setDiagLines([...lines]);
    };
    setDiagLines([...lines]);
    push(`設定：モデル=${settings.model}／会話劇用=${settings.dialogueModel || '自動'}`);

    // 1. モデル一覧
    const started = Date.now();
    let models = [];
    try {
      models = await fetchAvailableModels(settings.apiKey);
      push(`○ モデル一覧 ${((Date.now() - started) / 1000).toFixed(1)}秒｜${models.length}件`);
    } catch (err) {
      push(`× モデル一覧 ${((Date.now() - started) / 1000).toFixed(1)}秒｜${describeAiError(err)}`);
    }

    // 2. メインモデルと会話劇用モデルを、3通りの設定で順番に試す
    const dialogue = settings.dialogueModel || pickDialogueModel(models, settings.model);
    const targets = [...new Set([settings.model, dialogue].filter(Boolean))];
    for (const model of targets) {
      for (const variant of ['minimal', 'game']) {
        push(`… ${model}［${{ minimal: '最小', game: 'ゲーム設定（JSON形式）' }[variant]}］を試しています`);
        const line = await runDiagGeneration(settings.apiKey, model, variant);
        lines.pop();
        push(line);
      }
    }
    push('【診断おわり】');
    setDiagRunning(false);
  };

  const handleCopyDiagnosis = async () => {
    try {
      await navigator.clipboard.writeText(diagLines.join('\n'));
      setDiagCopied(true);
    } catch (_e) {
      setDiagCopied(false);
    }
  };

  const handleClear = () => {
    saveAiSettings({ apiKey: '' });
    setKeyInput('');
    setModelInput(DEFAULT_AI_MODEL);
    setDialogueModelInput('');
    setConfirmClear(false);
    setTestResult({ ok: true, text: 'APIキーを削除しました。AI生成は定型文に切り替わります' });
  };

  const statusLine =
    status.state === 'ok'
      ? { cls: 'text-emerald-300', text: `直近のAI生成：成功（${status.message}）` }
      : status.state === 'error'
      ? { cls: 'text-rose-300', text: `直近のAI生成：失敗 — ${status.message}` }
      : status.state === 'nokey'
      ? { cls: 'text-slate-400', text: `直近のAI生成：${status.message}` }
      : null;

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-extrabold text-slate-200">AI設定（Claude）</h3>
        <span
          className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
            hasKey ? 'bg-emerald-950 border-emerald-500/50 text-emerald-200' : 'bg-slate-800 border-slate-600 text-slate-300'
          }`}
        >
          {hasKey ? 'キー設定済み' : '未設定（定型文）'}
        </span>
      </div>
      <p className="text-[11px] text-slate-400 leading-relaxed">
        Claude Console（platform.claude.com）で発行したAPIキーを入れると、会話・夜の物語・戦闘描写・掲示板更新などがAI（既定はClaude Haiku 5.5）で生成されます。料金はClaude Consoleのアカウントに請求されます。キーはこのブラウザ内にだけ保存され、次回起動時も自動で使われます（セーブデータのJSON書き出しには含まれません）。
      </p>
      <form onSubmit={handleSaveAndTest} className="space-y-2">
        <label htmlFor="ai-api-key" className="block text-[11px] font-bold text-slate-300">
          APIキー
        </label>
        <div className="flex gap-1">
          <input
            id="ai-api-key"
            type={showKey ? 'text' : 'password'}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-ant-..."
            className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[12px] text-slate-100 font-mono"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            className="px-2 rounded-lg bg-slate-800 border border-slate-700 text-[10px] text-slate-300 shrink-0"
          >
            {showKey ? '隠す' : '表示'}
          </button>
        </div>
        <label htmlFor="ai-model" className="block text-[11px] font-bold text-slate-300">
          モデル名
        </label>
        {availableModels.length > 0 ? (
          <select
            id="ai-model"
            value={modelInput}
            onChange={(e) => setModelInput(e.target.value)}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[12px] text-slate-100 font-mono"
          >
            {!availableModels.some((m) => m.id === modelInput) && <option value={modelInput}>{modelInput}</option>}
            {availableModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
              </option>
            ))}
          </select>
        ) : (
          <input
            id="ai-model"
            type="text"
            value={modelInput}
            onChange={(e) => setModelInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            placeholder={DEFAULT_AI_MODEL}
            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[12px] text-slate-100 font-mono"
          />
        )}
        <label htmlFor="ai-dialogue-model" className="block text-[11px] font-bold text-slate-300">
          会話劇用モデル（速さ重視）
        </label>
        <select
          id="ai-dialogue-model"
          value={dialogueModelInput}
          onChange={(e) => setDialogueModelInput(e.target.value)}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[12px] text-slate-100 font-mono"
        >
          <option value="">自動（軽量モデルを選ぶ）</option>
          {dialogueModelInput && !availableModels.some((m) => m.id === dialogueModelInput) && (
            <option value={dialogueModelInput}>{dialogueModelInput}</option>
          )}
          {availableModels.map((m) => (
            <option key={`dm_${m.id}`} value={m.id}>
              {m.id}
            </option>
          ))}
        </select>
        <p className="text-[10px] text-slate-500">
          依頼受託・行程・帰還の会話劇は会話劇用モデルで、夜の物語や戦闘描写などの長文は上のモデルで生成します。
          接続テスト時に、このキーで使えるモデルの一覧を取得します。使えないモデル名は自動で推奨モデルに切り替わります。
          （ゲームの版：{APP_BUILD}）
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="submit"
            disabled={testing}
            className="py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-extrabold text-[11px]"
          >
            {testing ? '接続確認中...' : '保存して接続テスト'}
          </button>
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={!hasKey}
              className="py-2 rounded-xl bg-slate-800 hover:bg-rose-950 disabled:opacity-40 border border-slate-700 text-[11px] font-bold text-rose-300"
            >
              キーを削除
            </button>
          ) : (
            <div className="flex gap-1">
              <button
                type="button"
                onClick={handleClear}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[10px]"
              >
                本当に削除
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-2 py-2 rounded-xl bg-slate-800 text-slate-300 text-[10px]"
              >
                戻る
              </button>
            </div>
          )}
        </div>
      </form>
      {testResult && (
        <div className={`text-[11px] font-bold ${testResult.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{testResult.text}</div>
      )}
      {statusLine && <div className={`text-[11px] ${statusLine.cls}`}>{statusLine.text}</div>}

      <div className="border-t border-slate-800 pt-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-300">接続診断</span>
          <button
            type="button"
            onClick={handleRunDiagnosis}
            disabled={diagRunning || !hasKey}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-[11px] font-bold text-sky-300"
          >
            {diagRunning ? '診断中…（最大2分ほど）' : '接続を診断する'}
          </button>
        </div>
        <p className="text-[10px] text-slate-500">
          モデルごと・設定ごとに Claude の応答時間を測ります。結果にAPIキーは含まれません。
        </p>
        {diagLines.length > 0 && (
          <>
            <pre
              id="ai-diag-result"
              className="bg-slate-950 border border-slate-800 rounded-lg p-2 text-[10px] leading-relaxed text-slate-300 whitespace-pre-wrap break-all select-all"
            >
              {diagLines.join('\n')}
            </pre>
            {!diagRunning && (
              <button
                type="button"
                onClick={handleCopyDiagnosis}
                className="w-full py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-amber-300"
              >
                {diagCopied ? 'コピーしました（チャットに貼り付けてください）' : '結果をコピー'}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

// ============================================================================
// 3.4 顔グラフィック（96×136 の縦長画像。portraits/<フォルダ>/<ファイル>）
// 値は "male_ore/01.png" のようなフォルダ相対パスで、キャラクターの portrait に保存する
// ============================================================================
const FIRST_PERSON_SLUG = {
  俺: 'ore',
  僕: 'boku',
  私: 'watashi',
  わし: 'washi',
  オイラ: 'oira',
  あたし: 'atashi',
  わたくし: 'watakushi',
  ボク: 'boku',
  ウチ: 'uchi',
};

// 固定キャラクター（街の店主・ギルド長）のフォルダ
const FIXED_PORTRAIT_FOLDER = {
  npc_garick: 'npc_garick',
  npc_elena: 'npc_elena',
  npc_valeria: 'npc_valeria',
  subjugation: 'gm_balzac',
  exploration: 'gm_cecilia',
  commerce: 'gm_lorenzo',
  mediation: 'gm_noir',
};

function portraitFiles(folder) {
  return (PORTRAIT_MANIFEST[folder] || []).map((f) => `${folder}/${f}`);
}

// 主人公の候補：その性別の全フォルダの画像
function genderPortraits(gender) {
  const prefix = gender === 'male' ? 'male_' : 'female_';
  return Object.keys(PORTRAIT_MANIFEST)
    .filter((folder) => folder.startsWith(prefix))
    .flatMap(portraitFiles);
}

function isKnownPortrait(key) {
  if (!key || typeof key !== 'string') return false;
  const [folder, file] = key.split('/');
  return (PORTRAIT_MANIFEST[folder] || []).includes(file);
}

// 性別・一人称の候補からランダム。その一人称の画像がまだなければ同じ性別の全候補から
function pickPortrait(gender, firstPerson) {
  const slug = FIRST_PERSON_SLUG[firstPerson];
  const own = slug ? portraitFiles(`${gender === 'male' ? 'male' : 'female'}_${slug}`) : [];
  return pickRandom(own.length > 0 ? own : genderPortraits(gender)) || null;
}

function fixedPortrait(key) {
  return portraitFiles(FIXED_PORTRAIT_FOLDER[key])[0] || null;
}

// 保存済みの顔が今も存在すればそのまま、なければ割り当て直す（画像が後から追加された場合も含む）
function ensurePortrait(current, gender, firstPerson) {
  return isKnownPortrait(current) ? current : pickPortrait(gender, firstPerson);
}

// 頭文字：肩書き（鍛冶師・ギルド長など）を除いた名前の1文字目
function nameInitial(name = '') {
  const core = String(name).replace(/^(ギルド長|鍛冶師|防具職人|蒐集家|酒場店主|店主)/, '').trim();
  return (core || String(name)).charAt(0) || '？';
}

// 表示サイズ（すべて 96:136 の比率）
const PORTRAIT_SIZES = {
  xs: { box: 'w-6 h-[34px]', text: 'text-[10px]' },
  sm: { box: 'w-9 h-[51px]', text: 'text-sm' },
  md: { box: 'w-12 h-[68px]', text: 'text-lg' },
  lg: { box: 'w-24 h-[136px]', text: 'text-3xl' },
};

function Portrait({ src, name, size = 'sm', className = '' }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  const dim = PORTRAIT_SIZES[size] || PORTRAIT_SIZES.sm;
  const box = `${dim.box} shrink-0 rounded-[3px] overflow-hidden ${className}`;
  if (src && !broken) {
    return (
      <img
        src={`portraits/${src.split('/').map(encodeURIComponent).join('/')}`}
        alt={name || ''}
        loading="lazy"
        onError={() => setBroken(true)}
        className={`${box} object-cover bg-stone-800`}
      />
    );
  }
  // 画像がない間の代わり：枠つきのシルエットと頭文字
  return (
    <div
      role="img"
      aria-label={name || ''}
      className={`${box} relative border-2 border-[#8a6f45] bg-gradient-to-b from-[#4a4034] to-[#26211b]`}
    >
      <svg viewBox="0 0 96 136" className="absolute inset-0 w-full h-full" aria-hidden="true">
        <circle cx="48" cy="52" r="22" fill="#6b5d4b" />
        <path d="M10 136 C12 98 30 84 48 84 C66 84 84 98 86 136 Z" fill="#6b5d4b" />
      </svg>
      <span
        className={`absolute inset-x-0 bottom-[6%] text-center font-extrabold text-[#f1e3c6] ${dim.text}`}
        style={{ textShadow: '0 1px 2px rgba(0,0,0,0.8)' }}
      >
        {nameInitial(name)}
      </span>
    </div>
  );
}

// 主人公の顔を選ぶグリッド（value が空ならおまかせ）
function PortraitPicker({ gender, value, onChange, name }) {
  const options = genderPortraits(gender);
  return (
    <div className="space-y-1.5">
      {options.length === 0 ? (
        <div className="text-[10px] text-slate-500">
          顔グラフィックがまだ登録されていません。画像が追加されると、ここから選べるようになります。
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5 max-h-52 overflow-y-auto p-1 bg-slate-950 border border-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => onChange('')}
            className={`w-12 h-[68px] rounded-[3px] border-2 text-[10px] font-bold leading-tight ${
              !value ? 'border-amber-400 text-amber-200 bg-amber-950/60' : 'border-slate-700 text-slate-400 bg-slate-900'
            }`}
          >
            おまかせ
          </button>
          {options.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onChange(key)}
              aria-pressed={value === key}
              className={`rounded-[4px] p-0.5 ${value === key ? 'ring-2 ring-amber-400' : 'ring-1 ring-transparent'}`}
            >
              <Portrait src={key} name={name} size="md" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 3.5 リアルタイムAI会話劇（依頼受託・行程・完了の3場面）
// 定型セリフは持たない。AIが使えない場合は「会話省略」のナレーションのみを出す。
// 生成結果は演出専用で、報酬や勝敗などゲームの計算には一切影響しない。
// ============================================================================
const WEATHER_TABLE = [
  { id: 'clear', label: '快晴', hint: '雲ひとつない青空、乾いた風' },
  { id: 'cloudy', label: '薄曇り', hint: '鈍い光、どこか落ち着かない空模様' },
  { id: 'fog', label: '濃霧', hint: '数歩先も霞む白い霧、湿った土の匂い' },
  { id: 'drizzle', label: '小雨', hint: '冷たい霧雨、ぬかるむ道、外套が重くなる' },
  { id: 'wind', label: '強風', hint: '旗がはためき、枯れ葉と砂埃が舞う' },
  { id: 'storm', label: '雷雨', hint: '遠雷が轟き、叩きつける雨で声が通りにくい' },
  { id: 'snow', label: '粉雪', hint: '白い息、凍える指先、雪を踏む音' },
  { id: 'muggy', label: '蒸し暑い', hint: '汗ばむ湿気、虫の羽音、苛立ちやすい空気' },
];

function rollDailyWeather() {
  const w = pickRandom(WEATHER_TABLE);
  return { id: w.id, label: w.label };
}

// その日に受けた依頼の回数から時間帯を決める
function getTimeOfDay(missionsToday = 0) {
  return ['朝', '昼下がり', '夕刻', '夜'][Math.min(3, Math.max(0, missionsToday))];
}

const SCENE_KIND_META = {
  accept: { label: '依頼受託', min: 3, max: 5 },
  step: { label: '行程の現地イベント', min: 2, max: 4 },
  complete: { label: '依頼の決着・帰還', min: 3, max: 6 },
  shop: { label: '店での取引', min: 1, max: 2 },
  story: { label: '物語の出来事', min: 3, max: 6 },
};

// 登場人物1人分：name / roleTag（表示用の役割）/ firstPerson / profile（AIに渡す人物像）
function castFromPlayer(saveData) {
  const p = saveData.profile;
  return {
    name: p.name,
    roleTag: '主人公',
    firstPerson: p.firstPerson || (p.gender === 'male' ? '俺' : '私'),
    profile: [
      `性別：${p.gender === 'male' ? '男性' : '女性'}`,
      `二つ名：${saveData.reputation?.epithet?.current || '駆け出し'}`,
      `性格・特徴：${p.freeText?.innateTraits || ''}`,
      `人生の目的：${p.freeText?.lifeGoal || ''}`,
      `専門・コネ：${p.freeText?.specialtyAndConnections || ''}`,
    ].join('／'),
  };
}

function castFromMember(m, roleTag) {
  return {
    name: m.name,
    roleTag,
    firstPerson: m.firstPerson || '私',
    profile: [
      `性別：${m.gender === 'male' ? '男性' : '女性'}`,
      m.freeText?.innateTraits ? `性格・特徴：${m.freeText.innateTraits}` : '',
      m.freeText?.lifeGoal ? `人生の目的：${m.freeText.lifeGoal}` : '',
      m.freeText?.specialtyAndConnections || m.specialtyAndConnections
        ? `専門・コネ：${m.freeText?.specialtyAndConnections || m.specialtyAndConnections}`
        : '',
      typeof m.trust === 'number' ? `主人公への信頼度：${m.trust}/1000` : '',
      typeof m.affection === 'number' ? `主人公への好感度：${m.affection}/1000` : '',
    ]
      .filter(Boolean)
      .join('／'),
  };
}

// 主人公・パーティ・1回同行者（いれば）の基本キャスト
function buildCoreCast(saveData) {
  const cast = [castFromPlayer(saveData)];
  (saveData.party || []).forEach((m) => cast.push(castFromMember(m, ROLE_META[m.combatRole]?.label || '仲間')));
  const escort = saveData.escortCompanion;
  if (escort) {
    // 同行者は保存されている情報が少ないため、元のNPC・酒場候補から人物像を補う
    const source = [...(saveData.npcs || []), ...(saveData.tavernCandidates || [])].find((x) => x.id === escort.id);
    cast.push(castFromMember({ ...(source || {}), ...escort }, '同行者（非戦闘）'));
  }
  return cast;
}

function castFromGuildMaster(guildId) {
  const g = GUILD_META[guildId] || GUILD_META.subjugation;
  const sn = STORY_NPC_BY_GUILD_MASTER[guildId];
  return {
    name: g.master.name,
    roleTag: `${g.short}ギルド長`,
    firstPerson: sn?.firstPerson || '',
    profile: [
      `${g.master.title}。${g.name}の長。人柄が分かる口癖：「${g.master.greeting}」`,
      sn ? `性別：${sn.gender === 'male' ? '男性' : '女性'}・年齢：${sn.age}／性格：${sn.personality}／人生の目的：${sn.lifeGoal}` : '',
    ]
      .filter(Boolean)
      .join('／'),
  };
}

function dedupeCast(cast) {
  const seen = new Set();
  return cast.filter((c) => {
    if (!c?.name || seen.has(c.name)) return false;
    seen.add(c.name);
    return true;
  });
}

// 場面の指示文を組み立てる
function buildScenePrompt(spec) {
  const meta = SCENE_KIND_META[spec.kind];
  const ws = spec.world || {};
  const castText = spec.cast
    .map(
      (c) =>
        `- ${c.name}（${c.roleTag}）${c.firstPerson ? `一人称「${c.firstPerson}」` : ''}${c.profile ? `：${c.profile}` : ''}`
    )
    .join('\n');
  const prev = (spec.previousLines || []).map((l) => `${l.speaker}「${l.text}」`).join(' ');
  return `あなたは中世ヨーロッパ風ファンタジーRPG「ギルド年代記」の会話劇作家です。次の場面の情景と、登場人物どうしの掛け合いを日本語で書いてください。

【場面】${meta.label}：${spec.place}
【時間・天候】${ws.day || 1}日目の${ws.timeOfDay || '昼'}／${ws.weather?.label || '曇り'}（${ws.weatherHint || ''}）
【世界情勢】${ws.major || ''}／${ws.minor || ''}
${spec.mission ? `【依頼】「${spec.mission.title}」依頼人：${spec.mission.client}／目的：${spec.mission.purpose}／標的：${spec.mission.enemy}\n` : ''}【登場人物】
${castText}
【この場面の事実】
${spec.facts.map((f) => `- ${f}`).join('\n')}
${prev ? `【直前の場面の会話】${prev}\n` : ''}【演出の狙い】${spec.direction}

【執筆ルール】
- atmosphere：その場の空気感と情景を1文で（40〜80文字）。天候と時間帯を活かす。
${
    spec.kind === 'shop'
      ? `- dialogues：店主のセリフを${meta.min}〜${meta.max}行。1行は30〜90文字、カギ括弧は付けない。
- speaker は店主の名前をそのまま使う。一人称・性格・専門・職人としての腕前（店主Lv）を守る。
- 主人公への好感度・信頼度に応じて距離感を変える（低ければ素っ気なく、高ければ打ち解けて）。`
      : `- dialogues：${meta.min}〜${meta.max}行の掛け合い。1行は40〜80文字、カギ括弧は付けない。
- speaker は登場人物の名前をそのまま使う。各人物の一人称・性格・専門を守り、口調を書き分ける。
- 主人公の独り言にしない。仲間どうし・相手役も含めて言葉を交わし合う。`
  }
- 事実に書かれていない金額・アイテム・人物・結果を作らない。数値は事実にあるものだけ使う。
- 直前の場面と同じ言い回しを繰り返さない。`;
}

function buildSceneSchema(cast) {
  return {
    type: 'OBJECT',
    properties: {
      atmosphere: { type: 'STRING' },
      dialogues: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            speaker: { type: 'STRING', enum: cast.map((c) => c.name) },
            text: { type: 'STRING' },
          },
          required: ['speaker', 'text'],
        },
      },
    },
    required: ['atmosphere', 'dialogues'],
  };
}

// 受け取った結果を検査して整える。使えるセリフが1行もなければ失敗扱い
function normalizeSceneResult(res, spec) {
  const byName = new Map(spec.cast.map((c) => [c.name, c]));
  const clean = (t) =>
    String(t || '')
      .trim()
      .replace(/^[「『"]+|[」』"]+$/g, '')
      .slice(0, 140);
  const lines = (Array.isArray(res?.dialogues) ? res.dialogues : [])
    .map((d) => ({ speaker: String(d?.speaker || '').trim(), text: clean(d?.text) }))
    .filter((d) => byName.has(d.speaker) && d.text)
    .slice(0, SCENE_KIND_META[spec.kind].max + 1)
    .map((d) => ({ ...d, roleTag: byName.get(d.speaker).roleTag }));
  if (lines.length === 0) throw new Error('会話を受け取れませんでした（空の会話）');
  return { atmosphere: clean(res?.atmosphere).slice(0, 120), lines };
}

// 会話劇用モデル：既定の Haiku 5.5 が最安なので、指定がなければメインのモデルを使う
function pickDialogueModel(models, mainModel) {
  return mainModel;
}

async function resolveDialogueModel(settings) {
  if (!settings.apiKey) return null;
  return settings.dialogueModel || settings.model;
}

// 場面の会話を生成する。成功時 { atmosphere, lines, model }、失敗時は例外
async function generateSceneDialogue(spec) {
  const settings = loadAiSettings();
  const startedAt = Date.now();
  const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}秒`;
  const prompt = withWorldBible(buildScenePrompt(spec));
  const schema = buildSceneSchema(spec.cast);
  let model = await resolveDialogueModel(settings);
  try {
    let res;
    try {
      res = await requestAIWithRetry(prompt, schema, { ...settings, model }, AI_SHORT_TIMEOUT_MS);
    } catch (err) {
      if (!settings.apiKey) throw err;
      if (err?.httpStatus === 404) {
        // 会話劇用モデルが廃止された：自動選択をやり直して1回だけ再試行
        saveAiSettings({ dialogueModel: '' });
        model = (await resolveDialogueModel({ ...settings, dialogueModel: '' })) || settings.model;
        res = await requestAI(prompt, schema, { ...settings, model }, AI_SHORT_TIMEOUT_MS);
      } else if ((isTransientAIError(err) || isTimeoutAIError(err)) && model !== settings.model) {
        // 混雑・応答なし：メインモデルで1回だけ試す
        model = settings.model;
        res = await requestAI(prompt, schema, { ...settings, model }, AI_SHORT_TIMEOUT_MS);
      } else {
        throw err;
      }
    }
    const scene = normalizeSceneResult(res, spec);
    setAiStatus({ state: 'ok', message: `会話劇・${settings.apiKey ? model : 'Canvas'}・${elapsed()}` });
    return { ...scene, model };
  } catch (err) {
    const message = settings.apiKey ? describeAiError(err) : 'APIキー未設定';
    setAiStatus({
      state: settings.apiKey ? 'error' : 'nokey',
      message: settings.apiKey ? `会話劇：${message}（${model}・${elapsed()}）` : 'APIキー未設定のため会話劇を省略しました',
    });
    const wrapped = new Error(message);
    wrapped.cause = err;
    throw wrapped;
  }
}

// 「会話が届くまで待つが、3秒たったら飛ばせる」ボタン
const SCENE_SKIP_AFTER_MS = 3000;
// 会話劇はボタンを押したときだけAIで作る（AIの利用を節約）。App が生成関数をここに入れる
const sceneGenerateRef = { current: null };

function SceneGatedButton({ scene, onClick, label, className }) {
  const loading = scene?.status === 'loading';
  const [, tick] = useState(0);
  useEffect(() => {
    if (!loading) return undefined;
    const remain = SCENE_SKIP_AFTER_MS - (Date.now() - scene.startedAt);
    if (remain <= 0) return undefined;
    const t = setTimeout(() => tick((n) => n + 1), remain + 20);
    return () => clearTimeout(t);
  }, [loading, scene?.startedAt]);
  const canSkip = loading && Date.now() - scene.startedAt >= SCENE_SKIP_AFTER_MS;
  const disabled = loading && !canSkip;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${className} disabled:opacity-60 disabled:cursor-wait`}
    >
      {!loading ? label : canSkip ? '会話を飛ばして進む' : '会話を紡いでいます…'}
    </button>
  );
}

// 物語の会話の1行（顔つき）
function StoryLine({ line, portrait, isPlayer }) {
  return (
    <div className={`flex items-start gap-2 ${isPlayer ? 'flex-row-reverse' : ''}`}>
      <Portrait src={portrait} name={line.speaker} size="sm" />
      <div
        className={`flex-1 min-w-0 border rounded-xl p-2.5 text-xs ${
          isPlayer ? 'bg-amber-950/40 border-amber-500/30' : 'bg-slate-950/90 border-slate-800'
        }`}
      >
        <div className="text-[10px] font-extrabold text-amber-300 mb-1">{line.speaker}</div>
        <p className="text-slate-200 leading-relaxed">「{line.text}」</p>
      </div>
    </div>
  );
}

function StoryLoading({ text }) {
  return (
    <div className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 flex items-center gap-2 text-[11px] text-slate-400">
      <span className="flex gap-1" aria-hidden="true">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce" />
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:150ms]" />
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:300ms]" />
      </span>
      <span>{text}</span>
    </div>
  );
}

// 会話劇の表示：生成中は入力中表示、届いたら情景→セリフを1行ずつ流す
const SCENE_LINE_INTERVAL_MS = 650;

function SceneDialogue({ scene, portraitFor }) {
  const status = scene?.status || 'none';
  const total = scene?.lines?.length || 0;
  const [shown, setShown] = useState(0);
  const endRef = useRef(null);

  useEffect(() => {
    if (status !== 'ready' || shown >= total) return undefined;
    const t = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 250 : SCENE_LINE_INTERVAL_MS);
    return () => clearTimeout(t);
  }, [status, shown, total]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [shown, status]);

  if (status === 'none') return null;

  if (status === 'idle') {
    const hasKey = Boolean(loadAiSettings().apiKey);
    return (
      <div className="flex items-center gap-2" data-scene-status="idle">
        <button
          type="button"
          disabled={!hasKey}
          onClick={() => sceneGenerateRef.current && sceneGenerateRef.current(scene.id)}
          className="flex-1 px-3 py-2 rounded-xl border border-amber-500/50 bg-amber-950/40 text-[12px] font-extrabold text-amber-200 disabled:opacity-40"
        >
          💬 AIで会話を紡ぐ
        </button>
        <span className="text-[10px] text-slate-500 leading-snug w-28 shrink-0">
          {hasKey ? '押さなければAIは使わずに進めます' : 'AI設定でAPIキーを入れると使えます'}
        </span>
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 text-[11px] text-slate-400 leading-relaxed">
        ※通信エラーのため、この場面の会話は省略されました
        {scene.message && <span className="block text-[10px] text-slate-500 mt-0.5">（{scene.message}）</span>}
      </div>
    );
  }

  return (
    <div className="space-y-2 max-h-64 overflow-y-auto" data-scene-status={status}>
      {status === 'loading' && (
        <div className="bg-slate-950/90 border border-slate-800 rounded-xl px-3 py-2.5 flex items-center gap-2 text-[11px] text-slate-400">
          <span className="flex gap-1" aria-hidden="true">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce" />
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:150ms]" />
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce [animation-delay:300ms]" />
          </span>
          <span>言葉が交わされようとしている…</span>
        </div>
      )}
      {status === 'ready' && (
        <>
          {scene.atmosphere && (
            <p className="text-[11px] text-slate-400 italic leading-relaxed px-1">{scene.atmosphere}</p>
          )}
          {scene.lines.slice(0, shown).map((d, i) => (
            <div key={`sl_${i}`} className="flex items-start gap-2">
              <Portrait src={portraitFor ? portraitFor(d.speaker) : null} name={d.speaker} size="sm" />
              <div className="flex-1 min-w-0 bg-slate-950/90 border border-slate-800 rounded-xl p-2.5 text-xs">
                <div className="flex items-center gap-1.5 text-[10px] mb-1 flex-wrap">
                  <span className="font-extrabold text-amber-300">{d.speaker}</span>
                  {d.roleTag && <span className="text-slate-500">({d.roleTag})</span>}
                </div>
                <p className="text-slate-200 leading-relaxed">「{d.text}」</p>
              </div>
            </div>
          ))}
          {shown < total && (
            <button
              type="button"
              onClick={() => setShown(total)}
              className="w-full text-[10px] text-slate-500 hover:text-slate-300 py-1"
            >
              ▼ タップで全文を表示
            </button>
          )}
        </>
      )}
      <div ref={endRef} />
    </div>
  );
}

// ---- 場面ごとの仕様（spec）を組み立てる ----
function sceneWorld(saveData) {
  const ws = saveData.worldState || {};
  const weather = ws.weather || { id: 'cloudy', label: '薄曇り' };
  const minor = saveData.worldEvents?.current?.minor;
  const major = saveData.worldEvents?.current?.major;
  return {
    day: ws.day || 1,
    timeOfDay: getTimeOfDay(ws.missionsToday || 0),
    weather,
    weatherHint: WEATHER_TABLE.find((w) => w.id === weather.id)?.hint || '',
    major: major?.title || '',
    minor: minor ? `${minor.title}${minor.summary ? `（${minor.summary}）` : ''}` : '',
  };
}

function sceneMission(mission) {
  return {
    title: mission.title || mission.defaultTitle || 'ギルド依頼',
    client: mission.clientName || 'ギルド斡旋',
    purpose: mission.purpose || mission.description || '',
    enemy: mission.enemyName || '不明',
  };
}

// 依頼主の人物像：特命ミッションなら対象NPCの情報を使う
function castFromClient(saveData, mission) {
  if (!mission.clientName) return null;
  const npc = [...(saveData.npcs || []), ...(saveData.tavernCandidates || []), ...(saveData.party || [])].find(
    (x) => x.id === mission.targetNpcId || x.name === mission.clientName
  );
  if (npc) return castFromMember(npc, '依頼人');
  return { name: mission.clientName, roleTag: '依頼人', firstPerson: '', profile: `依頼「${mission.title}」の依頼人` };
}

// ① 依頼受託
function buildAcceptSceneSpec(saveData, mission, steps) {
  const guildId = mission.guildId || 'subjugation';
  const isPersonal = Boolean(mission.isPersonalMission);
  const counterpart = isPersonal ? castFromClient(saveData, mission) : castFromGuildMaster(guildId);
  const core = buildCoreCast(saveData);
  const g = GUILD_META[guildId] || GUILD_META.subjugation;
  return {
    kind: 'accept',
    place: isPersonal ? `酒場の片隅での密談（${mission.clientName}からの特命）` : `${g.name}の受付カウンター`,
    world: sceneWorld(saveData),
    mission: sceneMission(mission),
    cast: dedupeCast([counterpart, ...core]),
    facts: [
      `依頼「${mission.title}」を受託した（危険Lv.${mission.enemyLevel || 1}・全${steps.length}行程）`,
      `成功報酬は ${formatYen(mission.rewardYen || 0)}`,
      `主な標的：${mission.enemyName || '不明'}`,
      core.length === 1 ? '主人公は単独で挑む' : `同行する仲間：${core.slice(1).map((c) => c.name).join('、')}`,
      ...(saveData.escortCompanion ? [`${saveData.escortCompanion.name}は戦闘に参加しない1回限りの同行者`] : []),
      ...(mission.storyFacts || []),
    ],
    direction: isPersonal
      ? '依頼人が抱える事情と覚悟がにじむ密談。仲間は自分の専門やコネを踏まえて意気込みや懸念を口にする。'
      : 'ギルドの喧騒や張り詰めた空気。ギルド長が依頼の危険を忠告し期待を伝え、仲間が専門・性格を踏まえて意気込みや懸念を語る。',
    previousLines: [],
  };
}

const STEP_DIRECTIONS = {
  treasure: '隠された仕掛けや財宝を見抜いた人物の得意げな一言と、周りの驚きの掛け合い。戦闘は起きない。',
  smooth: '巡回や罠を鮮やかにやり過ごす場面。敵に気づかれないよう小声で交わす緊迫したやり取り。戦闘は起きない。',
  combat: '敵の気配を察知した瞬間の緊張感。身構えながら短く言葉を交わし、戦闘の直前で終える。',
  combat_boss: '標的との対峙。標的の口上や挑発と、それに応じる一行の覚悟。戦闘の直前で終える。',
  ambush: '死角から奇襲を受けた瞬間の焦り。前衛・後衛が咄嗟に声を掛け合い連携を取る。戦闘の直前で終える。',
};

// ② 行程（ダイス判定直後）
function buildStepSceneSpec(saveData, mission, step, roll, previousLines) {
  const isBoss = roll.outcomeType === 'combat_boss';
  const statLabel = STAT_META[step.checkStat]?.label || '能力';
  const related = step.relatedPerson
    ? isBoss
      ? { name: mission.enemyName || step.relatedPerson, roleTag: '標的・主敵', firstPerson: '', profile: `この依頼の標的（${mission.archetype || 'balanced'}型）。敵意を持つ` }
      : { name: step.relatedPerson, roleTag: '現地の関係者', firstPerson: '', profile: `この行程に関わる人物・存在（${step.desc || ''}）` }
    : null;
  const found = roll.foundLoot ? `「${roll.foundLoot.name}」` : roll.foundYen > 0 ? `金貨袋（${formatYen(roll.foundYen)}）` : '';
  return {
    kind: 'step',
    place: `${step.name}（${step.desc || ''}）`,
    world: sceneWorld(saveData),
    mission: sceneMission(mission),
    cast: dedupeCast([...buildCoreCast(saveData), related]),
    facts: [
      `判定：${roll.bestHelper.name}が${statLabel}で挑んだ（2D6=${roll.die1 + roll.die2}＋補正${roll.statBonus}＝${roll.totalRoll}）`,
      `結果：${roll.titleLabel}`,
      roll.summaryText,
      ...(found ? [`発見したもの：${found}`] : []),
      `活躍した人物：${roll.bestHelper.name}`,
    ],
    direction: STEP_DIRECTIONS[roll.outcomeType] || STEP_DIRECTIONS.combat,
    previousLines: previousLines || [],
  };
}

const COMPLETE_DIRECTIONS = {
  clear: '激闘の余韻。依頼人の安堵と感謝、ギルド長の労い、仲間どうしの労い。1回同行者がいれば別れ際の挨拶。',
  retreat: '戦略撤退して生還した重い空気。ギルド長や仲間から生きて戻ったことへの安堵と、次への誓い。',
  defeat: '全滅し救助されて目覚めたボロボロの帰還。重苦しい空気の中、生きて戻ったことへの安堵と、次への誓い。',
  abandon: '自らの判断で依頼を中断し街へ戻った場面。ギルド長の言葉と、悔しさや引き際の判断を語り合う仲間。',
};

// ③ 依頼の決着・帰還
function buildCompleteSceneSpec(saveData, mission, outcome, facts, extraCast, previousLines) {
  const guildId = mission.guildId || 'subjugation';
  const g = GUILD_META[guildId] || GUILD_META.subjugation;
  const client = outcome === 'clear' ? castFromClient(saveData, mission) : null;
  return {
    kind: 'complete',
    place:
      outcome === 'clear'
        ? `依頼の報告と報酬の受け取り（${g.name}）`
        : outcome === 'abandon'
        ? `依頼を中断して戻った${g.name}`
        : `命からがら戻った${g.name}`,
    world: sceneWorld(saveData),
    mission: sceneMission(mission),
    cast: dedupeCast([castFromGuildMaster(guildId), client, ...buildCoreCast(saveData), ...(extraCast || [])]),
    facts,
    direction: COMPLETE_DIRECTIONS[outcome] || COMPLETE_DIRECTIONS.clear,
    previousLines: previousLines || [],
  };
}

// ---- 店での取引（店主の一言） ----
// 装備の強さをAIが比較できる形で文章化する
function describeEquipment(eq) {
  if (!eq) return 'なし';
  const statSum = Object.values(eq.stats || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const rarity = EQUIPMENT_RARITY_META[eq.rarity]?.label || '並製';
  const enh = eq.enhanceLevel ? `+${eq.enhanceLevel}` : '';
  const bonus = eq.enhanceBonusRatio ? `・強化補正+${Math.round(eq.enhanceBonusRatio * 100)}%` : '';
  return `${eq.name}${enh}（${rarity}・能力合計${statSum}${bonus}）`;
}

const SHOP_DIRECTIONS = {
  craft: '完成した特注品を手渡す職人の一言。品の出来（レア度・性能）と、主人公の今の装備や実力との釣り合いに触れる。',
  sell_loot: '持ち込まれた素材を目利きする一言。素材の価値や使い道、世界情勢との関わりに触れる。',
  sell_equip: '手放される装備を査定する一言。その装備の評価と、今の装備と比べての感想に触れる。',
  enhance: '鍛え直した装備を返す一言。装備の伸びしろや持ち主の戦い方に触れる。',
  enhance_great: '会心の出来で鍛え上げた装備を返す、誇らしげな一言。持ち主の戦い方に合わせた調整に触れる。',
};

// deal: { kind, facts[] }。rankUps: この取引で上がった店主Lvの配列
function buildShopSceneSpec(saveData, shopkeeper, slot, deal, rankUps) {
  const slotLabel = EQUIPMENT_SLOT_META[slot]?.label || '装備';
  const p = saveData.profile;
  const equipped = [
    `${p.name}：${describeEquipment(saveData.equipments?.[slot])}`,
    ...(saveData.party || []).map((m) => `${m.name}：${describeEquipment(m.equipments?.[slot])}`),
  ];
  return {
    kind: 'shop',
    place: `${shopkeeper.name}の店（${shopkeeper.roleLabel || '店主'}）`,
    world: sceneWorld(saveData),
    mission: null,
    cast: [castFromMember(shopkeeper, `${shopkeeper.roleLabel || '店主'}・店主Lv.${shopkeeper.craftLevel || 1}`)],
    facts: [
      ...deal.facts,
      ...(rankUps.length > 0 ? [`この仕事で店主の腕が上がり、店主Lv.${rankUps[rankUps.length - 1]}になった`] : []),
      `客：${p.name}（Lv.${saveData.status?.level || 1}・二つ名「${saveData.reputation?.epithet?.current || '駆け出し'}」・知名度${saveData.reputation?.fame || 0}）`,
      `一行が今身に着けている${slotLabel}：${equipped.join('／')}`,
    ],
    direction: `${SHOP_DIRECTIONS[deal.kind] || SHOP_DIRECTIONS.craft}店主の専門や人生の目的がにじむように。`,
    previousLines: [],
  };
}

// ============================================================================
// 3.6 物語（世界設定・鍵となる人物・場所・章）
// 人物や場所の設定は story.generated.json（変わらない部分）、
// 関わりの記録はセーブの saveData.story（変わる部分）に分けて持つ
// ============================================================================
const STORY_NPCS = STORY.npcs || [];
const STORY_NPC_BY_ID = Object.fromEntries(STORY_NPCS.map((n) => [n.id, n]));
const STORY_PLACES = STORY.places || [];
const STORY_PLACE_BY_ID = Object.fromEntries(STORY_PLACES.map((p) => [p.id, p]));
const STORY_PLACE_BY_INN = Object.fromEntries(STORY_PLACES.filter((p) => p.innId).map((p) => [p.innId, p]));
const STORY_CHAPTERS = STORY.chapters || [];
const STORY_NPC_BY_GUILD_MASTER = Object.fromEntries(
  STORY_NPCS.filter((n) => n.guildMasterOf).map((n) => [n.guildMasterOf, n])
);

// すべてのAIへの指示に添える世界設定書
const WORLD_BIBLE_TEXT = (STORY.world || []).map((w) => `【${w.heading}】${w.text}`).join('\n');
// 今の章の空気（App が saveData に合わせて更新する）
let storyContextNote = '';
function setStoryContextNote(note) {
  storyContextNote = note || '';
}
function withWorldBible(prompt) {
  if (!WORLD_BIBLE_TEXT) return prompt;
  return `【この物語の世界設定（必ず守る）】\n${WORLD_BIBLE_TEXT}\n${storyContextNote ? `【今の物語の状況】${storyContextNote}\n` : ''}\n${prompt}`;
}

// 関係の段階：0=未対面、1〜6=出会い・顔見知り・打ち解ける・悩み・個人の依頼・結末
const STORY_STAGE_LABELS = ['未対面', '出会い', '顔見知り', '打ち解ける', '悩み', '個人の依頼', '結末'];
// その段階に上がるのに必要な好感度（2〜5段階目。6段階目は個人の依頼の達成で上がる）
const STORY_STAGE_THRESHOLDS = { 2: 100, 3: 250, 4: 400, 5: 550 };
const STORY_FATE_LABELS = { alive: '', retired: '引退', left: '町を去った', dead: '故人', enemy: '敵対' };

function createStoryState() {
  return { version: 1, chapter: 1, chapterStartMissions: 0, beatsDone: {}, flags: {}, npcs: {}, missions: [], log: [] };
}

// 物語の人物の今の状態。既存の店主（ガリック等）の好感度はゲーム側の値を使う
function storyNpcState(save, id) {
  const npc = STORY_NPC_BY_ID[id];
  const st = save?.story?.npcs?.[id] || {};
  const gameNpc = npc?.gameNpcId ? (save?.npcs || []).find((x) => x.id === npc.gameNpcId) : null;
  const baseAffection = npc?.guildMasterOf ? 60 : 0;
  return {
    stage: st.stage || 0,
    topicStage: st.topicStage || 0,
    affection: gameNpc ? gameNpc.affection || 0 : typeof st.affection === 'number' ? st.affection : baseAffection,
    memory: st.memory || '',
    fate: st.fate || 'alive',
    lastTalkDay: st.lastTalkDay || 0,
    talks: st.talks || 0,
  };
}

// 物語の人物の状態を書き換える（nextSave を直接変更）
function updateStoryNpc(nextSave, id, patch) {
  if (!nextSave.story) nextSave.story = createStoryState();
  const npc = STORY_NPC_BY_ID[id];
  const cur = { ...(nextSave.story.npcs[id] || {}) };
  const next = { ...cur, ...patch };
  if (npc?.gameNpcId && typeof patch.affection === 'number') {
    const gameNpc = (nextSave.npcs || []).find((x) => x.id === npc.gameNpcId);
    if (gameNpc) gameNpc.affection = patch.affection;
  }
  nextSave.story.npcs[id] = next;
  return next;
}

// 好感度に合わせて段階を上げる（1〜4段階目まで。5段階目は個人の依頼の発生と同時）。上がった段階の配列を返す
function advanceStoryStage(nextSave, id) {
  const st = storyNpcState(nextSave, id);
  const raised = [];
  let stage = Math.max(1, st.stage);
  while (stage < 5 && st.affection >= (STORY_STAGE_THRESHOLDS[stage + 1] || Infinity)) {
    stage += 1;
    raised.push(stage);
  }
  updateStoryNpc(nextSave, id, { stage });
  return raised;
}

// 日付と場所から決まる乱数（同じ日・同じ場所なら何度見ても同じ顔ぶれ）
function seededRandom(seedText) {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i += 1) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

// その日の夜、その場所にいる物語の人物（最大3人）
function storyNpcsAtPlace(save, placeId) {
  const day = save?.worldState?.day || 1;
  const chapter = STORY_CHAPTERS.find((c) => c.no === (save?.story?.chapter || 1));
  return STORY_NPCS.filter((n) => n.placeIds.includes(placeId) && storyNpcState(save, n.id).fate === 'alive')
    .map((n) => {
      const base = n.placeIds[0] === placeId ? 0.6 : 0.4;
      const bonus = chapter?.keyNpcIds?.includes(n.id) ? 0.2 : 0;
      return { n, r: seededRandom(`${day}:${placeId}:${n.id}`), w: base + bonus };
    })
    .filter((x) => x.r < x.w)
    .sort((a, b) => a.r - b.r)
    .slice(0, 3)
    .map((x) => x.n);
}

function storyPortrait(npc) {
  return npc?.portraitFolder ? portraitFiles(npc.portraitFolder)[0] || null : null;
}

// 会話劇・出会いのAIに渡す人物像
function castFromStoryNpc(npc, save) {
  const st = storyNpcState(save, npc.id);
  return {
    name: npc.name,
    roleTag: npc.role,
    firstPerson: npc.firstPerson,
    profile: [
      `性別：${npc.gender === 'male' ? '男性' : '女性'}・年齢：${npc.age}`,
      `性格：${npc.personality}`,
      `口調の例：「${npc.speech}」`,
      `人生の目的：${npc.lifeGoal}`,
      `専門・コネ：${npc.specialty}`,
      npc.connections ? `つながり：${npc.connections}` : '',
      `主人公との関係：${STORY_STAGE_LABELS[st.stage]}（好感度${st.affection}/1000）`,
      st.memory ? `これまでの思い出：${st.memory}` : '主人公とはまだほとんど面識がない',
    ]
      .filter(Boolean)
      .join('／'),
  };
}

// 宿での出会い：冒頭の会話と、主人公の3つの選択肢
function buildEncounterOpeningPrompt(save, npc, place) {
  const st = storyNpcState(save, npc.id);
  const stage = Math.max(1, st.stage);
  const topic = st.topicStage < stage ? npc.stages[stage - 1] : '';
  const ws = sceneWorld(save);
  const player = castFromPlayer(save);
  const npcCast = castFromStoryNpc(npc, save);
  return `中世ヨーロッパ風ファンタジーRPG「ギルド年代記」の、宿での一夜の会話を書いてください。
【場所】${place.name}（${place.mood}）
【時間・天候】${ws.day}日目の夜／${ws.weather.label}（${ws.weatherHint}）
【主人公】${player.name}（一人称「${player.firstPerson}」）：${player.profile}
【相手】${npcCast.name}（${npcCast.roleTag}・一人称「${npcCast.firstPerson}」）：${npcCast.profile}
【二人の関係の段階】${STORY_STAGE_LABELS[stage]}
${topic ? `【今夜の話題（この段階の出来事）】${topic}\n` : '【今夜の話題】これまでの関係を踏まえた、何気ない夜の語らい\n'}
【書くこと】
- atmosphere：宿の夜の情景を1文（40〜80文字）。
- lines：会話の冒頭を2〜3行。主に${npc.name}が話す。1行40〜80文字、カギ括弧なし。speaker は「${npc.name}」か「${player.name}」。
- choices：主人公の返し方を3つ。それぞれ text（主人公の言葉や行動、40文字以内）と tone（下の候補から1つ）。三つは違う方向にする（寄り添う・踏み込む・突き放す など）。
- ${npc.name}の一人称と口調を守る。初対面なら名乗り合う。思い出があれば自然に触れる。`;
}

function encounterOpeningSchema(npc, player) {
  return {
    type: 'OBJECT',
    properties: {
      atmosphere: { type: 'STRING' },
      lines: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { speaker: { type: 'STRING', enum: [npc.name, player.name] }, text: { type: 'STRING' } },
          required: ['speaker', 'text'],
        },
      },
      choices: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            text: { type: 'STRING' },
            tone: { type: 'STRING', enum: ['寄り添う', '励ます', '踏み込む', '率直に言う', 'からかう', '突き放す', '提案する'] },
          },
          required: ['text', 'tone'],
        },
      },
    },
    required: ['atmosphere', 'lines', 'choices'],
  };
}

// 宿での出会い：選んだ返しに対する反応、好感度の変化、思い出の要約
function buildEncounterReplyPrompt(save, npc, place, opening, choice) {
  const st = storyNpcState(save, npc.id);
  const player = castFromPlayer(save);
  const npcCast = castFromStoryNpc(npc, save);
  const convo = opening.lines.map((l) => `${l.speaker}「${l.text}」`).join(' ');
  return `宿での会話の続きを書いてください。
【場所】${place.name}
【相手】${npcCast.name}（一人称「${npcCast.firstPerson}」）：${npcCast.profile}
【ここまでの会話】${convo}
【主人公（${player.name}）が選んだ返し】${choice.text}（${choice.tone}）
【書くこと】
- lines：この返しに対する${npc.name}の反応を2〜3行（主人公の短い言葉を挟んでもよい）。1行40〜80文字、カギ括弧なし。
- affectionDelta：この返しで${npc.name}の好感度がどう動くか（-15〜+20の整数）。人物の性格と今の悩みに照らして判断する。お世辞が通じない人物もいる。
- memory：${npc.name}が主人公について覚えていること全体の要約を、今夜の出来事を含めて120文字以内で書き直す。これまでの思い出：${st.memory || 'なし'}`;
}

function encounterReplySchema(npc, player) {
  return {
    type: 'OBJECT',
    properties: {
      lines: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { speaker: { type: 'STRING', enum: [npc.name, player.name] }, text: { type: 'STRING' } },
          required: ['speaker', 'text'],
        },
      },
      affectionDelta: { type: 'INTEGER' },
      memory: { type: 'STRING' },
    },
    required: ['lines', 'affectionDelta', 'memory'],
  };
}

function cleanStoryLines(lines, allowed) {
  return (Array.isArray(lines) ? lines : [])
    .map((l) => ({
      speaker: String(l?.speaker || '').trim(),
      text: String(l?.text || '')
        .trim()
        .replace(/^[「『"]+|[」』"]+$/g, '')
        .slice(0, 140),
    }))
    .filter((l) => allowed.includes(l.speaker) && l.text)
    .slice(0, 4);
}

// 会話劇用モデルでJSONを生成する（混雑・無応答はメインモデルで1回だけ再挑戦）
async function requestDialogueJSON(prompt, schema, label) {
  const settings = loadAiSettings();
  const startedAt = Date.now();
  const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}秒`;
  let model = await resolveDialogueModel(settings);
  const full = withWorldBible(prompt);
  try {
    let res;
    try {
      res = await requestAIWithRetry(full, schema, { ...settings, model }, AI_SHORT_TIMEOUT_MS);
    } catch (err) {
      if (!settings.apiKey) throw err;
      if ((isTransientAIError(err) || isTimeoutAIError(err) || err?.httpStatus === 404) && model !== settings.model) {
        model = settings.model;
        res = await requestAI(full, schema, { ...settings, model }, AI_SHORT_TIMEOUT_MS);
      } else {
        throw err;
      }
    }
    setAiStatus({ state: 'ok', message: `${label}・${settings.apiKey ? model : 'Canvas'}・${elapsed()}` });
    return res;
  } catch (err) {
    const message = settings.apiKey ? describeAiError(err) : 'APIキー未設定';
    setAiStatus({
      state: settings.apiKey ? 'error' : 'nokey',
      message: settings.apiKey ? `${label}：${message}（${model}・${elapsed()}）` : `APIキー未設定のため${label}を省略しました`,
    });
    throw new Error(message);
  }
}

// ---- 章 ----
function storyChapter(no) {
  return STORY_CHAPTERS.find((c) => c.no === no) || null;
}

// 章が始まっているか：前の章を終えていて、指定ギルドがその章の帯にいること
function isChapterOpen(save, no) {
  const ch = storyChapter(no);
  if (!ch || !ch.guildId) return Boolean(ch);
  return rankTierIndex(save?.guilds?.[ch.guildId]?.rankIndex || 0) >= no - 1;
}

// 第1章の出来事（お試し版）。when(save, done) が真になったら物語パネルに出る
const STORY_BEATS = {
  1: [
    {
      id: 'c1_rina',
      title: '同期のリナ',
      placeId: 'P08',
      castIds: ['N009', 'N005'],
      when: () => true,
      facts: [
        '主人公と同じ頃に冒険者登録をした少女リナが、掲示板の前で同じ依頼に手を伸ばす',
        'ギルド長バルザックが二人のやり取りを見ていて、新人に「三つの掟」を思い出させる',
      ],
      direction: '新人どうしの張り合いと、ギルドの活気。最後は好敵手として互いを意識する。',
      meet: ['N009', 'N005'],
    },
    {
      id: 'c1_harold',
      title: '片腕の老冒険者',
      placeId: 'P07',
      castIds: ['N010', 'N004'],
      when: (save, n) => n >= 2,
      facts: [
        '赤獅子亭の隅で、片腕の老冒険者ハロルドが主人公の戦い方の無謀さを指摘する',
        '店主バーンズが、ハロルドは三十年前のある調査から一人だけ帰ってきた男だと耳打ちする',
      ],
      direction: '老兵の皮肉と、その奥にある若者への気遣い。冒険の厳しさを肌で感じさせる。',
      meet: ['N010', 'N004'],
    },
    {
      id: 'c1_funeral',
      title: '帰らなかった冒険者',
      placeId: 'P07',
      castIds: ['N004', 'N010', 'N009'],
      when: (save, n) => n >= 4,
      facts: [
        '主人公と同じ時期に登録した新人の一人が、依頼から戻らなかった',
        '赤獅子亭では、死んだ仲間のために杯を掲げる習わしがある',
        'リナは強がっているが、動揺を隠しきれない',
      ],
      direction: '静かで重い弔いの夜。死は本物だと知らせる。湿っぽくなりすぎず、生き残った者が前を向く。',
      meet: ['N004', 'N010', 'N009'],
      affection: { N009: 15, N010: 10 },
    },
    {
      id: 'c1_choice_rina',
      title: 'リナの無茶',
      placeId: 'P01',
      castIds: ['N009', 'N019'],
      when: (save) => (save.guilds?.subjugation?.rankIndex || 0) >= 2,
      facts: [
        'リナが、自分のランクでは受けられない危険な魔獣討伐の依頼を、年齢を偽って受けようとしている',
        '故郷の村を焼いたのと同じ種類の魔獣だと聞き、居ても立ってもいられない',
        '女将ローザは心配しているが、リナは聞く耳を持たない',
      ],
      direction: '焦るリナの必死さと危うさ。主人公にどうするか問いかけて終わる（結論は書かない）。',
      meet: ['N009', 'N019'],
      choices: [
        { id: 'join', label: '一緒に行く', desc: 'リナの依頼に同行する。物語の依頼「リナの無茶な依頼」（難）が出る。失敗すればリナは大怪我を負う' },
        { id: 'stop', label: '止める', desc: '力ずくでも止める。リナは怒るが、命は守られる' },
        { id: 'leave', label: '見送る', desc: 'リナの決意を尊重し、口を出さない' },
      ],
      irreversible: true,
    },
  ],
};

// 物語パネルに出す、まだ見ていない出来事（今の章で条件を満たしたもの）
function pendingStoryBeats(save) {
  const story = save?.story;
  if (!story || !isChapterOpen(save, story.chapter)) return [];
  const n = (save.actionTracker?.missionsCompleted || 0) - (story.chapterStartMissions || 0);
  return (STORY_BEATS[story.chapter] || []).filter((b) => !story.beatsDone[b.id] && b.when(save, n));
}

// 物語の出来事を会話劇の仕様にする
function buildStoryBeatSceneSpec(save, beat) {
  const place = STORY_PLACE_BY_ID[beat.placeId];
  const chapter = storyChapter(save.story.chapter);
  return {
    kind: 'story',
    place: `${place?.name || '町'}（${place?.mood || ''}）`,
    world: sceneWorld(save),
    mission: null,
    cast: dedupeCast([castFromPlayer(save), ...beat.castIds.map((id) => castFromStoryNpc(STORY_NPC_BY_ID[id], save))]),
    facts: [`${chapter.label}「${chapter.title}」：${chapter.summary}`, ...beat.facts],
    direction: beat.direction,
    previousLines: [],
  };
}

// 物語の依頼（リナの無茶な依頼・人物の個人の依頼）の結果を反映する。説明文を返す
function applyStoryMissionOutcome(nextSave, mission, outcome) {
  if (!nextSave.story || !(mission?.storyTag || mission?.storyNpcId)) return [];
  const notes = [];
  nextSave.story.missions = (nextSave.story.missions || []).filter((m) => m.id !== mission.id || outcome !== 'clear');
  if (mission.storyTag === 'c1_rina_job') {
    nextSave.story.missions = nextSave.story.missions.filter((m) => m.id !== mission.id);
    if (outcome === 'clear') {
      nextSave.story.flags.rina_safe = true;
      const st = storyNpcState(nextSave, 'N009');
      updateStoryNpc(nextSave, 'N009', { affection: clamp(st.affection + 60, 0, 1000) });
      notes.push('リナと共に依頼をやり遂げた。リナの好感度+60');
    } else {
      nextSave.story.flags.rina_injured = true;
      notes.push('リナは依頼の途中で深手を負った……');
    }
  }
  if (mission.storyNpcId) {
    const npc = STORY_NPC_BY_ID[mission.storyNpcId];
    const st = storyNpcState(nextSave, mission.storyNpcId);
    if (outcome === 'clear') {
      updateStoryNpc(nextSave, mission.storyNpcId, { stage: 6, affection: clamp(st.affection + 80, 0, 1000) });
      notes.push(`${npc.name}の個人の依頼を達成した。次に会うとき、物語が結末を迎える`);
    } else {
      updateStoryNpc(nextSave, mission.storyNpcId, { affection: clamp(st.affection - 30, 0, 1000) });
      notes.push(`${npc.name}の個人の依頼に失敗した。好感度-30（再挑戦できる）`);
    }
  }
  return notes;
}

// 人物の個人の依頼（段階5）を物語の依頼として作る
function buildStoryNpcMission(save, npc) {
  const adapter = {
    id: npc.id,
    name: npc.name,
    gender: npc.gender,
    firstPerson: npc.firstPerson,
    freeText: { lifeGoal: npc.lifeGoal, innateTraits: npc.personality, specialtyAndConnections: npc.specialty },
  };
  const pm = buildPersonalMissionForNpc(adapter, save);
  return {
    ...pm,
    id: `story_pm_${npc.id}`,
    title: `【${npc.name}の依頼】${npc.stages[4] || pm.title}`.slice(0, 60),
    description: npc.stages[4] || pm.description,
    storyNpcId: npc.id,
    targetNpcId: undefined,
  };
}

function buildRinaJobMission(save) {
  const rankIndex = save.guilds?.subjugation?.rankIndex || 0;
  const enemyLevel = missionEnemyLevel(rankIndex, 'hard');
  return {
    id: 'story_c1_rina_job',
    storyTag: 'c1_rina_job',
    guildId: 'subjugation',
    difficulty: 'hard',
    clientName: 'リナ',
    purpose: '故郷の村を焼いたのと同じ赤目の魔熊を、リナと共に討つ',
    clearCondition: '全3行程を踏破し、「赤目の魔熊」を撃破する（失敗するとリナが深手を負う）',
    battles: 3,
    nights: 0,
    enemyName: '赤目の魔熊',
    archetype: 'brute',
    enemyLevel,
    ...missionRewards(enemyLevel, 'hard'),
    rewardContrib: 20,
    title: '【物語】リナの無茶な依頼',
    description: 'ランクを偽ってまでリナが受けた危険な討伐。止められないなら、せめて隣で戦う。',
    steps: [
      { stepNumber: 1, name: '第1行程：焼け跡の村への道', desc: '魔熊の爪痕が残る森の道を進む。', checkStat: 'agi', relatedPerson: 'リナ', isFinalBossStep: false },
      { stepNumber: 2, name: '第2行程：魔熊の縄張り', desc: '食い荒らされた獲物の跡をたどり、巣穴へ近づく。', checkStat: 'int', relatedPerson: 'リナ', isFinalBossStep: false },
      { stepNumber: 3, name: '第3行程：赤目の魔熊との決戦', desc: 'リナの仇と同じ獣と対峙する。', checkStat: 'str', relatedPerson: '赤目の魔熊', isFinalBossStep: true },
    ],
  };
}

const GUILD_HALL_PLACE = { subjugation: 'P08', exploration: 'P09', commerce: 'P10', mediation: 'P11' };

// 章の中で選んだことの結果（章の結びのAIに渡す事実）
function chapterOutcomeFacts(save, no) {
  const f = save.story?.flags || {};
  if (no !== 1) return [];
  if (f.rina_choice === 'stop') return ['主人公はリナの無茶を止めた。リナは悔しがったが、無事でいる'];
  if (f.rina_choice === 'join' && f.rina_safe) return ['主人公はリナと共に赤目の魔熊を討ち、リナの仇を取った'];
  if (f.rina_choice === 'join' && f.rina_injured) return ['主人公はリナと魔熊に挑んだが、リナは深手を負った'];
  if (f.rina_choice === 'leave') return ['主人公はリナを見送った。リナからの便りはまだない'];
  return [];
}

// 章の結び：章の出来事をすべて見て、山場（指定ギルドの昇格試験）を越えたら出る
function chapterEndBeat(save) {
  const story = save.story;
  const ch = storyChapter(story?.chapter);
  if (!ch || !STORY_BEATS[ch.no]) return null;
  if (STORY_BEATS[ch.no].some((b) => !story.beatsDone[b.id])) return null;
  if ((story.missions || []).some((m) => String(m.storyTag || '').startsWith(`c${ch.no}_`))) return null;
  const climaxDone = story.flags[`ch${ch.no}_exam`] || rankTierIndex(save.guilds?.[ch.guildId]?.rankIndex || 0) >= ch.no;
  if (!climaxDone) return null;
  const master = STORY_NPC_BY_GUILD_MASTER[ch.guildId];
  const others = ch.keyNpcIds.filter((id) => id !== master?.id && storyNpcState(save, id).fate === 'alive').slice(0, 2);
  return {
    id: `c${ch.no}_end`,
    isChapterEnd: true,
    title: `${ch.label}「${ch.title}」の結び`,
    placeId: GUILD_HALL_PLACE[ch.guildId] || 'P07',
    castIds: [master?.id, ...others].filter(Boolean),
    facts: [ch.climax, ...chapterOutcomeFacts(save, ch.no)],
    direction: '章の終わり。乗り越えたものと、まだ残る不安。次の章の気配をにおわせて終わる。',
    meet: [master?.id, ...others].filter(Boolean),
  };
}

function pendingStoryEvents(save) {
  const end = chapterEndBeat(save);
  return end ? [...pendingStoryBeats(save), end] : pendingStoryBeats(save);
}

// 章を一つ進め、次の章の始まりに起きることを反映する。説明文を返す
function advanceStoryChapter(nextSave) {
  const story = nextSave.story;
  const done = storyChapter(story.chapter);
  story.chapter += 1;
  story.chapterStartMissions = nextSave.actionTracker?.missionsCompleted || 0;
  const notes = [`${done.label}「${done.title}」が終わった`];
  if (done.no === 1) {
    const f = story.flags;
    if ((f.rina_choice === 'leave' && !f.rina_safe) || f.rina_injured) {
      updateStoryNpc(nextSave, 'N009', { fate: 'retired' });
      notes.push('リナは魔熊との戦いで深手を負い、冒険者を引退した……（取り返しのつかない出来事）');
      storyLog(nextSave, 'リナが冒険者を引退した');
    }
  }
  const next = storyChapter(story.chapter);
  if (next) {
    notes.push(
      `${next.label}「${next.title}」へ。${GUILD_META[next.guildId]?.name || ''}が${next.rank}ランク帯に達すると物語が動き出す（お試し版の出来事は第1章まで）`
    );
  }
  return notes;
}

function storyLog(nextSave, text) {
  if (!nextSave.story) nextSave.story = createStoryState();
  nextSave.story.log = [{ day: nextSave.worldState?.day || 1, text }, ...(nextSave.story.log || [])].slice(0, 60);
}

// ============================================================================
// 4. キャラクター特性解析・スキル生成・NPC＆特命ミッション生成
// ============================================================================
function analyzeFreeTextTraits(lifeGoal = '', growthStrategy = '', innateTraits = '') {
  const combined = `${lifeGoal} ${growthStrategy} ${innateTraits}`;
  const weights = { str: 1.0, vit: 1.0, agi: 1.0, int: 1.0, mnd: 1.0, luk: 1.0 };

  if (/剣|斧|槍|剛力|前衛|騎士|戦士|力|肉体|武|斬/.test(combined)) {
    weights.str += 0.35;
    weights.vit += 0.2;
  }
  if (/守|盾|頑丈|鉄壁|耐|重装|壁/.test(combined)) {
    weights.vit += 0.4;
    weights.mnd += 0.15;
  }
  if (/速|敏捷|回避|逃|隠密|盗賊|斥候|軽装|先制|影|身軽/.test(combined)) {
    weights.agi += 0.4;
    weights.luk += 0.2;
  }
  if (/魔|知|学|遺跡|杖|詠唱|星|書|研究|賢|鑑定/.test(combined)) {
    weights.int += 0.4;
    weights.mnd += 0.25;
  }
  if (/商|金|交渉|調停|貴族|人心|信仰|祈|癒|面倒見/.test(combined)) {
    weights.mnd += 0.3;
    weights.luk += 0.3;
  }
  if (/運|賭|奇跡|宝|勘/.test(combined)) {
    weights.luk += 0.45;
  }

  const mults = { hp: 1.0, sp: 1.0, mp: 1.0 };
  if (/打たれ弱|虚弱|病弱|小柄|脆/.test(innateTraits)) {
    mults.hp = 0.88;
    mults.mp = 1.12;
    weights.agi += 0.15;
  } else if (/頑健|タフ|大柄|怪力/.test(innateTraits)) {
    mults.hp = 1.15;
    mults.sp = 1.1;
  }

  let preferredGuild = 'subjugation';
  if (/遺跡|古代|魔導|真理|調査|図書館/.test(combined)) preferredGuild = 'exploration';
  else if (/金|商|富|店|交易|財|宿/.test(combined)) preferredGuild = 'commerce';
  else if (/裏|密|調停|影|貴族|情報/.test(combined)) preferredGuild = 'mediation';

  return { weights, mults, preferredGuild };
}



// 酒場の冒険者候補1名を自動生成
function generateSingleTavernCandidate(playerLevel, playerTraitsText = '') {
  const gender = Math.random() < 0.5 ? 'male' : 'female';
  const maleNames = [
    'レオン', 'バルド', 'セドリック', 'ユーリ', 'ガウェイン', 'カイン', 'ルーク', 'ロランド', 'ハインツ', 'ダミアン',
    'オスカー', 'ギルバート', 'テオドール', 'ヴァルター', 'レイヴン', 'ジーク', 'フェリクス', 'アルフォンス', 'モーリス', 'クロード',
  ];
  const femaleNames = [
    'リリア', 'セリーヌ', 'ヒルダ', 'フレア', 'イリス', 'クラリス', 'ミレイユ', 'アリア', 'ノエル', 'エステル',
    'ヴィヴィアン', 'セシリア', 'ロゼッタ', 'フィオナ', 'ベアトリス', 'カチュア', 'エレオノーラ', 'シルヴィア', 'メル', 'コレット',
  ];
  const maleFirstPersons = ['俺', '僕', '私', 'わし', 'オイラ'];
  const femaleFirstPersons = ['私', 'あたし', 'わたくし', 'ボク', 'ウチ'];

  const namePool = gender === 'male' ? maleNames : femaleNames;
  const fpPool = gender === 'male' ? maleFirstPersons : femaleFirstPersons;
  const name = namePool[Math.floor(Math.random() * namePool.length)];
  const firstPerson = fpPool[Math.floor(Math.random() * fpPool.length)];

  const roles = ['tank', 'striker', 'scout', 'caster', 'healer', 'enchanter'];
  const combatRole = roles[Math.floor(Math.random() * roles.length)];
  const roleMeta = ROLE_META[combatRole];

  const goalsByRole = {
    tank: [
      'かつて守りきれなかった故郷の仲間たちの分まで、誰一人死なせない盾になること',
      '王国騎士団への推挙を勝ち取り、老いた両親に安穏な暮らしを贈ること',
      '巨大な古竜のブレスすら受け止める伝説の盾を鍛えてもらうこと',
      '悪徳商人に騙されて背負った実家の借金を完済し、畑を買い戻すこと',
      '「あいつが前に立っていれば絶対に死なない」と酒場で奢られ続ける人気者になること',
      '自分の頑丈さを証明するため、大陸中の危険な断崖と魔獣の突撃を正面から受け止めること',
      '退役後に小さな武術道場とパン屋を併設した店を開き、のんびり余生を送ること',
    ],
    striker: [
      '己の剣技を極限まで磨き上げ、大陸最強の剣士として歴史に名を刻むこと',
      'かつて自分を振った幼馴染を見返すため、無駄に格好いい二つ名で有名になること',
      '金貨を山ほど稼ぎ、大陸中の酒場の名物肉料理と地酒を全制覇してグルメ本を出すこと',
      '奪われた一族の宝剣を取り戻し、落ちぶれた家名を再興すること',
      '朝起きるのが大の苦手なので、一生働かずに昼まで寝て暮らせる不労所得の不動産を買うこと',
      '強敵との死闘を潜り抜け、誰にも縛られない自由な生き様を貫くこと',
      'かつて自分を打ち負かした謎の黒騎士と再戦し、今度こそ一矢報いること',
    ],
    scout: [
      '未踏の古代遺跡の地図を完成させ、王立地理院にその名を認めさせること',
      '裏社会の賭場で抱えた借金を完済し、静かな港町で小さな骨董屋を開くこと',
      '極度の方向音痴を克服するため、大陸の端から端まで自分の足で歩き切ること',
      '誰も開けられたことのない古代王国の宝物庫の錠前をこの手で解錠すること',
      '魔獣に好かれやすい体質を逆手に取り、『世界の魔獣・撫で心地図鑑』を完成させること',
      '風のように各地を渡り歩き、吟遊詩人に語り継がれる痛快な義賊になること',
      '消息を絶った兄の足跡を追い、古代迷宮の奥に隠された真実を突き止めること',
    ],
    caster: [
      '失われた古代魔導の真理を解き明かし、大魔導師の称号を得ること',
      '自分を追放した王立魔導院の古参教授たちを見返すほどの世紀の大発見を成し遂げること',
      '幽霊や呪いの存在を一切信じておらず、心霊スポットの怪異を魔導で論破・粉砕すること',
      '故郷の村を蝕む原因不明の呪いを解く術式を見つけ出すこと',
      '古代王国の自律魔導人形を修理して自分専用の執事兼話し相手にすること',
      '属性魔法の限界を超え、まだ誰も見たことのない新系統の魔導を編み出すこと',
      '魔導書の買いすぎで破産寸前のため、遺跡の遺物を売り捌いて蔵書庫を建てること',
    ],
    healer: [
      '疫病で失われた修道院を再建するための資金と名声を得ること',
      '貧しい人々でも無料で治療を受けられる施療院を城塞都市に設立すること',
      '教団の堅苦しい戒律に飽きて飛び出した身として、酒と冒険を楽しみながら人助けをすること',
      '失明した幼馴染の目を治すため、伝説の霊薬の調合レシピを探し求めること',
      '戦場で傷つく冒険者たちを一人でも多く救い、生還させること',
      '聖遺物の行方を追い、世界に蔓延る瘴気の源を浄化すること',
      'あらゆる毒草と薬草を自ら味見して効能を確かめる究極の薬草事典を編纂すること',
    ],
    enchanter: [
      '各地の古い歌と詠唱を集め、失われた古王国の付与術を蘇らせること',
      '吟遊詩人として、仲間と成し遂げた冒険を百年歌い継がれる英雄譚にすること',
      '自分の歌で戦う人々の背中を押し、誰も諦めない戦場をつくること',
      '王都の楽団で首席詠唱士の座を勝ち取り、田舎の家族を招いて晴れ舞台を見せること',
      '呪いに苦しむ故郷の村を救うため、呪詛と祝福の仕組みを解き明かすこと',
    ],
  };

  const strategiesByRole = {
    tank: [
      '最前列で敵の注意を引きつけ、頑健な肉体と重装で味方を守り抜く',
      '無理な攻めは避け、鉄壁の守りで敵の息切れを誘ってから反撃する',
      '自分の防具が傷つくのを極端に嫌うため、むしろ完璧な盾捌きでカスり傷すら防ぐ',
      '仲間の負傷状況に常に目を配り、危険な攻撃は迷わず身を挺して庇う',
      '大声で敵を挑発してヘイトを独り占めし、後衛が安全に撃てる環境を作る',
    ],
    striker: [
      '敏捷と筋力をバランスよく鍛え、好機を見極めて一気に畳み掛ける',
      '戦闘中も敵の装備の査定額と修理費を暗算しながら、一番高そうな獲物から狙う',
      '敵の攻撃を紙一重で見切り、カウンターの連撃で主導権を握る',
      '味方の攻撃にすかさず追撃を重ね、連携の波で敵に反撃の暇を与えない',
      '面倒な長期戦は嫌いなので、開幕から全力の技を叩き込んで短期決戦を狙う',
    ],
    scout: [
      '中列から戦況を見極め、味方の攻撃に合わせて的確に急所を射抜く',
      '危険な正面衝突は徹底して避け、死角と罠を活かして確実に仕留める',
      '幸運と野生の勘を武器に、好機と見るや大胆不敵に急所を狙い撃つ',
      '常に退路と逃げ道を確保しながら立ち回り、ピンチでも必ず生還する',
      '探索時の罠解除や痕跡追跡でパーティを導き、戦闘では遊撃手として立ち回る',
    ],
    caster: [
      '後列から高威力の魔導を放ち、魔力配分を計算しながら戦局を支配する',
      '汚れや返り血を浴びるのが大嫌いなため、敵を一切近づかせない火力制圧を徹底する',
      '敵の弱点と行動順を冷静に分析し、最も効率的な術式を選択する',
      '普段は魔力を温存しつつ、強敵やボス戦では惜しみなく大魔導を解放する',
      '精神力を高めて魔力循環を安定させ、連戦でも息切れしない持久戦を展開する',
    ],
    healer: [
      '前線には出ず、仲間の傷と魔力の流れを見極めて後方から支え抜く',
      '治癒と援護を最優先し、パーティ全体の生存率を極限まで高める',
      '「怪我をする前に治す」をモットーに、早め早めの癒やしと聖光で援護する',
      '仲間が無事な時は意外と容赦なく断罪の聖光で敵を焼き払う',
      '精神と頑健を鍛え、どんな過酷な遠征でも最後まで倒れない不屈の支え手となる',
    ],
    enchanter: [
      '後列から歌と詠唱で仲間の力と速さを引き出し、戦いの流れを味方に引き寄せる',
      '敵の足を呪いで鈍らせ、仲間が先手を取り続けられる状況をつくる',
      '戦況を読み、強化と弱体を切らさないよう緻密に詠唱の順番を組み立てる',
      '派手な一撃より、仲間全員が少しずつ強くなる地道な支えを信条とする',
    ],
  };

  const traitsPool = {
    male: [
      '無骨で口数は少ないが、一度信じた相手は決して裏切らない義理堅さを持つ',
      '少々お調子者で酒好きだが、戦場では誰よりも冷静に周囲を見渡せる',
      '生真面目すぎる性格で苦労性だが、地道な鍛錬を欠かさない努力家',
      '飄々とした態度で本心を隠しがちだが、実は情に厚く面倒見が良い',
      '元貴族の次男坊で礼儀作法に詳しいが、堅苦しい生活に飽きて剣を取った変わり者',
      '寝言が凄まじく野営で隣になった仲間を寝不足にさせるが、本人は朝スッキリ起きる',
      '金勘定に異常に細かく銅貨1枚の貸し借りも覚えているが、仲間の危機には財布の紐が緩む',
      'かつて傭兵団を渡り歩いた経験から、危険の匂いを察知する野生の勘に優れる',
      '極度の甘党で戦闘後に角砂糖や干し果実をかじる癖があるが、剣の腕は本物',
      '穏やかで聞き上手な性格で、初対面の相手ともすぐに打ち解ける人懐っこさがある',
    ],
    female: [
      '華奢な体つきながら芯が強く、逆境でも決して諦めない負けん気を持つ',
      '礼儀正しく穏やかな物腰だが、戦いの場では驚くほど大胆な判断を下す',
      '好奇心旺盛で少し抜けているところもあるが、直感と危機察知能力に優れる',
      'クールで現実主義者に見えて、仲間の小さな変化にもすぐ気づく繊細さを持つ',
      '姉御肌で面倒見が良く、年下の冒険者や傷ついた仲間を放っておけない性格',
      '極度の潔癖症でスライムの粘液を浴びると静かにブチ切れて戦闘力が跳ね上がる',
      '方向音痴すぎて街の中でもよく迷子になるが、なぜか毎回珍しいお宝や近道を見つけ出す',
      '詩と音楽を愛するロマンチストで、困難な旅路でも希望を失わない明るさを持つ',
      '少し人見知りだが、信頼した相手にはとことん尽くす一途で誠実な心を持つ',
      '観察眼が鋭く交渉事も得意な知性派で、パーティの参謀役を自然と担う',
    ],
  };

  const quirksPool = [
    'また、薬草や料理の知識が豊富で野営の食事を美味しく整えるのが得意。',
    'また、武具の手入れに強いこだわりがあり毎晩欠かさず刃や杖を磨き上げる。',
    'また、動物や魔獣の気配に敏感で森や街道の移動時に頼りになる。',
    'また、古い伝承や遺跡の紋章に詳しく旅先で思わぬ発見をすることがある。',
    'また、金銭感覚がしっかりしており宿や商店での交渉で頼もしい一面を見せる。',
    'また、どんな窮地でも軽口を叩いて仲間の緊張を和らげる度胸を備えている。',
    'また、夜目が利き暗がりや迷宮の探索でも落ち着いて周囲を警戒できる。',
    'また、甘い菓子と温かい紅茶に目がなく休息の時間を何より楽しみにしている。',
  ];

  const lifeGoal = goalsByRole[combatRole][Math.floor(Math.random() * goalsByRole[combatRole].length)];
  const growthStrategy = strategiesByRole[combatRole][Math.floor(Math.random() * strategiesByRole[combatRole].length)];
  const baseTrait = traitsPool[gender][Math.floor(Math.random() * traitsPool[gender].length)];
  const quirk = quirksPool[Math.floor(Math.random() * quirksPool.length)];
  const innateTraits = `${baseTrait}。${quirk}`;
  const specialtyAndConnections = pickRandomSpecialtyConnection();

  const lv = Math.max(1, playerLevel + (Math.random() < 0.35 ? -1 : 0));
  const weights = roleMeta.weights;
  // 主人公の成長（Lvあたり約1.5）に揃える。強すぎる仲間がパーティを一方的に有利にしないように
  const statBase = CANDIDATE_STAT_BASE + lv * CANDIDATE_STAT_GROWTH;
  const attributes = {
    str: Math.round(statBase * weights.str),
    vit: Math.round(statBase * weights.vit),
    agi: Math.round(statBase * weights.agi),
    int: Math.round(statBase * weights.int),
    mnd: Math.round(statBase * weights.mnd),
    luk: Math.round(statBase * weights.luk),
  };

  const maxHp = 45 + attributes.vit * 4 + lv * 8;
  const maxSp = 30 + Math.round((attributes.str + attributes.agi) * 1.4) + lv * 4;
  const maxMp = 25 + Math.round((attributes.int + attributes.mnd) * 1.5) + lv * 4;

  let initialAffection = 95 + Math.floor(Math.random() * 65);
  if (playerTraitsText && /守|仲間|旅|商会|遺跡|魔|癒/.test(playerTraitsText)) {
    initialAffection += 25;
  }


  return {
    id: `npc_adv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    gender,
    firstPerson,
    portrait: pickPortrait(gender, firstPerson),
    combatRole,
    formation: roleMeta.defaultFormation,
    isFavorite: false,
    goalContributed: false,
    freeText: {
      lifeGoal,
      growthStrategy,
      innateTraits,
      specialtyAndConnections,
    },
    traitBiases: {
      weights,
    },
    affection: clamp(initialAffection, 50, 220),
    trust: 10 + Math.floor(Math.random() * 15),
    level: lv,
    exp: 0,
    nextLevelExp: expToNextLevel(lv),
    attributes,
    resources: {
      hp: { current: maxHp, max: maxHp },
      sp: { current: maxSp, max: maxSp, regenPerTurn: Math.max(4, Math.round(attributes.vit * 0.35)) },
      mp: { current: maxMp, max: maxMp, regenPerTurn: Math.max(4, Math.round(attributes.mnd * 0.35)) },
    },
    equipments: {
      weapon: buildRoleStarterWeapon(combatRole, lv),
      armor: null,
      accessory: null,
    },
    stance: 'balanced',
    skills: createSkillState(combatRole, lv, { autoSpend: true }),
    memoryLog: [],
  };
}

function createInitialTownNpcs() {
  return [
    {
      id: 'npc_garick',
      name: '鍛冶師ガリック',
      gender: 'male',
      firstPerson: 'わし',
      role: 'blacksmith',
      roleLabel: '武器屋・鍛冶親方',
      specialtySlot: 'weapon',
      goalContributed: false,
      freeText: {
        lifeGoal: '古王国の名匠を超える至高の業物を鍛え上げること',
        growthStrategy: '数多くの武具や鉱石・牙を打ち直し、鉄の声に耳を傾け続ける',
        innateTraits: '無骨で頑固な職人気質だが、腕を認めた冒険者にはとことん世話を焼く',
        specialtyAndConnections: '【王都鍛冶組合の古参顔役 ＆ 鉱山師の酒仲間】希少鉱石の産地と武器の鍛造癖を瞬時に見抜く',
      },
      craftLevel: 1,
      craftExp: 0,
      nextCraftExp: craftExpToNext(1),
      affection: 120,
      trust: 40,
      memoryLog: ['王都の工房で腕を磨いたベテラン鍛冶師。'],
    },
    {
      id: 'npc_elena',
      name: '防具職人エレナ',
      gender: 'female',
      firstPerson: '私',
      role: 'armorer',
      roleLabel: '防具屋・防具法衣職人',
      specialtySlot: 'armor',
      goalContributed: false,
      freeText: {
        lifeGoal: 'どんな過酷な戦場からも持ち主を生還させる守りの装束を編み出すこと',
        growthStrategy: '魔物の毛皮・硬鱗と薬草染料を融合させた強靭な防具を研究する',
        innateTraits: '面倒見が良く気さくな姉御肌で、冒険者の傷や装備の綻びを放っておけない',
        specialtyAndConnections: '【王立施療院の防具納品担当 ＆ 薬草染料師の人脈】魔物の毛皮・硬鱗の加工と薬草知識に精通',
      },
      craftLevel: 1,
      craftExp: 0,
      nextCraftExp: craftExpToNext(1),
      affection: 130,
      trust: 40,
      memoryLog: ['ギルド御用達の防具工房を一人で切り盛りしている。'],
    },
    {
      id: 'npc_valeria',
      name: '蒐集家ヴァレリア',
      gender: 'female',
      firstPerson: 'わたくし',
      role: 'collector',
      roleLabel: '装飾屋・宝飾古美術商',
      specialtySlot: 'accessory',
      goalContributed: false,
      freeText: {
        lifeGoal: '大陸中に散逸した古王国の秘宝と魔導装身具をすべて蒐集・鑑定すること',
        growthStrategy: '稀少な宝玉や聖印・結晶核の魔力回路を解析し、眠れる力を引き出す',
        innateTraits: '優雅で知的な貴婦人風の物腰だが、珍しい品を前にすると子供のように目を輝かせる',
        specialtyAndConnections: '【旧市街の古美術サロン主宰 ＆ 貴族令嬢の情報網】古王国の紋章鑑定と上流階級の裏事情に明るい',
      },
      craftLevel: 1,
      craftExp: 0,
      nextCraftExp: craftExpToNext(1),
      affection: 110,
      trust: 30,
      memoryLog: ['城塞都市の旧市街に私設の宝飾鑑定サロンを構えている。'],
    },
  ];
}

// キャラクター固有の「人生の目的」に紐づく特命ミッション生成（主人公Lvに応じてギリギリクリアできる難易度に設定）
function buildPersonalMissionForNpc(npc, saveData) {
  const lv = saveData.status.level;
  const goalText = npc.freeText?.lifeGoal || '自身の悲願を果たすこと';
  const shortGoal = goalText.replace(/こと$/, '').slice(0, 24);

  let guildId = 'subjugation';
  let bossName = `${npc.name}の宿願を阻む守護獣`;
  let archetype = 'balanced';
  let step1Stat = 'agi';
  let step2Stat = 'int';
  let step3Stat = 'str';

  if (npc.id === 'npc_garick') {
    guildId = 'subjugation';
    bossName = '溶岩窟の黒鉄喰らい・重装大トカゲ';
    archetype = 'brute';
    step1Stat = 'vit';
    step2Stat = 'str';
    step3Stat = 'str';
  } else if (npc.id === 'npc_elena') {
    guildId = 'exploration';
    bossName = '霧の深淵を纏う銀鱗の巨蛇';
    archetype = 'agile';
    step1Stat = 'agi';
    step2Stat = 'mnd';
    step3Stat = 'agi';
  } else if (npc.id === 'npc_valeria') {
    guildId = 'exploration';
    bossName = '封じられた王墓の魔導自動人形';
    archetype = 'caster';
    step1Stat = 'int';
    step2Stat = 'luk';
    step3Stat = 'mnd';
  } else {
    const role = npc.combatRole || 'striker';
    if (role === 'caster' || role === 'healer' || role === 'enchanter') {
      guildId = 'exploration';
      bossName = '禁呪の残滓を宿す古の怨霊騎士';
      archetype = 'caster';
      step1Stat = 'int';
      step2Stat = 'mnd';
      step3Stat = 'mnd';
    } else if (role === 'scout') {
      guildId = 'mediation';
      bossName = '裏社会の追っ手・影狩りの頭目';
      archetype = 'agile';
      step1Stat = 'agi';
      step2Stat = 'luk';
      step3Stat = 'agi';
    } else if (role === 'tank') {
      guildId = 'commerce';
      bossName = '街道を封鎖する狂乱の重装巨兵';
      archetype = 'brute';
      step1Stat = 'vit';
      step2Stat = 'str';
      step3Stat = 'vit';
    } else {
      guildId = 'subjugation';
      bossName = '因縁の黒鉄剣士・孤高の決闘者';
      archetype = 'balanced';
      step1Stat = 'agi';
      step2Stat = 'str';
      step3Stat = 'str';
    }
  }

  // 特命はそのギルドのランクの「難」相当（ギリギリ難度）
  const personalEnemyLevel = missionEnemyLevel(saveData.guilds?.[guildId]?.rankIndex || 0, 'hard');
  const { rewardYen, rewardExp } = missionRewards(personalEnemyLevel, 'hard');

  return {
    id: `personal_ms_${npc.id}`,
    isPersonalMission: true,
    targetNpcId: npc.id,
    targetNpcName: npc.name,
    guildId,
    clientName: npc.name,
    purpose: `${npc.name}の人生の目的「${goalText}」の実現に向けた決定的な一歩を共に切り拓く`,
    clearCondition: `全3行程（ギリギリ難度）を踏破し、「${bossName}」を撃破する`,
    battles: 3,
    nights: 0,
    enemyName: bossName,
    archetype,
    enemyLevel: personalEnemyLevel,
    isTightDifficulty: true,
    rewardYen,
    rewardExp,
    rewardContrib: 45,
    isFavored: true,
    title: `【特命】${npc.name}の悲願『${shortGoal}…』`,
    description: `${npc.name}が胸に秘める人生の目的「${goalText}」に貢献するための個人特命。相手の覚悟を試す厳しい試練となる。`,
    steps: [
      {
        stepNumber: 1,
        name: `第1行程：${npc.name}の目的に繋がる手掛かりの突破`,
        desc: `${npc.name}の知見を頼りに、危険な前哨地帯を突破して目標地点への道を開く。`,
        checkStat: step1Stat,
        relatedPerson: npc.name,
        isFinalBossStep: false,
      },
      {
        stepNumber: 2,
        name: `第2行程：試練の関門と覚悟の共有`,
        desc: `目的達成を阻む過酷な環境と罠を潜り抜け、${npc.name}と背中を預け合う覚悟を固める。`,
        checkStat: step2Stat,
        relatedPerson: npc.name,
        isFinalBossStep: false,
      },
      {
        stepNumber: 3,
        name: `第3行程：悲願の障壁「${bossName}」との死闘`,
        desc: `${npc.name}の人生の目的に立ち塞がる最大の障壁を打ち破る決戦。`,
        checkStat: step3Stat,
        relatedPerson: bossName,
        isFinalBossStep: true,
      },
    ],
  };
}

// ============================================================================
// 5. ワールド情勢＆ギルド掲示板ブループリント生成
// ============================================================================
function generateWorldEvent(scale, day) {
  if (scale === 'major') {
    const majors = [
      {
        id: 'maj_border_tension',
        title: '北部国境の領主紛争と街道封鎖警報',
        summary: '隣領との小競り合いにより護衛と鉄鉱石の需要が急増している。',
        rewardMult: 1.2,
      },
      {
        id: 'maj_ruins_awakening',
        title: '古王国の地下封印層・大共鳴現象',
        summary: '都市周辺の古代遺跡で魔力反応が高まり、調査依頼と魔導結晶の価値が上がっている。',
        rewardMult: 1.22,
      },
      {
        id: 'maj_merchant_guild_boom',
        title: '大陸横断大隊商の城塞都市入港',
        summary: '遠方からの商隊到着で街が活気づき、希少素材と護衛の報酬が引き上げられている。',
        rewardMult: 1.18,
      },
      {
        id: 'maj_beast_stampede',
        title: '深緑の森・魔獣群の季節移動',
        summary: '大型魔獣が街道付近まで降りてきており、討伐ギルドが緊急報奨金を積んでいる。',
        rewardMult: 1.25,
      },
    ];
    return { ...pickRandom(majors), startedDay: day };
  }
  const minors = [
    { id: 'min_wolf', title: '北街道の灰狼出没増加', summary: '荷馬車を狙う狼の群れが報告されている。' },
    { id: 'min_herb', title: '修道院の薬草収穫期', summary: '薬草採取と護衛の手が不足している。' },
    { id: 'min_ore', title: '廃坑道での新鉱脈発見の噂', summary: '鍛冶師たちが良質な鉱石を求めている。' },
    { id: 'min_rumor', title: '貴族街の密書紛失騒動', summary: '調停ギルドに極秘の捜索依頼が舞い込んでいる。' },
    { id: 'min_rain', title: '長雨による旧水路の増水', summary: '地下水路の魔物たちが地上へ這い出している。' },
  ];
  return { ...pickRandom(minors), startedDay: day };
}

// ============================================================================
// ギルドランクによる難易度（依頼の強さはプレイヤーのレベルではなくランクで決まる）
// 文字ランク（G→F→…→SS）ごとに推奨レベル帯を持ち、文字の昇格はランクアップミッションで行う。
// 数字の昇格（G3→G2→G1）は貢献度で自動。難易度は「推奨4人パーティ」を基準にする
// ============================================================================
const RANK_TIERS = [
  { letter: 'G', lo: 1, hi: 5 },
  { letter: 'F', lo: 6, hi: 11 },
  { letter: 'E', lo: 12, hi: 17 },
  { letter: 'D', lo: 18, hi: 23 },
  { letter: 'C', lo: 24, hi: 29 },
  { letter: 'B', lo: 30, hi: 35 },
  { letter: 'A', lo: 36, hi: 41 },
  { letter: 'S', lo: 42, hi: 47 },
  { letter: 'SS', lo: 48, hi: 53 },
];
const RECOMMENDED_PARTY_SIZE = 4;
const CONTRIB_PER_RANK = 100; // 1段階上がるのに必要な貢献度

function rankTierIndex(rankIndex) {
  return Math.min(RANK_TIERS.length - 1, Math.floor((rankIndex || 0) / 3));
}

// 0=「3」, 1=「2」, 2=「1」（G3/G2/G1 の数字部分）
function rankSubIndex(rankIndex) {
  return (rankIndex || 0) % 3;
}

// 次の昇格が文字の変わる昇格（ランクアップミッションが必要）か
function isTierPromotion(rankIndex) {
  return rankSubIndex(rankIndex) === 2 && rankIndex < RANK_LABELS.length - 1;
}

// そのランクの「標準」難易度の推奨レベル：帯の下限・中央・上限を G3/G2/G1 に割り当てる
function rankRecommendedLevel(rankIndex) {
  const t = RANK_TIERS[rankTierIndex(rankIndex)];
  return t.lo + Math.round((rankSubIndex(rankIndex) * (t.hi - t.lo)) / 2);
}

const DIFFICULTY_META = {
  easy: {
    label: '易',
    rewardMult: 0.7,
    contrib: 15,
    badge: 'bg-emerald-950 border-emerald-400/50 text-emerald-200',
  },
  normal: {
    label: '標準',
    rewardMult: 1.0,
    contrib: 25,
    badge: 'bg-sky-950 border-sky-400/50 text-sky-200',
  },
  hard: {
    label: '難',
    rewardMult: 1.5,
    contrib: 40,
    badge: 'bg-rose-950 border-rose-400/50 text-rose-200',
  },
  rankup: {
    label: '昇格試験',
    rewardMult: 1.8,
    contrib: 0,
    badge: 'bg-amber-950 border-amber-400/70 text-amber-200',
  },
};

// 難易度による敵レベルの上下は推奨レベルに比例させる（低レベルで差が付きすぎないように）
const DIFFICULTY_LEVEL_RATIO = { easy: -0.07, normal: 0, hard: 0.12, rankup: 0.05 };
// 難易度による敵の攻撃力の倍率
const DIFFICULTY_POWER_MULT = { easy: 1.0, normal: 1.0, hard: 1.3, rankup: 1.1 };

function missionEnemyLevel(rankIndex, difficulty) {
  const ratio = DIFFICULTY_LEVEL_RATIO[difficulty] || 0;
  // 昇格試験は帯の上限レベルが基準
  const base = difficulty === 'rankup' ? RANK_TIERS[rankTierIndex(rankIndex)].hi : rankRecommendedLevel(rankIndex);
  if (ratio === 0) return Math.max(1, base);
  const shift = Math.max(1, Math.round(Math.abs(base * ratio)));
  return Math.max(1, base + (ratio > 0 ? shift : -shift));
}

function missionRewards(enemyLevel, difficulty, worldMult = 1.0) {
  const d = DIFFICULTY_META[difficulty] || DIFFICULTY_META.normal;
  return {
    rewardYen: Math.round((5000 + enemyLevel * 1800) * d.rewardMult * worldMult),
    rewardExp: Math.round((40 + enemyLevel * 20) * d.rewardMult),
    rewardContrib: d.contrib,
  };
}

// 次のレベルまでの経験値：Lvが上がるほど重くなる（Lv1:100、Lv5:約1,100、Lv10:約3,200、Lv20:約8,900）
function expToNextLevel(level) {
  return Math.round(100 * Math.pow(Math.max(1, level), 1.5));
}

// 宿泊費は人数分（主人公＋仲間）
function lodgingHeads(save) {
  return 1 + (save?.party || []).length;
}
function lodgingCost(spot, save) {
  return spot.cost * lodgingHeads(save);
}

// 倒した敵1体あたりの経験値（ボスは3倍）。依頼の達成では経験値は入らない
function expForEnemy(enemy) {
  return Math.round((8 + 4 * (enemy.level || 1)) * (enemy.isBoss ? 3 : 1));
}

// 経験値を主人公と仲間に入れ、レベルアップを処理する（戦闘に勝ったとき）
function grantExp(nextSave, gain, summaryNotes, clearFacts, popupsToShow) {
  nextSave.status.exp += gain;
  while (nextSave.status.exp >= nextSave.status.nextLevelExp) {
    nextSave.status.exp -= nextSave.status.nextLevelExp;
    nextSave.status.level += 1;
    nextSave.status.nextLevelExp = expToNextLevel(nextSave.status.level);
    const w = nextSave.profile.traitBiases?.weights || { str: 1, vit: 1, agi: 1, int: 1, mnd: 1, luk: 1 };
    Object.keys(STAT_META).forEach((k) => {
      const gain = Math.random() < 0.45 * (w[k] || 1) ? 2 : 1;
      nextSave.status.attributes[k] += gain;
    });
    nextSave.status.resources.hp.max += 12;
    nextSave.status.resources.hp.current = nextSave.status.resources.hp.max;
    nextSave.status.resources.sp.max += 6;
    nextSave.status.resources.sp.current = nextSave.status.resources.sp.max;
    nextSave.status.resources.mp.max += 6;
    nextSave.status.resources.mp.current = nextSave.status.resources.mp.max;

    const lvBullets = [
      `${nextSave.profile.name}が Lv.${nextSave.status.level} に成長！`,
      '各能力値が上昇し、生命力・体力・魔力が全回復しました',
    ];

    nextSave.skills.points = (nextSave.skills.points || 0) + SKILL_RULES.pointsPerLevel;
    lvBullets.push(
      `スキルポイント+${SKILL_RULES.pointsPerLevel}（残り${nextSave.skills.points}）。「編成・人物」の「スキル」で新しいスキルを覚えられます`
    );

    summaryNotes.push(...lvBullets);
    clearFacts.push(`${nextSave.profile.name}は経験を積み Lv.${nextSave.status.level} に成長した`);
    popupsToShow.push({ title: 'レベルアップ！', bullets: lvBullets });
  }

  nextSave.party.forEach((ally) => {
    ally.exp = (ally.exp || 0) + gain;
    while (ally.exp >= ally.nextLevelExp) {
      ally.exp -= ally.nextLevelExp;
      ally.level += 1;
      ally.nextLevelExp = expToNextLevel(ally.level);
      const w = ally.traitBiases?.weights || { str: 1, vit: 1, agi: 1, int: 1, mnd: 1, luk: 1 };
      Object.keys(STAT_META).forEach((k) => {
        ally.attributes[k] += Math.random() < 0.45 * (w[k] || 1) ? 2 : 1;
      });
      ally.resources.hp.max += 10;
      ally.resources.hp.current = ally.resources.hp.max;
      ally.resources.sp.max += 5;
      ally.resources.sp.current = ally.resources.sp.max;
      ally.resources.mp.max += 5;
      ally.resources.mp.current = ally.resources.mp.max;
      ally.skills = normalizeSkillState(ally.skills, ally.combatRole, ally.level);
      ally.skills.points += SKILL_RULES.pointsPerLevel;

      const allyLvBullets = [`${ally.name}が Lv.${ally.level} に成長！`];
      summaryNotes.push(...allyLvBullets);
      clearFacts.push(`${ally.name}も Lv.${ally.level} に成長した`);
      popupsToShow.push({ title: 'レベルアップ！', bullets: allyLvBullets });
    }
  });
}

// 店主の次のLvまでの経験値：Lv1で9,000、以後1.45倍ずつ
function craftExpToNext(craftLevel) {
  return Math.round(9000 * 1.45 ** (Math.max(1, craftLevel) - 1));
}

// 鍛錬強化の費用（現在の強化値ごと）
function enhanceCost(curEnh) {
  return (2200 + curEnh * 1800) * 3;
}

// 依頼テンプレートにランク・難易度に応じた敵レベルと報酬を当てはめる
function applyMissionDifficulty(bp, saveData, worldMult = 1.0) {
  const rankIndex = saveData.guilds?.[bp.guildId]?.rankIndex || 0;
  const enemyLevel = missionEnemyLevel(rankIndex, bp.difficulty);
  return { ...bp, enemyLevel, ...missionRewards(enemyLevel, bp.difficulty, worldMult) };
}

// ============================================================================
// 行程のダイス判定：2D6＋判定役の能力補正 を、依頼の強さから決まる目標値と比べる
// 差で5段階に分け、パーティに効果（バフ・デバフ）が付く
// ============================================================================
function stepDifficultyClass(enemyLevel) {
  // 推奨レベルの冒険者の能力値（約12＋1.6×Lv）の補正に、2D6の期待値を足した値
  return 7 + Math.floor((12 + 1.6 * (enemyLevel || 1)) / 4);
}

const DICE_TIER_META = {
  great: { label: '大成功', color: 'text-amber-300' },
  success: { label: '成功', color: 'text-emerald-300' },
  normal: { label: '通常', color: 'text-slate-200' },
  fail: { label: '失敗', color: 'text-orange-300' },
  disaster: { label: '大失敗', color: 'text-rose-300' },
};

const DICE_EFFECT_META = {
  firstStrike: { label: '先手必勝', desc: '次の戦闘で、敵の最初の番が遅れる', scope: 'nextBattle', kind: 'buff' },
  terrain: { label: '地の利', desc: '次の戦闘で味方の回避+10%', scope: 'nextBattle', kind: 'buff' },
  inspiration: { label: '閃き', desc: '次の戦闘で判定役のスキル1回が消費0', scope: 'nextBattle', kind: 'buff' },
  shaken: { label: '動揺', desc: 'この戦闘で味方の攻撃-10%・敵に先手を取られる', scope: 'nextBattle', kind: 'debuff' },
  fatigue: { label: '疲弊', desc: 'この依頼の間、スキルの消費+2', scope: 'mission', kind: 'debuff' },
};
const TRAP_HP_RATIO = 0.1; // 大失敗の罠で失うHP（最大HPに対する割合）

// ダイスの結果を判定する。isFinal＝最後の行程（ボス戦は必ず起きる）
function judgeStepDice({ die1, die2, bonus, dc, isFinal, rollerId }) {
  const margin = die1 + die2 + bonus - dc;
  let tier;
  if (die1 === 6 && die2 === 6) tier = 'great';
  else if (die1 === 1 && die2 === 1) tier = 'disaster';
  else if (margin >= 5) tier = 'great';
  else if (margin >= 2) tier = 'success';
  else if (margin >= -1) tier = 'normal';
  else if (margin >= -4) tier = 'fail';
  else tier = 'disaster';

  const effects = [];
  if (tier === 'great') effects.push({ id: 'firstStrike' });
  if (tier === 'success') effects.push({ id: 'terrain' });
  if (tier === 'fail') effects.push({ id: 'shaken' });
  if (tier === 'disaster') effects.push({ id: 'fatigue' });
  if (die1 === 6 && die2 === 6) effects.push({ id: 'inspiration', unitId: rollerId });

  let outcomeType;
  if (isFinal) outcomeType = 'combat_boss';
  else if (tier === 'great') outcomeType = 'treasure';
  else if (tier === 'success') outcomeType = 'smooth';
  else if (tier === 'normal') outcomeType = 'combat';
  else outcomeType = 'ambush';

  return {
    tier,
    margin,
    critical: die1 === 6 && die2 === 6,
    fumble: die1 === 1 && die2 === 1,
    effects,
    trap: tier === 'disaster',
    outcomeType,
    needsCombat: outcomeType === 'combat' || outcomeType === 'combat_boss' || outcomeType === 'ambush',
  };
}

// ランクアップミッション（昇格試験）の標的：ギルドごとに固定
const RANKUP_EXAMINERS = {
  subjugation: { enemyName: '試練の番人・鋼牙の大魔猪', archetype: 'brute', relatedPerson: '討伐ギルドの試験官' },
  exploration: { enemyName: '封印区画の古代魔導守護兵', archetype: 'caster', relatedPerson: '調査ギルドの記録官' },
  commerce: { enemyName: '隊商狩りの傭兵団長', archetype: 'agile', relatedPerson: '流通ギルドの検分役' },
  mediation: { enemyName: '影の審問官', archetype: 'balanced', relatedPerson: '調停ギルドの立会人' },
};

// 昇格試験に失敗：貢献度を失い、貯め直せば再挑戦できる（最短でも翌日以降）。説明文を返す
function applyRankUpFailure(nextSave, mission) {
  if (!mission?.isRankUp) return [];
  const gState = nextSave.guilds?.[mission.guildId];
  if (!gState) return [];
  gState.contribution = 0;
  gState.rankUpReady = false;
  gState.rankUpAvailableDay = (nextSave.worldState?.day || 1) + 1;
  return ['昇格試験に失敗し、貢献度を失いました（貯め直せば翌日以降に再挑戦できます）'];
}

function save_storyChapterFor(saveData, guildId, rankIndex) {
  const story = saveData?.story;
  if (!story) return null;
  const ch = STORY_CHAPTERS.find((c) => c.no === story.chapter);
  if (!ch || ch.guildId !== guildId || rankTierIndex(rankIndex) !== ch.no - 1) return null;
  return isChapterOpen(saveData, ch.no) ? ch : null;
}

function buildRankUpMission(saveData, guildId) {
  const g = GUILD_META[guildId] || GUILD_META.subjugation;
  const rankIndex = saveData.guilds?.[guildId]?.rankIndex || 0;
  const nextLabel = RANK_LABELS[Math.min(RANK_LABELS.length - 1, rankIndex + 1)];
  const ex = RANKUP_EXAMINERS[guildId] || RANKUP_EXAMINERS.subjugation;
  const enemyLevel = missionEnemyLevel(rankIndex, 'rankup');
  // 今の章の指定ギルドで、章の帯からの昇格なら、この試験が章の山場になる
  const chapter = save_storyChapterFor(saveData, guildId, rankIndex);
  return {
    ...(chapter
      ? {
          storyChapterNo: chapter.no,
          storyFacts: [`この昇格試験は${chapter.label}「${chapter.title}」の山場：${chapter.climax}`],
        }
      : {}),
    id: `rankup_${guildId}_${rankIndex}`,
    guildId,
    difficulty: 'rankup',
    isRankUp: true,
    isTightDifficulty: true,
    clientName: g.master.name,
    purpose: `${g.name}の階梯「${nextLabel}」への昇格を懸けた試験。帯の最上位に並ぶ実力を示す`,
    clearCondition: `全3行程を踏破し、「${ex.enemyName}」を撃破する（失敗すると貢献度を失う）`,
    battles: 3,
    nights: 0,
    enemyName: ex.enemyName,
    archetype: ex.archetype,
    enemyLevel,
    ...missionRewards(enemyLevel, 'rankup'),
    title: chapter ? `【${chapter.label}・山場】${g.short}ギルド「${nextLabel}」昇格試験` : `【昇格試験】${g.short}ギルド「${nextLabel}」への挑戦`,
    description: `${g.master.name}が自ら課す昇格試験。通常の依頼より手強い試練が待ち受ける。`,
    steps: [
      {
        stepNumber: 1,
        name: '第1行程：試験区域への進入',
        desc: '試験官の監視のもと、罠と見張りが配された試験区域を進む。',
        checkStat: 'agi',
        relatedPerson: ex.relatedPerson,
        isFinalBossStep: false,
      },
      {
        stepNumber: 2,
        name: '第2行程：課題の突破',
        desc: 'ギルドが用意した難関を、仲間との連携で切り抜ける。',
        checkStat: 'int',
        relatedPerson: ex.relatedPerson,
        isFinalBossStep: false,
      },
      {
        stepNumber: 3,
        name: `第3行程：${ex.enemyName}との決戦`,
        desc: '昇格の可否を決める最後の相手と対峙する。',
        checkStat: 'str',
        relatedPerson: ex.enemyName,
        isFinalBossStep: true,
      },
    ],
  };
}

function buildMissionBlueprints(saveData) {
  const lv = saveData.status.level;
  const minor = saveData.worldEvents?.current?.minor || { title: '街道の警戒強化' };
  const major = saveData.worldEvents?.current?.major || { rewardMult: 1.0 };
  const mult = major.rewardMult || 1.0;

  const blueprints = [
    {
      difficulty: 'normal',
      guildId: 'subjugation',
      clientName: '街道守備隊・副官ガレン',
      purpose: '北街道の通行を脅かす灰狼の群れを掃討し、交易路の安全を取り戻す',
      clearCondition: '全2行程を踏破し、「灰狼の群れの頭目」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '灰狼の群れの頭目',
      archetype: 'agile',
      enemyLevel: lv,
      rewardYen: Math.round((5200 + lv * 1700) * mult),
      rewardExp: 32 + lv * 8,
      rewardContrib: 24,
      title: '北街道の灰狼群れ掃討任務',
      description: `${minor.title}の影響で街道へ降りてきた飢えた魔獣の群れを追い払い、荷馬車の通行安全を確保する。`,
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：街道沿いの獣道と襲撃痕の追跡',
          desc: '荷馬車の轍と狼の足跡を辿り、群れの潜伏地点を特定する。',
          checkStat: 'agi',
          relatedPerson: '街道守備隊の斥候',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：灰狼の群れの頭目との決戦',
          desc: '岩場に陣取る群れのボスを討ち取り、街道の安全を確保する。',
          checkStat: 'str',
          relatedPerson: '灰狼の群れの頭目',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'hard',
      guildId: 'subjugation',
      clientName: '鉱山組合親方・ドラン',
      purpose: '閉鎖された旧鉄鉱山の奥底に巣食う岩肌の大トカゲを駆除する',
      clearCondition: '全3行程を踏破し、「重装岩トカゲ・ベヒモス」を撃破する',
      battles: 3,
      nights: 0,
      enemyName: '重装岩トカゲ・ベヒモス',
      archetype: 'brute',
      enemyLevel: lv + 1,
      rewardYen: Math.round((8400 + lv * 2300) * mult),
      rewardExp: 46 + lv * 11,
      rewardContrib: 34,
      title: '【3連戦】廃鉄鉱山深部の魔獣巣窟制圧',
      description: '落盤の危険がある坑道を進み、採掘再開を阻む重装魔獣の巣窟を制圧する。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：崩落坑道の突破と安全確保',
          desc: '脆くなった支柱を見極めながら、地下第2層への竪坑を下る。',
          checkStat: 'vit',
          relatedPerson: '鉱山組合の案内人',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：地底湖の縄張り突破',
          desc: '暗闇に潜む幼体たちの警戒網を潜り抜け、最奥の巣穴へ迫る。',
          checkStat: 'agi',
          relatedPerson: '坑道の見張り役',
          isFinalBossStep: false,
        },
        {
          stepNumber: 3,
          name: '第3行程：重装岩トカゲ・ベヒモスとの決戦',
          desc: '硬い外皮を持つ主を打ち倒し、鉱山の安全を証明する。',
          checkStat: 'str',
          relatedPerson: '重装岩トカゲ・ベヒモス',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'normal',
      guildId: 'exploration',
      clientName: '王立古文書館・書記官ミレーユ',
      purpose: '旧王都地下水路の奥で観測された魔導反応の正体を解明する',
      clearCondition: '全2行程を踏破し、「水路の古代魔導スライム核」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '古代魔導スライム核',
      archetype: 'caster',
      enemyLevel: lv,
      rewardYen: Math.round((5600 + lv * 1800) * mult),
      rewardExp: 34 + lv * 8,
      rewardContrib: 25,
      title: '旧王都地下水路の魔導反応調査',
      description: '石造水路の奥に眠る古代の魔導装置と、それに引き寄せられた魔導生物を調査する。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：古代水門の紋章解読',
          desc: '錆びついた水門の術式を解き、封印区画への水路を開く。',
          checkStat: 'int',
          relatedPerson: '古文書館の調査助手',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：古代魔導スライム核との決戦',
          desc: '魔力を吸収して肥大化した変異体を鎮圧し、魔導石板を回収する。',
          checkStat: 'mnd',
          relatedPerson: '古代魔導スライム核',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'hard',
      guildId: 'exploration',
      clientName: '辺境測量士・オーウェン',
      purpose: '霧の渓谷に現れた古代神殿跡の内部構造を測量し遺物を持ち帰る',
      clearCondition: '全3行程を踏破し、「神殿の古代石像衛士」を撃破する',
      battles: 3,
      nights: 0,
      enemyName: '神殿の古代石像衛士',
      archetype: 'balanced',
      enemyLevel: lv + 1,
      rewardYen: Math.round((8800 + lv * 2400) * mult),
      rewardExp: 48 + lv * 11,
      rewardContrib: 35,
      title: '霧の渓谷・古代神殿跡踏破調査',
      description: '濃霧に包まれた渓谷の奥で発見された未踏神殿の罠を解除し、最深部の祭壇を調査する。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：濃霧の断崖ルートの踏破',
          desc: '視界の悪い崖道を慎重に進み、神殿の正面回廊へ到達する。',
          checkStat: 'luk',
          relatedPerson: '測量士の従者',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：回廊の古代仕掛け罠の解除',
          desc: '床板の圧力仕掛けと魔導矢の罠を見破り、祭壇の扉を開く。',
          checkStat: 'int',
          relatedPerson: '現地の案内人',
          isFinalBossStep: false,
        },
        {
          stepNumber: 3,
          name: '第3行程：神殿の古代石像衛士との決戦',
          desc: '侵入者を排除すべく起動した守護石像を打ち砕く。',
          checkStat: 'mnd',
          relatedPerson: '神殿の古代石像衛士',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'normal',
      guildId: 'commerce',
      clientName: '修道院薬草園長・シスターアンナ',
      purpose: '城塞都市の施療院へ届ける希少薬草と香辛料の輸送馬車を護衛する',
      clearCondition: '全2行程を踏破し、「街道の追いはぎ頭目」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '街道の追いはぎ頭目',
      archetype: 'agile',
      enemyLevel: lv,
      rewardYen: Math.round((6200 + lv * 1900) * mult),
      rewardExp: 34 + lv * 8,
      rewardContrib: 25,
      title: '施療院向け希少薬草隊商の護衛',
      description: '高値で取引される薬草荷馬車を狙う野盗団の襲撃を退け、無事に都市門まで送り届ける。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：林道での待ち伏せ警戒と迂回',
          desc: '倒木で塞がれた本道を避け、馬車が通れる迂回路を素早く確保する。',
          checkStat: 'luk',
          relatedPerson: '隊商の御者親方',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：街道の追いはぎ頭目との決戦',
          desc: '荷馬車に迫る野盗団の頭目を撃退し、積荷を無傷で守り抜く。',
          checkStat: 'str',
          relatedPerson: '街道の追いはぎ頭目',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'hard',
      guildId: 'commerce',
      clientName: '豪商マルコ・ヴェネツィア',
      purpose: '関税の抜け道を通る緊急物資キャラバンを護衛し期日内に納品する',
      clearCondition: '全3行程を踏破し、「雇われの黒鉄傭兵隊長」を撃破する',
      battles: 3,
      nights: 0,
      enemyName: '雇われの黒鉄傭兵隊長',
      archetype: 'brute',
      enemyLevel: lv + 1,
      rewardYen: Math.round((9200 + lv * 2500) * mult),
      rewardExp: 48 + lv * 11,
      rewardContrib: 35,
      title: '緊急物資キャラバンの峠越え護衛',
      description: '商売敵が放った妨害部隊を退け、悪天候の峠道を越えて高級織物と鉱石を届ける。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：ぬかるむ峠道の車軸整備と誘導',
          desc: '悪路で立ち往生しかけた荷馬車を引き上げ、隊列を維持する。',
          checkStat: 'vit',
          relatedPerson: 'キャラバンの護衛長',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：関所検問での交渉と書類通過',
          desc: '厳しい検問官を納得させ、足止めを受けずに峠の関所を通過する。',
          checkStat: 'mnd',
          relatedPerson: '峠の関所役人',
          isFinalBossStep: false,
        },
        {
          stepNumber: 3,
          name: '第3行程：雇われの黒鉄傭兵隊長との決戦',
          desc: '峠の出口で待ち構えていた妨害傭兵団の隊長を打ち破る。',
          checkStat: 'str',
          relatedPerson: '雇われの黒鉄傭兵隊長',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'normal',
      guildId: 'mediation',
      clientName: '匿名依頼人（封蝋の使者）',
      purpose: '対立する二大貴族間の停戦密書を運び、取引を妨害する暗殺者を排除する',
      clearCondition: '全2行程を踏破し、「闇ギルドの影刃」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '闇ギルドの影刃',
      archetype: 'agile',
      enemyLevel: lv,
      rewardYen: Math.round((6400 + lv * 1950) * mult),
      rewardExp: 35 + lv * 9,
      rewardContrib: 26,
      title: '貴族間の停戦密書運搬と密偵排除',
      description: '旧市街の礼拝堂で行われる秘密会談の安全を確保し、紛争継続を企む刺客を退ける。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：旧市街の尾行撒きと暗号確認',
          desc: '路地裏の監視の目を欺き、正規の合言葉で密書の受け渡しを行う。',
          checkStat: 'agi',
          relatedPerson: '貴族家の執事',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：闇ギルドの影刃との決戦',
          desc: '礼拝堂の屋根裏から襲いかかる暗殺者を返り討ちにする。',
          checkStat: 'luk',
          relatedPerson: '闇ギルドの影刃',
          isFinalBossStep: true,
        },
      ],
    },
    {
      difficulty: 'hard',
      guildId: 'mediation',
      clientName: '城塞都市・治安判事代理',
      purpose: '偽造通行手形を流通させる裏組織の拠点を突き止め首謀者を制圧する',
      clearCondition: '全3行程を踏破し、「仮面の裏組織幹部」を撃破する',
      battles: 3,
      nights: 0,
      enemyName: '仮面の裏組織幹部',
      archetype: 'caster',
      enemyLevel: lv + 1,
      rewardYen: Math.round((9500 + lv * 2550) * mult),
      rewardExp: 50 + lv * 12,
      rewardContrib: 36,
      title: '偽造手形シンジケートの地下アジト制圧',
      description: '表沙汰にできない治安維持の極秘任務。地下酒場の奥に隠された秘密工房を制圧する。',
      steps: [
        {
          stepNumber: 1,
          name: '第1行程：裏酒場での情報聞き込みと潜入',
          desc: '警戒心の強い情報屋から合言葉を聞き出し、地下通路へ潜り込む。',
          checkStat: 'mnd',
          relatedPerson: '裏路地の情報屋',
          isFinalBossStep: false,
        },
        {
          stepNumber: 2,
          name: '第2行程：隠蔽された偽造工房の証拠確保',
          desc: '証拠隠滅を図る見張りたちを制圧し、偽造原版を押収する。',
          checkStat: 'int',
          relatedPerson: '見張りの用心棒',
          isFinalBossStep: false,
        },
        {
          stepNumber: 3,
          name: '第3行程：仮面の裏組織幹部との決戦',
          desc: '呪術を操る組織の幹部を打ち倒し、事件を闇のうちに解決する。',
          checkStat: 'agi',
          relatedPerson: '仮面の裏組織幹部',
          isFinalBossStep: true,
        },
      ],
    },
    // ---- 易：各ギルド1件（2行程） ----
    {
      difficulty: 'easy',
      guildId: 'subjugation',
      clientName: '農村の村長・ハンス',
      purpose: '畑を荒らす大角ウサギの群れを追い払い、収穫前の作物を守る',
      clearCondition: '全2行程を踏破し、「大角ウサギの群れの主」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '大角ウサギの群れの主',
      archetype: 'agile',
      title: '郊外農村の害獣追い払い',
      description: `${minor.title}で人手が足りない農村からの、駆け出しにも向いた小さな依頼。`,
      steps: [
        { stepNumber: 1, name: '第1行程：畑の見回りと足跡の確認', desc: '荒らされた畝を調べ、群れの通り道を見つける。', checkStat: 'agi', relatedPerson: '村の見張り番', isFinalBossStep: false },
        { stepNumber: 2, name: '第2行程：大角ウサギの群れの主との対決', desc: '群れを率いる大物を退け、畑を守り抜く。', checkStat: 'str', relatedPerson: '大角ウサギの群れの主', isFinalBossStep: true },
      ],
    },
    {
      difficulty: 'easy',
      guildId: 'exploration',
      clientName: '王立古文書館の見習い司書・ミナ',
      purpose: '郊外の小さな祠に残る碑文を写し取り、古文書館へ届ける',
      clearCondition: '全2行程を踏破し、「祠に棲みついた石像の番犬」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '祠に棲みついた石像の番犬',
      archetype: 'brute',
      title: '郊外の祠の碑文写し取り',
      description: '危険の少ない小さな遺跡調査。古文書館の見習いが同行者を探している。',
      steps: [
        { stepNumber: 1, name: '第1行程：祠までの林道の踏破', desc: '苔むした林道を抜け、目印の石柱を探す。', checkStat: 'int', relatedPerson: '見習い司書ミナ', isFinalBossStep: false },
        { stepNumber: 2, name: '第2行程：祠に棲みついた石像の番犬との対決', desc: '動き出した石像を鎮め、碑文を写し取る。', checkStat: 'vit', relatedPerson: '祠に棲みついた石像の番犬', isFinalBossStep: true },
      ],
    },
    {
      difficulty: 'easy',
      guildId: 'commerce',
      clientName: '市場の薬草売り・ベルタ',
      purpose: '近隣の丘で薬草を摘む間、採取人を野良の魔物から守る',
      clearCondition: '全2行程を踏破し、「丘の毒蛇使いの小鬼」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '丘の毒蛇使いの小鬼',
      archetype: 'caster',
      title: '丘陵での薬草採取の護衛',
      description: '市場の薬草売りからの手軽な護衛依頼。日帰りで済む。',
      steps: [
        { stepNumber: 1, name: '第1行程：採取場所までの護送', desc: '採取人を連れて丘の群生地へ向かう。', checkStat: 'mnd', relatedPerson: '薬草売りベルタ', isFinalBossStep: false },
        { stepNumber: 2, name: '第2行程：丘の毒蛇使いの小鬼との対決', desc: '採取を邪魔する小鬼を追い払う。', checkStat: 'agi', relatedPerson: '丘の毒蛇使いの小鬼', isFinalBossStep: true },
      ],
    },
    {
      difficulty: 'easy',
      guildId: 'mediation',
      clientName: '下町の宿屋の女将・ローザ',
      purpose: '宿の常連客どうしの賭け事の揉め事を、穏便に収める',
      clearCondition: '全2行程を踏破し、「賭場崩れのごろつき頭」を撃破する',
      battles: 2,
      nights: 0,
      enemyName: '賭場崩れのごろつき頭',
      archetype: 'balanced',
      title: '下町宿の揉め事の仲裁',
      description: '調停ギルドの入門的な依頼。口と腕の両方が試される。',
      steps: [
        { stepNumber: 1, name: '第1行程：双方への聞き込み', desc: '揉め事の言い分を聞き、落とし所を探る。', checkStat: 'mnd', relatedPerson: '女将ローザ', isFinalBossStep: false },
        { stepNumber: 2, name: '第2行程：賭場崩れのごろつき頭との対決', desc: '話の通じない相手を力で黙らせる。', checkStat: 'str', relatedPerson: '賭場崩れのごろつき頭', isFinalBossStep: true },
      ],
    },
  ];

  // ランクと難易度で敵レベル・報酬を決め、ギルドごとに 易→標準→難 の順に並べる
  const order = { easy: 0, normal: 1, hard: 2 };
  return blueprints
    .map((bp, idx) => ({
      id: `ms_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      ...applyMissionDifficulty(bp, saveData, mult),
    }))
    .sort((x, y) => order[x.difficulty] - order[y.difficulty]);
}

// ============================================================================
// 6. セーブデータ検証・装備補正・パーティオート戦闘エンジン
// ============================================================================
function sanitizeSaveData(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 5) return null;
  if (!raw.profile || typeof raw.profile.name !== 'string') return null;
  const cloned = safeClone(raw);
  if (!cloned.tactics) {
    cloned.tactics = {
      priority: 'balanced',
      conserveRatio: 0.15,
      healThreshold: 0.55,
      retreatHpThreshold: 0.18,
    };
  }
  if (!cloned.talkHistories || typeof cloned.talkHistories !== 'object') {
    cloned.talkHistories = {};
  }
  if (cloned.escortCompanion === undefined) {
    cloned.escortCompanion = null;
  }
  if (cloned.worldState && !cloned.worldState.weather) {
    cloned.worldState.weather = rollDailyWeather();
  }
  if (!cloned.profile.stance) cloned.profile.stance = 'balanced';
  // 顔グラフィック：未設定・削除済みなら割り当て直す（画像が後から追加された場合もここで反映）
  cloned.profile.portrait = isKnownPortrait(cloned.profile.portrait)
    ? cloned.profile.portrait
    : pickPortrait(cloned.profile.gender, null);
  // 武器の区分（物理/魔法）を補い、古い魔法武器の能力値を直す
  if (cloned.equipments?.weapon) cloned.equipments.weapon = normalizeWeapon(cloned.equipments.weapon);
  cloned.inventoryEquipments = (cloned.inventoryEquipments || []).map(normalizeWeapon);
  if (!ROLE_META[cloned.profile.role]) cloned.profile.role = 'striker';
  cloned.profile.combatStyle = ROLE_SKILL_META[cloned.profile.role]?.style || 'physical';
  cloned.skills = normalizeSkillState(cloned.skills, cloned.profile.role, cloned.status?.level || 1);
  // 仲間・酒場の候補：武器がなければ役割に合った初期武器を持たせる
  const withRoleWeapon = (m) => ({
    armor: null,
    accessory: null,
    ...(m.equipments || {}),
    weapon: m.equipments?.weapon ? normalizeWeapon(m.equipments.weapon) : buildRoleStarterWeapon(m.combatRole, m.level || 1),
  });
  if (!cloned.profile.freeText) {
    cloned.profile.freeText = {
      lifeGoal: '辺境から名を上げる',
      growthStrategy: '堅実に生き延びる',
      innateTraits: '観察眼に優れる',
      specialtyAndConnections: pickRandomSpecialtyConnection(),
    };
  }
  if (!cloned.profile.freeText.specialtyAndConnections) {
    cloned.profile.freeText.specialtyAndConnections =
      '【駆け出しの観察眼】街の掲示板の傾向と旅人たちの噂話を拾い集めるのが得意';
  }
  if (Array.isArray(cloned.party)) {
    cloned.party = cloned.party.map((m) => ({
      ...m,
      stance: m.stance || 'balanced',
      portrait: ensurePortrait(m.portrait, m.gender, m.firstPerson),
      equipments: withRoleWeapon(m),
      goalContributed: m.goalContributed !== undefined ? m.goalContributed : true,
      freeText: {
        ...m.freeText,
        specialtyAndConnections: m.freeText?.specialtyAndConnections || pickRandomSpecialtyConnection(),
      },
      skills: normalizeSkillState(m.skills, m.combatRole, m.level || 1),
    }));
  }
  if (Array.isArray(cloned.tavernCandidates)) {
    cloned.tavernCandidates = cloned.tavernCandidates.map((c) => ({
      ...c,
      goalContributed: Boolean(c.goalContributed),
      portrait: ensurePortrait(c.portrait, c.gender, c.firstPerson),
      equipments: withRoleWeapon(c),
      skills: normalizeSkillState(c.skills, c.combatRole, c.level || 1),
      freeText: {
        ...c.freeText,
        specialtyAndConnections: c.freeText?.specialtyAndConnections || pickRandomSpecialtyConnection(),
      },
    }));
  }
  if (Array.isArray(cloned.npcs)) {
    cloned.npcs = cloned.npcs.map((n) => ({
      ...n,
      goalContributed: Boolean(n.goalContributed),
      freeText: {
        ...n.freeText,
        specialtyAndConnections:
          n.freeText?.specialtyAndConnections ||
          (n.id === 'npc_garick'
            ? '【王都鍛冶組合の古参顔役 ＆ 鉱山師の酒仲間】希少鉱石の産地と武器の鍛造癖を瞬時に見抜く'
            : n.id === 'npc_elena'
            ? '【王立施療院の防具納品担当 ＆ 薬草染料師の人脈】魔物の毛皮・硬鱗の加工と薬草知識に精通'
            : '【旧市街の古美術サロン主宰 ＆ 貴族令嬢の情報網】古王国の紋章鑑定と上流階級の裏事情に明るい'),
      },
    }));
  }
  // ギルドランク制への移行：1段階あたりの必要貢献度を一律にし、文字昇格の手前なら昇格試験の挑戦権を与える
  Object.values(cloned.guilds || {}).forEach((g) => {
    g.nextContrib = CONTRIB_PER_RANK;
    if (g.contribution >= CONTRIB_PER_RANK) {
      if (isTierPromotion(g.rankIndex)) {
        g.contribution = CONTRIB_PER_RANK;
        g.rankUpReady = true;
      } else {
        g.contribution = CONTRIB_PER_RANK - 1;
      }
    }
  });
  // 物語の状態がなければ、今の時点から第1章を始める
  if (!cloned.story || typeof cloned.story !== 'object') {
    cloned.story = createStoryState();
    cloned.story.chapterStartMissions = cloned.actionTracker?.missionsCompleted || 0;
  }
  cloned.story.missions = cloned.story.missions || [];
  cloned.story.npcs = cloned.story.npcs || {};
  cloned.story.flags = cloned.story.flags || {};
  cloned.story.beatsDone = cloned.story.beatsDone || {};
  cloned.story.log = cloned.story.log || [];
  // 店主の次のLvまでの経験値を新しい計算に合わせる
  (cloned.npcs || []).forEach((n) => {
    if (typeof n.craftLevel === 'number') n.nextCraftExp = craftExpToNext(n.craftLevel);
  });
  // 経験値の必要量を新しい曲線に合わせる
  if (cloned.status) {
    cloned.status.nextLevelExp = expToNextLevel(cloned.status.level);
    cloned.status.exp = Math.min(cloned.status.exp || 0, cloned.status.nextLevelExp - 1);
  }
  ['party', 'tavernCandidates'].forEach((key) => {
    (cloned[key] || []).forEach((m) => {
      m.nextLevelExp = expToNextLevel(m.level || 1);
      m.exp = Math.min(m.exp || 0, m.nextLevelExp - 1);
    });
  });
  // 掲示板：難易度のない古い依頼は作り直す（ギルドごとに 易・標準・難 の3件）
  if (
    !Array.isArray(cloned.boardMissions) ||
    cloned.boardMissions.length < 12 ||
    cloned.boardMissions.some((m) => !m.difficulty)
  ) {
    cloned.boardMissions = buildMissionBlueprints(cloned);
  }
  const loadedCare = ensureCare(cloned);
  // その日の兆候がまだなければ（読み込み直後など）、朝の兆候を出す
  if (loadedCare.signDay !== cloned.worldState.day) {
    addSigns(loadedCare, { day: cloned.worldState.day, memberIds: activeMemberIds(cloned), names: careNames(cloned), slot: 'morning', want: 2 });
  }
  return cloned;
}

// ============================================================================
// 物理/魔法の区分（武器・スキル・敵）
// 物理：筋力で攻め、相手の耐久で減る。SPを使う
// 魔法：知力で攻め、相手の精神で減る。MPを使う
// ============================================================================
const ATTACK_TYPE_META = {
  physical: {
    label: '物理',
    resource: 'sp',
    resourceLabel: 'SP',
    badge: 'bg-orange-950 border-orange-400/50 text-orange-200',
  },
  magic: {
    label: '魔法',
    resource: 'mp',
    resourceLabel: 'MP',
    badge: 'bg-violet-950 border-violet-400/50 text-violet-200',
  },
};


// 名前に杖・魔導書などを含む武器は魔法、それ以外は物理
const MAGIC_WEAPON_PATTERN = /杖|魔導書|聖典|オーブ|宝珠|ワンド/;

function getWeaponType(eq) {
  if (!eq) return 'physical'; // 素手は物理
  if (eq.weaponType === 'magic' || eq.weaponType === 'physical') return eq.weaponType;
  return MAGIC_WEAPON_PATTERN.test(eq.name || '') ? 'magic' : 'physical';
}



// 武器に区分を付け、魔法武器なのに筋力・敏捷が付いている古いデータは知力・精神に振り替える
function normalizeWeapon(eq) {
  if (!eq || eq.slot !== 'weapon') return eq;
  const weaponType = getWeaponType(eq);
  const next = { ...eq, weaponType };
  const st = { ...(eq.stats || {}) };
  if (weaponType === 'magic' && (st.str || 0) + (st.agi || 0) > 0 && !(st.int || 0)) {
    st.int = (st.int || 0) + (st.str || 0);
    st.mnd = (st.mnd || 0) + (st.agi || 0);
    st.str = 0;
    st.agi = 0;
    next.stats = st;
  }
  return next;
}

// 武器の能力値：物理は筋力・敏捷、魔法は知力・精神
function weaponStats(weaponType, power) {
  const stats = { str: 0, vit: 0, agi: 0, int: 0, mnd: 0, luk: 0 };
  if (weaponType === 'magic') {
    stats.int = Math.ceil(power * 0.6);
    stats.mnd = Math.floor(power * 0.4);
  } else {
    stats.str = Math.ceil(power * 0.6);
    stats.agi = Math.floor(power * 0.4);
  }
  return stats;
}

// 酒場の候補の能力値＝（基礎＋Lv×伸び）×役割の傾向
const CANDIDATE_STAT_BASE = 9.5;
const CANDIDATE_STAT_GROWTH = 1.5;

const STARTER_WEAPON_NAMES = { physical: 'ギルド支給の鉄剣', magic: 'ギルド支給の樫の杖' };


// 役割ごとの初期武器（酒場の仲間用）
const ROLE_STARTER_WEAPON = {
  tank: { weaponType: 'physical', name: '使い込まれた戦槌' },
  striker: { weaponType: 'physical', name: '鋼の長剣' },
  scout: { weaponType: 'physical', name: '狩人の短弓' },
  caster: { weaponType: 'magic', name: '見習いの魔導杖' },
  healer: { weaponType: 'magic', name: '祈りの錫杖' },
  enchanter: { weaponType: 'magic', name: '詠唱の短杖' },
};

function buildStarterWeapon(weaponType, level = 1, name = null) {
  const power = 4 + Math.floor(level * 0.8);
  return {
    uid: `eq_start_w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: name || STARTER_WEAPON_NAMES[weaponType] || STARTER_WEAPON_NAMES.physical,
    slot: 'weapon',
    weaponType,
    rarity: 'common',
    enhanceLevel: 0,
    enhanceBonusRatio: 0,
    stats: weaponStats(weaponType, power),
    passive: null,
    baseValue: 1500,
  };
}

function buildRoleStarterWeapon(role, level = 1) {
  const def = ROLE_STARTER_WEAPON[role] || ROLE_STARTER_WEAPON.striker;
  return buildStarterWeapon(def.weaponType, level, def.name);
}

// 敵のタイプ：能力値の傾向と攻撃の区分（magicRate＝魔法攻撃を使う確率）
const ENEMY_ARCHETYPE_META = {
  balanced: {
    label: '均衡型',
    weights: { str: 1.0, vit: 1.0, agi: 1.0, int: 1.0, mnd: 1.0, luk: 1.0 },
    magicRate: 0.3,
    attackLabel: '物理主体（時々魔法）',
    weakness: null,
    hint: '目立った弱点はない',
  },
  brute: {
    label: '剛力型',
    weights: { str: 1.2, vit: 1.3, agi: 0.85, int: 0.6, mnd: 0.65, luk: 0.8 },
    magicRate: 0,
    attackLabel: '物理',
    weakness: 'magic',
    hint: '耐久が高く物理に強いが、魔法が効きやすい',
  },
  agile: {
    label: '俊敏型',
    weights: { str: 1.05, vit: 0.9, agi: 1.45, int: 0.7, mnd: 0.85, luk: 1.1 },
    magicRate: 0,
    attackLabel: '物理',
    weakness: null,
    hint: '素早く、攻撃が当たりにくい',
  },
  caster: {
    label: '魔導型',
    weights: { str: 0.6, vit: 0.7, agi: 0.95, int: 1.2, mnd: 1.3, luk: 1.0 },
    magicRate: 0.75,
    attackLabel: '魔法',
    weakness: 'physical',
    hint: '精神が高く魔法に強いが、物理が効きやすい',
  },
};

// 敵の攻撃力＝筋力（知力）×係数、敵の守り＝耐久（精神）×係数
const ENEMY_POWER_FACTOR = 1.8;


// 人数で緩くならないよう、敵は推奨4人パーティ基準で作る
// 敵の速さの倍率 [通常戦, ボス戦]（従来の1ターンの行動回数）、全体攻撃を使う確率
const ENEMY_ACTIONS = { easy: [1, 1], normal: [1, 2], hard: [2, 2], rankup: [2, 2] };
const ENEMY_AOE_RATE = { easy: 0.1, normal: 0.15, hard: 0.2, rankup: 0.25 };
const ENEMY_AOE_BOSS_BONUS = 0.1;
// 敵の素早さが行動順に効く度合い（0＝パーティと同じ速さ×行動回数、1＝敵の敏捷そのまま）
const ENEMY_SPEED_AGI_WEIGHT = 0.3;
// 敵HP（1人相手の値）と、仲間1人あたりの上乗せ割合。敵は常に推奨4人パーティ（STANDARD_PARTY_SIZE）として計算する
const ENEMY_HP_BASE = 40;
const ENEMY_HP_GROWTH = 27;
const ENEMY_HP_PARTY_SCALE = 1.0;
const ENEMY_DEF_FACTOR = 0.35;
// 敵の能力値＝基礎＋Lv×伸び。推奨レベルの冒険者（装備込み）の伸びに合わせる
const ENEMY_STAT_BASE = 7.5;
const ENEMY_STAT_GROWTH = 2.82;

// 依頼書に出す標的のタイプと弱点のヒント
function EnemyHint({ mission }) {
  const meta = ENEMY_ARCHETYPE_META[mission.archetype] || ENEMY_ARCHETYPE_META.balanced;
  return (
    <div className="text-[10px] text-slate-400 flex items-center gap-1 flex-wrap">
      <span>標的：{mission.enemyName || '不明'}（{meta.label}・攻撃：{meta.attackLabel}）</span>
      {meta.weakness && (
        <span className={`px-1.5 py-0.5 rounded border font-extrabold ${ATTACK_TYPE_META[meta.weakness].badge}`}>
          弱点：{ATTACK_TYPE_META[meta.weakness].label}
        </span>
      )}
      <span className="text-slate-500">— {meta.hint}</span>
    </div>
  );
}

function buildEnemyAttributes(level, archetype) {
  const meta = ENEMY_ARCHETYPE_META[archetype] || ENEMY_ARCHETYPE_META.balanced;
  const base = ENEMY_STAT_BASE + level * ENEMY_STAT_GROWTH;
  const attr = {};
  Object.keys(STAT_META).forEach((k) => {
    attr[k] = Math.max(1, Math.round(base * (meta.weights[k] || 1)));
  });
  return attr;
}

function getEffectiveAttributes(saveData) {
  const base = { ...(saveData?.status?.attributes || { str: 10, vit: 10, agi: 10, int: 10, mnd: 10, luk: 10 }) };
  const eqs = saveData?.equipments || {};
  ['weapon', 'armor', 'accessory'].forEach((slot) => {
    const eq = eqs[slot];
    if (!eq) return;
    const mult = 1 + (eq.enhanceBonusRatio || (eq.enhanceLevel || 0) * 0.12);
    Object.keys(STAT_META).forEach((k) => {
      base[k] += Math.round((eq.stats?.[k] || 0) * mult);
    });
  });

  const pStats = passiveBonuses(saveData?.skills).stats;
  Object.keys(pStats).forEach((k) => (base[k] += pStats[k]));

  const dailyBuff = saveData?.worldState?.activeDailyBuff;
  if (dailyBuff === 'royal_grace') {
    Object.keys(STAT_META).forEach((k) => {
      base[k] = Math.round(base[k] * 1.06);
    });
  }
  return base;
}

function getMemberEffectiveAttributes(member) {
  const base = { ...(member.attributes || { str: 10, vit: 10, agi: 10, int: 10, mnd: 10, luk: 10 }) };
  ['weapon', 'armor', 'accessory'].forEach((slot) => {
    const eq = member.equipments?.[slot];
    if (!eq) return;
    const mult = 1 + (eq.enhanceBonusRatio || (eq.enhanceLevel || 0) * 0.12);
    Object.keys(STAT_META).forEach((k) => {
      base[k] += Math.round((eq.stats?.[k] || 0) * mult);
    });
  });
  const pStats = passiveBonuses(member.skills).stats;
  Object.keys(pStats).forEach((k) => (base[k] += pStats[k]));
  return base;
}


function pickUniqueLine(pool, lastUsedMap, key) {
  if (!Array.isArray(pool) || pool.length === 0) return '';
  if (pool.length === 1) return pool[0];
  const prev = lastUsedMap[key];
  const filtered = pool.filter((item) => item !== prev);
  const chosen = filtered[Math.floor(Math.random() * filtered.length)];
  lastUsedMap[key] = chosen;
  return chosen;
}

function buildAllyAttackDialogue(unit, skill, isCrit, lastUsedMap) {
  const fp = unit.firstPerson || (unit.gender === 'male' ? '俺' : '私');
  const role = unit.isPlayer ? 'player' : unit.combatRole || 'striker';

  if (isCrit) {
    const critLines = [
      `手応えあり！ 芯を捉えたぞ！`,
      `見切った！ そこが急所だっ！`,
      `会心の一撃だ、吹き飛びなっ！`,
      `この一撃で流れを掴む……はぁぁっ！`,
      `甘いぞ！ 防御の隙間は見えていた！`,
      `よし、完璧なタイミングだ！`,
      `容赦はしない……これで決めるっ！`,
      `狙い通り！ 一気に押し切るぞ！`,
    ];
    return pickUniqueLine(critLines, lastUsedMap, `${unit.id}_crit`);
  }

  if (skill) {
    if (skill.category === 'magic') {
      const magicLines = [
        `魔力よ集え……《${skill.name}》！ 貫けっ！`,
        `術式展開！ この一撃で焼き払う！`,
        `逃がさないよ、魔導の奔流をくらえっ！`,
        `集中しろ、${fp}の魔力を今ここに解き放つ！`,
        `距離は十分……《${skill.name}》で仕留める！`,
        `星辰の輝きよ、敵を討つ刃となれ！`,
        `詠唱完了！ まとめて吹き飛ばしてやるっ！`,
        `隙だらけだよ、そのまま受け止めな！`,
      ];
      return pickUniqueLine(magicLines, lastUsedMap, `${unit.id}_mag`);
    }

    const skillLinesByRole = {
      tank: [
        `前線は${fp}が支える！ 吹き飛びなっ！`,
        `重い一撃をくれてやる、覚悟しろ！`,
        `仲間には指一本触れさせん……はぁっ！`,
        `鉄壁の構えからの反撃だ、受け止めろ！`,
      ],
      scout: [
        `死角からいただくよ……そこだっ！`,
        `動きが読めたよ、急所を射抜く！`,
        `風より速く駆け抜ける……くらえっ！`,
        `隙を見せたのが運の尽きだね！`,
      ],
      healer: [
        `邪悪なる気配よ、聖光に還りなさい！`,
        `迷いはありません……今、打ち払います！`,
        `みんなを守るためにも、${fp}が道を拓きます！`,
        `祈りと共に放つ一撃、受けなさい！`,
      ],
    };

    const commonSkillLines = [
      `先手必勝！ これでもくらえっ！`,
      `隙ありだ！ 《${skill.name}》で切り裂く！`,
      `この技で一気に畳み掛けるぞっ！`,
      `踏み込みは十分……はぁぁっ！`,
      `呼吸は整った、${fp}の全力を受けろ！`,
      `ここが勝負どころだ、押し切るぞ！`,
      `見切れるものなら見切ってみろっ！`,
      `鋭く、深く……この一閃で仕留める！`,
      ...(skillLinesByRole[role] || []),
    ];
    return pickUniqueLine(commonSkillLines, lastUsedMap, `${unit.id}_skill`);
  }

  const basicLines = [
    `やってやるぜ！`,
    `そこだっ！`,
    `はぁっ！ 隙ありだ！`,
    `まだまだ攻め手は緩めないぞ！`,
    `この一撃で牽制する！`,
    `動きが鈍いぞ、くらえっ！`,
    `落ち着いていこう、次は${fp}の番だ！`,
    `手加減はなしだ、行くぞっ！`,
    `好機は見逃さない！`,
    `正面から打ち破ってやる！`,
  ];
  return pickUniqueLine(basicLines, lastUsedMap, `${unit.id}_basic`);
}

function buildAllySupportDialogue(unit, targetUnit, skill, lastUsedMap) {
  const fp = unit.firstPerson || '私';
  const isSelf = unit.id === targetUnit.id;
  if (isSelf) {
    const selfLines = [
      `呼吸を整えて……まだ倒れるわけにはいかない！`,
      `傷は浅い、${fp}自身で立て直す！`,
      `ふぅ……これでまだ前線を維持できるぞ！`,
      `焦るな、まずは自分の傷を癒やす！`,
    ];
    return pickUniqueLine(selfLines, lastUsedMap, `${unit.id}_selfheal`);
  }
  const allyHealLines = [
    `${targetUnit.name}、今すぐ癒やす！ 持ちこたえて！`,
    `傷は${fp}が塞ぐよ、前線を頼んだ！`,
    `聖なる光よ、${targetUnit.name}に活力を！`,
    `無理は禁物だよ、${targetUnit.name}！ これで楽になるはず！`,
    `後ろは任せて！ すぐに態勢を立て直そう！`,
  ];
  return pickUniqueLine(allyHealLines, lastUsedMap, `${unit.id}_allyheal`);
}

function buildAllyEvadeDialogue(unit, lastUsedMap) {
  const fp = unit.firstPerson || '俺';
  const evadeLines = [
    `くっ！ 危ないところだった！`,
    `遅いっ、その軌道は見切っている！`,
    `ふぅ、紙一重だったな……！`,
    `そんな大振り、${fp}に当たるものか！`,
    `危なっ……！ 次はこっちの番だ！`,
    `読めていたぞ！ 空振りに終わったな！`,
    `ほらよ、かすりもしないぜ！`,
    `冷静に捌けばどうということはない！`,
    `うわっ、冷や汗が出た……でも無傷だ！`,
    `見切りは十分、反撃の隙をもらったぞ！`,
  ];
  return pickUniqueLine(evadeLines, lastUsedMap, `${unit.id}_evade`);
}

function buildAllyHitDialogue(unit, lastUsedMap) {
  const fp = unit.firstPerson || '俺';
  const hitLines = [
    `ぐっ……やりおるな！`,
    `くそっ、重たい一撃だ……だがまだ戦える！`,
    `いたた……少し油断したか！`,
    `ちっ、掠めたか……${fp}はまだ倒れんぞ！`,
    `くっ……この程度で膝はつかない！`,
    `ぐはっ……なかなか骨のある奴だ！`,
  ];
  return pickUniqueLine(hitLines, lastUsedMap, `${unit.id}_hit`);
}

function buildCompanionCommentDialogue(commenter, subjectUnit, situation, lastUsedMap) {
  const tName = subjectUnit.name;
  if (situation === 'ally_hurt') {
    const hurtComments = [
      `${tName}！ 大丈夫！？ 無理はしないで！`,
      `おい${tName}、しっかりしろ！ まだ倒れるなよ！`,
      `${tName}、傷は深いか！？ いつでも援護に回るぞ！`,
      `くっ、${tName}が狙われたか！ 持ちこたえてくれ！`,
      `${tName}！ 呼吸を整えて、後ろは任せてくれ！`,
      `大丈夫か${tName}！？ すぐに体勢を立て直そう！`,
      `${tName}、深追いは禁物だ！ 様子を見よう！`,
    ];
    return pickUniqueLine(hurtComments, lastUsedMap, `${commenter.id}_comment_hurt`);
  }
  const cheerComments = [
    `すごいよ${tName}！ 今の完璧だった！`,
    `ナイスだ${tName}！ その調子で押し切ろう！`,
    `見事な一撃だ、${tName}！ 流れはこっちにあるぞ！`,
    `さすがだね${tName}、頼りになるよ！`,
    `いいぞ${tName}！ 敵が怯んでいる、畳み掛けよう！`,
  ];
  return pickUniqueLine(cheerComments, lastUsedMap, `${commenter.id}_comment_cheer`);
}

function buildEnemyDialogue(enemy, useMagic, lastUsedMap) {
  const eName = enemy.name || '魔獣';
  const isHumanoid = /頭目|隊長|剣士|幹部|影刃|傭兵|暗殺|追っ手/.test(eName);
  const isConstructOrUndead = /石像|人形|スライム|怨霊/.test(eName);

  if (isHumanoid) {
    const humanLines = useMagic
      ? [
          `呪いの術式を味わうがいい……消え失せろ！`,
          `愚かな冒険者め、魔導の業火に焼かれろ！`,
          `貴様らの命運もここまでだ……ハハハッ！`,
        ]
      : [
          `小癪な連中め、まとめて叩き斬ってくれる！`,
          `そこをどけっ！ 俺たちの邪魔をするな！`,
          `ふん、いい度胸だがここまでだ！`,
          `くらえっ、容赦はしねぇぞ！`,
          `甘いんだよ、その程度の構えではな！`,
        ];
    return pickUniqueLine(humanLines, lastUsedMap, `enemy_human`);
  }

  if (isConstructOrUndead) {
    const constructLines = [
      `侵入者……排除スル……！`,
      `……オオォォォ……！`,
      `魔力充填……標的ヲ粉砕スル……！`,
      `立ち去れ……ここより先は禁域だ……！`,
    ];
    return pickUniqueLine(constructLines, lastUsedMap, `enemy_construct`);
  }

  const beastLines = useMagic
    ? [
        `グオオオォォッ！！（魔力の奔流が渦巻く！）`,
        `ギシャァァァッ！！`,
        `グルルル……ガァァァッ！！`,
      ]
    : [
        `グオー！`,
        `ゲギャギャ！`,
        `グルルル……ガァッ！`,
        `ギシャァッ！`,
        `ズオオオッ！`,
        `ガウゥゥッ！`,
      ];
  return pickUniqueLine(beastLines, lastUsedMap, `enemy_beast`);
}

// パーティオート戦闘シミュレーション（非戦闘同行者は戦闘に参加しない・チャットイベント同時生成）

// ランダムドロップ装備生成
function generateRandomDroppedEquipment(level, isBoss = false) {
  const slots = ['weapon', 'armor', 'accessory'];
  const slot = pickRandom(slots);
  const roll = Math.random() + (isBoss ? 0.18 : 0);
  let rarity = 'common';
  if (roll > 0.96) rarity = 'legendary';
  else if (roll > 0.86) rarity = 'epic';
  else if (roll > 0.68) rarity = 'rare';
  else if (roll > 0.4) rarity = 'uncommon';

  const rMeta = EQUIPMENT_RARITY_META[rarity];
  const power = Math.max(2, Math.round((3 + level * 1.9) * rMeta.mult * (0.9 + Math.random() * 0.25)));
  let stats = { str: 0, vit: 0, agi: 0, int: 0, mnd: 0, luk: 0 };
  const weaponType = slot === 'weapon' ? (Math.random() < 0.5 ? 'magic' : 'physical') : null;

  if (slot === 'weapon') {
    stats = weaponStats(weaponType, power);
  } else if (slot === 'armor') {
    stats.vit = Math.ceil(power * 0.6);
    stats.mnd = Math.floor(power * 0.4);
  } else {
    stats.luk = Math.ceil(power * 0.5);
    stats.int = Math.floor(power * 0.5);
  }

  const prefixes = ['古王国の', '深淵の', '疾風の', '銀狼の', '星詠みの', '竜脈の', '紅蓮の'];
  const namesBySlot = {
    weapon: weaponType === 'magic' ? ['魔導杖', '魔導書', '錫杖', '宝珠'] : ['戦剣', '細剣', '短槍', '戦斧'],
    armor: ['胸当て', '旅マント', '鎖帷子', '法衣', '革鎧'],
    accessory: ['腕輪', '指輪', '護符', '首飾り', '聖印'],
  };

  return {
    uid: `eq_drop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${pickRandom(prefixes)}${pickRandom(namesBySlot[slot])}`,
    slot,
    ...(weaponType ? { weaponType } : {}),
    rarity,
    enhanceLevel: 0,
    enhanceBonusRatio: 0,
    stats,
    passive: rarity !== 'common' ? { type: 'drop_grace', label: `${rMeta.label}の魔力加護` } : null,
    baseValue: Math.round((1400 + level * 600) * rMeta.mult),
  };
}

// ============================================================================
// 7. 豊かなセリフ生成エンジン（ギルド長・仲間・職人・戦記描写）
// ============================================================================
function buildFallbackBattleNarrative(saveData, missionTitle, combats, allWon) {
  if (!Array.isArray(combats) || combats.length === 0) {
    return `${saveData.profile.name}たちは危険な戦火を巧みにやり過ごし、無駄な血を流すことなく任務を遂行した。`;
  }
  const pName = saveData.profile.name;
  const partyNames = (saveData.party || []).map((m) => m.name);
  const membersText = partyNames.length > 0 ? `${pName}と${partyNames.join('・')}` : `${pName}`;
  const lastCombat = combats[combats.length - 1];
  const moments = combats.flatMap((c) => c.keyMoments || []).slice(0, 3);
  const momentSentence =
    moments.length > 0
      ? `激闘の中では${moments.join('、さらに')}といった息を呑む攻防が繰り広げられた。`
      : `鋭い剣戟と魔導の閃光が交錯し、一歩も引かぬ死闘が続いた。`;

  if (lastCombat.outcome === 'defeat') {
    return `「${missionTitle}」のさなか、${membersText}は強敵「${lastCombat.enemyName}」の猛攻の前に追い詰められた。${momentSentence}しかし敵の圧倒的な力の前に防戦を強いられ、ついに力尽きて意識を手放すこととなった……。`;
  }
  if (lastCombat.outcome === 'retreat') {
    return `「${missionTitle}」の途上で「${lastCombat.enemyName}」と干戈を交えた${membersText}は、戦況の悪化を見極めて冷静に撤退を選択した。${momentSentence}深手を負う前に殿を務めながら戦線を離脱し、命を繋いで街へと帰還した。`;
  }
  return `${allWon ? '全行程を戦い抜いた' : ''}「${missionTitle}」において、${membersText}は立ち塞がる「${lastCombat.enemyName}」と激突した。${momentSentence}最後は呼吸を合わせた渾身の一撃が敵の守りを貫き、戦場に静寂と勝利をもたらした。`;
}

// ============================================================================
// 8. メインアプリケーションコンポーネント
// ============================================================================
// ============================================================================
// カウントタイムバトル（画面）。計算は battle_engine.js、仕様は design/battle_spec.md
// ============================================================================
const SKILL_DEFS = Object.fromEntries(SKILL_DATA.skills.map((sk) => [sk.id, sk]));

// ---------------------------------------------------------------------------
// スキルツリー：職種ごとの系統。レベルアップでポイントを得て、下位から順に覚える。覚えたスキルはポイントでLvを上げる
// 状態の形：{ points, learned: { スキルID: Lv }, equippedActiveIds: [], equippedPassiveIds: [] }
const SKILL_RULES = {
  pointsPerLevel: 1,
  startPoints: 1,
  levelUpCost: 1,
  maxLevel: 5,
  activeSlots: 4,
  passiveSlots: 2,
  ...SKILL_DATA.rules,
};
const ROLE_SKILL_META = Object.fromEntries(SKILL_DATA.roles.map((r) => [r.id, r]));

function roleSkillDefs(role) {
  return SKILL_DATA.skills.filter((sk) => sk.role === role);
}

// そのスキルを今覚えられるか・Lvを上げられるか
function skillLearnStatus(state, def, charLevel) {
  const lv = state.learned[def.id] || 0;
  const maxLv = def.maxLevel || SKILL_RULES.maxLevel;
  if (lv > 0) {
    if (lv >= maxLv) return { lv, canLevel: false, reason: '最大Lv' };
    const cost = SKILL_RULES.levelUpCost;
    return { lv, canLevel: state.points >= cost, cost, reason: state.points >= cost ? '' : 'ポイント不足' };
  }
  if (def.requires && !state.learned[def.requires]) return { lv: 0, visible: false, canLearn: false, reason: '前のスキルが必要' };
  if (charLevel < (def.reqLevel || 1)) return { lv: 0, visible: true, canLearn: false, cost: def.learnCost, reason: `Lv${def.reqLevel}で習得可` };
  const ok = state.points >= (def.learnCost || 1);
  return { lv: 0, visible: true, canLearn: ok, cost: def.learnCost || 1, reason: ok ? '' : 'ポイント不足' };
}

// 覚える／Lvを上げる（state を直接書き換える）。新しく覚えたスキルは空き枠があれば自動で装備
function learnOrLevelSkill(state, def, charLevel) {
  const st = skillLearnStatus(state, def, charLevel);
  if (st.lv > 0) {
    if (!st.canLevel) return false;
    state.points -= st.cost;
    state.learned[def.id] = st.lv + 1;
    return true;
  }
  if (!st.canLearn) return false;
  state.points -= st.cost;
  state.learned[def.id] = 1;
  const key = def.kind === 'passive' ? 'equippedPassiveIds' : 'equippedActiveIds';
  const slots = def.kind === 'passive' ? SKILL_RULES.passiveSlots : SKILL_RULES.activeSlots;
  // 空き枠があれば装備。枠が埋まっていて同じ系統の下位スキルを装備していれば入れ替える
  const lowerIdx = state[key].indexOf(def.requires);
  if (state[key].length < slots) state[key].push(def.id);
  else if (lowerIdx >= 0) state[key][lowerIdx] = def.id;
  return true;
}

// おまかせ：上の段の新しいスキルを優先して覚え、残りは装備中のスキルのLv上げに使う
function autoSpendSkillPoints(state, role, charLevel) {
  const defs = roleSkillDefs(role);
  for (let guard = 0; guard < 200 && state.points > 0; guard++) {
    const learnable = defs
      .filter((d) => skillLearnStatus(state, d, charLevel).canLearn)
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'active' ? -1 : 1) || b.tier - a.tier);
    if (learnable.length && learnOrLevelSkill(state, learnable[0], charLevel)) continue;
    const equipped = [...state.equippedActiveIds, ...state.equippedPassiveIds]
      .map((id) => SKILL_DEFS[id])
      .filter((d) => d && skillLearnStatus(state, d, charLevel).canLevel)
      .sort((a, b) => (state.learned[a.id] || 0) - (state.learned[b.id] || 0));
    if (equipped.length && learnOrLevelSkill(state, equipped[0], charLevel)) continue;
    break;
  }
  return state;
}

// 職種のはじめのスキルを覚えた状態を作る。level>1 ならその分のポイントも持たせる（autoSpend で自動で振る）
function createSkillState(role, level = 1, { autoSpend = false } = {}) {
  const starters = roleSkillDefs(role).filter((d) => d.starter);
  const state = {
    points: SKILL_RULES.startPoints + Math.max(0, level - 1) * SKILL_RULES.pointsPerLevel,
    learned: Object.fromEntries(starters.map((d) => [d.id, 1])),
    equippedActiveIds: starters.filter((d) => d.kind === 'active').map((d) => d.id).slice(0, SKILL_RULES.activeSlots),
    equippedPassiveIds: starters.filter((d) => d.kind === 'passive').map((d) => d.id).slice(0, SKILL_RULES.passiveSlots),
  };
  return autoSpend ? autoSpendSkillPoints(state, role, level) : state;
}

// 読み込んだスキルの状態を確かめる（壊れていれば作り直す）
function normalizeSkillState(state, role, level) {
  if (!state || typeof state !== 'object' || !state.learned || typeof state.learned !== 'object') {
    return createSkillState(role || 'striker', level || 1, { autoSpend: true });
  }
  const learned = Object.fromEntries(Object.entries(state.learned).filter(([id, lv]) => SKILL_DEFS[id] && lv > 0));
  const keep = (ids, kind, max) => (Array.isArray(ids) ? ids : []).filter((id) => learned[id] && SKILL_DEFS[id].kind === kind).slice(0, max);
  return {
    points: Math.max(0, Number(state.points) || 0),
    learned,
    equippedActiveIds: keep(state.equippedActiveIds, 'active', SKILL_RULES.activeSlots),
    equippedPassiveIds: keep(state.equippedPassiveIds, 'passive', SKILL_RULES.passiveSlots),
  };
}

// 装備中のアクティブスキル（戦闘で使う形）
function equippedBattleSkills(state) {
  if (!state) return [];
  return (state.equippedActiveIds || []).map((id) => battleSkill(id, state.learned?.[id] || 1)).filter(Boolean);
}

// 装備中のパッシブの効果の合計
function passiveBonuses(state) {
  const out = { stats: {}, maxHpPct: 0, crit: 0, heal: 0, duration: 0 };
  if (!state || !state.learned) return out;
  for (const id of state.equippedPassiveIds || []) {
    const def = SKILL_DEFS[id];
    if (!def) continue;
    const val = skillAmount({ ...def, level: state.learned[id] || 1 });
    if (def.effect === 'p_stats') (def.stats || []).forEach((k) => (out.stats[k] = (out.stats[k] || 0) + Math.round(val)));
    else if (def.effect === 'p_maxhp') out.maxHpPct += val;
    else if (def.effect === 'p_crit') out.crit += val;
    else if (def.effect === 'p_heal') out.heal += val;
    else if (def.effect === 'p_duration') out.duration += Math.round(val);
  }
  return out;
}

const STAT_SHORT = { str: '筋力', vit: '耐久', agi: '敏捷', int: '知力', mnd: '精神', luk: '幸運' };

// パッシブの効き目を短く
function passiveEffectSummary(def, level) {
  const v = Math.round(skillAmount({ ...def, level }));
  if (def.effect === 'p_stats') return `${(def.stats || []).map((k) => STAT_SHORT[k]).join('・')} +${v}`;
  if (def.effect === 'p_maxhp') return `最大HP +${v}%`;
  if (def.effect === 'p_crit') return `会心率 +${v}%`;
  if (def.effect === 'p_heal') return `回復量 +${v}%`;
  if (def.effect === 'p_duration') return `強化・弱体の続く回数 +${v}`;
  return def.desc;
}

function skillSummaryAt(def, level) {
  return def.kind === 'passive' ? passiveEffectSummary(def, level) : skillEffectSummary({ ...def, level });
}

// 編成・人物 → スキル：職種の系統ごとに、覚える・Lvを上げる・装備する
function SkillTreePanel({ state, role, level, weaponType, onChange }) {
  const roleMeta = ROLE_SKILL_META[role] || { label: '冒険者' };
  const defs = roleSkillDefs(role);
  const lines = [];
  defs.forEach((d) => {
    let g = lines.find((x) => x.name === d.line && x.kind === d.kind);
    if (!g) lines.push((g = { name: d.line, kind: d.kind, defs: [] }));
    g.defs.push(d);
  });
  lines.forEach((g) => g.defs.sort((a, b) => a.tier - b.tier));
  const update = (fn) => {
    const next = JSON.parse(JSON.stringify(state));
    if (fn(next) !== false) onChange(next);
  };
  const toggleEquip = (def) =>
    update((st) => {
      const key = def.kind === 'passive' ? 'equippedPassiveIds' : 'equippedActiveIds';
      const slots = def.kind === 'passive' ? SKILL_RULES.passiveSlots : SKILL_RULES.activeSlots;
      if (st[key].includes(def.id)) st[key] = st[key].filter((id) => id !== def.id);
      else if (st[key].length < slots) st[key].push(def.id);
      else return false;
      return true;
    });

  const activeCount = state.equippedActiveIds.length;
  const passiveCount = state.equippedPassiveIds.length;

  return (
    <div className="space-y-3 text-xs">
      <section className="bg-slate-900 border border-amber-700/40 rounded-2xl p-3 space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="font-extrabold text-amber-200 text-sm">{roleMeta.label}のスキル</div>
            <div className="text-[10px] text-slate-400">
              装備中：アクティブ {activeCount}/{SKILL_RULES.activeSlots}・パッシブ {passiveCount}/{SKILL_RULES.passiveSlots}
            </div>
          </div>
          <div className="text-center px-3 py-1 rounded-xl bg-amber-950 border border-amber-500/60">
            <div className="text-[9px] text-amber-300">スキルポイント</div>
            <div className="text-lg font-black text-amber-100 leading-none">{state.points}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <p className="flex-1 text-[10px] text-slate-400 leading-snug">
            レベルが上がるとポイントが{SKILL_RULES.pointsPerLevel}増えます。下のスキルを覚えると、同じ系統の上のスキルが現れます。
          </p>
          <button
            type="button"
            disabled={state.points <= 0}
            onClick={() => update((st) => autoSpendSkillPoints(st, role, level) && true)}
            className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-[11px] font-extrabold text-slate-100 disabled:opacity-40 shrink-0"
          >
            おまかせで振る
          </button>
        </div>
      </section>

      {lines.map((g) => (
        <section key={`${g.kind}_${g.name}`} className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
          <h3 className={`font-extrabold ${g.kind === 'passive' ? 'text-emerald-200' : 'text-amber-200'}`}>
            {g.name}の系統
            <span className="ml-1 text-[10px] text-slate-400 font-bold">{g.kind === 'passive' ? 'パッシブ' : 'アクティブ'}</span>
          </h3>
          {g.defs.map((def) => {
            const st = skillLearnStatus(state, def, level);
            const lv = st.lv;
            if (lv === 0 && st.visible === false) {
              const prev = SKILL_DEFS[def.requires];
              return (
                <div key={def.id} className="rounded-xl border border-dashed border-slate-700 px-3 py-2 text-[10px] text-slate-500">
                  🔒 {def.tier}段目：《{prev ? prev.name : '前のスキル'}》を覚えると現れます
                </div>
              );
            }
            const key = def.kind === 'passive' ? 'equippedPassiveIds' : 'equippedActiveIds';
            const slots = def.kind === 'passive' ? SKILL_RULES.passiveSlots : SKILL_RULES.activeSlots;
            const equipped = state[key].includes(def.id);
            const full = !equipped && state[key].length >= slots;
            const mismatch =
              lv > 0 && def.kind === 'active' && isOffensiveSkill(def) && (def.resource === 'mp' ? 'magic' : 'physical') !== weaponType;
            const maxLv = def.maxLevel || SKILL_RULES.maxLevel;
            return (
              <div
                key={def.id}
                className={`rounded-xl border p-2.5 space-y-1 ${
                  equipped ? (def.kind === 'passive' ? 'border-emerald-500/60 bg-emerald-950/20' : 'border-amber-400/60 bg-amber-950/20') : lv > 0 ? 'border-slate-700 bg-slate-950' : 'border-slate-800 bg-slate-950/50'
                }`}
              >
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`font-extrabold ${lv > 0 ? 'text-slate-100' : 'text-slate-400'}`}>{def.name}</span>
                  <span className="text-[10px] font-bold text-slate-400">{lv > 0 ? `Lv${lv}/${maxLv}` : '未習得'}</span>
                  {def.kind === 'active' && (
                    <span className={`text-[10px] font-bold ${def.resource === 'mp' ? 'text-sky-300' : 'text-amber-300'}`}>
                      {def.resource === 'mp' ? 'MP' : 'SP'} {def.cost}
                    </span>
                  )}
                  {mismatch && (
                    <span className="px-1.5 py-0.5 rounded border border-rose-500/50 bg-rose-950 text-rose-200 text-[9px] font-extrabold">
                      今の武器では使えない
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-emerald-200/90">
                  {skillSummaryAt(def, Math.max(1, lv))}
                  {lv > 0 && lv < maxLv && <span className="text-slate-400">　→ 次のLv：{skillSummaryAt(def, lv + 1)}</span>}
                </div>
                <p className="text-[10px] text-slate-400 leading-snug">{def.desc}</p>
                <div className="flex items-center gap-1.5 pt-0.5">
                  {lv === 0 ? (
                    <button
                      type="button"
                      disabled={!st.canLearn}
                      onClick={() => update((s2) => learnOrLevelSkill(s2, def, level))}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 text-slate-950 text-[10px] font-extrabold disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      覚える（{st.cost}ポイント）
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!st.canLevel}
                        onClick={() => update((s2) => learnOrLevelSkill(s2, def, level))}
                        className="px-2.5 py-1 rounded-lg bg-amber-700 text-slate-50 text-[10px] font-extrabold disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        {lv >= maxLv ? '最大Lv' : `Lvを上げる（${st.cost}ポイント）`}
                      </button>
                      <button
                        type="button"
                        disabled={full}
                        onClick={() => toggleEquip(def)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${
                          equipped
                            ? def.kind === 'passive'
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-200 disabled:opacity-40'
                        }`}
                      >
                        {equipped ? '装備中（外す）' : full ? '枠がいっぱい' : '装備する'}
                      </button>
                    </>
                  )}
                  {lv === 0 && !st.canLearn && st.reason && <span className="text-[10px] text-slate-500">{st.reason}</span>}
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

// スキル表の定義＋スキルLv → 戦闘で使う形（セリフ用に物理／魔法／支援の区分も付ける）
function battleSkill(id, level = 1) {
  const def = SKILL_DEFS[id];
  if (!def) return null;
  const category = isOffensiveSkill(def) ? (def.resource === 'mp' ? 'magic' : 'physical') : 'support';
  return { ...def, level, category };
}

const SKILL_EFFECT_LABELS = {
  damage: '攻撃',
  damage_stun: '攻撃＋気絶',
  charge: '溜め攻撃',
  heal: '回復',
  buff_atk: '攻撃強化',
  buff_def: '防御強化',
  buff_spd: '素早さ強化',
  debuff_atk: '攻撃弱体',
  debuff_def: '防御弱体',
  debuff_spd: '素早さ弱体',
  debuff_hit: '命中弱体',
  taunt: '挑発',
  damage_debuff_atk: '攻撃＋攻撃弱体',
  damage_debuff_def: '攻撃＋防御弱体',
  damage_debuff_spd: '攻撃＋素早さ弱体',
  damage_debuff_hit: '攻撃＋命中弱体',
};
const SKILL_TARGET_LABELS = { enemy: '敵1体', enemies: '敵全体', ally: '味方1人', allies: '味方全員', self: '自分' };

// スキルの効き目を短く（例：威力×1.48・気絶34%）
function skillEffectSummary(sk) {
  const parts = [`${SKILL_EFFECT_LABELS[sk.effect] || sk.effect}・${SKILL_TARGET_LABELS[sk.target] || ''}`];
  if (isOffensiveSkill(sk)) parts.push(`威力×${skillPower(sk).toFixed(2)}`);
  if (sk.effect === 'damage_stun') parts.push(`気絶${Math.round(skillChance(sk))}%`);
  if (sk.effect === 'heal') parts.push(`最大HPの${Math.round(skillAmount(sk))}%`);
  if (/^(buff|debuff|damage_debuff)_/.test(sk.effect)) parts.push(`${Math.round(skillAmount(sk))}%・${sk.turns || 3}回`);
  if (sk.effect === 'taunt') parts.push(`${sk.turns || 3}回`);
  return parts.join('／');
}

function buildBuffDialogue(unit, target, skill, lastUsedMap) {
  if (skill.effect === 'heal') return buildAllySupportDialogue(unit, target, skill, lastUsedMap);
  const fp = unit.firstPerson || '私';
  if (skill.effect === 'taunt') {
    return pickUniqueLine(
      [`こっちだ！ ${fp}が相手になってやる！`, '仲間には指一本触れさせない！ さあ来い！', 'その牙、全部この盾で受け止める！', `よそ見をするな、${fp}を見ろ！`],
      lastUsedMap,
      `${unit.id}_taunt`
    );
  }
  if (skill.target === 'allies') {
    return pickUniqueLine(
      ['みんな、力を合わせよう！', `${fp}の力を分けるよ、受け取って！`, '流れはこっちだ、一気に行こう！', '息を合わせて！ 押し返すよ！'],
      lastUsedMap,
      `${unit.id}_buff_all`
    );
  }
  if (target && target.id === unit.id) {
    return pickUniqueLine(['構えを整える……まだまだ！', `${fp}は崩れない！`, '集中しろ……ここが踏ん張りどころだ！'], lastUsedMap, `${unit.id}_buff_self`);
  }
  const t = target ? target.name : '';
  return pickUniqueLine(
    [`${t}、背中は任せて！`, `受け取って、${t}！`, `${t}、今のうちに！`, `${t}に力を！ 頼んだよ！`],
    lastUsedMap,
    `${unit.id}_buff_one`
  );
}

function buildDebuffDialogue(unit, target, skill, lastUsedMap) {
  return pickUniqueLine(
    ['動きを封じる！ 今だよ！', 'そこだ……足を止めてもらう！', '隙を作った、畳み掛けて！', 'これで思うようには動けないはず！', '弱らせた！ 一気に攻めよう！'],
    lastUsedMap,
    `${unit.id}_debuff`
  );
}

function buildChargeDialogue(unit, skill, lastUsedMap) {
  const fp = unit.firstPerson || '私';
  return pickUniqueLine(
    ['少しだけ時間を稼いで……次で決める！', `${fp}の全力、今溜めているところだ！`, '呼吸を整えろ……一撃に全てを込める！', '力が満ちていく……もう少しだ！'],
    lastUsedMap,
    `${unit.id}_charge`
  );
}

const BATTLE_ENV = {
  formation: FORMATION_META,
  voice: {
    attack: buildAllyAttackDialogue,
    support: buildBuffDialogue,
    debuff: buildDebuffDialogue,
    charge: buildChargeDialogue,
    evade: buildAllyEvadeDialogue,
    hit: buildAllyHitDialogue,
    comment: buildCompanionCommentDialogue,
    enemy: buildEnemyDialogue,
  },
};

// 敵1体を戦闘用に作る（強さの式は従来の戦闘と同じ。1ターン複数回の行動は「速さ」に置き換え）
// 敵の強さ・数はパーティの人数によらず、推奨4人パーティ基準（ユーザー決定：人数で難易度を変えない）
const STANDARD_PARTY_SIZE = 4;

function buildEnemyUnit(spec, isBoss) {
  const partySize = STANDARD_PARTY_SIZE;
  const eLv = spec.level || 1;
  const tight = Boolean(spec.isTightDifficulty);
  const difficulty = DIFFICULTY_META[spec.difficulty] ? spec.difficulty : 'normal';
  const arch = ENEMY_ARCHETYPE_META[spec.archetype] || ENEMY_ARCHETYPE_META.balanced;
  const maxHp = Math.round(
    (ENEMY_HP_BASE + eLv * ENEMY_HP_GROWTH) *
      (1 + ENEMY_HP_PARTY_SCALE * (partySize - 1)) *
      (isBoss ? 1.45 : 1) *
      (tight ? 1.24 : 1)
  );
  const attr = buildEnemyAttributes(eLv, spec.archetype);
  const pMult = (isBoss ? 1.22 : 1) * (tight ? 1.15 : 1) * (DIFFICULTY_POWER_MULT[difficulty] || 1);
  const dMult = tight ? 1.12 : 1;
  return {
    id: spec.id || 'e1',
    name: spec.name,
    level: eLv,
    archetype: spec.archetype || 'balanced',
    isBoss,
    attr,
    hp: maxHp,
    maxHp,
    sp: 0,
    maxSp: 0,
    mp: 0,
    maxMp: 0,
    atk: Math.round(attr.str * ENEMY_POWER_FACTOR * pMult),
    mag: Math.round(attr.int * ENEMY_POWER_FACTOR * pMult),
    physDef: Math.round(attr.vit * ENEMY_DEF_FACTOR * dMult),
    magDef: Math.round(attr.mnd * ENEMY_DEF_FACTOR * dMult),
    magicRate: arch.magicRate,
    aoeRate: ENEMY_AOE_RATE[difficulty] + (isBoss ? ENEMY_AOE_BOSS_BONUS : 0),
    speedMult: ENEMY_ACTIONS[difficulty][isBoss ? 1 : 0],
  };
}

// ---------------------------------------------------------------------------
// 本編の戦闘：セーブから戦う人を作り、終わったら従来の戦闘結果の形に戻す
function battleAllyFromSave(saveData) {
  const res = saveData.status.resources;
  const bonus = passiveBonuses(saveData.skills);
  const hpScale = 1 + bonus.maxHpPct / 100;
  return {
    id: 'player',
    name: saveData.profile.name,
    isPlayer: true,
    gender: saveData.profile.gender || 'male',
    firstPerson: saveData.profile.firstPerson || (saveData.profile.gender === 'male' ? '俺' : '私'),
    combatRole: saveData.profile.role,
    formation: saveData.profile.formation || 'middle',
    stance: saveData.profile.stance || 'balanced',
    trust: 1000,
    portrait: saveData.profile.portrait || null,
    weaponType: getWeaponType(saveData.equipments?.weapon),
    attr: getEffectiveAttributes(saveData),
    hpScale,
    hp: Math.round(res.hp.current * hpScale),
    maxHp: Math.round(res.hp.max * hpScale),
    sp: res.sp.current,
    maxSp: res.sp.max,
    mp: res.mp.current,
    maxMp: res.mp.max,
    skills: equippedBattleSkills(saveData.skills),
    passives: { crit: bonus.crit, heal: bonus.heal, duration: bonus.duration },
  };
}

function battleAllyFromMember(m) {
  const bonus = passiveBonuses(m.skills);
  const hpScale = 1 + bonus.maxHpPct / 100;
  return {
    id: m.id,
    name: m.name,
    isPlayer: false,
    gender: m.gender || 'female',
    firstPerson: m.firstPerson || '私',
    combatRole: m.combatRole || 'striker',
    formation: m.formation || 'front',
    stance: m.stance || 'balanced',
    trust: m.trust || 20,
    portrait: m.portrait || null,
    weaponType: getWeaponType(m.equipments?.weapon),
    attr: getMemberEffectiveAttributes(m),
    hpScale,
    hp: Math.round(m.resources.hp.current * hpScale),
    maxHp: Math.round(m.resources.hp.max * hpScale),
    sp: m.resources.sp.current,
    maxSp: m.resources.sp.max,
    mp: m.resources.mp.current,
    maxMp: m.resources.mp.max,
    skills: equippedBattleSkills(m.skills),
    passives: { crit: bonus.crit, heal: bonus.heal, duration: bonus.duration },
  };
}

// enemySpec = { name, level, archetype, isTightDifficulty, difficulty, effects: ダイスの効果 }
// ---------------------------------------------------------------------------
// 敵の編成（第2段）：道中は手勢1〜3体、ボス戦はボス＋取り巻き0〜2体。
// 強さは「従来の敵1体」を基準に、HPを分け合い、手数（速さ）を分け合う形で作る
const ENCOUNTER_STEP_COUNT = { easy: [1, 2], normal: [2, 2], hard: [2, 3], rankup: [3, 3] }; // 道中の敵の数
const ENCOUNTER_BOSS_MINIONS = { easy: [0, 1], normal: [1, 1], hard: [1, 2], rankup: [1, 2] }; // ボス戦の取り巻きの数
const MULTI_HP_BONUS = 0.28; // 道中：1体増えるごとに合計HPを+28%
const MULTI_ACTION_BONUS = 0.4; // 道中：1体増えるごとに合計の手数を+40%
const MINION_POWER_MULT = 0.85; // 道中の手勢・取り巻きの攻撃力
const BOSS_HP_SHARE = 0.9; // ボス戦：取り巻きがいるときのボスのHP（従来のボスに対して）
const MINION_HP_RATIO = 0.3; // ボス戦：取り巻き1体のHP（従来のボスに対して）
const BOSS_SPEED_SHARE = 0.8; // ボス戦：取り巻きがいるときのボスの速さ
const MINION_SPEED_RATIO = 0.42; // ボス戦：取り巻き1体の速さ（従来のボスに対して）
const ENEMY_TAGS = ['A', 'B', 'C', 'D'];

// ボスの特殊技（タイプ別）。specialRate の確率で通常の攻撃の代わりに使う
const BOSS_SPECIALS = {
  brute: [
    { name: '地鳴らしの一撃', kind: 'stun_hit', power: 1.3, chance: 25 },
    { name: '怒りの咆哮', kind: 'self_buff', type: 'atk', amount: 30, turns: 3 },
  ],
  agile: [
    { name: '足払い', kind: 'stun_hit', power: 1.1, chance: 25 },
    { name: '威嚇の遠吠え', kind: 'party_debuff', type: 'atk', amount: 20, turns: 2 },
  ],
  caster: [
    { name: '呪縛の光', kind: 'party_debuff', type: 'def', amount: 25, turns: 3 },
    { name: '魔力の障壁', kind: 'self_buff', type: 'def', amount: 40, turns: 3 },
  ],
  balanced: [
    { name: '強打', kind: 'stun_hit', power: 1.25, chance: 20 },
    { name: '鬨の声', kind: 'self_buff', type: 'atk', amount: 25, turns: 3 },
  ],
};
const BOSS_SPECIAL_RATE = { easy: 0.15, normal: 0.2, hard: 0.25, rankup: 0.3 };

const randInt = ([lo, hi]) => lo + Math.floor(Math.random() * (hi - lo + 1));
const OTHER_ARCHETYPES = ['agile', 'caster', 'brute', 'balanced'];

// 敵の画像：portraits/boss_<タイプ> と portraits/enemy_<タイプ> から。なければ仮アイコン
function pickEnemyPortrait(archetype, isBoss, index) {
  const own = isBoss ? portraitFiles(`boss_${archetype}`) : [];
  const list = own.length ? own : portraitFiles(`enemy_${archetype}`);
  return list.length ? list[index % list.length] : null;
}

function buildEncounter(spec, isBoss) {
  const difficulty = DIFFICULTY_META[spec.difficulty] ? spec.difficulty : 'normal';
  const cap = 4;
  const scale = (u, hpMult, powMult, spdMult) => {
    u.maxHp = Math.max(1, Math.round(u.maxHp * hpMult));
    u.hp = u.maxHp;
    u.atk = Math.round(u.atk * powMult);
    u.mag = Math.round(u.mag * powMult);
    u.speedMult *= spdMult;
    return u;
  };
  const list = [];
  if (isBoss) {
    const k = Math.min(cap - 1, randInt(ENCOUNTER_BOSS_MINIONS[difficulty]));
    const boss = buildEnemyUnit({ ...spec, id: 'e1' }, true);
    boss.specials = BOSS_SPECIALS[boss.archetype] || BOSS_SPECIALS.balanced;
    boss.specialRate = BOSS_SPECIAL_RATE[difficulty];
    if (k > 0) scale(boss, BOSS_HP_SHARE, 1, BOSS_SPEED_SHARE);
    list.push(boss);
    const base = buildEnemyUnit(spec, true); // 取り巻きの強さは従来のボスに対する割合で決める
    for (let i = 0; i < k; i++) {
      const arch = OTHER_ARCHETYPES[Math.floor(Math.random() * OTHER_ARCHETYPES.length)];
      const m = buildEnemyUnit(
        { ...spec, id: `e${i + 2}`, archetype: arch, level: Math.max(1, (spec.level || 1) - 1), name: `${ENEMY_ARCHETYPE_META[arch].label}の取り巻き${ENEMY_TAGS[i]}` },
        false
      );
      m.maxHp = m.hp = Math.max(1, Math.round(base.maxHp * MINION_HP_RATIO));
      m.atk = Math.round(m.atk * MINION_POWER_MULT);
      m.mag = Math.round(m.mag * MINION_POWER_MULT);
      m.speedMult = base.speedMult * MINION_SPEED_RATIO;
      m.aoeRate = 0;
      list.push(m);
    }
  } else {
    const n = Math.min(cap, randInt(ENCOUNTER_STEP_COUNT[difficulty]));
    for (let i = 0; i < n; i++) {
      const arch = i === 0 ? spec.archetype : OTHER_ARCHETYPES[Math.floor(Math.random() * OTHER_ARCHETYPES.length)];
      const u = buildEnemyUnit({ ...spec, id: `e${i + 1}`, archetype: arch, name: n > 1 ? `${spec.name}${ENEMY_TAGS[i]}` : spec.name }, false);
      if (n > 1) {
        scale(u, (1 + MULTI_HP_BONUS * (n - 1)) / n, MINION_POWER_MULT, (1 + MULTI_ACTION_BONUS * (n - 1)) / n);
        u.aoeRate = 0;
      }
      list.push(u);
    }
  }
  list.forEach((u, i) => {
    u.tag = list.length > 1 && !u.isBoss ? ENEMY_TAGS[u.isBoss ? 0 : list.filter((x) => !x.isBoss).indexOf(u)] : '';
    u.portrait = pickEnemyPortrait(u.archetype, u.isBoss, i);
  });
  return list;
}

function createMissionBattle(saveData, enemySpec, isBoss) {
  const activeIds = activeMemberIds(saveData);
  const allyList = [
    battleAllyFromSave(saveData),
    ...(saveData.party || []).filter((m) => activeIds.includes(m.id)).map(battleAllyFromMember),
  ];
  allyList.forEach((a) => {
    const mods = careBattleMods(saveData.care, a.id);
    a.careAtk = mods.atkMult;
    a.careDmg = mods.dmgTakenMult;
    a.speedMult = mods.speedMult;
    a.freezeChance = mods.freezeChance;
  });
  // 人を導く：この戦いで指示に従わない人（最大2人）と、育った仲間の良い行動
  const care = saveData.care;
  if (care) {
    const day = saveData.worldState?.day || 1;
    // 指導のスタイル：先陣を切る／手本を見せる（主人公の最初の番）
    const pend = care.leader?.pending || {};
    const me = allyList[0];
    const myPlans = [];
    if (pend.vanguard) {
      myPlans.push({ id: 'P-VAN', side: 'light', traitId: null, atTurn: 1, narration: '{名前}が誰よりも先に、一番強い敵へ斬り込んだ！', line: myWords(saveData, '俺が先に行く！ 見てろ！') });
      me.careDmg = (me.careDmg || 1) * 1.2;
    }
    const demo = demoManifest(care);
    if (demo && !pend.vanguard) {
      const t = manifestTexts(care, 'player', demo, { 名前: me.name });
      myPlans.push({ id: demo.id, side: 'light', traitId: pend.demo.traitId, atTurn: 1, narration: t.narration, line: t.line, power: 1 });
    }
    if (myPlans.length) me.lead = { plans: myPlans, goodTexts: {} };
    allyList
      .filter((a) => !a.isPlayer && care.people[a.id]?.lead)
      .sort(() => Math.random() - 0.5)
      .forEach((a) => {
        const p = care.people[a.id];
        const lead = { grudges: allyList.filter((o) => o.id !== a.id && !o.isPlayer && careRelOf(care, a.id, o.id).g >= 2).map((o) => o.id), goodTexts: {} };
        ['G-1', 'G-2'].forEach((g) => (lead.goodTexts[g] = { narration: GOOD_BY_ID[g].narration, line: GOOD_BY_ID[g].line }));
        lead.goodCover = goodChance(care, a.id);
        lead.goodSupport = goodChance(care, a.id);
        // その戦いで特性が出る番を決める（1回目は1〜2番目、2回目は3〜4番目）
        const toPlan = (m, atTurn) => {
          const t = manifestTexts(care, a.id, m, { 名前: a.name });
          const plan = { id: m.id, side: m.side, traitId: m.traitId, atTurn, narration: t.narration, line: t.line, power: m.power, carry: LEAD_RULES.carryTurns };
          const fb = LEAD_RULES.fallback[m.id] && MANIFEST_BY_ID[LEAD_RULES.fallback[m.id]];
          if (fb) {
            const ft = manifestTexts(care, a.id, fb, { 名前: a.name });
            plan.fallback = { id: fb.id, traitId: fb.traitId, side: fb.side, power: fb.power, narration: ft.narration, line: ft.line };
          }
          return plan;
        };
        const lightBonus = battleLightBonus(care, a.id);
        const first = rollManifest(care, a.id, 'battle', { day, bossFight: isBoss, lightBonus });
        if (first) {
          lead.plans = [toPlan(first, 1 + Math.floor(Math.random() * 2))];
          const second = Math.random() < LEAD_RULES.battleSecond ? rollManifest(care, a.id, 'battle', { day, bossFight: isBoss, rate: 1, lightBonus }) : null;
          if (second) lead.plans.push(toPlan(second, 3 + Math.floor(Math.random() * 2)));
        }
        if (p.lead.hiddenInjury) a.hp = Math.max(1, Math.round(a.hp * 0.7)); // 隠していた怪我
        a.lead = lead;
      });
  }
  const fxList = enemySpec.effects || [];
  const has = (id) => fxList.some((e) => e.id === id);
  const maxDaily = saveData.worldState?.maxMissionsPerDay || 3;
  const missionsLeft = Math.max(1, maxDaily - (saveData.worldState?.missionsToday || 0));
  // 敵の速さはパーティの平均敏捷を基準にする（従来の「1ターンに何回動くか」を保つ）。敵の敏捷の高さは少しだけ効かせる
  const foes = buildEncounter(enemySpec, isBoss);
  const avgAgi = allyList.reduce((t, a) => t + a.attr.agi, 0) / allyList.length;
  foes.forEach((enemy) => {
    enemy.speedMult *= Math.pow(avgAgi / Math.max(1, enemy.attr.agi), 1 - ENEMY_SPEED_AGI_WEIGHT);
  });
  return createBattle({
    allies: allyList,
    enemies: foes,
    fx: {
      firstStrike: has('firstStrike'),
      shaken: has('shaken'),
      terrain: has('terrain'),
      fatigue: has('fatigue'),
      freeSkillUnitId: fxList.find((e) => e.id === 'inspiration')?.unitId || null,
    },
    ctx: {
      tactics: saveData.tactics || {},
      // 調子は主人公の攻撃力に、気分は会心率に効く
      condPowerMult: 1 + ((CONDITION_META[saveData.status.condition]?.regenMult || 1) - 1) * 0.4,
      moodCrit: MOOD_META[saveData.status.mood]?.critBonus || 0,
      dailyBuff: saveData.worldState?.activeDailyBuff || null,
      laterMissions: missionsLeft - 1,
      escort: saveData.escortCompanion ? { id: 'escort', name: saveData.escortCompanion.name } : null,
      formationLabels: Object.fromEntries(Object.values(FORMATION_META).map((f) => [f.id, f.label])),
    },
  });
}

// 戦闘の状態 → 従来の戦闘結果（computeStepResolution が受け取る形）
function battleToCombatResult(state, saveData) {
  const r = toCombatResult(state);
  const tracker = { ...(saveData.actionTracker || {}) };
  Object.entries(r.updatedTracker || {}).forEach(([k, v]) => (tracker[k] = (tracker[k] || 0) + v));
  const alliesAfter = r.alliesAfter.map((a) => {
    const scale = a.hpScale || 1;
    return { ...a, hp: Math.max(0, Math.round(a.hp / scale)), maxHp: Math.round(a.maxHp / scale) };
  });
  const player = alliesAfter[0];
  const keyMoments = [...r.keyMoments];
  if (r.outcome === 'victory' && player.hp > 0 && player.hp / player.maxHp <= 0.2) {
    tracker.nearDeathSurvivals = (tracker.nearDeathSurvivals || 0) + 1;
    keyMoments.push(`${player.name}は満身創痍の瀕死から逆転勝利を収めた`);
  }
  return { ...r, alliesAfter, keyMoments, updatedTracker: tracker };
}

// 依頼の途中（行程・戦闘）をセーブとは別に保存し、ページが消えても続きから再開する
const QUEST_KEY = 'chronicle_of_guilds_v5_quest';
function loadQuestInProgress(save) {
  try {
    const raw = localStorage.getItem(QUEST_KEY);
    if (!raw || !save) return null;
    const q = JSON.parse(raw);
    if (!q || q.name !== save.profile.name || q.day !== save.worldState.day || !q.activeQuest) return null;
    return q;
  } catch (_e) {
    return null;
  }
}
function persistQuestInProgress(save, activeQuest, battle) {
  try {
    if (!save || !activeQuest) localStorage.removeItem(QUEST_KEY);
    else localStorage.setItem(QUEST_KEY, JSON.stringify({ name: save.profile.name, day: save.worldState.day, activeQuest, battle: battle || null }));
  } catch (_e) {
    // 容量不足などは無視（再開できないだけ）
  }
}

// ---------------------------------------------------------------------------
// 支え合い（チームケア）：セーブの care を整え、名前や関わる相手を出す。仕様は design/care_spec.md
function careNames(save) {
  const names = { player: save.profile.name };
  (save.party || []).forEach((m) => (names[m.id] = m.name));
  return names;
}

function ensureCare(save) {
  if (!save.care || save.care.v !== 1) save.care = createCareState();
  ensurePerson(save.care, 'player', { isPlayer: true });
  (save.party || []).forEach((m) => {
    const text = [m.freeText?.lifeGoal, m.freeText?.growthStrategy, m.freeText?.innateTraits].filter(Boolean).join(' ');
    const p = ensurePerson(save.care, m.id, { text, roleLabel: ROLE_META[m.combatRole]?.label || '' });
    ensureLead(p, text);
  });
  syncPeople(save.care, (save.party || []).map((m) => m.id));
  setCareDay(save.care, save.worldState?.day || 1);
  ensureLeader(save.care);
  return save.care;
}

// 療養中でない仲間
function activeMemberIds(save) {
  const day = save.worldState?.day || 1;
  return (save.party || [])
    .filter((m) => !(save.care && isRecovering(save.care, m.id, day)) && !save.care?.people?.[m.id]?.lead?.benched)
    .map((m) => m.id);
}

// ランクが上がるほど、出来事の負荷が重くなる（G×1.0、F×1.1、E×1.2、D×1.35、C以上×1.5）
const RANK_LOAD_MULT = [1.0, 1.1, 1.2, 1.35, 1.5];
function rankLoadMult(save) {
  const top = Math.max(0, ...Object.values(save.guilds || {}).map((g) => g.rankIndex || 0));
  return RANK_LOAD_MULT[Math.min(RANK_LOAD_MULT.length - 1, Math.floor(top / 3))];
}

// その日の店の値段の倍率（仲間が店主と揉めた／値切ってくれた）
function shopMult(save) {
  const mood = save.worldState?.shopMood;
  return mood && mood.day === save.worldState.day ? mood : { buy: 1, sell: 1 };
}

// 人物メモ：分かってきた性質と癖
function personMemo(save, id) {
  const care = save.care;
  if (!care?.people?.[id]) return [];
  const p = care.people[id];
  const nm = (save.party || []).find((m) => m.id === id)?.name || '';
  return [...memoLines(care, id), ...traitMemo(p), ...leaderMemo(p).map((t) => t.replace(/\{名前\}/g, nm))];
}

// 人を導く：戦闘以外で特性が出たら、その日の出来事として記録（夜のふり返りで1つ選んで声をかける）
function recordTraitEvent(care, ev) {
  care.dayEvents = [...(care.dayEvents || []).filter((e) => e.day >= ev.day - 1), ev];
  logTrait(care, ev);
  if (ev.side === 'light') noteLight(care, ev.memberId, ev.traitId, ev.day);
  else playerBurden(care, 'shadow');
}
// 指導のスタイル：表が出たら、褒美の約束と目標を確かめる（お金の支払いは画面側でまとめて行う）
function noteLight(care, memberId, traitId, day) {
  const r = onLight(care, memberId, traitId, day);
  if (!r.pay && !r.goal) return;
  const L = ensureLeader(care);
  L.inbox = [...(L.inbox || []), { memberId, pay: r.pay || 0, goal: !!r.goal, grew: r.grew || null }];
}
// 好感度・信頼度を上げる：仲間なら上がり方が鈍る（bondGain）、それ以外はそのまま
function gainAny(save, target, aff = 0, trust = 0) {
  if (!target) return;
  if ((save.party || []).some((m) => m.id === target.id)) {
    bondGain(save, target.id, { aff, trust });
    return;
  }
  target.affection = clamp((target.affection || 0) + aff, 0, 1000);
  target.trust = clamp((target.trust || 0) + trust, 0, 1000);
}

// 指導の台詞の一人称を主人公に合わせる
function myWords(save, text) {
  const fp = save.profile.firstPerson || (save.profile.gender === 'male' ? '俺' : '私');
  return String(text || '').replace(/俺/g, fp);
}
// ランク（M-2 の褒美の額）：G〜Fは1、E〜Dは2…
function leaderRankUnit(save) {
  const top = Math.max(0, ...Object.values(save.guilds || {}).map((g) => g.rankIndex || 0));
  return 1 + Math.floor(top / 3);
}
function traitPopup(names, ev, m) {
  const t = manifestTexts({ people: {} }, ev.memberId, m, {});
  const fill = (x) =>
    String(x || '')
      .replace(/\{名前\}/g, names[ev.memberId] || '')
      .replace(/\{相手\}/g, names[ev.other] || '仲間')
      .replace(/\{依頼人\}/g, ev.client || '依頼人');
  return {
    title: m.side === 'light' ? `${names[ev.memberId]}の持ち味が出た` : `${names[ev.memberId]}の悪い面が出た`,
    bullets: [fill(m.narration), ...(ev.line ? [`${names[ev.memberId]}「${fill(ev.line)}」`] : t.line ? [] : []), ...(ev.harm ? [ev.harm] : [])],
    dialogues: [],
  };
}

function careLabel(scene, key) {
  return CARE_DATA.labels.find((l) => l.scene === scene && l.key === key)?.text || key;
}
const CARE_HYPS = [
  { key: 'e', label: careLabel('見立て', '疲れている') },
  { key: 'r', label: careLabel('見立て', '余裕がない') },
  { key: 'w', label: careLabel('見立て', '自信をなくしている') },
  { key: 'leave', label: careLabel('見立て', 'そっとしておく') },
];
const CARE_WAYS = [
  { key: 'listen', label: careLabel('関わり方', '受け止める') },
  { key: 'help', label: careLabel('関わり方', '手を貸す') },
  { key: 'advise', label: careLabel('関わり方', '知恵を貸す') },
  { key: 'praise', label: careLabel('関わり方', '認める') },
];

// 仲間の様子：今日見えた兆候と、主人公の言い分、療養中の人
function CareSignList({ save, compact = false }) {
  const care = save?.care;
  if (!care) return null;
  const day = save.worldState.day;
  const names = careNames(save);
  const portraitOf = (id) => (id === 'player' ? save.profile.portrait : save.party.find((m) => m.id === id)?.portrait);
  const signs = care.signDay === day ? care.signs : [];
  const recovering = ['player', ...save.party.map((m) => m.id)].filter((id) => isRecovering(care, id, day));
  return (
    <section className={`${compact ? '' : 'bg-slate-900 border border-sky-800/50 rounded-2xl p-3'} space-y-1.5`}>
      {!compact && <h3 className="text-xs font-extrabold text-sky-200">仲間の様子</h3>}
      {signs.length === 0 && <p className="text-[11px] text-slate-500">今日はまだ、目に留まった変化はない。</p>}
      {signs.map((sg) => (
        <div key={sg.key} className="flex items-start gap-2">
          <Portrait src={portraitOf(sg.kind === 'point' ? sg.actorId : sg.personId)} name={names[sg.kind === 'point' ? sg.actorId : sg.personId]} size="xs" />
          <p className="text-[11px] text-slate-200 leading-snug pt-0.5">{sg.text}</p>
        </div>
      ))}
      {recovering.map((id) => (
        <p key={`rec_${id}`} className="text-[11px] text-rose-300">
          {names[id]}は療養中（{care.people[id].recoverUntil}日目の朝まで）
        </p>
      ))}
      <div className="flex items-start gap-2 pt-1 border-t border-slate-800/70">
        <Portrait src={save.profile.portrait} name={save.profile.name} size="xs" />
        <p className="text-[11px] text-slate-400 leading-snug pt-0.5">
          {save.profile.name}「{selfTalk(care, day)}」
        </p>
      </div>
    </section>
  );
}

// 敵の仮アイコン（タイプ別）。画像が用意されたら差し替える
const ENEMY_ICONS = { balanced: '👹', brute: '🐗', agile: '🐺', caster: '👻' };

function EnemyFace({ unit, size = 'md' }) {
  const box = size === 'lg' ? 'w-24 h-[136px] text-6xl' : size === 'sm' ? 'w-9 h-[51px] text-2xl' : 'w-12 h-[68px] text-3xl';
  if (unit.portrait) {
    return (
      <div className={`${box} shrink-0 relative rounded-md overflow-hidden border-2 ${unit.isBoss ? 'border-red-500' : 'border-red-800'}`}>
        <img
          src={`portraits/${unit.portrait.split('/').map(encodeURIComponent).join('/')}`}
          alt={unit.name}
          className="w-full h-full object-cover bg-stone-900"
        />
        {unit.tag && <EnemyTagBadge tag={unit.tag} />}
      </div>
    );
  }
  return (
    <div
      role="img"
      aria-label={unit.name}
      className={`${box} shrink-0 relative rounded-md flex items-center justify-center border-2 ${
        unit.isBoss ? 'border-red-500 bg-gradient-to-b from-red-950 to-stone-950' : 'border-red-800 bg-gradient-to-b from-stone-800 to-stone-950'
      }`}
    >
      <span aria-hidden="true">{ENEMY_ICONS[unit.archetype] || ENEMY_ICONS.balanced}</span>
      {unit.tag && <EnemyTagBadge tag={unit.tag} />}
    </div>
  );
}

// 同じような敵を見分ける A・B・C の札
function EnemyTagBadge({ tag }) {
  return (
    <span className="absolute top-0 left-0 px-1 rounded-br bg-black/80 text-[10px] leading-[14px] font-black text-amber-200">{tag}</span>
  );
}

// 行動順の欄の小さな顔（画面幅に合わせて縮む）
function TimelineFace({ unit }) {
  if (unit.side === 'enemy') {
    return (
      <div
        className={`relative w-full h-full flex items-center justify-center border-2 rounded-[4px] text-xl overflow-hidden ${
          unit.isBoss ? 'border-red-500 bg-red-950' : 'border-red-800 bg-stone-900'
        }`}
      >
        {unit.portrait ? (
          <img
            src={`portraits/${unit.portrait.split('/').map(encodeURIComponent).join('/')}`}
            alt={unit.name}
            className="w-full h-full object-cover"
          />
        ) : (
          ENEMY_ICONS[unit.archetype] || ENEMY_ICONS.balanced
        )}
        {unit.tag && <EnemyTagBadge tag={unit.tag} />}
      </div>
    );
  }
  if (unit.portrait) {
    return (
      <img
        src={`portraits/${unit.portrait.split('/').map(encodeURIComponent).join('/')}`}
        alt={unit.name}
        className="w-full h-full object-cover bg-stone-800"
      />
    );
  }
  return (
    <div className="w-full h-full flex items-center justify-center border-2 border-[#8a6f45] bg-[#3a3128] text-[#f1e3c6] text-sm font-extrabold">
      {nameInitial(unit.name)}
    </div>
  );
}

function UnitFace({ unit, size = 'md' }) {
  if (!unit) return null;
  if (unit.side === 'enemy') return <EnemyFace unit={unit} size={size} />;
  return <Portrait src={unit.portrait} name={unit.name} size={size} />;
}

// HPバーの横に出す状態（強化・弱体・防御中・気絶・溜め・挑発）
function UnitStatusBadges({ unit }) {
  const badges = [];
  for (const e of unit.effects || []) {
    badges.push({
      key: `${e.type}${e.sign}`,
      text: `${EFFECT_LABELS[e.type].charAt(0)}${e.sign > 0 ? '↑' : '↓'}${e.turns}`,
      cls: e.sign > 0 ? 'bg-sky-900 text-sky-100 border-sky-500/60' : 'bg-purple-950 text-purple-100 border-purple-500/60',
    });
  }
  if (unit.defending) badges.push({ key: 'def', text: '防御', cls: 'bg-slate-700 text-slate-100 border-slate-400/60' });
  if (unit.taunt > 0) badges.push({ key: 'taunt', text: `挑${unit.taunt}`, cls: 'bg-orange-900 text-orange-100 border-orange-500/60' });
  if (unit.charge) badges.push({ key: 'charge', text: '溜め', cls: 'bg-amber-800 text-amber-50 border-amber-400/70' });
  if (unit.stunned) badges.push({ key: 'stun', text: '気絶', cls: 'bg-yellow-700 text-yellow-50 border-yellow-300/70' });
  if (!badges.length) return <div className="h-[14px]" />;
  return (
    <div className="flex flex-wrap justify-center gap-0.5 min-h-[14px]">
      {badges.map((b) => (
        <span key={b.key} className={`px-1 rounded-sm border text-[9px] leading-[12px] font-bold ${b.cls}`}>
          {b.text}
        </span>
      ))}
    </div>
  );
}

function MiniBar({ value, max, color }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-1.5 w-full bg-black/60 rounded-full overflow-hidden border border-black/40">
      <div className={`h-full ${color} transition-all duration-300`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function BattleUnit({ unit, hp, highlight, acting, selectable, onSelect, popup, big, small, multi }) {
  const down = hp <= 0;
  const hpColor = hp / unit.maxHp > 0.5 ? 'bg-emerald-500' : hp / unit.maxHp > 0.25 ? 'bg-amber-400' : 'bg-red-500';
  return (
    <button
      type="button"
      disabled={!selectable}
      onClick={selectable ? onSelect : undefined}
      className={`relative flex flex-col items-center gap-0.5 ${big ? 'w-28' : unit.side === 'enemy' && !multi ? 'w-24' : small ? 'w-[58px]' : 'w-[68px]'} ${down ? 'opacity-40 grayscale' : ''} ${
        selectable ? 'animate-pulse' : ''
      }`}
    >
      <div
        className={`rounded-md transition-transform ${acting ? 'scale-110' : ''} ${
          highlight ? 'ring-2 ring-amber-300 ring-offset-2 ring-offset-[#0f0d0a]' : selectable ? 'ring-2 ring-emerald-400' : ''
        }`}
      >
        <UnitFace unit={unit} size={big ? 'lg' : small ? 'sm' : 'md'} />
        {unit.side === 'enemy' && unit.isBoss && multi && (
          <span className="absolute -top-1 right-0 px-1 rounded bg-red-700 text-[9px] font-black text-white leading-[13px]">ボス</span>
        )}
      </div>
      <div
        className={`w-full text-center font-bold ${big ? 'text-[11px]' : 'text-[10px]'} text-slate-200 ${unit.side === 'enemy' ? 'leading-tight' : 'truncate'}`}
        style={unit.side === 'enemy' ? { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } : undefined}
      >
        {unit.name}
      </div>
      <MiniBar value={hp} max={unit.maxHp} color={unit.side === 'enemy' ? 'bg-red-500' : hpColor} />
      {unit.side === 'ally' && (
        <div className="text-[9px] leading-none text-slate-300 tabular-nums">
          {Math.max(0, hp)}/{unit.maxHp}
        </div>
      )}
      <UnitStatusBadges unit={unit} />
      {popup && (
        <span
          key={popup.id}
          className={`cg-pop pointer-events-none absolute left-1/2 top-[18%] -translate-x-1/2 font-black whitespace-nowrap ${
            popup.kind === 'heal' ? 'text-emerald-300' : popup.kind === 'miss' ? 'text-slate-200' : 'text-red-500'
          } ${popup.crit ? 'text-4xl' : 'text-3xl'}`}
          style={{ textShadow: '0 2px 0 #000, 0 0 6px rgba(0,0,0,0.9)' }}
        >
          {popup.kind === 'miss' ? 'MISS' : popup.amount}
        </span>
      )}
    </button>
  );
}

const BATTLE_OUTCOME_TEXT = {
  victory: { title: '勝利！', cls: 'text-amber-300' },
  retreat: { title: '撤退……', cls: 'text-slate-200' },
  defeat: { title: '全滅……', cls: 'text-red-400' },
};

const BATTLE_POP_CSS = `@keyframes cg-pop{0%{transform:translate(-50%,8px) scale(.6);opacity:0}15%{transform:translate(-50%,-6px) scale(1.2);opacity:1}70%{opacity:1}100%{transform:translate(-50%,-26px) scale(1);opacity:0}}.cg-pop{animation:cg-pop 1s ease-out forwards}`;

const cloneBattle = (b) => JSON.parse(JSON.stringify(b));
const BATTLE_AUTO_KINDS = new Set(['damage', 'heal', 'miss', 'status']);
const BATTLE_AUTO_STEP_MS = 550;

// 戦闘画面。initial：createBattle で作った状態（途中から再開するときは保存した状態）
// onUpdate(state, events)：1手ごとに呼ぶ（保存用）。onFinish(state)：「戦闘を終える」
function BattleScreen({ initial, initialEvents = [], title, onUpdate, onFinish, env = BATTLE_ENV, extraHeader = null }) {
  const [battle, setBattle] = useState(initial);
  const [queue, setQueue] = useState(initialEvents);
  const [mode, setMode] = useState(null); // null | 'skills' | { skill }（対象選び）

  const commit = (next, events) => {
    setBattle(next);
    setQueue(events);
    if (onUpdate) onUpdate(next, events);
  };

  useEffect(() => {
    if (!battle.actorId && !battle.outcome) {
      const next = cloneBattle(battle);
      commit(next, startBattle(next, env));
    }
  }, []);

  // 攻撃・回復・効果が通る表示は、続けて同じ種類が来るときだけ自動でテンポよく進める（全体攻撃など）
  useEffect(() => {
    const [now, next] = queue;
    if (!now || !next || !BATTLE_AUTO_KINDS.has(now.kind) || !BATTLE_AUTO_KINDS.has(next.kind)) return undefined;
    const timer = setTimeout(() => setQueue((q) => (q[0] === now ? q.slice(1) : q)), BATTLE_AUTO_STEP_MS);
    return () => clearTimeout(timer);
  }, [queue]);

  // 画面の高さに合わせて大きさを変える（iPhone mini・SEなど背の低い画面では一回り小さく）
  const [viewH, setViewH] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setViewH(window.innerHeight);
    window.addEventListener('resize', onResize);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = prevOverflow;
    };
  }, []);
  const compact = viewH < 720;

  const cur = queue[0] || null;
  const hpOf = (u) => (cur && cur.hp && cur.hp[u.id] !== undefined ? cur.hp[u.id] : u.hp);
  const lastShown = queue.length <= 1;
  const waitingInput = lastShown && needsInput(battle);
  const finished = lastShown && Boolean(battle.outcome);
  const actor = battle.actorId ? unitById(battle, battle.actorId) : null;

  const advance = () => {
    if (mode) return;
    if (queue.length > 1) {
      setQueue((q) => q.slice(1));
      return;
    }
    if (battle.outcome || needsInput(battle)) return;
    const next = cloneBattle(battle);
    commit(next, battleStep(next, env));
  };

  const runCommand = (cmd) => {
    setMode(null);
    const next = cloneBattle(battle);
    commit(next, battleStep(next, env, cmd));
  };

  const toggleAuto = () => {
    const next = cloneBattle(battle);
    setAuto(next, !next.auto);
    setMode(null);
    setBattle(next);
    if (onUpdate) onUpdate(next, queue);
  };

  // 敵が2体以上いるときは、攻撃・敵1体へのスキルの前に相手を選ぶ
  const aliveFoeCount = battle.units.filter((u) => u.side === 'enemy' && u.hp > 0).length;
  const attackOrPick = () => {
    if (aliveFoeCount > 1) setMode({ side: 'enemy', cmd: { type: 'attack' }, label: '攻撃する相手' });
    else runCommand({ type: 'attack' });
  };
  const chooseSkill = (sk) => {
    if (sk.target === 'ally') setMode({ side: 'ally', cmd: { type: 'skill', skillId: sk.id }, label: `《${sk.name}》を使う相手` });
    else if (sk.target === 'enemy' && aliveFoeCount > 1)
      setMode({ side: 'enemy', cmd: { type: 'skill', skillId: sk.id }, label: `《${sk.name}》を使う相手` });
    else runCommand({ type: 'skill', skillId: sk.id, targetId: sk.target === 'self' ? actor.id : undefined });
  };

  const order = forecastOrder(battle, 9);
  const foes = battle.units.filter((u) => u.side === 'enemy');
  const team = battle.units.filter((u) => u.side === 'ally');
  const columns = ['front', 'middle', 'back'].map((f) => team.filter((u) => (u.formation || 'middle') === f)).filter((c) => c.length);
  const popupFor = (u) =>
    cur && cur.targetId === u.id && (cur.kind === 'damage' || cur.kind === 'heal' || cur.kind === 'miss')
      ? { id: cur.id, kind: cur.kind, amount: cur.amount, crit: cur.crit }
      : null;
  const targeting = mode && mode.side ? mode : null;

  // セリフ欄の顔：話している人／行動した人／効果を受けた人
  const faceUnit = cur
    ? unitById(battle, cur.speaker) || unitById(battle, cur.actorId) || unitById(battle, cur.targetId) || null
    : null;
  const speakerName = cur && cur.kind === 'speech' ? cur.speakerName : null;
  const cmds = waitingInput && actor ? commandsFor(battle, actor.id) : null;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-[#0f0d0a] text-slate-100 select-none overflow-hidden"
      style={{ height: '100dvh', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <style>{BATTLE_POP_CSS}</style>
      {/* 見出しとオート */}
      <div className={`flex items-center gap-2 px-3 ${compact ? 'pt-1' : 'pt-2'}`}>
        <div className="flex-1 min-w-0 text-[11px] font-bold text-amber-200/90 truncate">{title}</div>
        {extraHeader}
        <button
          type="button"
          onClick={toggleAuto}
          disabled={Boolean(battle.outcome)}
          className={`px-3 py-1 rounded-full text-[11px] font-extrabold border ${
            battle.auto ? 'bg-amber-500 text-black border-amber-300' : 'bg-slate-800 text-slate-200 border-slate-600'
          }`}
        >
          オート {battle.auto ? 'ON' : 'OFF'}
        </button>
      </div>

      {/* 行動順（9人先まで） */}
      <div className={`px-2 ${compact ? 'pt-1' : 'pt-2'}`}>
        {!compact && <div className="text-[9px] text-slate-400 mb-0.5 pl-1">行動順 ▶</div>}
        <div className="flex gap-1 justify-center">
          {order.map((id, i) => {
            const u = unitById(battle, id);
            return (
              <div
                key={`${id}_${i}`}
                className={`flex-1 ${compact ? 'max-w-[28px]' : 'max-w-[36px]'} aspect-[96/136] rounded-[4px] overflow-hidden ${i === 0 ? 'ring-2 ring-amber-300' : ''}`}
              >
                <TimelineFace unit={u} />
              </div>
            );
          })}
        </div>
      </div>

      {/* 戦場：左に敵、右に味方（中央寄りから前列・中列・後列） */}
      <div className="relative flex-1 min-h-0 overflow-hidden flex items-center justify-between px-3 mx-2" onClick={advance}>
        <div className={foes.length > 1 ? 'grid grid-cols-2 gap-x-1.5 gap-y-1 items-start' : 'flex flex-col items-center gap-2'}>
          {foes.map((u) => (
            <BattleUnit
              key={u.id}
              unit={u}
              hp={hpOf(u)}
              big={!compact && foes.length === 1}
              multi={foes.length > 1}
              small={foes.length > 2 && compact}
              highlight={!cur && battle.actorId === u.id}
              acting={cur && cur.actorId === u.id}
              popup={popupFor(u)}
              selectable={targeting?.side === 'enemy' && hpOf(u) > 0}
              onSelect={() => runCommand({ ...targeting.cmd, targetId: u.id })}
            />
          ))}
        </div>
        <div className="flex gap-1.5 items-center">
          {columns.map((col, ci) => (
            <div key={ci} className="flex flex-col gap-1.5">
              {col.map((u) => (
                <BattleUnit
                  key={u.id}
                  unit={u}
                  hp={hpOf(u)}
                  small={compact}
                  highlight={waitingInput && battle.actorId === u.id}
                  acting={cur && cur.actorId === u.id}
                  popup={popupFor(u)}
                  selectable={targeting?.side === 'ally' && hpOf(u) > 0}
                  onSelect={() => runCommand({ ...targeting.cmd, targetId: u.id })}
                />
              ))}
            </div>
          ))}
        </div>

        {/* 対象選び */}
        {targeting && (
          <div onClick={(e) => e.stopPropagation()} className="absolute top-1 inset-x-0 z-10 flex items-center gap-2 rounded-lg bg-emerald-950/95 border border-emerald-600/60 px-3 py-2 text-[12px]">
            <span className="flex-1">{targeting.label}をタップしてください</span>
            <button
              type="button"
              onClick={() => setMode(targeting.cmd.type === 'skill' ? 'skills' : null)}
              className="px-2 py-1 rounded bg-slate-800 border border-slate-600 text-[11px]"
            >
              戻る
            </button>
          </div>
        )}

        {/* スキルを選ぶ窓 */}
        {mode === 'skills' && cmds && (
          <div onClick={(e) => e.stopPropagation()} className="absolute inset-x-0 bottom-1 top-1 z-10 overflow-y-auto rounded-xl bg-slate-950/95 border border-amber-700/50 p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-amber-200 font-bold px-1">
              <span>スキル</span>
              <button type="button" onClick={() => setMode(null)} className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-200">
                閉じる
              </button>
            </div>
            {cmds.skills.length === 0 && <div className="text-[11px] text-slate-400 px-1">使えるスキルがありません</div>}
            {cmds.skills.map(({ skill, ok, reason, cost }) => (
              <button
                key={skill.id}
                type="button"
                disabled={!ok}
                onClick={() => chooseSkill(skill)}
                className={`w-full text-left rounded-lg border px-2.5 py-1.5 ${
                  ok ? 'bg-slate-900 border-slate-600 active:bg-slate-800' : 'bg-slate-900/40 border-slate-800 opacity-50'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-[13px] flex-1">
                    {skill.name}
                    <span className="ml-1 text-[10px] text-slate-400">Lv{skill.level || 1}</span>
                  </span>
                  <span className={`text-[11px] font-bold ${skill.resource === 'mp' ? 'text-sky-300' : 'text-amber-300'}`}>
                    {skill.resource === 'mp' ? 'MP' : 'SP'} {cost}
                  </span>
                </div>
                <div className="text-[10px] text-emerald-200/90">{skillEffectSummary(skill)}</div>
                <div className="text-[10px] text-slate-400 leading-snug">{ok ? skill.desc : reason}</div>
              </button>
            ))}
          </div>
        )}

        {finished && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/55">
            <div className={`text-4xl font-black ${BATTLE_OUTCOME_TEXT[battle.outcome].cls}`}>{BATTLE_OUTCOME_TEXT[battle.outcome].title}</div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onFinish) onFinish(battle);
              }}
              className="px-5 py-2 rounded-xl bg-amber-500 text-black font-extrabold"
            >
              戦闘を終える
            </button>
          </div>
        )}
      </div>

      {/* コマンド欄：味方の番だけ */}
      {cmds && !targeting && (
        <div className={`mx-2 mb-1 flex items-stretch gap-2 rounded-xl bg-slate-900/95 border border-amber-700/50 ${compact ? 'p-1.5' : 'p-2'}`}>
          <UnitFace unit={actor} size={compact ? 'sm' : 'md'} />
          <div className="flex-1 min-w-0 flex flex-col justify-center gap-1 text-[10px] tabular-nums">
            <div className="font-extrabold text-[12px] truncate">{actor.name}</div>
            {[
              ['HP', actor.hp, actor.maxHp, 'bg-emerald-500'],
              ['SP', actor.sp, actor.maxSp, 'bg-amber-400'],
              ['MP', actor.mp, actor.maxMp, 'bg-sky-400'],
            ].map(([label, v, max, color]) => (
              <div key={label} className="flex items-center gap-1">
                <span className="w-4 text-slate-400">{label}</span>
                <div className="flex-1">
                  <MiniBar value={v} max={max} color={color} />
                </div>
                <span className="w-12 text-right">
                  {v}/{max}
                </span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5 w-[150px] shrink-0">
            {[
              {
                label: '攻撃',
                sub: cmds.attack.exhausted ? '威力半減' : `${cmds.attack.resource.toUpperCase()} ${cmds.attack.cost}`,
                onClick: attackOrPick,
                cls: 'bg-red-900/80 border-red-500/60',
              },
              { label: 'スキル', sub: `${cmds.skills.filter((x) => x.ok).length}種`, onClick: () => setMode('skills'), cls: 'bg-indigo-900/80 border-indigo-400/60' },
              { label: '防御', sub: 'SP/MP回復', onClick: () => runCommand({ type: 'defend' }), cls: 'bg-slate-700/90 border-slate-400/60' },
              {
                label: '逃走',
                sub: `成功率${Math.round(cmds.fleeChance * 100)}%`,
                onClick: () => runCommand({ type: 'flee' }),
                cls: 'bg-stone-800/90 border-stone-500/60',
              },
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={b.onClick}
                className={`rounded-lg border px-1 ${compact ? 'py-1' : 'py-1.5'} flex flex-col items-center justify-center active:scale-95 ${b.cls}`}
              >
                <span className="text-[13px] font-extrabold leading-tight">{b.label}</span>
                <span className="text-[9px] text-slate-300 leading-tight">{b.sub}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* セリフ欄：タップで進む */}
      <button
        type="button"
        onClick={advance}
        className={`battle-dialogue mx-2 mb-2 flex items-center gap-2 rounded-xl bg-[#1a1510] border-2 border-amber-800/60 px-2 text-left ${
          compact ? 'py-1.5 min-h-[60px]' : 'py-2 min-h-[72px]'
        }`}
      >
        {faceUnit ? (
          <UnitFace unit={faceUnit} size="sm" />
        ) : (
          <Portrait src={null} name={speakerName || '語'} size="sm" />
        )}
        <div className="flex-1 min-w-0">
          {speakerName && <div className="text-[10px] font-extrabold text-amber-300 leading-tight">{speakerName}</div>}
          <div
            className={`text-[13px] leading-snug ${cur && cur.kind === 'speech' ? 'text-slate-50' : 'text-slate-200'} ${
              cur && (cur.kind === 'damage' || cur.final) ? 'font-bold' : ''
            }`}
            style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
          >
            {cur ? cur.kind === 'speech' ? `「${cur.text}」` : cur.text : waitingInput && actor ? `${actor.name}の番です。行動を選んでください。` : ''}
          </div>
        </div>
        {!waitingInput && !finished && !mode && <span className="text-amber-300 text-xs animate-bounce">▼</span>}
      </button>
    </div>
  );
}

// 【試作】仮のデータで戦闘画面を試す（URLに ?demo=battle を付けて開く）
function demoBattleState() {
  const at = (o) => ({ str: 18, vit: 16, agi: 17, int: 12, mnd: 12, luk: 13, ...o });
  const ally = (o) => ({ passives: { crit: 0, heal: 0, duration: 0 }, stance: 'balanced', ...o });
  return createBattle({
    allies: [
      ally({
        id: 'player',
        name: 'アレン',
        isPlayer: true,
        gender: 'male',
        firstPerson: '俺',
        combatRole: 'striker',
        formation: 'front',
        weaponType: 'physical',
        trust: 1000,
        portrait: portraitFiles('male_ore')[0] || null,
        attr: at({ str: 22, agi: 19 }),
        hp: 150,
        maxHp: 150,
        sp: 70,
        maxSp: 70,
        mp: 25,
        maxMp: 25,
        skills: [battleSkill('ST-A1', 2), battleSkill('ST-A2'), battleSkill('ST-B1', 2), battleSkill('ST-C1')],
      }),
      ally({
        id: 'kyle',
        name: 'カイル',
        gender: 'male',
        firstPerson: '俺',
        combatRole: 'tank',
        formation: 'front',
        weaponType: 'physical',
        trust: 600,
        portrait: portraitFiles('npc_kyle')[0] || null,
        attr: at({ vit: 24, agi: 13 }),
        hp: 190,
        maxHp: 190,
        sp: 70,
        maxSp: 70,
        mp: 15,
        maxMp: 15,
        skills: [battleSkill('TA-A2'), battleSkill('TA-B1'), battleSkill('TA-B2'), battleSkill('TA-C1')],
      }),
      ally({
        id: 'mina',
        name: 'ミナ',
        gender: 'female',
        firstPerson: '私',
        combatRole: 'healer',
        formation: 'back',
        weaponType: 'magic',
        trust: 200,
        portrait: portraitFiles('npc_mina')[0] || null,
        attr: at({ str: 9, int: 19, mnd: 22, agi: 15 }),
        hp: 110,
        maxHp: 110,
        sp: 20,
        maxSp: 20,
        mp: 80,
        maxMp: 80,
        skills: [battleSkill('HE-A1'), battleSkill('HE-A2'), battleSkill('HE-B2'), battleSkill('HE-C1')],
      }),
      ally({
        id: 'sera',
        name: 'セラ',
        gender: 'female',
        firstPerson: '私',
        combatRole: 'caster',
        formation: 'back',
        weaponType: 'magic',
        trust: 160,
        portrait: portraitFiles('npc_sera')[0] || null,
        attr: at({ str: 9, int: 20, mnd: 17, agi: 18 }),
        hp: 105,
        maxHp: 105,
        sp: 20,
        maxSp: 20,
        mp: 80,
        maxMp: 80,
        skills: [battleSkill('EN-A1'), battleSkill('EN-B2'), battleSkill('EN-C1'), battleSkill('EN-C2')],
      }),
    ],
    enemies: buildEncounter({ name: '大角ウサギの群れの主', level: 3, archetype: 'agile', difficulty: 'hard' }, true),
    ctx: { formationLabels: { front: '前列', middle: '中列', back: '後列' } },
  });
}

export function BattleDemo() {
  const [round, setRound] = useState(0);
  const [initial, setInitial] = useState(demoBattleState);
  const restart = () => {
    setInitial(demoBattleState());
    setRound((r) => r + 1);
  };
  return (
    <BattleScreen
      key={round}
      initial={initial}
      title={`【試作 ${APP_BUILD.split(' ').pop()}】群れの主との対決`}
      onFinish={restart}
      extraHeader={
        <button type="button" onClick={restart} className="px-2 py-1 rounded-full text-[10px] border border-slate-600 bg-slate-800">
          最初から
        </button>
      }
    />
  );
}

// 新しい版のお知らせ：Safariが古い版を表示し続けることがあるため、開いたとき・画面に戻ったときに
// サーバー上の index.html の版番号を確かめ、手元より新しければ読み込み直しを勧める
function buildNumberOf(text) {
  const m = String(text || '').match(/20\d\d-\d\d-\d\d #(\d+)/);
  return m ? Number(m[1]) : 0;
}

function UpdateNotice() {
  const [latest, setLatest] = useState(0);
  useEffect(() => {
    if (window.location.protocol === 'file:') return undefined;
    const check = () =>
      fetch(`./index.html?check=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.text() : ''))
        .then((t) => setLatest(buildNumberOf(t)))
        .catch(() => {});
    check();
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  if (!latest || latest <= buildNumberOf(APP_BUILD)) return null;
  const reload = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(latest));
    window.location.replace(url.toString());
  };
  return (
    <div
      className="fixed top-0 inset-x-0 z-[70] flex items-center gap-2 bg-amber-500 text-black px-3 py-2 text-[12px] font-bold shadow-lg"
      style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}
    >
      <span className="flex-1">新しい版（#{latest}）があります。今は #{buildNumberOf(APP_BUILD)} を表示しています。</span>
      <button type="button" onClick={reload} className="px-3 py-1 rounded-lg bg-black text-amber-200 font-extrabold shrink-0">
        読み込み直す
      </button>
    </div>
  );
}

export default function App() {
  const [saveData, setSaveData] = useState(() => loadFromAnyBackup());
  // 前回の依頼の途中（あれば）：行程と戦闘を続きから再開する
  const [restoredQuest] = useState(() => loadQuestInProgress(saveData));
  const [activeTab, setActiveTab] = useState('adventure');
  const [selectedGuildTab, setSelectedGuildTab] = useState('subjugation');
  const [townSubTab, setTownSubTab] = useState('tavern');
  const [shopMode, setShopMode] = useState('buy');
  const [partySubTab, setPartySubTab] = useState('status');
  const [selectedRosterId, setSelectedRosterId] = useState('player');

  // 新規キャラ作成フォーム状態
  const [createName, setCreateName] = useState('アレン');
  const [createGender, setCreateGender] = useState('male');
  const [createPortrait, setCreatePortrait] = useState('');
  const [createRole, setCreateRole] = useState('striker');
  const createStyle = ROLE_SKILL_META[createRole]?.style || 'physical';
  const [isEditingPortrait, setIsEditingPortrait] = useState(false);
  const [createGoal, setCreateGoal] = useState('辺境から名を上げ、いつか自分だけの酒場兼ギルド支部を構える');
  const [createStrategy, setCreateStrategy] = useState('敏捷と剣技を磨き、仲間の隊列と引き際を見極めて堅実に生き延びる');
  const [createTraits, setCreateTraits] = useState('打たれ弱いが身のこなしが軽く、観察眼と面倒見の良さに優れる');
  const [createSpecialty, setCreateSpecialty] = useState(
    '【行商人の護衛見習い歴 ＆ 街道宿のネットワーク】各地の宿場町の噂話と荷物運びの段取りに顔が利く'
  );
  const [showImportBox, setShowImportBox] = useState(false);

  // プロフィール再編集フォーム
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editGoal, setEditGoal] = useState('');
  const [editStrategy, setEditStrategy] = useState('');
  const [editTraits, setEditTraits] = useState('');
  const [editSpecialty, setEditSpecialty] = useState('');

  // 依頼進行・ダイス・戦闘レポート・モーダル状態
  const [activeQuest, setActiveQuest] = useState(() => restoredQuest?.activeQuest || null);
  // 戦闘中：{ id, state, events, title, isBoss, remainingEffects }。state は1手ごとに liveBattleRef と別保存に書く
  const [liveBattle, setLiveBattle] = useState(() => restoredQuest?.battle || null);
  const liveBattleRef = useRef(restoredQuest?.battle || null);
  const [dicePopup, setDicePopup] = useState(null);
  const [battleReport, setBattleReport] = useState(null);
  const [popupQueue, setPopupQueue] = useState([]);
  // 支え合い：関わりの画面（{ mode, mult, uMult, step, targetId, hyp, result, after }）・夜の過ごし方・仲間の指摘
  const [careTalk, setCareTalk] = useState(null);
  const [careNight, setCareNight] = useState(null);
  const [pendingPoint, setPendingPoint] = useState(null);
  const [pendingSupport, setPendingSupport] = useState(null); // 助け合い：仲間が主人公を支える
  const [resumeLodging, setResumeLodging] = useState(null); // ふり返り・支えのあと、宿の続きへ
  // 人を導く：対処を待つ問題行動の列（{ memberId, incidentId, harm, harmYen, client }）と、対処の結果
  // ふり返り：{ source: 'battle'|'night', events: [{ memberId, manifestId, side, traitId, harm, harmYen, client, other }], pick, result, spot }
  const [review, setReview] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');

  // 会話タブ状態
  const [talkTargetId, setTalkTargetId] = useState('npc_garick');
  const [talkInput, setTalkInput] = useState('');
  const chatEndRef = useRef(null);

  // 宿泊・夜物語状態
  const [selectedStoryTheme, setSelectedStoryTheme] = useState('human_drama');
  const [nightStoryModal, setNightStoryModal] = useState(null);
  const [confirmResetStep, setConfirmResetStep] = useState(false);
  const aiState = useAiState();

  // ==========================================================================
  // リアルタイムAI会話劇：場面ごとの生成状態（loading / ready / failed）
  // ==========================================================================
  const [sceneMap, setSceneMap] = useState({});
  // 同じ依頼の中で直前の場面の会話を次の場面に渡し、話をつなげる
  const questSceneMemoRef = useRef([]);

  // 場面を用意する（まだAIは使わない）。会話欄の「AIで会話を紡ぐ」を押したときに generateScene で作る
  const startScene = (spec) => {
    const id = `scene_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    setSceneMap((prev) => {
      // 古い場面は捨てて直近12件だけ保持
      const kept = Object.fromEntries(Object.entries(prev).slice(-11));
      return { ...kept, [id]: { id, status: 'idle', spec } };
    });
    return id;
  };

  const generateScene = (id) => {
    const entry = sceneMap[id];
    if (!entry || entry.status !== 'idle') return;
    const spec = entry.spec;
    const memoTarget = questSceneMemoRef;
    setSceneMap((prev) => ({ ...prev, [id]: { id, status: 'loading', startedAt: Date.now() } }));
    generateSceneDialogue(spec)
      .then((scene) => {
        if (spec.kind !== 'complete') memoTarget.current = scene.lines.slice(-4);
        setSceneMap((prev) => ({ ...prev, [id]: { id, status: 'ready', startedAt: prev[id]?.startedAt, ...scene } }));
      })
      .catch((err) => {
        setSceneMap((prev) => ({
          ...prev,
          [id]: { id, status: 'failed', startedAt: prev[id]?.startedAt, message: err?.message || '' },
        }));
      });
  };
  sceneGenerateRef.current = generateScene;

  // 今の章の空気を、すべてのAIへの指示に添える
  useEffect(() => {
    const ch = storyChapter(saveData?.story?.chapter);
    setStoryContextNote(ch ? `${ch.label}「${ch.title}」：${ch.summary}／町の空気：${ch.mood}` : '');
  }, [saveData?.story?.chapter]);

  // オートセーブ同期
  useEffect(() => {
    if (saveData) {
      persistAllBackups(saveData);
    }
  }, [saveData]);

  // 会話履歴の自動スクロール
  useEffect(() => {
    if (activeTab === 'talk' && chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeTab, talkTargetId, saveData?.talkHistories]);

  // 人を導く：街・取引タブに入ったら、その日の店の空気が決まる（仲間が店主と揉める／値切ってくれる）
  useEffect(() => {
    if (activeTab !== 'town' || !saveData || !(saveData.party || []).length) return;
    const day = saveData.worldState.day;
    if (saveData.worldState.shopMood?.day === day) return;
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    const names = careNames(ns);
    const members = activeMemberIds(ns);
    ns.worldState.shopMood = { day, buy: 1, sell: 1 };
    for (const id of [...members].sort(() => Math.random() - 0.5)) {
      const m = rollManifest(care, id, 'town', { day });
      if (!m) continue;
      const ev = { day, memberId: id, manifestId: m.id, side: m.side, traitId: m.traitId, line: manifestTexts(care, id, m, {}).line };
      if (m.id === 'T-1') {
        ns.worldState.shopMood = { day, buy: 1.2, sell: 0.8 };
        ev.harm = '今日の店の買値+20%・売値−20%';
      } else if (m.id === 'T-2') {
        const lost = Math.min(ns.worldState.yen, 500 + Math.floor(Math.random() * 16) * 100);
        ns.worldState.yen -= lost;
        ev.harm = `パーティの財布から${formatYen(lost)}減っていた`;
        ev.harmYen = lost;
      } else if (m.id === 'L-13') {
        ns.worldState.shopMood = { day, buy: 0.9, sell: 1 };
        ev.harm = '今日の店の買値−10%';
      }
      recordTraitEvent(care, ev);
      enqueuePopups([traitPopup(names, ev, m)]);
      break;
    }
    // 助け合い：町で仲間が差し入れをくれる
    const sup = rollSupport(ns, 'town', members, { day, names });
    setSaveData(ns);
    if (sup) setPendingSupport(sup);
  }, [activeTab, saveData?.worldState?.day]);

  // 依頼の途中（行程・戦闘）を別保存：依頼が終わったら消す
  useEffect(() => {
    if (saveData) persistQuestInProgress(saveData, activeQuest, liveBattleRef.current);
  }, [activeQuest, liveBattle]);

  const enqueuePopups = (items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    setPopupQueue((prev) => [...prev, ...items]);
  };

  // ==========================================================================
  // 新規キャラクター作成
  // ==========================================================================
  const handleCreateCharacter = (e) => {
    e.preventDefault();
    const cleanName = createName.trim() || '名無しの旅人';
    const analysis = analyzeFreeTextTraits(createGoal, createStrategy, `${createTraits} ${createSpecialty}`);

    const baseAttr = {
      str: Math.round(10 * analysis.weights.str),
      vit: Math.round(10 * analysis.weights.vit),
      agi: Math.round(10 * analysis.weights.agi),
      int: Math.round(10 * analysis.weights.int),
      mnd: Math.round(10 * analysis.weights.mnd),
      luk: Math.round(10 * analysis.weights.luk),
    };

    const maxHp = Math.round((55 + baseAttr.vit * 4) * analysis.mults.hp);
    const maxSp = Math.round((35 + (baseAttr.str + baseAttr.agi) * 1.4) * analysis.mults.sp);
    const maxMp = Math.round((30 + (baseAttr.int + baseAttr.mnd) * 1.5) * analysis.mults.mp);

    // 選んだ系統（物理系／魔法系）に合わせた初期武器
    const starterWeapon = { ...buildStarterWeapon(createStyle, 1), uid: 'eq_start_w' };
    const starterArmor = {
      uid: 'eq_start_a',
      name: '旅人の革鎧',
      slot: 'armor',
      rarity: 'common',
      enhanceLevel: 0,
      enhanceBonusRatio: 0,
      stats: { str: 0, vit: 3, agi: 1, int: 0, mnd: 0, luk: 0 },
      passive: null,
      baseValue: 1500,
    };

    const minorEvt = generateWorldEvent('minor', 1);
    const majorEvt = generateWorldEvent('major', 1);

    const initialData = {
      version: 5,
      profile: {
        name: cleanName,
        gender: createGender,
        firstPerson: createGender === 'male' ? '俺' : '私',
        portrait: createPortrait || pickPortrait(createGender, null),
        role: createRole,
        combatStyle: createStyle,
        formation: ROLE_META[createRole]?.defaultFormation || 'middle',
        stance: 'balanced',
        freeText: {
          lifeGoal: createGoal.trim() || '辺境から名を上げる',
          growthStrategy: createStrategy.trim() || '堅実に生き延びる',
          innateTraits: createTraits.trim() || '観察眼に優れる',
          specialtyAndConnections: createSpecialty.trim() || pickRandomSpecialtyConnection(),
        },
        traitBiases: {
          weights: analysis.weights,
          mults: analysis.mults,
          preferredGuild: analysis.preferredGuild,
        },
      },
      tactics: {
        priority: 'balanced',
        conserveRatio: 0.15,
        healThreshold: 0.55,
        retreatHpThreshold: 0.18,
      },
      status: {
        level: 1,
        exp: 0,
        nextLevelExp: expToNextLevel(1),
        condition: 'good',
        mood: 'calm',
        attributes: baseAttr,
        resources: {
          hp: { current: maxHp, max: maxHp },
          sp: { current: maxSp, max: maxSp, regenPerTurn: 6 },
          mp: { current: maxMp, max: maxMp, regenPerTurn: 6 },
        },
      },
      reputation: {
        fame: 10,
        epithet: {
          current: '駆け出しの旅人',
          history: ['駆け出しの旅人'],
        },
      },
      guilds: {
        subjugation: { rankIndex: 0, contribution: 0, nextContrib: 100 },
        exploration: { rankIndex: 0, contribution: 0, nextContrib: 100 },
        commerce: { rankIndex: 0, contribution: 0, nextContrib: 100 },
        mediation: { rankIndex: 0, contribution: 0, nextContrib: 100 },
      },
      worldState: {
        day: 1,
        yen: 25000,
        missionsToday: 0,
        maxMissionsPerDay: 3,
        talksToday: 0,
        maxTalksPerDay: 10,
        dailyLogs: ['1日目：城塞都市の冒険者ギルドに登録し、新たな旅立ちの日を迎えた。'],
        lastNightSummary: '',
        activeDailyBuff: null,
        weather: rollDailyWeather(),
      },
      equipments: {
        weapon: starterWeapon,
        armor: starterArmor,
        accessory: null,
      },
      inventoryEquipments: [],
      lootBag: [],
      skills: createSkillState(createRole, 1),
      party: [],
      escortCompanion: null,
      tavernCandidates: [0, 1, 2, 3].map(() => generateSingleTavernCandidate(1, createTraits)),
      npcs: createInitialTownNpcs(),
      worldEvents: {
        current: { minor: minorEvt, major: majorEvt },
        history: [],
      },
      boardMissions: [],
      specialMissions: [],
      chronicle: [
        {
          id: 'chr_init_1',
          day: 1,
          tag: '旅立ち',
          title: 'ギルド登録の誓い',
          text: `${cleanName}は志を胸に冒険者ギルドの門を叩いた。`,
        },
      ],
      actionTracker: {
        missionsCompleted: 0,
        physicalSkillsUsed: 0,
        magicSkillsUsed: 0,
        evasions: 0,
        damageTaken: 0,
        nearDeathSurvivals: 0,
        tradesAndNegotiations: 0,
      },
      talkHistories: {},
      story: createStoryState(),
    };

    initialData.boardMissions = buildMissionBlueprints(initialData);
    ensureCare(initialData);
    setSaveData(initialData);
    enqueuePopups([
      {
        title: '冒険の幕開け！',
        bullets: [
          `${cleanName}の冒険者登録が完了しました`,
          '支度金 25,000円 と初期武具・基本スキルを獲得',
        ],
        dialogues: [],
      },
    ]);
  };

  // ==========================================================================
  // 戦闘結果または非戦闘行程の確定処理（戦闘チャット再生完了後に呼び出される）
  // ==========================================================================
  // 行程の結果を計算する（画面には反映しない）。戦闘の場合はシミュレーション直後に呼び、
  // 結果をもとに完了場面の会話を戦闘チャット再生中に先行生成する。
  // ctx: { foundLoot, foundYen, isBoss } … ダイス判定ポップアップ由来の値を明示的に受け取る
  const computeStepResolution = (simOrNull, ctx = {}) => {
    const nextSave = safeClone(saveData);
    const memo = questSceneMemoRef.current;
    const mission = activeQuest.mission;
    const updatedLoots = [...activeQuest.pendingLoots];
    const updatedEquips = [...activeQuest.pendingEquips];
    let updatedYen = activeQuest.pendingYen;
    const updatedCombats = [...activeQuest.combats];

    if (ctx.foundLoot) {
      updatedLoots.push(ctx.foundLoot);
    }
    if ((ctx.foundYen || 0) > 0) {
      updatedYen += ctx.foundYen;
    }

    if (simOrNull) {
      const isBoss = Boolean(ctx.isBoss);
      const sim = simOrNull;
      updatedCombats.push({
        enemyName: sim.enemyName,
        outcome: sim.outcome,
        logs: sim.logs,
        chatEvents: sim.chatEvents || [],
        keyMoments: sim.keyMoments || [],
      });
      nextSave.actionTracker = sim.updatedTracker;

      const pAfter = sim.alliesAfter[0];
      nextSave.status.resources.hp.current = pAfter.hp;
      // SP・MPは戦闘後も回復しない（宿での休息とレベルアップのみ）
      nextSave.status.resources.sp.current = Math.max(0, pAfter.sp);
      nextSave.status.resources.mp.current = Math.max(0, pAfter.mp);

      nextSave.party.forEach((m) => {
        const mAfter = sim.alliesAfter.find((a) => a.id === m.id);
        if (mAfter) {
          m.resources.hp.current = Math.max(1, mAfter.hp);
          m.resources.sp.current = Math.max(0, mAfter.sp);
          m.resources.mp.current = Math.max(0, mAfter.mp);
        }
      });

      if (sim.outcome === 'defeat') {
        const lostYen = Math.floor(nextSave.worldState.yen * 0.5);
        nextSave.worldState.yen -= lostYen;
        nextSave.lootBag = [];
        nextSave.status.resources.hp.current = Math.max(1, Math.round(nextSave.status.resources.hp.max * 0.2));
        nextSave.status.condition = 'exhausted';
        nextSave.status.mood = 'gloomy';
        nextSave.worldState.missionsToday = (nextSave.worldState.missionsToday || 0) + 1;
        nextSave.worldState.dailyLogs.push(`依頼「${mission.title}」の途中で力尽き、戦利品と所持金 ${formatYen(lostYen)} を失った。`);

        const endedEscort = nextSave.escortCompanion;
        nextSave.escortCompanion = null;
        const defeatNotes = [
          `任務失敗……全滅により道中の戦利品をすべて失いました。`,
          `治療費と救助費用として所持金の半分（${formatYen(lostYen)}）を失いました。`,
          ...applyRankUpFailure(nextSave, mission),
          ...applyStoryMissionOutcome(nextSave, mission, 'defeat'),
        ];

        return {
          kind: 'defeat',
          nextSave,
          nextActiveQuest: null,
          battleReport: {
            missionTitle: mission.title,
            allWon: false,
            combats: updatedCombats,
            narrativeText: buildFallbackBattleNarrative(nextSave, mission.title, updatedCombats, false),
            isWritingNarrative: false,
            summaryNotes: defeatNotes,
          },
          popups: [
            { title: '任務失敗……', bullets: defeatNotes, withScene: true },
            ...(endedEscort
              ? [{ title: '同行期間終了', bullets: [`${endedEscort.name}との1回の同行が終了し、街で別れました`] }]
              : []),
          ],
          sceneSpec: buildCompleteSceneSpec(
            saveData,
            mission,
            'defeat',
            [
              `「${sim.enemyName}」との戦いでパーティは全滅し、救助されて街へ運ばれた`,
              `依頼は失敗。治療費と救助費用で所持金の半分（${formatYen(lostYen)}）と、道中の戦利品をすべて失った`,
              ...(mission.isRankUp ? ['昇格試験は不合格となり、積み上げた貢献度を失った'] : []),
              ...(endedEscort ? [`${endedEscort.name}との1回限りの同行はここで終わる`] : []),
            ],
            [],
            memo
          ),
        };
      }

      if (sim.outcome === 'retreat') {
        updatedLoots.forEach((l) => nextSave.lootBag.push({ uid: `lt_${Date.now()}_${Math.random()}`, lootId: l.id }));
        updatedEquips.forEach((eq) => nextSave.inventoryEquipments.push(eq));
        nextSave.worldState.yen += updatedYen;
        nextSave.status.mood = 'wary';
        nextSave.worldState.missionsToday = (nextSave.worldState.missionsToday || 0) + 1;
        nextSave.worldState.dailyLogs.push(`依頼「${mission.title}」の途中で戦略撤退し、道中の発見品を持ち帰った。`);

        const endedEscort = nextSave.escortCompanion;
        nextSave.escortCompanion = null;
        const retreatNotes = [
          `戦略撤退によりパーティは生還しました（依頼報酬は未達成のため獲得なし）。`,
          ...applyRankUpFailure(nextSave, mission),
          ...applyStoryMissionOutcome(nextSave, mission, 'retreat'),
          ...(updatedYen > 0 ? [`道中で見つけた臨時収入 ${formatYen(updatedYen)} を持ち帰りました。`] : []),
          ...(updatedLoots.length > 0 ? [`道中で発見した戦利品 ${updatedLoots.map((l) => l.name).join('・')} を持ち帰りました。`] : []),
        ];

        return {
          kind: 'retreat',
          nextSave,
          nextActiveQuest: null,
          battleReport: {
            missionTitle: mission.title,
            allWon: false,
            combats: updatedCombats,
            narrativeText: buildFallbackBattleNarrative(nextSave, mission.title, updatedCombats, false),
            isWritingNarrative: false,
            summaryNotes: retreatNotes,
          },
          popups: [
            { title: '戦略撤退・帰還', bullets: retreatNotes, withScene: true },
            ...(endedEscort
              ? [{ title: '同行期間終了', bullets: [`${endedEscort.name}との1回の同行が終了し、街で別れました`] }]
              : []),
          ],
          sceneSpec: buildCompleteSceneSpec(
            saveData,
            mission,
            'retreat',
            [
              `「${sim.enemyName}」との戦いで劣勢となり、戦略撤退して全員生還した`,
              '依頼は未達成のため報酬はない',
              ...(mission.isRankUp ? ['昇格試験は不合格となり、積み上げた貢献度を失った'] : []),
              ...(updatedYen > 0 ? [`道中で見つけた臨時収入 ${formatYen(updatedYen)} は持ち帰った`] : []),
              ...(updatedLoots.length > 0 ? [`道中の戦利品（${updatedLoots.map((l) => l.name).join('・')}）は持ち帰った`] : []),
              ...(endedEscort ? [`${endedEscort.name}との1回限りの同行はここで終わる`] : []),
            ],
            [],
            memo
          ),
        };
      }

      if (Math.random() < (isBoss ? 0.9 : 0.7)) {
        const dropLoot = rollDropLoot(isBoss);
        if (dropLoot) updatedLoots.push(dropLoot);
      }
      if (Math.random() < (isBoss ? 0.55 : 0.22)) {
        updatedEquips.push(generateRandomDroppedEquipment(mission.enemyLevel, isBoss));
      }
    }

    const nextStepIdx = activeQuest.currentStepIndex + 1;
    if (nextStepIdx < mission.steps.length) {
      return {
        kind: 'next',
        nextSave,
        nextActiveQuest: {
          ...activeQuest,
          currentStepIndex: nextStepIdx,
          combats: updatedCombats,
          pendingLoots: updatedLoots,
          pendingEquips: updatedEquips,
          pendingYen: updatedYen,
          effects: ctx.remainingEffects || [],
          rollerId: null, // 次の行程では判定役を選び直す
        },
        battleReport: null,
        popups: [],
        sceneSpec: null,
      };
    }

    // ==================== 全行程完了・依頼達成処理 ====================
    const totalYenGain = (mission.rewardYen || 5000) + updatedYen;
    const guildId = mission.guildId || 'subjugation';

    nextSave.worldState.yen += totalYenGain;
    nextSave.worldState.missionsToday = (nextSave.worldState.missionsToday || 0) + 1;
    nextSave.reputation.fame += 6 + Math.floor((mission.enemyLevel || 1) * 1.5);
    nextSave.actionTracker.missionsCompleted = (nextSave.actionTracker.missionsCompleted || 0) + 1;
    nextSave.status.condition = nextSave.status.resources.hp.current / nextSave.status.resources.hp.max < 0.4 ? 'tired' : nextSave.status.condition;
    nextSave.status.mood = 'high';

    updatedLoots.forEach((l) => nextSave.lootBag.push({ uid: `lt_${Date.now()}_${Math.random()}`, lootId: l.id }));
    updatedEquips.forEach((eq) => nextSave.inventoryEquipments.push(eq));

    nextSave.specialMissions = (nextSave.specialMissions || []).filter((sm) => sm.id !== mission.id);

    const clearBullets = [
      `依頼「${mission.title}」の全${mission.steps.length}行程を踏破`,
      `報奨金 ${formatYen(mission.rewardYen)}（道中発見込み 計 +${formatYen(totalYenGain)}）獲得`,
      ...updatedLoots.map((l) => `戦利品「${l.name}」を獲得`),
      ...updatedEquips.map((eq) => `【装備入手】「${eq.name}」を獲得`),
    ];
    // 完了場面の会話に渡す事実（AIはここにない数値・アイテムを作らない）
    const clearFacts = [
      `依頼「${mission.title}」の全${mission.steps.length}行程を踏破し、標的「${mission.enemyName || '標的'}」を打ち倒した`,
      `依頼人から報奨金 ${formatYen(mission.rewardYen)} を受け取る（道中の発見と合わせて計 ${formatYen(totalYenGain)}）`,
      ...(updatedLoots.length > 0 ? [`持ち帰った戦利品：${updatedLoots.map((l) => l.name).join('・')}`] : []),
      ...(updatedEquips.length > 0 ? [`手に入れた装備：${updatedEquips.map((eq) => eq.name).join('・')}`] : []),
    ];
    const clearExtraCast = [];

    const popupsToShow = [
      {
        title: mission.isPersonalMission ? '特命ミッション達成！' : '依頼達成！',
        bullets: clearBullets,
        withScene: true,
      },
    ];
    const summaryNotes = [...clearBullets];

    const gState = nextSave.guilds[guildId];
    if (gState) {
      const gmMeta = GUILD_META[guildId];
      const announceRankUp = (newRankLabel, extra = []) => {
        const rankBullets = [`${gmMeta.name}ランクが「${newRankLabel}」へ昇進！`, ...extra];
        summaryNotes.push(...rankBullets);
        clearFacts.push(`この功績で主人公の${gmMeta.name}ランクが「${newRankLabel}」へ昇進する（ギルド長から告げられる）`);
        popupsToShow.push({ title: 'ランクアップ！', bullets: rankBullets });
      };
      if (mission.isRankUp) {
        // 昇格試験に合格：文字ランクが上がり、新しい推奨レベル帯の依頼が解放される
        gState.rankIndex = Math.min(RANK_LABELS.length - 1, gState.rankIndex + 1);
        gState.contribution = 0;
        gState.rankUpReady = false;
        const tier = RANK_TIERS[rankTierIndex(gState.rankIndex)];
        announceRankUp(RANK_LABELS[gState.rankIndex], [`推奨Lv.${tier.lo}〜${tier.hi}の依頼が受けられるようになりました`]);
      } else {
        gState.contribution += mission.rewardContrib || 0;
        gState.nextContrib = CONTRIB_PER_RANK;
        if (gState.contribution >= gState.nextContrib && gState.rankIndex < RANK_LABELS.length - 1) {
          if (isTierPromotion(gState.rankIndex)) {
            // 文字の変わる昇格は自動では上がらず、昇格試験の挑戦権を得る
            gState.contribution = gState.nextContrib;
            if (!gState.rankUpReady) {
              gState.rankUpReady = true;
              const nextLabel = RANK_LABELS[gState.rankIndex + 1];
              const bullets = [`${gmMeta.name}の昇格試験（「${nextLabel}」）に挑戦できるようになりました`];
              summaryNotes.push(...bullets);
              clearFacts.push(`ギルド長から「${nextLabel}」への昇格試験を受ける資格を認められる`);
              popupsToShow.push({ title: '昇格試験の挑戦権を獲得！', bullets });
            }
          } else {
            gState.contribution -= gState.nextContrib;
            gState.rankIndex += 1;
            announceRankUp(RANK_LABELS[gState.rankIndex]);
          }
        }
      }
    }

    nextSave.party.forEach((ally) => bondGain(nextSave, ally.id, { trust: 6 }));

    if (mission.isPersonalMission && mission.targetNpcId) {
      let contributedNpc = null;
      const markContributed = (arr) => {
        const found = arr.find((x) => x.id === mission.targetNpcId);
        if (found) {
          found.goalContributed = true;
          found.trust = clamp((found.trust || 0) + 45, 0, 1000);
          found.affection = clamp((found.affection || 0) + 25, 0, 1000);
          found.memoryLog = [
            `人生の目的「${found.freeText?.lifeGoal?.slice(0, 18)}…」に貢献してもらった！`,
            ...(found.memoryLog || []),
          ].slice(0, 4);
          contributedNpc = found;
        }
      };
      markContributed(nextSave.tavernCandidates);
      markContributed(nextSave.npcs);
      markContributed(nextSave.party);

      if (contributedNpc) {
        const goalSnippet = (contributedNpc.freeText?.lifeGoal || '悲願').slice(0, 26);
        const unlockBullets = [
          `${contributedNpc.name}の人生の目的「${goalSnippet}…」に貢献達成`,
          `${contributedNpc.name}の信頼度 +45 / 好感度 +25`,
          contributedNpc.combatRole
            ? `${contributedNpc.name}への「パーティ勧誘」および「1回同行依頼」が解放`
            : `${contributedNpc.name}への「1回同行依頼」が解放`,
        ];
        summaryNotes.push(...unlockBullets);
        clearFacts.push(
          `${contributedNpc.name}の人生の目的「${goalSnippet}…」に大きく貢献した。${contributedNpc.name}は主人公に身を預ける覚悟を固め、深く感謝している`
        );
        clearExtraCast.push(castFromMember(contributedNpc, '特命の依頼人'));
        popupsToShow.push({ title: '覚悟完了・勧誘＆同行解放！', bullets: unlockBullets });
      }
    }

    if (nextSave.escortCompanion) {
      const finishedEscort = nextSave.escortCompanion;
      nextSave.escortCompanion = null;
      const updateEscortAffinity = (arr) => {
        const found = arr.find((x) => x.id === finishedEscort.id);
        if (found) {
          found.affection = clamp((found.affection || 0) + 12, 0, 1000);
          found.trust = clamp((found.trust || 0) + 10, 0, 1000);
        }
      };
      updateEscortAffinity(nextSave.tavernCandidates);
      updateEscortAffinity(nextSave.npcs);

      popupsToShow.push({
        title: '同行期間終了',
        bullets: [
          `${finishedEscort.name}との1回のミッション同行が完了し、街で別れました`,
          `${finishedEscort.name}の好感度 +12 / 信頼度 +10（何度でも再同行を依頼可能）`,
        ],
      });
      clearFacts.push(`${finishedEscort.name}との1回限りの同行はここで終わり、別れの挨拶を交わす`);
    }

    nextSave.worldState.dailyLogs.push(`依頼「${mission.title}」を達成し、報奨金 ${formatYen(totalYenGain)} を得た。`);
    nextSave.chronicle.unshift({
      id: `chr_${Date.now()}`,
      day: nextSave.worldState.day,
      tag: mission.isPersonalMission ? '特命達成' : '依頼達成',
      title: mission.title,
      text: `全${mission.steps.length}行程を踏破し、報酬 ${formatYen(totalYenGain)} を獲得した。`,
    });

    // 物語：物語の依頼の結果と、章の山場（指定ギルドの昇格試験）の合格
    const storyNotes = applyStoryMissionOutcome(nextSave, mission, 'clear');
    if (mission.isRankUp && mission.storyChapterNo && nextSave.story) {
      nextSave.story.flags[`ch${mission.storyChapterNo}_exam`] = true;
      storyNotes.push(`${storyChapter(mission.storyChapterNo)?.label || ''}の山場を越えた。冒険タブの物語欄で章の結びを見られます`);
    }
    if (storyNotes.length > 0) {
      summaryNotes.push(...storyNotes);
      clearFacts.push(...storyNotes);
      popupsToShow.push({ title: '物語が動いた', bullets: storyNotes });
    }

    // ランクが変わったら、そのギルドの掲示板の敵レベルと報酬を新しいランクに合わせる
    if (gState && gState.rankIndex !== saveData.guilds?.[guildId]?.rankIndex) {
      const worldMult = nextSave.worldEvents?.current?.major?.rewardMult || 1.0;
      nextSave.boardMissions = nextSave.boardMissions.map((bm) =>
        bm.guildId === guildId ? applyMissionDifficulty(bm, nextSave, worldMult) : bm
      );
    }

    if (!mission.isPersonalMission && !mission.isRankUp) {
      const freshList = buildMissionBlueprints(nextSave);
      nextSave.boardMissions = nextSave.boardMissions.map((bm) =>
        bm.id === mission.id
          ? freshList.find((f) => f.guildId === bm.guildId && f.difficulty === bm.difficulty) || bm
          : bm
      );
    }

    return {
      kind: 'clear',
      nextSave,
      nextActiveQuest: null,
      battleReport: {
        missionTitle: mission.title,
        allWon: true,
        combats: updatedCombats,
        narrativeText: buildFallbackBattleNarrative(nextSave, mission.title, updatedCombats, true),
        isWritingNarrative: false,
        summaryNotes,
      },
      popups: popupsToShow,
      // 同行者・パーティ構成は依頼中の状態（saveData）で会話させる
      sceneSpec: buildCompleteSceneSpec(saveData, mission, 'clear', clearFacts, clearExtraCast, memo),
    };
  };

  // 計算済みの結果を画面に反映する。sceneId は完了場面の会話（先行生成済み）
  const applyStepResolution = (res, sceneId) => {
    if (!res) return;
    if (res.nextSave && !res.nextActiveQuest && ['clear', 'retreat', 'defeat'].includes(res.kind)) {
      const ns = res.nextSave;
      const care = ensureCare(ns);
      const day = ns.worldState.day;
      const ids = ['player', ...activeMemberIds(ns)];
      const load = rankLoadMult(ns);
      careSharedMission(care, ids);
      careEvent(care, 'player', 'leaderMission', load);
      if (res.kind !== 'clear') {
        ids.forEach((id) => careEvent(care, id, 'missionFail', load));
        // 絆：失敗・撤退で信頼が下がり、主人公は背負う
        const drops = activeMemberIds(ns).map((id) => bondDrop(ns, id, 'missionFail')).filter(Boolean);
        playerBurden(care, 'missionFail');
        if (drops.length) res.popups = [...(res.popups || []), { title: '仲間の気持ち', bullets: drops.map(dropText), dialogues: [] }];
      }
      if ((ns.worldState.missionsToday || 0) >= (ns.worldState.maxMissionsPerDay || 3)) ids.forEach((id) => careEvent(care, id, 'fullDay', load));
      // 人を導く：依頼人・ギルド長との揉め事、なくした戦利品、隠していた怪我／交渉をまとめる
      const mission = activeQuest.mission;
      const names = careNames(ns);
      const members = activeMemberIds(ns);
      members.forEach((id) => addGrowth(care.people[id], LEAD_RULES.growthMission));
      for (const id of [...members].sort(() => Math.random() - 0.5)) {
        const m = rollManifest(care, id, 'mission', {
          day,
          filter: (x) =>
            (res.kind === 'clear' || ['M-5', 'M-6'].includes(x.id)) && (x.id !== 'M-5' || ((activeQuest.pendingLoots || []).length > 0 && ns.lootBag.length > 0)),
        });
        if (!m) continue;
        const ev = { day, memberId: id, manifestId: m.id, side: m.side, traitId: m.traitId, client: mission.clientName || '依頼人', line: manifestTexts(care, id, m, {}).line };
        const g = ns.guilds[mission.guildId || 'subjugation'];
        if (m.id === 'M-1') {
          ev.harmYen = Math.round((mission.rewardYen || 0) / 2);
          ns.worldState.yen = Math.max(0, ns.worldState.yen - ev.harmYen);
          ev.harm = `報酬が半分になった（−${formatYen(ev.harmYen)}）`;
        } else if (m.id === 'M-2') {
          const lost = Math.round((mission.rewardContrib || 0) / 2);
          if (g) g.contribution = Math.max(0, (g.contribution || 0) - lost);
          ev.harm = `ギルドの評価が下がった（貢献度−${lost}）`;
        } else if (m.id === 'M-5') {
          ns.lootBag.pop();
          ev.harm = '道中の戦利品を1つ失った';
        } else if (m.id === 'M-6') {
          care.people[id].lead.hiddenInjury = true;
          ev.harm = '次の戦闘、本人は怪我を抱えたまま戦う（開始時HP−30%）';
        } else if (m.id === 'L-10' || m.id === 'L-12') {
          const bonus = Math.round((mission.rewardYen || 0) * (m.id === 'L-10' ? 0.2 : 0.1) * (m.power || 1));
          ns.worldState.yen += bonus;
          ev.harm = `報酬+${formatYen(bonus)}`;
        } else if (m.id === 'L-11') {
          const gain = Math.round((mission.rewardContrib || 0) * 0.2 * (m.power || 1));
          if (g) g.contribution = (g.contribution || 0) + gain;
          ev.harm = `ギルドの貢献度+${gain}`;
        }
        recordTraitEvent(care, ev);
        enqueuePopups([traitPopup(names, ev, m)]);
        break;
      }
      // 罰で外れていた仲間は、この依頼が終われば戻る。依頼中に「次の依頼から外す」と言われた人は、次の依頼で外れる
      Object.values(care.people).forEach((p) => {
        if (!p.lead) return;
        p.lead.benched = false;
        if (p.lead.benchNext) {
          p.lead.benched = true;
          p.lead.benchNext = false;
        }
      });
      addSigns(care, { day, memberIds: activeMemberIds(ns), names: careNames(ns), slot: 'expedition', want: 1 });
      const point = checkPointing(care, activeMemberIds(ns), careNames(ns), day);
      if (point) setPendingPoint(point);
    }
    setSaveData(res.nextSave);
    liveBattleRef.current = null;
    setLiveBattle(null);
    setDicePopup(null);
    setActiveQuest(res.nextActiveQuest);
    if (res.battleReport) setBattleReport(res.battleReport);
    if (res.popups.length > 0) {
      enqueuePopups(res.popups.map(({ withScene, ...p }) => (withScene && sceneId ? { ...p, sceneId } : p)));
    }
  };

  // 戦闘が終わった：結果を依頼に反映し、決着がつけば完了場面の会話を作り始める
  const handleBattleFinish = (state) => {
    const lb = liveBattleRef.current;
    if (!lb || !activeQuest) return;
    const sim = battleToCombatResult(state, saveData);
    const resolution = computeStepResolution(sim, {
      isBoss: lb.isBoss,
      foundLoot: null,
      foundYen: 0,
      remainingEffects: lb.remainingEffects,
    });
    // 支え合い：戦いで心身が削られる（倒れた・HPが3割を切った・仲間が倒れるのを見た）
    if (resolution.nextSave) {
      const care = ensureCare(resolution.nextSave);
      const load = rankLoadMult(resolution.nextSave);
      const careEventR = (c, id, key) => careEvent(c, id, key, load);
      const battleEvents = (state.traitEvents || []).filter((e) => e.unitId !== 'player').map((e) => ({
        day: resolution.nextSave.worldState.day,
        memberId: e.unitId,
        manifestId: e.manifestId,
        side: e.side,
        traitId: e.traitId,
        harm: MANIFEST_BY_ID[e.manifestId]?.effect || '',
      }));
      if (battleEvents.length) setReview({ source: 'battle', events: battleEvents, pick: null, result: null });
      battleEvents.filter((e) => e.side === 'light').forEach((e) => noteLight(care, e.memberId, e.traitId, e.day));
      battleEvents.forEach((e) => {
        logTrait(care, e);
        if (e.side === 'shadow') playerBurden(care, 'shadow');
      });
      // 絆：倒れた仲間は「守ってもらえなかった」
      const fellDrops = state.units
        .filter((u) => u.side === 'ally' && !u.isPlayer && u.hp <= 0)
        .map((u) => {
          playerBurden(care, 'memberFell');
          return bondDrop(resolution.nextSave, u.id, 'fainted');
        })
        .filter(Boolean);
      if (fellDrops.length) resolution.popups = [...resolution.popups, { title: '仲間の気持ち', bullets: fellDrops.map(dropText) }];
      // 助け合い：戦いのあと、傷ついた主人公を仲間が手当てする
      {
        const pu = state.units.find((u) => u.id === 'player');
        if (state.outcome === 'victory' && pu && pu.hp > 0 && pu.hp / pu.maxHp < 0.5) {
          const sup = rollSupport(resolution.nextSave, 'afterBattle', activeMemberIds(resolution.nextSave), {
            day: resolution.nextSave.worldState.day,
            names: careNames(resolution.nextSave),
          });
          if (sup) setPendingSupport(sup);
        }
      }
      // 指導のスタイル：背中で示す・手本・期待の結果
      const playerUnit = state.units.find((u) => u.id === 'player');
      const leaderNotes = leaderAfterBattle(care, {
        victory: state.outcome === 'victory',
        playerAlive: !!playerUnit && playerUnit.hp > 0,
        traitEvents: state.traitEvents || [],
        day: resolution.nextSave.worldState.day,
        names: careNames(resolution.nextSave),
      });
      if (leaderNotes.length) resolution.popups = [...resolution.popups, { title: '指導の手応え', bullets: leaderNotes }];
      state.units.forEach((u) => {
        if (care.people[u.id]?.lead) care.people[u.id].lead.hiddenInjury = false;
      });
      const allyUnits = state.units.filter((u) => u.side === 'ally');
      const someoneFell = allyUnits.some((u) => u.hp <= 0);
      allyUnits.forEach((u) => {
        if (!care.people[u.id]) return;
        careEventR(care, u.id, 'battle');
        if (u.hp <= 0) careEventR(care, u.id, 'fainted');
        else if (u.hp / u.maxHp < 0.3) careEventR(care, u.id, 'lowHp');
        if (someoneFell && u.hp > 0) careEventR(care, u.id, 'sawFall');
      });
    }
    // 経験値：勝った戦闘で倒した敵の分だけ入る
    if (resolution.nextSave && state.outcome === 'victory') {
      const gain = state.units.filter((u) => u.side === 'enemy').reduce((t, e) => t + expForEnemy(e), 0);
      const notes = [];
      const lvPopups = [];
      grantExp(resolution.nextSave, gain, notes, [], lvPopups);
      const expLine = `経験値 +${gain}（倒した敵の分、全員に）`;
      const first = resolution.popups[0];
      if (first) resolution.popups = [{ ...first, bullets: [expLine, ...(first.bullets || [])] }, ...resolution.popups.slice(1), ...lvPopups];
      else resolution.popups = [{ title: '勝利', bullets: [expLine] }, ...lvPopups];
    }
    const sceneId = resolution.sceneSpec ? startScene(resolution.sceneSpec) : null;
    applyStepResolution(resolution, sceneId);
  };

  const handleBattleUpdate = (state, events) => {
    if (!liveBattleRef.current) return;
    liveBattleRef.current = { ...liveBattleRef.current, state, events };
    persistQuestInProgress(saveData, activeQuest, liveBattleRef.current);
  };


  // ==========================================================================
  // 支え合い：関わる（見立て → 関わり方 → 反応）
  // mode: 'night'（夜）| 'expedition'（遠征の合間・効き目半分）| 'day'（町の昼・依頼を1件使う）
  const openCareTalk = (mode, after = null) => {
    const opts = { night: { mult: 1, uMult: 1 }, expedition: { mult: 0.5, uMult: 1 }, day: { mult: 1.5, uMult: 2 } }[mode];
    setCareTalk({ mode, ...opts, step: 'who', targetId: null, hyp: null, result: null, after });
  };

  // 1on1：話題 → 切り出し → 本題 → 締め（3回のやり取り）→ 結果
  const talkNames = (ns, id, topic) => ({
    名前: careNames(ns)[id],
    主人公: ns.profile.name,
    話題: topic?.manifestId ? `この前の「${MANIFEST_BY_ID[topic.manifestId]?.name || ''}」` : '最近の調子',
  });
  const talkStep = (fn) => {
    const ns = safeClone(saveData);
    ensureCare(ns);
    const t = careTalk;
    const r = fn(ns, t, talkNames(ns, t.targetId, t.topic));
    setSaveData(ns);
    setCareTalk((cur) => cur && { ...cur, ...r.patch, log: [...(cur.log || []), r.entry], open: (cur.open || 0) + r.entry.delta });
  };
  const talkPickOpen = (apId) =>
    talkStep((ns, t, names) => {
      const r = talkOpen(ns, t.targetId, apId, names);
      return { patch: { step: 'core' }, entry: { player: myWords(ns, r.playerLine), member: r.memberLine, delta: r.delta, res: r.res } };
    });
  const talkPickCore = (choice) =>
    talkStep((ns, t, names) => {
      if (t.topic.kind === 'cond') {
        const r = talkCoreHyp(ns, t.targetId, choice, names);
        return { patch: { step: 'close', hyp: choice, coreRes: r.res }, entry: { player: myWords(ns, r.playerLine), member: r.memberLine, delta: r.delta, res: r.delta >= 2 ? 'good' : r.delta >= 1 ? 'ok' : 'bad' } };
      }
      const r = talkCoreTrait(ns, t.targetId, t.topic, choice, t.open || 0, { day: ns.worldState.day, names, rank: leaderRankUnit(ns) });
      markDiscussed(ns.care, t.topic.key);
      if (['improve', 'accept'].includes(r.res.result)) bondGain(ns, t.targetId, { trust: 10 });
      const notes = [...(r.res.notes || []), ...(r.res.learned?.length ? [`新しい声のかけ方を覚えた：${r.res.learned.join('、')}`] : []), ...(r.res.hint ? [`気づいたこと：${r.res.hint.replace(/\{名前\}/g, names.名前)}`] : [])];
      return {
        patch: { step: 'close', coreGood: r.delta >= 2, coreNotes: notes, grew: r.res.grew, awareUp: r.res.awareUp },
        entry: { player: myWords(ns, r.res.playerLine), member: r.res.memberLine, delta: r.delta, res: r.delta >= 2 ? 'good' : r.delta >= 1 ? 'ok' : 'bad' },
      };
    });
  const talkPickClose = (choice) => {
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    const t = careTalk;
    const names = talkNames(ns, t.targetId, t.topic);
    const day = ns.worldState.day;
    let r;
    let entry;
    if (t.topic.kind === 'cond') {
      r = talkCloseWay(ns, t.targetId, t.hyp, choice, t.open || 0, { mult: t.mult, uMult: t.uMult, names });
      entry = { player: myWords(ns, r.playerLine), member: r.memberLine, delta: r.delta, res: r.delta >= 2 ? 'good' : r.delta >= 1 ? 'ok' : 'bad', hint: r.res.hint, reveal: r.res.reveal };
    } else {
      r = talkCloseTrait(ns, t.targetId, t.topic, choice, t.coreGood, { day, names, rank: leaderRankUnit(ns) });
      entry = { player: myWords(ns, r.playerLine), member: r.memberLine, delta: r.delta, res: r.res, note: r.note };
      careEvent(care, 'player', 'caregiver');
    }
    const total = (t.open || 0) + r.delta;
    const fin = talkFinish(ns, t.targetId, total, { day, mult: t.mult });
    if (t.mode === 'day') ns.worldState.missionsToday = (ns.worldState.missionsToday || 0) + 1;
    setSaveData(ns);
    setCareTalk((cur) => cur && { ...cur, step: 'result', log: [...(cur.log || []), entry], open: total, fin });
  };

  const finishCareTalk = () => {
    const after = careTalk?.after;
    setCareTalk(null);
    if (after) after();
  };

  // 夜の過ごし方（1人と過ごす以外）
  const runCareNight = (choice) => {
    const spot = careNight.spot;
    if (choice === 'talk') {
      setCareNight(null);
      openCareTalk('night', () => proceedLodging(spot));
      return;
    }
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    const names = careNames(ns);
    const members = activeMemberIds(ns);
    if (choice === 'meal') {
      familyMeal(care, ['player', ...members]);
      setSaveData(ns);
      setCareNight({ spot, done: { title: '皆で食卓を囲んだ', lines: ['湯気の立つ鍋を囲み、他愛ない話で夜が更けていった。'] } });
      return;
    }
    if (choice === 'lean') {
      const r = leanOn(care, members, names);
      setSaveData(ns);
      setCareNight({
        spot,
        done: {
          title: '今夜は皆に任せて休んだ',
          lines: r
            ? [`${names[r.actorId]}が、あなたの様子を気にかけてくれた。`, r.text.replace(names.player, 'あなた')]
            : ['静かな夜だった。'],
          actorId: r?.actorId,
        },
      });
      return;
    }
    setCareNight(null);
    proceedLodging(spot);
  };

  // 仲間の指摘に応える
  const answerPoint = (choice) => {
    const pt = pendingPoint;
    setPendingPoint(null);
    if (!pt) return;
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    applyPointResponse(care, pt.speakerId, choice, ns.worldState.day);
    const member = ns.party.find((m) => m.id === pt.speakerId);
    const pointDrop = choice === 'accept' ? (bondGain(ns, pt.speakerId, { trust: 25 }), null) : bondDrop(ns, pt.speakerId, 'pushedPoint');
    if (choice === 'accept') ns.worldState.missionsToday = ns.worldState.maxMissionsPerDay || 3;
    setSaveData(ns);
    const reply = pointReply(care, choice, care.people[pt.speakerId]?.traits.vent);
    const names = careNames(ns);
    enqueuePopups([
      {
        title: choice === 'accept' ? '今日はここまでにした' : '大丈夫だと言って進んだ',
        bullets: [
          `${ns.profile.name}「${reply.player}」`,
          reply.member.startsWith('（') ? reply.member.replace('{A}', names[pt.speakerId]) : `${names[pt.speakerId]}「${reply.member}」`,
          ...(choice === 'accept' ? ['今日の残りの依頼はやめて、体を休めることにした'] : []),
          ...(pointDrop ? [dropText(pointDrop)] : []),
        ],
        dialogues: [],
      },
    ]);
  };


  // 人を導く：ふり返りで、選んだ出来事に声をかける
  const answerReview = (response) => {
    const ev = review?.events?.[review.pick];
    if (!ev) return;
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    const names = careNames(ns);
    const observers = activeMemberIds(ns).filter((id) => id !== ev.memberId);
    const res = applyOption(care, { ...ev, rank: leaderRankUnit(ns) }, response, {
      day: ns.worldState.day,
      observers,
      names: { 名前: names[ev.memberId], 主人公: ns.profile.name },
    });
    if (res.yen) ns.worldState.yen += res.yen;
    res.playerLine = myWords(ns, res.playerLine);
    const p = care.people[ev.memberId];
    if (!activeQuest && p?.lead?.benchNext) {
      p.lead.benched = true;
      p.lead.benchNext = false;
    }
    // 絆：結果で好感度・信頼度が動く（下がり方は特性と成熟で変わる）
    const bondNotes = [];
    if (['improve', 'accept'].includes(res.result)) bondGain(ns, ev.memberId, { trust: 15, aff: res.result === 'accept' ? 10 : 0 });
    if (res.result === 'defy') {
      bondNotes.push(dropText(bondDrop(ns, ev.memberId, 'defy')));
      playerBurden(care, 'defied');
    }
    if (res.result === 'shrink') bondNotes.push(dropText(bondDrop(ns, ev.memberId, 'shrink')));
    if (response === 'cover') bondGain(ns, ev.memberId, { trust: 40 });
    if (response === 'bench') bondNotes.push(dropText(bondDrop(ns, ev.memberId, 'benched')));
    if (res.mark === '×') bondNotes.push(dropText(bondDrop(ns, ev.memberId, 'crossed')));
    res.bondNotes = bondNotes.filter(Boolean);
    let refund = 0;
    if (response === 'cover' && ev.harmYen) {
      refund = Math.round(ev.harmYen / 2);
      ns.worldState.yen += refund;
    }
    if (review.source === 'night') care.reviewedDay = ns.worldState.day;
    setSaveData(ns);
    setReview((r) => r && { ...r, result: { ...res, response, refund: refund + (res.yen || 0), name: names[ev.memberId] } });
  };

  // 指導のスタイル：冒険の最初に宣言する（今のセーブは、次に開いたときに）
  const handleDeclareStyle = (sid) => {
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    declareStyle(care, sid, ns.worldState.day);
    setSaveData(ns);
    enqueuePopups([
      {
        title: `指導のスタイル：${STYLE_BY_ID[sid].name}`,
        bullets: [
          `${ns.profile.name}「${myWords(ns, LEADER_DATA.lines['宣言']?.[sid])}」`,
          'このスタイルで仲間に声をかけるたびに、指導の経験が積もり、新しい声のかけ方を覚えていく。',
          'まだ人を導くことには慣れていない（器：未熟）。言葉が空回りすることもあるだろう。',
        ],
        dialogues: [],
      },
    ]);
  };
  // 今夜スタイルを改める（宿で夜を越すときに切り替わる）
  const handlePlanStyle = (sid) => {
    const ns = safeClone(saveData);
    const L = ensureLeader(ensureCare(ns));
    L.nextStyle = sid === L.style ? null : sid;
    setSaveData(ns);
  };

  // 褒美の約束・自分で決めた目標の結果をまとめて知らせる
  useEffect(() => {
    const inbox = saveData?.care?.leader?.inbox;
    if (!inbox?.length) return;
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    const names = careNames(ns);
    const bullets = [];
    inbox.forEach((x) => {
      if (x.pay) {
        if (ns.worldState.yen >= x.pay) {
          ns.worldState.yen -= x.pay;
          bullets.push(`約束どおり、${names[x.memberId]}に${formatYen(x.pay)}を渡した`);
        } else {
          promiseBroken(care, x.memberId);
          bondDrop(ns, x.memberId, 'promiseBroken');
          bullets.push(`${names[x.memberId]}との約束の${formatYen(x.pay)}が払えなかった。${names[x.memberId]}の目が冷たい（信頼が下がった）`);
        }
      }
      if (x.goal) bullets.push(`${names[x.memberId]}は、自分で決めた目標をやり遂げた${x.grew ? `（「${x.grew}」になった）` : ''}`);
    });
    care.leader.inbox = [];
    setSaveData(ns);
    if (bullets.length) enqueuePopups([{ title: '指導の手応え', bullets, dialogues: [] }]);
  }, [saveData]);

  // 宿の続き（最新の状態で呼ぶため、描き直したあとに進める）
  useEffect(() => {
    if (!resumeLodging || review || pendingSupport) return;
    const r = resumeLodging;
    setResumeLodging(null);
    handleChooseLodging(r.spot, true, !!r.supportDone);
  }, [resumeLodging, review, pendingSupport]);

  // 助け合い：支えを受け取る／断る
  const answerSupportChoice = (choice) => {
    const ps = pendingSupport;
    if (!ps || ps.result) return;
    const ns = safeClone(saveData);
    ensureCare(ns);
    const out = answerSupport(ns, ps, choice);
    setSaveData(ns);
    setPendingSupport({ ...ps, result: { choice, ...out } });
  };
  const closeSupport = () => {
    const ps = pendingSupport;
    setPendingSupport(null);
    if (ps?.resume) setResumeLodging(ps.resume);
  };

  const closeReview = () => {
    const r = review;
    const ns = safeClone(saveData);
    const care = ensureCare(ns);
    // 声をかけずに閉じた夜も、ふり返りは済んだことにする
    if (r?.source === 'night' && !r.result) care.reviewedDay = ns.worldState.day;
    // 絆：表が出たのに認めてもらえなかった仲間（1人1回）
    const picked = r?.pick != null && r?.result ? r.events[r.pick] : null;
    const unpraised = [...new Set((r?.events || []).filter((e) => e.side === 'light' && e !== picked && e.memberId !== picked?.memberId).map((e) => e.memberId))];
    const drops = unpraised.map((id) => bondDrop(ns, id, 'unpraised')).filter(Boolean);
    // 助け合い：反発されたあと、ほかの仲間が取りなす
    let sup = null;
    if (r?.result?.result === 'defy' && picked) {
      sup = rollSupport(ns, 'review', activeMemberIds(ns), { day: ns.worldState.day, excludeId: picked.memberId, other: picked.memberId, names: careNames(ns) });
    }
    setSaveData(ns);
    if (drops.length) enqueuePopups([{ title: '持ち味を見てもらえなかった', bullets: drops.map(dropText), dialogues: [] }]);
    setReview(null);
    if (sup) setPendingSupport(r?.spot ? { ...sup, resume: { spot: r.spot } } : sup);
    else if (r?.spot) setResumeLodging({ spot: r.spot });
  };

  const handleConfirmStepOutcome = () => {
    if (!saveData || !activeQuest || !dicePopup) return;
    const mission = activeQuest.mission;
    // 持ち越しの効果＋今回の判定の効果。戦闘が起きたら「次の戦闘」効果は消費し、「この依頼の間」効果だけ残す
    const allEffects = [...(activeQuest.effects || []), ...(dicePopup.newEffects || [])];
    const remainingEffects = dicePopup.needsCombat
      ? allEffects.filter((e) => DICE_EFFECT_META[e.id]?.scope === 'mission')
      : allEffects;

    if (dicePopup.needsCombat) {
      const isBoss = dicePopup.outcomeType === 'combat_boss';
      const eSpec = isBoss
        ? {
            name: mission.enemyName,
            level: mission.enemyLevel,
            archetype: mission.archetype || 'balanced',
            isTightDifficulty: Boolean(mission.isTightDifficulty),
          }
        : {
            name: `${dicePopup.step.relatedPerson || '街道の魔獣'}の手勢`,
            level: Math.max(1, mission.enemyLevel - 1),
            archetype: dicePopup.step.checkStat === 'int' || dicePopup.step.checkStat === 'mnd' ? 'caster' : 'agile',
            isTightDifficulty: Boolean(mission.isTightDifficulty),
          };

      // 大失敗の罠：戦闘の前に全員のHPを削る
      const battleSave = dicePopup.trap ? safeClone(saveData) : saveData;
      if (dicePopup.trap) {
        const hurt = (res) => {
          res.hp.current = Math.max(1, res.hp.current - Math.round(res.hp.max * TRAP_HP_RATIO));
        };
        hurt(battleSave.status.resources);
        battleSave.party.forEach((m) => hurt(m.resources));
      }
      const battle = createMissionBattle(
        battleSave,
        { ...eSpec, difficulty: mission.difficulty || 'normal', effects: allEffects },
        isBoss
      );
      const lb = {
        id: `battle_${Date.now()}`,
        state: battle,
        events: [],
        title: `${dicePopup.step.name}：${eSpec.name}${isBoss ? '（ボス）' : ''}`,
        isBoss,
        remainingEffects,
      };
      liveBattleRef.current = lb;
      setDicePopup(null);
      setLiveBattle(lb);
      return;
    }

    applyStepResolution(
      computeStepResolution(null, {
        isBoss: false,
        foundLoot: dicePopup.foundLoot,
        foundYen: dicePopup.foundYen,
        remainingEffects,
      }),
      null
    );
  };

  // ==========================================================================
  // 会話タブ：自由記述メッセージ送信＆AI応答（1日10回上限・好感度 -10〜+10）
  // ==========================================================================
  const handleSendTalkMessage = async (e) => {
    e.preventDefault();
    if (!saveData || isGenerating) return;
    const trimmed = talkInput.trim();
    if (!trimmed) return;

    const maxTalks = saveData.worldState.maxTalksPerDay || 10;
    const usedTalks = saveData.worldState.talksToday || 0;
    if (usedTalks >= maxTalks) {
      enqueuePopups([
        {
          title: '本日の会話上限',
          bullets: [
            `本日の会話回数（${maxTalks}/${maxTalks}回）を使い切りました`,
            '「休息・情勢」タブで宿泊すると会話回数が回復します',
          ],
          dialogues: [],
        },
      ]);
      return;
    }

    const allTalkables = [
      ...(saveData.party || []),
      ...(saveData.tavernCandidates || []),
      ...(saveData.npcs || []),
    ];
    const target = allTalkables.find((x) => x.id === talkTargetId) || allTalkables[0];
    if (!target) return;

    setIsGenerating(true);
    setLoadingLabel(`${target.name}と語らっています...`);
    setTalkInput('');

    const recentTurns = (saveData.talkHistories?.[target.id] || []).slice(-3);
    const historyContext = recentTurns
      .map((t) => `${saveData.profile.name}「${t.playerText}」 -> ${target.name}「${t.npcReply}」`)
      .join(' / ');

    const prompt = `中世ヨーロッパ風ファンタジーRPGのキャラクター会話応答を生成してください。
【話し相手】${target.name}（性別：${target.gender === 'male' ? '男性' : '女性'} / 一人称：「${target.firstPerson}」 / 現在の好感度：${target.affection}/1000）
【相手の人生の目的】${target.freeText?.lifeGoal || ''}
【相手の成長方針】${target.freeText?.growthStrategy || ''}
【相手の性格・特徴】${target.freeText?.innateTraits || ''}
【相手の専門・コネ】${target.freeText?.specialtyAndConnections || ''}
【直近の会話履歴】${historyContext || '初対面に近い'}
【プレイヤー（${saveData.profile.name}）の発言】「${trimmed}」

必ず一人称「${target.firstPerson}」を使い、性格・目的に沿った自然な返答セリフ（reply: 40〜110文字程度、カギ括弧なし）と、この発言に対する好感度変動値（affectionDelta: -10〜+10の整数。共感・応援・礼儀・専門分野への関心なら+4〜+10、失礼や侮辱なら-10〜-3、普通の雑談なら+2〜+5）を返してください。`;

    const schema = {
      type: 'OBJECT',
      properties: {
        reply: { type: 'STRING' },
        affectionDelta: { type: 'INTEGER' },
      },
      required: ['reply', 'affectionDelta'],
    };

    const buildLocalReply = () => {
      const fp = target.firstPerson || '私';
      let delta = 4;
      let reply = `なるほどな、${saveData.profile.name}の考えはよく分かったよ。${fp}も「${(target.freeText?.lifeGoal || '自分の道').slice(0, 14)}…」に向けて頑張らないとな！`;
      if (/馬鹿|嫌い|役立たず|消えろ|弱|ダメ/.test(trimmed)) {
        delta = -6;
        reply = `……いくらなんでも言い過ぎじゃないか、${saveData.profile.name}。${fp}にも譲れない誇りがあるんだ。`;
      } else if (/夢|目的|応援|助け|一緒|頼り|凄|尊敬|ありがとう/.test(trimmed)) {
        delta = 8;
        reply = `へへっ、そう言ってもらえると照れるな！ ${fp}の目標をそこまで気にかけてくれるなんて、あんたは本当にいい奴だ、${saveData.profile.name}。`;
      } else if (/酒|飯|料理|肉|茶|休憩/.test(trimmed)) {
        delta = 6;
        reply = `おっ、いい話だな！ 仕事がひと段落したら、ゆっくり杯でも傾けながら続きを話そうじゃないか。`;
      }
      return { reply, affectionDelta: delta };
    };

    const res = await callAIWithFallback(prompt, schema, buildLocalReply);
    const cleanReply = String(res?.reply || buildLocalReply().reply).replace(/^[「『]|[」』]$/g, '');
    const delta = clamp(Number(res?.affectionDelta) || 3, -10, 10);

    const nextSave = safeClone(saveData);
    nextSave.worldState.talksToday = usedTalks + 1;
    if (!nextSave.talkHistories[target.id]) {
      nextSave.talkHistories[target.id] = [];
    }
    nextSave.talkHistories[target.id].push({
      id: `tk_${Date.now()}`,
      playerText: trimmed,
      npcReply: cleanReply,
      delta,
    });
    if (nextSave.talkHistories[target.id].length > 30) {
      nextSave.talkHistories[target.id] = nextSave.talkHistories[target.id].slice(-30);
    }

    const applyAffection = (arr) => {
      const found = arr.find((x) => x.id === target.id);
      if (found) {
        if (nextSave.party.some((m) => m.id === found.id)) {
          // 仲間：上がり方は高いほど鈍る
          gainAny(nextSave, found, delta, delta > 0 ? Math.max(1, Math.floor(delta / 2)) : 0);
        } else {
          found.affection = clamp((found.affection || 0) + delta, 0, 1000);
          if (delta > 0) {
            found.trust = clamp((found.trust || 0) + Math.max(1, Math.floor(delta / 2)), 0, 1000);
          }
        }
        found.memoryLog = [
          `「${trimmed.slice(0, 20)}」について語り合った。`,
          ...(found.memoryLog || []),
        ].slice(0, 5);
      }
    };
    applyAffection(nextSave.party);
    applyAffection(nextSave.tavernCandidates);
    applyAffection(nextSave.npcs);

    setSaveData(nextSave);
    setIsGenerating(false);
  };

  // ==========================================================================
  // 掲示板更新・ミッション受託・行程ダイス進行
  // ==========================================================================
  const handleRefreshBoardWithAI = async () => {
    if (!saveData || isGenerating) return;
    setIsGenerating(true);
    setLoadingLabel('ギルド掲示板の依頼書を更新中...');

    const blueprints = buildMissionBlueprints(saveData);
    const prompt = `中世ヨーロッパ風ファンタジーのギルド掲示板の依頼${blueprints.length}件について、現在の世界情勢「${saveData.worldEvents.current.minor.title}」「${saveData.worldEvents.current.major.title}」と冒険者「${saveData.profile.name}（二つ名：${saveData.reputation.epithet.current}）」の状況に合わせて、各依頼のタイトル(title)と依頼文(description: 65文字以内)を臨場感豊かにリライトしてください。骨子一覧: ${blueprints.map((b, i) => `${i + 1}.${b.title}(${b.purpose})`).join(' / ')}`;

    const schema = {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              description: { type: 'STRING' },
            },
            required: ['title', 'description'],
          },
        },
      },
      required: ['items'],
    };

    const res = await callAIWithFallback(prompt, schema, () => ({
      items: blueprints.map((b) => ({ title: b.title, description: b.description })),
    }));

    const updatedMissions = blueprints.map((bp, idx) => ({
      ...bp,
      title: res?.items?.[idx]?.title || bp.title,
      description: res?.items?.[idx]?.description || bp.description,
    }));

    setSaveData({ ...saveData, boardMissions: updatedMissions });
    setIsGenerating(false);
    enqueuePopups([
      {
        title: '掲示板更新',
        bullets: ['ギルド掲示板に新しい依頼書が貼り出されました'],
        dialogues: [],
      },
    ]);
  };

  const handleStartMission = (mission) => {
    if (!saveData) return;
    if (saveData.care && isRecovering(saveData.care, 'player', saveData.worldState.day)) {
      enqueuePopups([
        {
          title: '体が動かない',
          bullets: [
            `${saveData.profile.name}は心身を壊して療養中です（${saveData.care.people.player.recoverUntil}日目の朝まで）`,
            '「休息・情勢」タブで宿に泊まり、日を進めてください',
          ],
          dialogues: [],
        },
      ]);
      return;
    }
    const maxDaily = saveData.worldState.maxMissionsPerDay || 3;
    if ((saveData.worldState.missionsToday || 0) >= maxDaily) {
      enqueuePopups([
        {
          title: '本日の行動上限',
          bullets: [
            `本日の依頼行動回数（${maxDaily}/${maxDaily}回）を使い切りました`,
            '「休息・情勢」タブで宿泊して翌日へ進んでください',
          ],
          dialogues: [],
        },
      ]);
      return;
    }
    if (saveData.status.resources.hp.current <= Math.ceil(saveData.status.resources.hp.max * 0.15)) {
      enqueuePopups([
        {
          title: '生命力危険域',
          bullets: ['生命力（HP）が残りわずかです', '先に「休息・情勢」タブの宿屋で傷を癒やしてください'],
          dialogues: [],
        },
      ]);
      return;
    }

    const missionTitle = mission.title || mission.defaultTitle || 'ギルド依頼';
    const steps =
      Array.isArray(mission.steps) && mission.steps.length > 0
        ? mission.steps
        : [
            {
              stepNumber: 1,
              name: '第1行程：現地調査と経路確保',
              desc: '周辺の痕跡を辿り、目標地点への安全な進路を確保する。',
              checkStat: 'agi',
              relatedPerson: mission.clientName || '現地の案内人',
              isFinalBossStep: false,
            },
            {
              stepNumber: 2,
              name: `第2行程：${mission.enemyName || '標的'}との決戦`,
              desc: '依頼の核心となる脅威を排除し、任務を完遂する。',
              checkStat: 'str',
              relatedPerson: mission.enemyName || '標的の魔獣',
              isFinalBossStep: true,
            },
          ];

    setActiveQuest({
      mission: { ...mission, title: missionTitle, steps },
      currentStepIndex: 0,
      combats: [],
      pendingLoots: [],
      pendingEquips: [],
      pendingYen: 0,
    });
    setDicePopup(null);
    setBattleReport(null);

    const gmMeta = GUILD_META[mission.guildId] || GUILD_META.subjugation;
    questSceneMemoRef.current = [];
    const sceneId = startScene(buildAcceptSceneSpec(saveData, { ...mission, title: missionTitle }, steps));

    // 絆：限界なのに依頼に連れ出された仲間
    const overworked = activeMemberIds(saveData).filter((id) => careStageOf(saveData.care?.people?.[id]) >= 2);
    let overworkNotes = [];
    if (overworked.length) {
      const ns = safeClone(saveData);
      overworkNotes = overworked.map((id) => dropText(bondDrop(ns, id, 'overwork'))).filter(Boolean);
      setSaveData(ns);
    }
    enqueuePopups([
      {
        title: mission.isPersonalMission ? '特命ミッション受託！' : '依頼受託！',
        bullets: [
          `${gmMeta.name}「${missionTitle}」を受託`,
          `依頼人：${mission.clientName || 'ギルド斡旋'}（全${steps.length}行程）`,
          ...(saveData.escortCompanion ? [`同行者「${saveData.escortCompanion.name}」が非戦闘で同行中`] : []),
          ...overworkNotes,
        ],
        sceneId,
      },
    ]);
  };


  // 行程の判定役の候補（能力値の高い順）。stepの判定能力で比べる
  const getStepRollCandidates = (step) => {
    const pAttr = getEffectiveAttributes(saveData);
    return [
      {
        id: 'player',
        name: saveData.profile.name,
        firstPerson: saveData.profile.firstPerson || (saveData.profile.gender === 'male' ? '俺' : '私'),
        isPlayer: true,
        statVal: pAttr[step.checkStat] || 10,
      },
      ...(saveData.party || []).filter((m) => activeMemberIds(saveData).includes(m.id)).map((m) => ({
        id: m.id,
        name: m.name,
        firstPerson: m.firstPerson,
        combatRole: m.combatRole,
        isPlayer: false,
        statVal: getMemberEffectiveAttributes(m)[step.checkStat] || 10,
      })),
    ]
      .sort((x, y) => y.statVal - x.statVal)
      .filter((c, _i, arr) => {
        // 指導のスタイル：判定役から外す（ほかに候補がいるときだけ）
        const rule = rollerRule(saveData.care);
        return !(rule?.mode === 'exclude' && c.id === rule.memberId && arr.length > 1);
      })
      .sort((x, y) => {
        // 指導のスタイル：判定役を任せた人を先頭に（選び直すこともできる）
        const rule = rollerRule(saveData.care);
        if (rule?.mode !== 'fix') return 0;
        return (y.id === rule.memberId) - (x.id === rule.memberId);
      });
  };

  const handleRollStepDice = () => {
    if (!saveData || !activeQuest) return;
    const step = activeQuest.mission.steps[activeQuest.currentStepIndex];
    if (!step) return;

    // 判定役：プレイヤーが選んだ人物（未選択なら能力値が最も高い人物）
    const candidates = getStepRollCandidates(step);
    let bestHelper = candidates.find((c) => c.id === activeQuest.rollerId) || candidates[0];
    // 人を導く：功を焦る仲間が判定役を買って出る／萎縮しやすい人が指名されてすくむ／準備を怠った人がいる
    let leadPenalty = 0;
    const leadNotes = [];
    const leadCare = saveData.care;
    if (leadCare) {
      const day = saveData.worldState.day;
      const names = careNames(saveData);
      for (const id of activeMemberIds(saveData).sort(() => Math.random() - 0.5)) {
        const m = rollManifest(leadCare, id, 'dice', { day, filter: (x) => x.id !== 'L-8' || id === bestHelper.id });
        if (!m) continue;
        const t = manifestTexts(leadCare, id, m, { 名前: names[id] });
        const ev = { day, memberId: id, manifestId: m.id, side: m.side, traitId: m.traitId, line: t.line };
        if (m.id === 'M-4') {
          if (m.traitId === 'F-1' && id !== bestHelper.id) {
            bestHelper = candidates.find((c) => c.id === id) || bestHelper;
            leadNotes.push(t.narration);
            ev.harm = '指名していない人が判定役になった';
          } else if (m.traitId === 'F-6' && id === bestHelper.id) {
            leadPenalty -= 2;
            leadNotes.push(`${names[id]}は判定役を任されて、すくんでしまった（−2）`);
            ev.harm = '判定役ですくんで、ダイス−2';
          } else continue;
        } else if (m.id === 'M-3') {
          leadPenalty -= 2;
          leadNotes.push(`${t.narration}（−2）`);
          ev.harm = 'この行程のダイス−2';
        } else if (m.id === 'L-8') {
          leadPenalty += 1;
          leadNotes.push(`${t.narration}（+1）`);
          ev.harm = 'ダイス+1';
        } else if (m.id === 'L-9') {
          leadPenalty += 2;
          leadNotes.push(`${t.narration}（+2）`);
          ev.harm = 'ダイス+2';
        }
        recordTraitEvent(leadCare, ev);
        break;
      }
    }
    const escortBonus = saveData.escortCompanion ? 1 : 0;
    const buffBonus = saveData.worldState?.activeDailyBuff === 'scout_sense' ? 1 : 0;
    const careMod = careDiceMod(saveData.care, bestHelper.id);
    const statBonus = Math.max(1, Math.floor(bestHelper.statVal / 4)) + escortBonus + buffBonus + careMod + leadPenalty;
    const dc = stepDifficultyClass(activeQuest.mission.enemyLevel);

    const die1 = Math.floor(Math.random() * 6) + 1;
    const die2 = Math.floor(Math.random() * 6) + 1;
    const totalRoll = die1 + die2 + statBonus;

    const isFinalBoss = Boolean(step.isFinalBossStep) || activeQuest.currentStepIndex === activeQuest.mission.steps.length - 1;
    const judged = judgeStepDice({ die1, die2, bonus: statBonus, dc, isFinal: isFinalBoss, rollerId: bestHelper.id });
    const { outcomeType, tier } = judged;
    {
      // 判定役の重責と成長：失敗は重責、仲間が成功すれば成長点（任された機会に応えた）
      const ns = safeClone(saveData);
      const nc = ensureCare(ns);
      if (tier === 'fail' || tier === 'disaster') {
        careEvent(nc, bestHelper.id, 'diceFail', rankLoadMult(ns));
        if (!bestHelper.isPlayer && nc.people[bestHelper.id]) nc.people[bestHelper.id].w = Math.min(100, nc.people[bestHelper.id].w + 6);
      } else if ((tier === 'great' || tier === 'success') && !bestHelper.isPlayer) {
        addGrowth(nc.people[bestHelper.id], LEAD_RULES.growthDice);
      }
      {
        // 助け合い：判定にしくじった主人公をかばう／行程の途中で荷を分け合う
        const failed = tier === 'fail' || tier === 'disaster';
        const sup = rollSupport(ns, bestHelper.isPlayer && failed ? 'dice' : 'march', activeMemberIds(ns), { day: ns.worldState.day, names: careNames(ns) });
        if (sup) setPendingSupport(sup);
      }
      {
        // 指導のスタイル：任せた判定役が応えた
        const rule = rollerRule(nc);
        if (rule) {
          const done = rollerDone(nc, rule.memberId === bestHelper.id && (tier === 'great' || tier === 'success'));
          if (done) leadNotes.push(`任された${bestHelper.name}は、見事に応えてみせた`);
        }
      }
      setSaveData(ns);
    }
    let foundLoot = null;
    let foundYen = 0;

    const tierLabel = DICE_TIER_META[tier].label;
    const critNote = judged.critical ? '（6のゾロ目！）' : judged.fumble ? '（1のゾロ目……ファンブル）' : '';
    let titleLabel = `${tierLabel}${critNote}`;
    let summaryText = '';
    if (outcomeType === 'combat_boss') {
      titleLabel = `${tierLabel}${critNote}・最終決戦`;
      summaryText = `ついに依頼の核心である「${activeQuest.mission.enemyName}」が姿を現した！`;
    } else if (outcomeType === 'treasure') {
      if (Math.random() < 0.65) {
        foundLoot = rollDropLoot(false);
        summaryText = `見事な観察と手際で、道中の隠し保管場所から「${foundLoot.name}」を発見した！（戦闘回避）`;
      } else {
        foundYen = 1200 + activeQuest.mission.enemyLevel * 450;
        summaryText = `機転を利かせた進路選択で、忘れ去られた旅人の金貨袋（${formatYen(foundYen)}）を確保した！（戦闘回避）`;
      }
    } else if (outcomeType === 'smooth') {
      summaryText = '敵の巡回や仕掛けを鮮やかにやり過ごし、体力を温存したまま次の行程へ進んだ！';
    } else if (outcomeType === 'combat') {
      summaryText = '前方に潜んでいた敵対勢力と遭遇し、戦闘に突入する！';
    } else if (judged.trap) {
      summaryText = '仕掛けられた罠に掛かり、手傷を負ったまま敵に囲まれた！';
    } else {
      summaryText = '死角からの奇襲を受け、包囲された状態で戦闘が始まった！';
    }
    if (judged.trap) summaryText += `（全員のHP-${Math.round(TRAP_HP_RATIO * 100)}%）`;
    if (leadNotes.length) summaryText = `${leadNotes.join('／')}　${summaryText}`;
    const effectTexts = judged.effects.map((e) => `${DICE_EFFECT_META[e.id].label}：${DICE_EFFECT_META[e.id].desc}`);

    const sceneId = startScene(
      buildStepSceneSpec(
        saveData,
        activeQuest.mission,
        step,
        {
          bestHelper,
          die1,
          die2,
          statBonus,
          totalRoll,
          outcomeType,
          titleLabel,
          summaryText: [summaryText, ...effectTexts].join('／'),
          foundLoot,
          foundYen,
        },
        questSceneMemoRef.current
      )
    );

    setDicePopup({
      step,
      bestHelper,
      die1,
      die2,
      statBonus,
      dc,
      totalRoll,
      tier,
      outcomeType,
      titleLabel,
      summaryText,
      foundLoot,
      foundYen,
      newEffects: judged.effects,
      trap: judged.trap,
      needsCombat: judged.needsCombat,
      combatResult: null,
      sceneId,
    });
  };

  // AIに直近の戦闘の詳細描写を執筆させ、冒険者の手記にも保存する
  const handleWriteBattleNarrativeWithAI = async () => {
    if (!saveData || !battleReport || battleReport.isWritingNarrative) return;
    setBattleReport((prev) => (prev ? { ...prev, isWritingNarrative: true } : prev));

    const combatsText = (battleReport.combats || [])
      .map((c, idx) => `【第${idx + 1}戦：${c.enemyName}（${c.outcome}）】${(c.logs || []).slice(-6).join(' / ')}`)
      .join('\n');
    const partyInfo =
      saveData.party.length > 0
        ? saveData.party.map((m) => `${m.name}（${ROLE_META[m.combatRole]?.label || '仲間'}）`).join('、')
        : '単独行動';

    const prompt = `中世ヨーロッパ風ファンタジーRPGの「戦闘ハイライト小説描写（250〜400文字程度）」を執筆してください。
【主人公】${saveData.profile.name}（二つ名：${saveData.reputation.epithet.current} / 特徴：${saveData.profile.freeText.innateTraits}）
【同行仲間】${partyInfo}
【任務名】${battleReport.missionTitle}
【戦闘経過ログ】
${combatsText}

実際の行動やスキル名・ピンチや連携を織り込み、臨場感あふれる戦記の一節として描写してください。`;

    const schema = {
      type: 'OBJECT',
      properties: {
        narrative: { type: 'STRING' },
      },
      required: ['narrative'],
    };

    const fallbackNarrative = buildFallbackBattleNarrative(
      saveData,
      battleReport.missionTitle,
      battleReport.combats,
      battleReport.allWon
    );

    const res = await callAIWithFallback(prompt, schema, () => ({ narrative: fallbackNarrative }));
    const writtenText = (res?.narrative || '').trim() || fallbackNarrative;

    const nextSave = safeClone(saveData);
    nextSave.chronicle.unshift({
      id: `chr_bat_${Date.now()}`,
      day: nextSave.worldState.day,
      tag: '戦記描写',
      title: `激闘の記録：${battleReport.missionTitle}`,
      text: writtenText,
    });
    setSaveData(nextSave);
    setBattleReport((prev) =>
      prev
        ? {
            ...prev,
            narrativeText: writtenText,
            isWritingNarrative: false,
          }
        : prev
    );
  };

  // 行程途中での自主撤退
  const handleAbandonActiveQuest = () => {
    if (!saveData || !activeQuest) return;
    const nextSave = safeClone(saveData);
    activeQuest.pendingLoots.forEach((l) =>
      nextSave.lootBag.push({ uid: `lt_${Date.now()}_${Math.random()}`, lootId: l.id })
    );
    activeQuest.pendingEquips.forEach((eq) => nextSave.inventoryEquipments.push(eq));
    nextSave.worldState.yen += activeQuest.pendingYen;
    const resolvedTitle = activeQuest.mission.title || 'ギルド依頼';
    nextSave.worldState.dailyLogs.push(`依頼「${resolvedTitle}」の途中で撤退帰還した。`);
    const gmId = activeQuest.mission.guildId || 'subjugation';
    const rankUpNotes = [
      ...applyRankUpFailure(nextSave, activeQuest.mission),
      ...applyStoryMissionOutcome(nextSave, activeQuest.mission, 'abandon'),
    ];

    const endedEscort = nextSave.escortCompanion;
    nextSave.escortCompanion = null;

    setSaveData(nextSave);
    setDicePopup(null);
    setActiveQuest(null);

    const sceneId = startScene(
      buildCompleteSceneSpec(
        saveData,
        { ...activeQuest.mission, guildId: gmId, title: resolvedTitle },
        'abandon',
        [
          `第${activeQuest.currentStepIndex + 1}行程の手前で依頼を中断し、自らの判断で街へ引き返した`,
          '依頼は未達成のため報酬はない',
          ...(rankUpNotes.length > 0 ? ['昇格試験を途中で放棄したため不合格となり、積み上げた貢献度を失った'] : []),
          ...(activeQuest.pendingYen > 0 ? [`道中で確保した臨時資金 ${formatYen(activeQuest.pendingYen)} は持ち帰った`] : []),
          ...(activeQuest.pendingLoots.length > 0
            ? [`道中の戦利品（${activeQuest.pendingLoots.map((l) => l.name).join('・')}）は持ち帰った`]
            : []),
          ...(endedEscort ? [`${endedEscort.name}との1回限りの同行はここで終わる`] : []),
        ],
        [],
        questSceneMemoRef.current
      )
    );
    const popups = [
      {
        title: '途中撤退・帰還',
        bullets: [
          `依頼「${resolvedTitle}」を中断し街へ帰還`,
          ...rankUpNotes,
          ...(activeQuest.pendingYen > 0 ? [`確保した臨時資金 ${formatYen(activeQuest.pendingYen)} を持ち帰り`] : []),
          ...(activeQuest.pendingLoots.length > 0
            ? [`確保した戦利品「${activeQuest.pendingLoots.map((l) => l.name).join('・')}」を持ち帰り`]
            : []),
        ],
        sceneId,
      },
    ];
    if (endedEscort) {
      popups.push({
        title: '同行期間終了',
        bullets: [`${endedEscort.name}との1回の同行が終了し、街で別れました`],
      });
    }
    enqueuePopups(popups);
  };

  // ==========================================================================
  // 酒場・特命ミッション・1回同行・パーティ勧誘ハンドラ
  // ==========================================================================
  const handleToggleFavoriteCandidate = (idx) => {
    const nextSave = safeClone(saveData);
    const target = nextSave.tavernCandidates[idx];
    if (!target) return;
    target.isFavorite = !target.isFavorite;
    setSaveData(nextSave);
  };

  const handleRefreshSingleTavernSlot = (idx) => {
    const nextSave = safeClone(saveData);
    const target = nextSave.tavernCandidates[idx];
    if (!target) return;
    if (target.isFavorite) {
      enqueuePopups([
        {
          title: 'お気に入り固定中',
          bullets: [`${target.name}は★お気に入りに登録されているため入れ替えられません`],
          dialogues: [],
        },
      ]);
      return;
    }
    const newCand = generateSingleTavernCandidate(nextSave.status.level, nextSave.profile.freeText.innateTraits);
    nextSave.tavernCandidates[idx] = newCand;
    setSaveData(nextSave);
    enqueuePopups([
      {
        title: '新たな冒険者が来店',
        bullets: [`酒場の席に「${newCand.name}」（${ROLE_META[newCand.combatRole].label}）がやって来ました`],
        dialogues: [
          {
            speaker: newCand.name,
            text: `「よお、隣の席いいかい？ ${newCand.firstPerson}は${newCand.name}。この街で面白い仕事を探しているところさ。」`,
          },
        ],
      },
    ]);
  };

  const handleStartPersonalMission = (npc) => {
    if (!saveData || !npc) return;
    if ((npc.affection || 0) < 200) {
      enqueuePopups([
        {
          title: '受託条件未達',
          bullets: [`特命ミッションの受託には好感度 200 以上が必要です（現在 ${npc.affection}/1000）`],
          dialogues: [],
        },
      ]);
      return;
    }
    const personalMission = buildPersonalMissionForNpc(npc, saveData);
    setActiveTab('adventure');
    setSelectedGuildTab('special');
    handleStartMission(personalMission);
  };

  const handleRequestEscort = (npc) => {
    if (!saveData || !npc) return;
    if ((npc.affection || 0) < 200) {
      enqueuePopups([
        {
          title: '同行条件未達',
          bullets: [`同行を依頼するには好感度 200 以上が必要です（現在 ${npc.affection}/1000）`],
          dialogues: [],
        },
      ]);
      return;
    }
    if (!npc.goalContributed) {
      enqueuePopups([
        {
          title: '特命ミッション未達成',
          bullets: [
            `${npc.name}の人生の目的にまだ貢献していません`,
            `先に「特命ミッション」を達成して覚悟を固めてもらう必要があります`,
          ],
          dialogues: [
            {
              speaker: npc.name,
              text: `「気持ちは嬉しいんだけど、${npc.firstPerson}にもまだ片付けなきゃならない人生の目的があってね……。一度その件に力を貸してくれたら、喜んで同行するよ！」`,
            },
          ],
        },
      ]);
      return;
    }
    if (saveData.party.some((m) => m.id === npc.id)) {
      enqueuePopups([
        {
          title: 'すでにパーティ参加中',
          bullets: [`${npc.name}はすでに戦闘パーティメンバーとして同行しています`],
          dialogues: [],
        },
      ]);
      return;
    }

    const nextSave = safeClone(saveData);
    nextSave.escortCompanion = {
      id: npc.id,
      name: npc.name,
      gender: npc.gender,
      firstPerson: npc.firstPerson,
      roleLabel: npc.roleLabel || ROLE_META[npc.combatRole]?.label || '旅の同行者',
      specialtyAndConnections: npc.freeText?.specialtyAndConnections || '',
    };
    setSaveData(nextSave);

    enqueuePopups([
      {
        title: '同行受託完了！',
        bullets: [
          `${npc.name}が「同行者枠（非戦闘）」としてパーティに同行`,
          '戦闘には参加せず、次の1回のミッション完了まで共に旅をします',
          '道中のダイス判定に専門知識の助言ボーナス（+1）を付与',
        ],
        dialogues: [
          {
            speaker: npc.name,
            text: `「いいとも、${saveData.profile.name}！ 次の1回の依頼、${npc.firstPerson}も一緒に同行させてもらうよ。戦いは任せることになるけど、道中の案内や目利きなら力になれるはずさ！」`,
          },
        ],
      },
    ]);
  };

  const handleRecruitCandidate = (idx) => {
    const nextSave = safeClone(saveData);
    const cand = nextSave.tavernCandidates[idx];
    if (!cand) return;
    if (cand.affection < 200) {
      enqueuePopups([
        {
          title: '勧誘条件未達',
          bullets: [`パーティ勧誘には好感度 200 以上が必要です（現在 ${cand.affection}/1000）`],
          dialogues: [],
        },
      ]);
      return;
    }
    if (!cand.goalContributed) {
      enqueuePopups([
        {
          title: '特命ミッション未達成',
          bullets: [
            `${cand.name}の人生の目的にまだ貢献していません`,
            `先に「特命ミッション」を達成して覚悟を固めてもらう必要があります`,
          ],
          dialogues: [
            {
              speaker: cand.name,
              text: `「あんたとは話が合うけど、${cand.firstPerson}にはまだ片付けなきゃならない人生の目的があってな……。その一歩に手を貸してくれたら、迷わず背中を預けるよ！」`,
            },
          ],
        },
      ]);
      return;
    }
    if (nextSave.party.length >= 3) {
      enqueuePopups([
        {
          title: 'パーティ満員',
          bullets: ['パーティメンバーは最大3名までです'],
          dialogues: [],
        },
      ]);
      return;
    }

    if (nextSave.escortCompanion?.id === cand.id) {
      nextSave.escortCompanion = null;
    }

    nextSave.party.push(cand);
    nextSave.tavernCandidates[idx] = generateSingleTavernCandidate(
      nextSave.status.level,
      nextSave.profile.freeText.innateTraits
    );
    nextSave.worldState.dailyLogs.push(`${cand.name}（${ROLE_META[cand.combatRole].label}）をパーティに迎え入れた。`);
    nextSave.chronicle.unshift({
      id: `chr_rec_${Date.now()}`,
      day: nextSave.worldState.day,
      tag: '仲間加入',
      title: `${cand.name}がパーティに加入`,
      text: `悲願を分かち合った${cand.name}が正式なパーティメンバーとして加わった。`,
    });

    setSaveData(nextSave);
    enqueuePopups([
      {
        title: '仲間加入！',
        bullets: [
          `${cand.name}（${ROLE_META[cand.combatRole].label} Lv.${cand.level}）がパーティに加入しました`,
          '「編成・人物」タブから隊列・装備・スキルを確認できます',
        ],
        dialogues: [
          {
            speaker: cand.name,
            text: `「改めてよろしく頼むよ、${nextSave.profile.name}！ あんたと一緒なら、どんな修羅場だって乗り越えられる気がするんだ！」`,
          },
        ],
      },
    ]);
  };

  // ==========================================================================
  // 宿泊・一日の終わりの物語生成（3テーマ ＋ 手記を綴らないオプション）
  // ==========================================================================
  // ==========================================================================
  // 宿での出会い：泊まる前に、その宿に今夜いる人物から話し相手を選ぶ
  // ==========================================================================
  const [innEncounter, setInnEncounter] = useState(null);
  const [storyEvent, setStoryEvent] = useState(null);
  const [talkView, setTalkView] = useState('chat');

  // 物語の出来事を開く（会話劇で場面を描く）
  const openStoryEvent = (beat) => {
    const sceneId = startScene(buildStoryBeatSceneSpec(saveData, beat));
    setStoryEvent({ beat, sceneId });
  };

  // 物語の出来事を閉じる（選択があればその結果を反映）
  const closeStoryEvent = (choice = null) => {
    const ev = storyEvent;
    if (!ev) return;
    const { beat } = ev;
    const nextSave = safeClone(saveData);
    const story = nextSave.story;
    story.beatsDone[beat.id] = true;
    (beat.meet || []).forEach((id) => {
      const st = storyNpcState(nextSave, id);
      if (st.stage === 0) updateStoryNpc(nextSave, id, { stage: 1 });
    });
    Object.entries(beat.affection || {}).forEach(([id, d]) => {
      const st = storyNpcState(nextSave, id);
      updateStoryNpc(nextSave, id, { affection: clamp(st.affection + d, 0, 1000) });
      advanceStoryStage(nextSave, id);
    });
    const bullets = [];
    if (choice && beat.id === 'c1_choice_rina') {
      story.flags.rina_choice = choice.id;
      if (choice.id === 'join') {
        story.missions = [...(story.missions || []), buildRinaJobMission(nextSave)];
        bullets.push('物語の依頼「リナの無茶な依頼」が冒険タブの物語欄に出ました');
      } else if (choice.id === 'stop') {
        story.flags.rina_safe = true;
        const st = storyNpcState(nextSave, 'N009');
        updateStoryNpc(nextSave, 'N009', { affection: clamp(st.affection - 10, 0, 1000) });
        bullets.push('リナは怒って口をきかなくなった。好感度-10。でも、命は守られた');
      } else {
        bullets.push('リナは一人で依頼に向かった。……無事を祈るしかない');
      }
      storyLog(nextSave, `リナの無茶に「${choice.label}」と答えた`);
    }
    if (beat.isChapterEnd) {
      bullets.push(...advanceStoryChapter(nextSave));
    } else if (!choice) {
      storyLog(nextSave, beat.title);
    }
    setSaveData(nextSave);
    setStoryEvent(null);
    if (bullets.length > 0) {
      enqueuePopups([{ title: beat.isChapterEnd ? '章の終わり' : beat.title, bullets }]);
    }
  };

  const canAffordLodging = (spot) => {
    if (saveData.worldState.yen < lodgingCost(spot, saveData)) {
      enqueuePopups([{ title: '宿泊費不足', bullets: [`宿泊には ${formatYen(lodgingCost(spot, saveData))} が必要です`], dialogues: [] }]);
      return false;
    }
    if (spot.minFame && saveData.reputation.fame < spot.minFame) {
      enqueuePopups([
        {
          title: '知名度不足',
          bullets: [`この宿に泊まるには知名度 ${spot.minFame} 以上が必要です（現在 ${saveData.reputation.fame}）`],
          dialogues: [],
        },
      ]);
      return false;
    }
    return true;
  };

  const handleChooseLodging = (spot, reviewed = false, supportDone = false) => {
    if (!saveData || isGenerating || !canAffordLodging(spot)) return;
    const today = saveData.worldState.day;
    const dayEvents = (saveData.care?.dayEvents || []).filter((e) => e.day === today && saveData.party.some((m) => m.id === e.memberId));
    if (!reviewed && dayEvents.length && saveData.care?.reviewedDay !== today) {
      setReview({ source: 'night', events: dayEvents, pick: null, result: null, spot });
      return;
    }
    // 助け合い：夜、仲間が主人公を気づかう（見張りを代わる・話を聞く）
    if (!supportDone && saveData.care) {
      const ns = safeClone(saveData);
      ensureCare(ns);
      const sup = rollSupport(ns, 'night', activeMemberIds(ns), { day: today, names: careNames(ns) });
      if (sup) {
        setSaveData(ns);
        setPendingSupport({ ...sup, resume: { spot, supportDone: true } });
        return;
      }
    }
    if (activeMemberIds(saveData).length > 0 && saveData.care?.leader?.nightUsedDay !== today) {
      setCareNight({ spot });
      return;
    }
    proceedLodging(spot);
  };

  const proceedLodging = (spot) => {
    if (!saveData || isGenerating) return;
    const place = STORY_PLACE_BY_INN[spot.id];
    const present = place ? storyNpcsAtPlace(saveData, place.id) : [];
    if (present.length === 0) {
      handleSleepAtLodging(spot);
      return;
    }
    setInnEncounter({ spot, place, presentIds: present.map((n) => n.id), phase: 'choose' });
  };

  const startInnEncounter = async (npcId) => {
    const enc = innEncounter;
    if (!enc) return;
    const npc = STORY_NPC_BY_ID[npcId];
    const player = castFromPlayer(saveData);
    setInnEncounter({ ...enc, npcId, phase: 'opening' });
    try {
      const res = await requestDialogueJSON(
        buildEncounterOpeningPrompt(saveData, npc, enc.place),
        encounterOpeningSchema(npc, player),
        '宿での会話'
      );
      const lines = cleanStoryLines(res?.lines, [npc.name, player.name]);
      const choices = (Array.isArray(res?.choices) ? res.choices : [])
        .map((c) => ({ text: String(c?.text || '').trim().slice(0, 60), tone: String(c?.tone || '') }))
        .filter((c) => c.text)
        .slice(0, 3);
      if (lines.length === 0 || choices.length === 0) throw new Error('会話を受け取れませんでした');
      setInnEncounter((cur) => cur && { ...cur, phase: 'choice', opening: { atmosphere: String(res?.atmosphere || '').slice(0, 120), lines, choices } });
    } catch (err) {
      setInnEncounter((cur) => cur && { ...cur, phase: 'failed', message: err?.message || '' });
    }
  };

  const chooseInnEncounterOption = async (choice) => {
    const enc = innEncounter;
    if (!enc?.opening) return;
    const npc = STORY_NPC_BY_ID[enc.npcId];
    const player = castFromPlayer(saveData);
    setInnEncounter({ ...enc, phase: 'reply', chosen: choice });
    try {
      const res = await requestDialogueJSON(
        buildEncounterReplyPrompt(saveData, npc, enc.place, enc.opening, choice),
        encounterReplySchema(npc, player),
        '宿での会話'
      );
      const lines = cleanStoryLines(res?.lines, [npc.name, player.name]);
      const delta = clamp(Math.round(Number(res?.affectionDelta) || 0), -15, 20);
      const memory = String(res?.memory || '').trim().slice(0, 140);

      const nextSave = safeClone(saveData);
      const st = storyNpcState(nextSave, npc.id);
      const stageBefore = Math.max(1, st.stage);
      updateStoryNpc(nextSave, npc.id, {
        stage: stageBefore,
        affection: clamp(st.affection + delta, 0, 1000),
        memory: memory || st.memory,
        lastTalkDay: nextSave.worldState.day,
        talks: st.talks + 1,
        topicStage: Math.max(st.topicStage, stageBefore),
      });
      const raised = stageBefore >= 5 ? [] : advanceStoryStage(nextSave, npc.id);
      let missionCreated = false;
      if (raised.includes(5) && !(nextSave.story.missions || []).some((m) => m.storyNpcId === npc.id)) {
        nextSave.story.missions = [...(nextSave.story.missions || []), buildStoryNpcMission(nextSave, npc)];
        missionCreated = true;
      }
      if (stageBefore === 6) {
        nextSave.story.flags[`ending_${npc.id}`] = true;
      }
      storyLog(nextSave, `${enc.place.name}で${npc.name}と語らった（好感度${delta >= 0 ? '+' : ''}${delta}）`);
      setSaveData(nextSave);
      setInnEncounter((cur) =>
        cur && {
          ...cur,
          phase: 'done',
          reply: { lines, delta, memory },
          raisedLabels: raised.map((r) => STORY_STAGE_LABELS[r]),
          missionCreated,
          ending: stageBefore === 6,
        }
      );
    } catch (err) {
      setInnEncounter((cur) => cur && { ...cur, phase: 'failed', message: err?.message || '' });
    }
  };

  const finishInnEncounter = () => {
    const enc = innEncounter;
    setInnEncounter(null);
    if (!enc) return;
    const npc = enc.npcId ? STORY_NPC_BY_ID[enc.npcId] : null;
    const note = npc && enc.reply ? `${npc.name}と語らった。${enc.reply.memory || ''}` : '';
    handleSleepAtLodging(enc.spot, note);
  };

  const handleSleepAtLodging = async (spot, encounterNote = '') => {
    if (!saveData || isGenerating) return;
    if (saveData.worldState.yen < lodgingCost(spot, saveData)) {
      enqueuePopups([
        {
          title: '宿泊費不足',
          bullets: [`宿泊には ${formatYen(lodgingCost(spot, saveData))} が必要です`],
          dialogues: [],
        },
      ]);
      return;
    }
    if (spot.minFame && saveData.reputation.fame < spot.minFame) {
      enqueuePopups([
        {
          title: '知名度不足',
          bullets: [`この宿に泊まるには知名度 ${spot.minFame} 以上が必要です（現在 ${saveData.reputation.fame}）`],
          dialogues: [],
        },
      ]);
      return;
    }

    const skipStory = selectedStoryTheme === 'no_story';
    if (!skipStory) {
      setIsGenerating(true);
      setLoadingLabel(`${spot.name}で一夜を過ごし、一日の物語を綴っています...`);
    }

    const nextSave = safeClone(saveData);
    nextSave.worldState.yen -= lodgingCost(spot, saveData);
    const finishedDay = nextSave.worldState.day;
    nextSave.worldState.day += 1;
    nextSave.worldState.missionsToday = 0;
    nextSave.worldState.weather = rollDailyWeather();
    nextSave.worldState.talksToday = 0;
    nextSave.worldState.activeDailyBuff = spot.buffType === 'none' ? null : spot.buffType;

    const healUnit = (resObj) => {
      resObj.hp.current = Math.min(resObj.hp.max, Math.max(resObj.hp.current, Math.round(resObj.hp.max * spot.hpRate)));
      resObj.sp.current = Math.min(resObj.sp.max, Math.max(resObj.sp.current, Math.round(resObj.sp.max * spot.spRate)));
      resObj.mp.current = Math.min(resObj.mp.max, Math.max(resObj.mp.current, Math.round(resObj.mp.max * spot.mpRate)));
    };
    healUnit(nextSave.status.resources);
    nextSave.party.forEach((m) => healUnit(m.resources));

    // 支え合い：仲間同士の支え合い → 眠り → 崩れの判定 → 朝の兆候
    const care = ensureCare(nextSave);
    const careNamesMap = careNames(nextSave);
    setCareDay(care, finishedDay);
    const nightMembers = activeMemberIds({ ...nextSave, worldState: { ...nextSave.worldState, day: finishedDay } });
    const peerReports = nightlyPeerCare(care, nightMembers, careNamesMap);
    const sleepers = ['player', ...nightMembers];
    sleepers.forEach((id) => careEvent(care, id, 'sleep'));
    if (spot.id.startsWith('camp_')) sleepers.forEach((id) => careEvent(care, id, 'camp'));
    // 指導のスタイル：今夜スタイルを改める／恐れが引く・憎しみが続けば去る
    {
      const L = ensureLeader(care);
      if (L.nextStyle && L.nextStyle !== L.style) {
        const ch = changeStyle(care, L.nextStyle, finishedDay, nightMembers);
        if (ch?.quick) nightMembers.forEach((id) => bondDrop(nextSave, id, 'styleQuick'));
        enqueuePopups([
          {
            title: `指導のスタイルを「${STYLE_BY_ID[L.style].name}」に改めた`,
            bullets: [
              `${nextSave.profile.name}「${myWords(nextSave, LEADER_DATA.lines['宣言']?.[L.style])}」`,
              ...(ch?.quick ? ['少し前に改めたばかりだ。仲間は「言うことがころころ変わる」と戸惑っている（信頼が下がった）'] : []),
            ],
            dialogues: [],
          },
        ]);
      }
      L.nextStyle = null;
      const daily = leaderDaily(care, nightMembers);
      if (daily.leaving) {
        const leaver = nextSave.party.find((m) => m.id === daily.leaving);
        if (leaver) {
          nextSave.party = nextSave.party.filter((m) => m.id !== daily.leaving);
          playerBurden(care, 'memberLeft');
          enqueuePopups([
            {
              title: `${leaver.name}がパーティを去った`,
              bullets: [`朝、${leaver.name}の寝床は空になっていた。恐れはいつしか憎しみに変わっていたのだ。`, '恐れられても、憎まれてはならなかった。'],
              dialogues: [],
            },
          ]);
        }
      }
    }
    if ((saveData.worldState.missionsToday || 0) === 0) sleepers.forEach((id) => careEvent(care, id, 'restDay'));
    // 絆：野営の夜・しばらく話していない仲間。主人公は限界の仲間を気に病む
    {
      const nightDrops = [];
      if (spot.id.startsWith('camp_')) nightMembers.forEach((id) => nightDrops.push(bondDrop(nextSave, id, 'camp')));
      nightDrops.push(...nightlyNeglect(nextSave, nightMembers, finishedDay));
      playerBurden(care, 'memberLimit', nightMembers.filter((id) => careStageOf(care.people[id]) >= 2).length);
      const shown = nightDrops.filter(Boolean);
      if (shown.length) enqueuePopups([{ title: '仲間の気持ち', bullets: shown.map(dropText), dialogues: [] }]);
    }
    // 人を導く：夜に特性が出る（酒場で騒ぐ・居眠り・口論／場を明るく・夜通し話を聞く・よく眠る）。翌日のふり返りの対象
    let restEvent = false;
    for (const id of [...nightMembers].sort(() => Math.random() - 0.5)) {
      const m = rollManifest(care, id, 'rest', {
        day: finishedDay,
        filter: (x) => (x.id !== 'R-2' || spot.id.startsWith('camp_')) && (x.id !== 'R-1' || spot.cost > 0),
      });
      if (!m) continue;
      restEvent = true;
      const others = nightMembers.filter((x) => x !== id);
      const ev = { day: nextSave.worldState.day, memberId: id, manifestId: m.id, side: m.side, traitId: m.traitId, line: manifestTexts(care, id, m, {}).line };
      if (m.id === 'R-1') {
        ev.harmYen = lodgingCost(spot, saveData);
        nextSave.worldState.yen = Math.max(0, nextSave.worldState.yen - ev.harmYen);
        const mm = nextSave.party.find((x) => x.id === id);
        if (mm) {
          mm.resources.sp.current = Math.round(mm.resources.sp.current * 0.7);
          mm.resources.mp.current = Math.round(mm.resources.mp.current * 0.7);
        }
        ev.harm = `宿代が倍になった（−${formatYen(ev.harmYen)}）。本人のSP・MPが3割減った`;
      } else if (m.id === 'R-2') {
        [nextSave.status.resources, ...nextSave.party.map((x) => x.resources)].forEach((r) => (r.hp.current = Math.max(1, Math.round(r.hp.current * 0.8))));
        ev.harm = '夜襲を受け、全員のHPが2割減った';
      } else if (m.id === 'R-3') {
        ev.other = others.length ? others[Math.floor(Math.random() * others.length)] : '';
        sleepers.forEach((sid) => care.people[sid] && (care.people[sid].r = Math.min(100, care.people[sid].r + 7)));
        if (ev.other) {
          careRelOf(care, id, ev.other).g += 2;
          careRelOf(care, ev.other, id).g += 1;
        }
        ev.harm = '誰も心が休まらなかった。二人の間にわだかまりが残った';
      } else if (m.id === 'L-14') {
        sleepers.forEach((sid) => care.people[sid] && (care.people[sid].r = Math.max(0, care.people[sid].r - 8 * (m.power || 1))));
        care.air = Math.min(100, care.air + 3);
        ev.harm = '皆の心が少し軽くなった';
      } else if (m.id === 'L-15') {
        const target = [...others].sort((a, b) => (care.people[b]?.r || 0) - (care.people[a]?.r || 0))[0];
        ev.other = target || 'player';
        if (care.people[ev.other]) care.people[ev.other].r = Math.max(0, care.people[ev.other].r - 10 * (m.power || 1));
        ev.harm = `${careNamesMap[ev.other] || ''}の心が少し軽くなった`;
      } else if (m.id === 'L-16') {
        care.people[id].e = Math.max(0, care.people[id].e - 15 * (m.power || 1));
        ev.harm = '本人の疲れがよく抜けた';
      }
      recordTraitEvent(care, ev);
      enqueuePopups([traitPopup(careNamesMap, ev, m)]);
      break;
    }
    if (!restEvent) {
      const keeper = nightMembers.find((id) => Math.random() < goodChance(care, id));
      if (keeper) {
        sleepers.forEach((sid) => care.people[sid] && (care.people[sid].e = Math.max(0, care.people[sid].e - 8)));
        const g = GOOD_BY_ID['G-4'];
        enqueuePopups([{ title: '仲間の気遣い', bullets: [g.narration.replace('{名前}', careNamesMap[keeper]), `${careNamesMap[keeper]}「${g.line}」`], dialogues: [] }]);
      }
    }
    const collapsed = careNightEnd(care, finishedDay, ['player', ...nextSave.party.map((m) => m.id)]);
    setCareDay(care, nextSave.worldState.day);
    addSigns(care, { day: nextSave.worldState.day, memberIds: activeMemberIds(nextSave), names: careNamesMap, slot: 'morning', want: 2 });
    // 防げない出来事（7日に1回ほど）と、朝の無駄遣い
    const shock = rollShock(care, ['player', ...activeMemberIds(nextSave)]);
    if (shock) {
      care.signs.push({ key: `${nextSave.worldState.day}_shock`, day: nextSave.worldState.day, slot: 'morning', kind: 'shock', personId: shock.id, text: shock.shock.text.replace('{名前}', careNamesMap[shock.id]) });
    }
    if (collapsed.length) {
      enqueuePopups([
        {
          title: '朝、起き上がれなかった',
          bullets: collapsed.map((id) =>
            id === 'player'
              ? `${nextSave.profile.name}は朝、体が動かなかった。限界を超えていたのだ。（${CARE_DATA.numbers['崩れ（第1段の簡易版）:療養の日数'] || 3}日間、依頼に出られない）`
              : `${careNamesMap[id]}は心身を壊し、しばらく療養することになった。（${CARE_DATA.numbers['崩れ（第1段の簡易版）:療養の日数'] || 3}日間、パーティを離れる）`
          ),
          dialogues: [],
        },
      ]);
    }

    nextSave.status.condition = spot.cost >= 3500 ? 'great' : spot.cost >= 1000 ? 'good' : 'tired';
    nextSave.status.mood = spot.cost >= 3500 ? 'high' : 'calm';

    if (nextSave.worldState.day % 30 === 0) {
      nextSave.worldEvents.current.major = generateWorldEvent('major', nextSave.worldState.day);
    }
    if (nextSave.worldState.day % 5 === 0) {
      nextSave.worldEvents.current.minor = generateWorldEvent('minor', nextSave.worldState.day);
    }

    if (skipStory) {
      nextSave.worldState.dailyLogs = [`${nextSave.worldState.day}日目：${spot.name}で目覚め、新たな一日が始まった。`];
      setSaveData(nextSave);
      enqueuePopups([
        {
          title: `${nextSave.worldState.day}日目の朝を迎えた`,
          bullets: [
            `${spot.name}で休息をとり、心身を回復しました`,
            `翌日の効果：${spot.buffLabel}`,
            '本日の依頼行動回数（3回）・会話回数（10回）が回復しました',
          ],
          dialogues: [],
        },
      ]);
      return;
    }

    const themeObj = STORY_THEMES[selectedStoryTheme] || STORY_THEMES.human_drama;
    const logsText = (nextSave.worldState.dailyLogs || []).join(' / ');
    const partySummary =
      nextSave.party.length > 0
        ? nextSave.party.map((m) => `${m.name}（${m.freeText?.specialtyAndConnections || ''}）`).join('、')
        : '単独行動';

    const lodgingPlace = STORY_PLACE_BY_INN[spot.id];
    const lodgingDetail = [
      spot.name,
      lodgingPlace?.district ? `場所：${lodgingPlace.district}` : '',
      lodgingPlace?.mood ? `雰囲気：${lodgingPlace.mood}` : '',
      spot.desc,
    ]
      .filter(Boolean)
      .join('／');
    const isCamp = spot.id.startsWith('camp_');
    const prompt = `中世ヨーロッパ風ファンタジーRPGの「一日の終わりの物語（600〜850文字程度）」を執筆してください。
【テーマ】${themeObj.label}（${themeObj.desc}）
【主人公】${nextSave.profile.name}（二つ名：${nextSave.reputation.epithet.current} / 目的：${nextSave.profile.freeText.lifeGoal} / 専門：${nextSave.profile.freeText.specialtyAndConnections}）
【仲間】${partySummary}
【今夜の宿泊地（物語の舞台）】${lodgingDetail}
【${finishedDay}日目の出来事】${logsText}${encounterNote ? `\n【今夜の出会い】${encounterNote}` : ''}${
      peerReports.length ? `\n【今夜の仲間たち】${peerReports.map((r) => r.text).join(' ')}` : ''
    }
【書き方】
- 物語の舞台は必ず今夜の宿泊地「${spot.name}」。冒頭でそこに${isCamp ? '野営した' : '泊まった'}ことを示し、その場所ならではの様子（${isCamp ? '焚き火・夜気・周囲の気配' : '部屋・食事・客や主人の様子'}）を描写に織り込む。
- 昼間の出来事は、宿泊地で振り返る形で語る。別の宿や場所で夜を過ごしたように書かない。
- titleにも宿泊地の名前か、その場所を思わせる言葉を入れる。`;

    const schema = {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        story: { type: 'STRING' },
      },
      required: ['title', 'story'],
    };

    const res = await callAIWithFallback(prompt, schema, () => ({
      title: `${finishedDay}日目の夜：${spot.name}の灯火の下で`,
      story: `${finishedDay}日目の長い一日を終え、${nextSave.profile.name}は「${spot.name}」で静かに息をついた。${logsText}。窓の外には城塞都市の石畳を照らす月明かりが広がり、遠くで夜警の鐘が澄んだ音を響かせている。武具の油を差し、今日の出来事と出会った人々の言葉を思い返しながら、${nextSave.profile.name}は自身の志である「${nextSave.profile.freeText.lifeGoal}」への道を改めて胸に刻み、翌朝の新たな旅立ちに備えて深い眠りについた。`,
    }));

    const storyTitle = res?.title || `${finishedDay}日目の夜の記録`;
    const storyBody = res?.story || '静かな夜が過ぎ、新しい朝が訪れた。';

    nextSave.chronicle.unshift({
      id: `chr_night_${Date.now()}`,
      day: finishedDay,
      tag: '一日の物語',
      title: storyTitle,
      text: storyBody,
    });
    nextSave.worldState.dailyLogs = [`${nextSave.worldState.day}日目：${spot.name}で目覚め、新たな一日が始まった。`];

    setSaveData(nextSave);
    setIsGenerating(false);
    setNightStoryModal({
      day: finishedDay,
      spotName: spot.name,
      buffLabel: spot.buffLabel,
      title: storyTitle,
      story: storyBody,
    });
  };

  // ==========================================================================
  // 初期キャラクター作成画面（saveData === null）
  // ==========================================================================
  if (!saveData) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 font-sans">
        <UpdateNotice />
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-2xl space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <div className="text-[10px] font-bold tracking-widest text-amber-400 uppercase">CHRONICLE OF GUILDS</div>
              <h1 className="text-lg font-extrabold text-slate-100 mt-0.5">ギルド年代記 — 冒険者登録</h1>
            </div>
            <button
              type="button"
              onClick={() => setShowImportBox((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-300 shrink-0"
            >
              {showImportBox ? '閉じる' : '記録復元'}
            </button>
          </div>

          {(() => {
            try {
              return localStorage.getItem(LEGACY_SAVE_KEY);
            } catch (_e) {
              return null;
            }
          })() && (
            <div className="rounded-xl border border-amber-600/50 bg-amber-950/40 p-3 text-[11px] text-amber-100 leading-relaxed">
              戦闘がカウントタイムバトルに、スキルが職種ごとのスキルツリーに新しくなりました。これに合わせて、冒険を新しく始めます（以前の記録はこの端末に残してありますが、新しい版では読み込めません）。
            </div>
          )}

          {showImportBox && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
              <div className="font-bold text-amber-300">保存済みJSONファイルから冒険を再開</div>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    try {
                      const parsed = JSON.parse(String(reader.result || ''));
                      const clean = sanitizeSaveData(parsed);
                      if (clean) {
                        setSaveData(clean);
                        setShowImportBox(false);
                      }
                    } catch (_err) {
                      // ignore invalid file
                    }
                  };
                  reader.readAsText(file);
                }}
                className="block w-full text-[11px] text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-amber-600 file:text-slate-950 file:font-bold"
              />
            </div>
          )}

          <form onSubmit={handleCreateCharacter} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-300 mb-1">冒険者の名前</label>
                <input
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="例：アレン"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">性別</label>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCreateGender('male');
                      setCreatePortrait('');
                    }}
                    className={`py-2 rounded-lg text-xs font-extrabold border transition ${
                      createGender === 'male'
                        ? 'bg-sky-950 border-sky-400 text-sky-200'
                        : 'bg-slate-950 border-slate-700 text-slate-400'
                    }`}
                  >
                    男
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateGender('female');
                      setCreatePortrait('');
                    }}
                    className={`py-2 rounded-lg text-xs font-extrabold border transition ${
                      createGender === 'female'
                        ? 'bg-rose-950 border-rose-400 text-rose-200'
                        : 'bg-slate-950 border-slate-700 text-slate-400'
                    }`}
                  >
                    女
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-amber-200 mb-1">職種</label>
              <div className="grid grid-cols-2 gap-2">
                {SKILL_DATA.roles.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setCreateRole(opt.id)}
                    aria-pressed={createRole === opt.id}
                    className={`py-2 px-2 rounded-lg text-left border transition ${
                      createRole === opt.id
                        ? `${ATTACK_TYPE_META[opt.style].badge} border-2`
                        : 'bg-slate-950 border-slate-700 text-slate-400'
                    }`}
                  >
                    <span className="block text-xs font-extrabold">
                      {opt.label}
                      <span className="ml-1 text-[9px] font-bold opacity-80">
                        {opt.style === 'magic' ? '魔法・MP' : '物理・SP'}／{FORMATION_META[opt.formation]?.label}
                      </span>
                    </span>
                    <span className="block text-[10px] mt-0.5 opacity-80 leading-snug">{opt.desc}</span>
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-400 mt-1">職種ごとにスキルの系統（ツリー）が違います。あとから変えることはできません。</p>
            </div>

            <div>
              <label className="block text-xs font-bold text-amber-200 mb-1">顔グラフィック（選ばなければランダム）</label>
              <PortraitPicker gender={createGender} value={createPortrait} onChange={setCreatePortrait} name={createName} />
            </div>

            <div>
              <label className="block text-xs font-bold text-amber-200 mb-1">① 人生の目的（自由記述）</label>
              <textarea
                rows={2}
                value={createGoal}
                onChange={(e) => setCreateGoal(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-sky-200 mb-1">② 成長方針・戦い方（自由記述）</label>
              <textarea
                rows={2}
                value={createStrategy}
                onChange={(e) => setCreateStrategy(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-emerald-200 mb-1">③ 心身の特徴・素質（自由記述）</label>
              <textarea
                rows={2}
                value={createTraits}
                onChange={(e) => setCreateTraits(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-purple-200">④ 専門・コネ（得意領域や意外な人脈）</label>
                <button
                  type="button"
                  onClick={() => setCreateSpecialty(pickRandomSpecialtyConnection())}
                  className="text-[10px] font-bold text-amber-300 hover:underline"
                >
                  意外な専門/コネを提案
                </button>
              </div>
              <textarea
                rows={2}
                value={createSpecialty}
                onChange={(e) => setCreateSpecialty(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                ※記述した内容が能力成長・初期リソース・酒場の仲間との初期相性に反映されます。
              </p>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950 font-extrabold text-sm shadow-lg transition"
            >
              羊皮紙に署名して冒険を始める（支度金 25,000円）
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // メイン画面データ展開
  // ==========================================================================
  const {
    profile,
    status,
    reputation,
    guilds,
    worldState,
    equipments,
    skills,
    party = [],
    escortCompanion = null,
    tavernCandidates = [],
    npcs = [],
    worldEvents,
    chronicle = [],
    boardMissions = [],
    specialMissions = [],
  } = saveData;

  const effAttr = getEffectiveAttributes(saveData);
  const condMeta = CONDITION_META[status.condition] || CONDITION_META.good;
  const moodMeta = MOOD_META[status.mood] || MOOD_META.calm;
  const minorEvt = worldEvents.current.minor;
  const majorEvt = worldEvents.current.major;

  // 顔グラフィックの解決（id または名前から）
  const portraitById = (id) => {
    if (id === 'player') return profile.portrait || null;
    const fixed = fixedPortrait(id);
    if (fixed) return fixed;
    return [...party, ...tavernCandidates].find((x) => x.id === id)?.portrait || null;
  };
  const portraitNameMap = new Map();
  portraitNameMap.set(profile.name, profile.portrait || null);
  [...party, ...tavernCandidates].forEach((x) => portraitNameMap.set(x.name, x.portrait || null));
  npcs.forEach((n) => portraitNameMap.set(n.name, fixedPortrait(n.id)));
  Object.keys(GUILD_META).forEach((gid) => portraitNameMap.set(GUILD_META[gid].master.name, fixedPortrait(gid)));
  if (escortCompanion) portraitNameMap.set(escortCompanion.name, portraitById(escortCompanion.id));
  STORY_NPCS.forEach((n) => {
    if (!portraitNameMap.get(n.name)) portraitNameMap.set(n.name, storyPortrait(n));
  });
  const portraitByName = (name) => portraitNameMap.get(name) || null;

  const rosterSlots = [
    {
      id: 'player',
      name: profile.name,
      level: status.level,
      exp: status.exp,
      nextLevelExp: status.nextLevelExp,
      hp: status.resources.hp,
      formation: profile.formation || 'middle',
    },
    party[0]
      ? {
          id: party[0].id,
          name: party[0].name,
          level: party[0].level,
          exp: party[0].exp,
          nextLevelExp: party[0].nextLevelExp,
          hp: party[0].resources.hp,
          formation: party[0].formation || 'front',
        }
      : null,
    party[1]
      ? {
          id: party[1].id,
          name: party[1].name,
          level: party[1].level,
          exp: party[1].exp,
          nextLevelExp: party[1].nextLevelExp,
          hp: party[1].resources.hp,
          formation: party[1].formation || 'middle',
        }
      : null,
    party[2]
      ? {
          id: party[2].id,
          name: party[2].name,
          level: party[2].level,
          exp: party[2].exp,
          nextLevelExp: party[2].nextLevelExp,
          hp: party[2].resources.hp,
          formation: party[2].formation || 'back',
        }
      : null,
  ];

  const currentPopup = popupQueue[0] || null;

  // 特命タブ用の統合データ計算（裏情報依頼 ＋ 好感度200以上で解放済みの個人特命）
  const allPersonalCandidates = [
    ...party.map((m) => ({ ...m, sourceLabel: 'パーティ仲間' })),
    ...tavernCandidates.map((c) => ({ ...c, sourceLabel: '酒場の冒険者' })),
    ...npcs.map((n) => ({ ...n, sourceLabel: n.roleLabel || '街の職人' })),
  ];
  const unlockedPersonalNpcs = allPersonalCandidates.filter((u) => (u.affection || 0) >= 200);
  const lockedPersonalNpcs = allPersonalCandidates.filter((u) => (u.affection || 0) < 200);
  const totalSpecialAvailableCount =
    specialMissions.length + unlockedPersonalNpcs.filter((u) => !u.goalContributed).length;

  const renderEquipmentSpecs = (eq) => {
    if (!eq) return null;
    const rMeta = EQUIPMENT_RARITY_META[eq.rarity] || EQUIPMENT_RARITY_META.common;
    const enhLv = eq.enhanceLevel || 0;
    const enhRatio = eq.enhanceBonusRatio || enhLv * 0.12;
    const mult = 1 + enhRatio;
    const statEntries = Object.entries(eq.stats || {}).filter(([, val]) => Number(val) > 0);

    return (
      <div className="space-y-1 mt-1">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold ${rMeta.badge}`}>
            {rMeta.label}
          </span>
          {eq.slot === 'weapon' && (
            <span
              className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold ${ATTACK_TYPE_META[getWeaponType(eq)].badge}`}
            >
              {ATTACK_TYPE_META[getWeaponType(eq)].label}武器（{ATTACK_TYPE_META[getWeaponType(eq)].resourceLabel}を使う）
            </span>
          )}
          {eq.slot === 'armor' && (
            <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 text-[9px] font-bold">
              物理防御+{Math.round((eq.stats?.vit || 0) * mult)}／魔法防御+{Math.round((eq.stats?.mnd || 0) * mult)}
            </span>
          )}
          {enhLv > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-amber-950/90 border border-amber-400/50 text-amber-300 text-[9px] font-mono font-bold">
              鍛錬+{enhLv}（性能+{Math.round(enhRatio * 100)}%）
            </span>
          )}
          {eq.passive?.label && (
            <span className="px-1.5 py-0.5 rounded bg-purple-950/80 border border-purple-400/40 text-purple-200 text-[9px] font-bold">
              ★{eq.passive.label}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
          {statEntries.length > 0 ? (
            statEntries.map(([k, rawVal]) => {
              const effVal = Math.round(rawVal * mult);
              return (
                <span
                  key={k}
                  className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-sky-200 font-mono"
                >
                  {STAT_META[k]?.label || k} +{effVal}
                  {enhLv > 0 && effVal > rawVal ? ` (元${rawVal})` : ''}
                </span>
              );
            })
          ) : (
            <span className="text-slate-500">能力補正なし</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center font-sans pb-20">
      <UpdateNotice />
      <div className="w-full max-w-md flex flex-col min-h-screen bg-slate-900/60 border-x border-slate-800/80 shadow-2xl">
        {/* ==================== 上部固定ステータスHUD ==================== */}
        <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur border-b border-slate-800 px-2.5 py-2 space-y-1.5">
          {/* 1段目：日数・二つ名・所持金・行動回数 */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-1.5 text-[10px]">
              <span className="font-extrabold text-amber-300 shrink-0">{worldState.day}日目</span>
              <span className="text-slate-400 shrink-0">
                {getTimeOfDay(worldState.missionsToday || 0)}・{worldState.weather?.label || '薄曇り'}
              </span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-300 font-bold truncate">{reputation.epithet.current}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 text-[10px]">
              <button
                type="button"
                onClick={() => setActiveTab('rest')}
                title={
                  !aiState.hasKey
                    ? 'AI未設定（定型文）：休息タブで設定'
                    : aiState.status.state === 'error'
                    ? `AIエラー：${aiState.status.message}`
                    : 'AI有効'
                }
                className={`px-1.5 py-0.5 rounded border font-bold ${
                  !aiState.hasKey
                    ? 'bg-slate-900 border-slate-700 text-slate-500'
                    : aiState.status.state === 'error'
                    ? 'bg-rose-950 border-rose-500/60 text-rose-200'
                    : 'bg-emerald-950 border-emerald-500/50 text-emerald-200'
                }`}
              >
                AI
              </button>
              <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 font-mono">
                行動 {worldState.missionsToday || 0}/{worldState.maxMissionsPerDay || 3}
              </span>
              <span className="font-mono font-extrabold text-amber-300">{formatYen(worldState.yen)}</span>
            </div>
          </div>

          {/* 2段目：パーティ4人分のコンパクトHPバー（1行4列） */}
          <div className="grid grid-cols-4 gap-1">
            {rosterSlots.map((slotUnit, idx) => {
              if (!slotUnit) {
                return (
                  <div
                    key={`hp_empty_${idx}`}
                    className="bg-slate-900/40 border border-slate-800/60 rounded px-1.5 py-1 flex items-center justify-center text-[9px] text-slate-600"
                  >
                    空き枠
                  </div>
                );
              }
              const hpPct = Math.max(0, Math.min(100, Math.round((slotUnit.hp.current / Math.max(1, slotUnit.hp.max)) * 100)));
              const posShort = slotUnit.formation === 'front' ? '前' : slotUnit.formation === 'back' ? '後' : '中';
              return (
                <div
                  key={`hp_${slotUnit.id}`}
                  onClick={() => {
                    setSelectedRosterId(slotUnit.id);
                    setActiveTab('party');
                  }}
                  className="bg-slate-900/90 border border-slate-800 rounded px-1 py-0.5 cursor-pointer flex items-center gap-1 min-w-0"
                >
                  <Portrait src={portraitById(slotUnit.id)} name={slotUnit.name} size="xs" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-0.5 text-[9px] leading-tight">
                      <span className="font-bold text-slate-200 truncate">{slotUnit.name}</span>
                      <span className="text-[8px] text-amber-300/90 shrink-0">[{posShort}]</span>
                    </div>
                    <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden mt-0.5">
                      <div
                        className={`h-full transition-all ${
                          hpPct <= 25 ? 'bg-rose-500' : hpPct <= 55 ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${hpPct}%` }}
                      />
                    </div>
                    <div className="text-[8px] text-right text-slate-400 font-mono leading-none mt-0.5">
                      {slotUnit.hp.current}/{slotUnit.hp.max}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 3段目：パーティ4人分のコンパクト経験値バー（1行4列） */}
          <div className="grid grid-cols-4 gap-1">
            {rosterSlots.map((slotUnit, idx) => {
              if (!slotUnit) {
                return (
                  <div
                    key={`exp_empty_${idx}`}
                    className="bg-slate-900/30 border border-slate-800/40 rounded px-1.5 py-0.5 text-center text-[8px] text-slate-700"
                  >
                    ---
                  </div>
                );
              }
              const expPct = Math.max(
                0,
                Math.min(100, Math.round(((slotUnit.exp || 0) / Math.max(1, slotUnit.nextLevelExp || 100)) * 100))
              );
              return (
                <div
                  key={`exp_${slotUnit.id}`}
                  onClick={() => {
                    setSelectedRosterId(slotUnit.id);
                    setActiveTab('party');
                  }}
                  className="bg-slate-900/80 border border-slate-800/80 rounded px-1.5 py-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[8px] leading-tight text-sky-300 font-mono">
                    <span>Lv.{slotUnit.level}</span>
                    <span>{expPct}%</span>
                  </div>
                  <div className="w-full h-1 bg-slate-800 rounded-full overflow-hidden mt-0.5">
                    <div className="h-full bg-sky-400 transition-all" style={{ width: `${expPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {/* 3.5段目：非戦闘同行者（1回限り同行）がいる場合のコンパクト通知バー */}
          {escortCompanion && (
            <div className="bg-indigo-950/80 border border-indigo-500/40 rounded px-2 py-0.5 flex items-center justify-between text-[10px]">
              <span className="font-bold text-indigo-200 truncate">
                同行中：{escortCompanion.name}（非戦闘・次の依頼完了まで）
              </span>
              <span className="text-[9px] text-indigo-300 shrink-0 ml-1">知見補正+1</span>
            </div>
          )}

          {/* 4段目：各タブの内部タブ */}
          {activeTab === 'adventure' && (
            <div className="grid grid-cols-5 gap-1 pt-0.5">
              {[
                ...Object.values(GUILD_META).map((g) => ({ id: g.id, label: g.short, badgeCount: 0 })),
                { id: 'special', label: '特命', badgeCount: totalSpecialAvailableCount },
              ].map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setSelectedGuildTab(tabItem.id)}
                  className={`py-1 px-0.5 rounded-lg text-[10px] font-extrabold border transition flex items-center justify-center gap-0.5 ${
                    selectedGuildTab === tabItem.id
                      ? tabItem.id === 'special'
                        ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                        : 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{tabItem.label}</span>
                  {tabItem.badgeCount > 0 && (
                    <span className="px-1 rounded-full bg-amber-400 text-slate-950 text-[8px] font-mono font-extrabold leading-tight">
                      {tabItem.badgeCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'town' && (
            <div className="grid grid-cols-4 gap-1 pt-0.5">
              {[
                { id: 'tavern', label: '酒場' },
                { id: 'weapon', label: '武器屋' },
                { id: 'armor', label: '防具屋' },
                { id: 'accessory', label: '装飾屋' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTownSubTab(t.id)}
                  className={`py-1 rounded-lg text-[10px] font-extrabold border transition ${
                    townSubTab === t.id
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'talk' && (
            <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5 px-1">
              <span>自由記述チャット＆贈り物</span>
              <span className="font-mono font-bold text-amber-300">
                本日の会話：{worldState.talksToday || 0} / {worldState.maxTalksPerDay || 10} 回
              </span>
            </div>
          )}

          {activeTab === 'party' && (
            <div className="grid grid-cols-4 gap-1 pt-0.5">
              {[
                { id: 'status', label: 'ステータス' },
                { id: 'formation', label: '隊列・戦略' },
                { id: 'equip', label: '装備' },
                { id: 'skill', label: 'スキル' },
              ].map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setPartySubTab(sub.id)}
                  className={`py-1 rounded-lg text-[10px] font-extrabold border transition ${
                    partySubTab === sub.id
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'rest' && (
            <div className="flex items-center justify-between text-[10px] pt-0.5 px-1">
              <span className={`px-1.5 py-0.5 rounded border font-bold ${condMeta.badge}`}>
                体調：{condMeta.label}
              </span>
              <span className={`px-1.5 py-0.5 rounded border font-bold ${moodMeta.badge}`}>
                気分：{moodMeta.label}
              </span>
              <span className="text-slate-400">知名度：{reputation.fame}</span>
            </div>
          )}
        </header>

        {/* ==================== メインコンテンツ領域 ==================== */}
        <main className="flex-1 p-3 space-y-3">
          {/* ==================== 1. 冒険・依頼タブ ==================== */}
          {activeTab === 'adventure' && (
            <div className="space-y-3">
              {/* 物語欄：今の章・目標・新しい出来事・物語の依頼 */}
              {saveData.party.length > 0 && <CareSignList save={saveData} />}

              {!activeQuest && saveData.story && (() => {
                const story = saveData.story;
                const ch = storyChapter(story.chapter);
                if (!ch) return null;
                const open = isChapterOpen(saveData, ch.no);
                const events = pendingStoryEvents(saveData);
                const gName = GUILD_META[ch.guildId]?.name || '';
                const tier = RANK_TIERS[ch.no - 1];
                const nextTier = RANK_TIERS[ch.no];
                const examDone = story.flags[`ch${ch.no}_exam`];
                return (
                  <section className="bg-gradient-to-b from-amber-950/40 to-slate-900 border border-amber-500/40 rounded-2xl p-3 space-y-2 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-extrabold text-amber-200">
                        {ch.label}「{ch.title}」
                      </h2>
                      {ch.guildId && <span className="text-[10px] text-slate-400 shrink-0">指定：{gName}</span>}
                    </div>
                    {open ? (
                      <>
                        <p className="text-[11px] text-slate-300 leading-relaxed">{ch.summary}</p>
                        {ch.guildId && nextTier && !examDone && (
                          <div className="text-[10px] text-amber-300">
                            山場：{gName}の昇格試験（{tier.letter}→{nextTier.letter}）に合格する
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {gName}が{ch.rank}ランク帯に達すると、この章が始まります。
                        {!STORY_BEATS[ch.no] && '（お試し版の出来事は第1章まで。この章の出来事は準備中です）'}
                      </p>
                    )}
                    {events.map((beat) => (
                      <button
                        key={beat.id}
                        type="button"
                        onClick={() => openStoryEvent(beat)}
                        className="w-full flex items-center justify-between gap-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/60 rounded-xl px-3 py-2 text-left"
                      >
                        <span className="font-extrabold text-amber-100">
                          {beat.isChapterEnd ? '章の結び：' : '新しい出来事：'}
                          {beat.title}
                        </span>
                        <span className="text-[10px] text-amber-300 shrink-0">見る ▶</span>
                      </button>
                    ))}
                    {(story.missions || []).map((m) => (
                      <div key={m.id} className="bg-slate-950 border border-purple-500/40 rounded-xl p-2.5 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-extrabold text-purple-200">{m.title}</span>
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[10px] font-bold shrink-0">
                            推奨Lv.{m.enemyLevel}・{RECOMMENDED_PARTY_SIZE}人
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400">{m.clearCondition}</p>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleStartMission(m)}
                            className="px-3 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-[11px]"
                          >
                            依頼に挑む
                          </button>
                        </div>
                      </div>
                    ))}
                  </section>
                );
              })()}

              {/* 進行中の依頼 */}
              {activeQuest && (
                <section className="bg-slate-900 border-2 border-amber-400/70 rounded-2xl p-3.5 space-y-3 shadow-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-extrabold text-amber-300 uppercase">
                        依頼進行中（行程 {activeQuest.currentStepIndex + 1} / {activeQuest.mission.steps.length}）
                      </div>
                      <h2 className="text-sm font-extrabold text-slate-100 mt-0.5">{activeQuest.mission.title}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={handleAbandonActiveQuest}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-rose-950 border border-slate-700 hover:border-rose-500/50 text-[10px] font-bold text-slate-300 hover:text-rose-200 shrink-0"
                    >
                      途中撤退
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1">
                    {activeQuest.mission.steps.map((st, idx) => (
                      <div
                        key={`prog_${idx}`}
                        className={`h-1.5 rounded-full ${
                          idx < activeQuest.currentStepIndex
                            ? 'bg-emerald-400'
                            : idx === activeQuest.currentStepIndex
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-slate-800'
                        }`}
                      />
                    ))}
                  </div>

                  {(() => {
                    const curStep = activeQuest.mission.steps[activeQuest.currentStepIndex];
                    if (!curStep) return null;
                    const checkLabel = STAT_META[curStep.checkStat]?.label || '能力';
                    return (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-amber-200">{curStep.name}</span>
                          <span className="px-2 py-0.5 rounded bg-sky-950 border border-sky-500/40 text-sky-200 text-[10px] font-bold shrink-0">
                            判定補正：{checkLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">{curStep.desc}</p>
                        {(() => {
                          const cands = getStepRollCandidates(curStep);
                          const chosenId = activeQuest.rollerId || cands[0]?.id;
                          const dc = stepDifficultyClass(activeQuest.mission.enemyLevel);
                          return (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-slate-300 font-bold">判定役を選ぶ（{checkLabel}）</span>
                                <span className="text-slate-400">目標値 {dc}（2D6＋補正で比べる）</span>
                              </div>
                              <div className="flex gap-1.5 flex-wrap">
                                {cands.map((c) => (
                                  <button
                                    key={`roller_${c.id}`}
                                    type="button"
                                    onClick={() => setActiveQuest({ ...activeQuest, rollerId: c.id })}
                                    aria-pressed={chosenId === c.id}
                                    className={`pl-1 pr-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1.5 ${
                                      chosenId === c.id
                                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                        : 'bg-slate-900 border-slate-700 text-slate-400'
                                    }`}
                                  >
                                    <Portrait src={portraitById(c.id)} name={c.name} size="xs" />
                                    <span>
                                      {c.name}
                                      <span className="block font-mono font-normal">
                                        {checkLabel}{c.statVal}・補正+{Math.max(1, Math.floor(c.statVal / 4))}
                                      </span>
                                    </span>
                                  </button>
                                ))}
                              </div>
                              {(activeQuest.effects || []).length > 0 && (
                                <div className="flex gap-1 flex-wrap">
                                  {activeQuest.effects.map((e, i) => (
                                    <span
                                      key={`fx_${i}`}
                                      title={DICE_EFFECT_META[e.id]?.desc}
                                      className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold ${
                                        DICE_EFFECT_META[e.id]?.kind === 'buff'
                                          ? 'bg-emerald-950 border-emerald-400/50 text-emerald-200'
                                          : 'bg-rose-950 border-rose-400/50 text-rose-200'
                                      }`}
                                    >
                                      {DICE_EFFECT_META[e.id]?.label}：{DICE_EFFECT_META[e.id]?.desc}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-900">
                          <span>関連人物・標的：{curStep.relatedPerson || '現地の案内人'}</span>
                          <span>
                            道中確保：{formatYen(activeQuest.pendingYen)} / 品{activeQuest.pendingLoots.length + activeQuest.pendingEquips.length}点
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  {activeQuest.currentStepIndex > 0 && !activeQuest.careTalkUsed && activeMemberIds(saveData).length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const q = activeQuest;
                        openCareTalk('expedition', null);
                        setActiveQuest({ ...q, careTalkUsed: true });
                      }}
                      className="w-full py-2 rounded-xl bg-slate-800 border border-sky-600/50 text-sky-100 font-extrabold text-[11px]"
                    >
                      {careLabel('遠征の合間', '声をかける')}（この依頼で1回）
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRollStepDice}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 hover:from-amber-400 hover:to-amber-300 text-slate-950 font-extrabold text-xs shadow-lg transition"
                  >
                    運命のダイスを振って行程を進める
                  </button>
                </section>
              )}

              {/* 直近の戦闘結果レポート */}
              {!activeQuest && battleReport && (
                <section className="bg-slate-900 border border-slate-700 rounded-2xl p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-amber-300">直近の遠征記録：{battleReport.missionTitle}</span>
                    <button
                      type="button"
                      onClick={() => setBattleReport(null)}
                      className="text-[10px] text-slate-400 hover:text-slate-200 px-2 py-0.5 rounded bg-slate-800 shrink-0"
                    >
                      閉じる
                    </button>
                  </div>

                  {battleReport.narrativeText && (
                    <div className="bg-slate-950 border border-amber-400/40 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold text-amber-300 tracking-wide">
                          【戦いの描写・戦記】
                        </span>
                        {Array.isArray(battleReport.combats) && battleReport.combats.length > 0 && (
                          <button
                            type="button"
                            disabled={battleReport.isWritingNarrative}
                            onClick={handleWriteBattleNarrativeWithAI}
                            className="px-2 py-0.5 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-400/50 text-[10px] font-bold text-amber-200 disabled:opacity-50"
                          >
                            {battleReport.isWritingNarrative
                              ? '戦記を執筆中...'
                              : 'AIで詳細描写を綴る（手記に保存）'}
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {battleReport.narrativeText}
                      </p>
                    </div>
                  )}

                  <div className="space-y-1 text-[11px] text-slate-300">
                    {(battleReport.summaryNotes || []).map((note, i) => (
                      <div key={`bn_${i}`}>・{note}</div>
                    ))}
                  </div>
                  {Array.isArray(battleReport.combats) && battleReport.combats.length > 0 && (
                    <details className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                      <summary className="cursor-pointer text-[11px] font-bold text-sky-300">
                        戦闘経過ログを見る（全{battleReport.combats.length}戦）
                      </summary>
                      <div className="mt-2 space-y-2 max-h-48 overflow-y-auto text-[10px] text-slate-300">
                        {battleReport.combats.map((c, ci) => (
                          <div key={`cb_${ci}`} className="border-t border-slate-800 pt-1.5 space-y-0.5">
                            <div className="font-bold text-amber-200">
                              第{ci + 1}戦：{c.enemyName}（{c.outcome === 'victory' ? '勝利' : c.outcome === 'retreat' ? '撤退' : '敗北'}）
                            </div>
                            {(c.logs || []).map((line, li) => (
                              <div key={`cl_${ci}_${li}`} className="leading-relaxed">
                                {line}
                              </div>
                            ))}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </section>
              )}

              {/* 「特命」内部タブ */}
              {!activeQuest && selectedGuildTab === 'special' && (
                <section className="space-y-3">
                  <div className="bg-slate-900 border border-purple-500/40 rounded-2xl p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xs font-extrabold text-purple-200">
                        酒場で入手した裏情報ミッション（{specialMissions.length}件）
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setTownSubTab('tavern');
                          setActiveTab('town');
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-amber-300"
                      >
                        酒場で情報を探す
                      </button>
                    </div>

                    {specialMissions.length === 0 ? (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-center text-[11px] text-slate-500">
                        酒場店主バーンズから購入した裏情報依頼はありません。
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {specialMissions.map((sm) => (
                          <div
                            key={sm.id}
                            className="bg-slate-950 border border-purple-500/30 rounded-xl p-2.5 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-extrabold text-purple-200">{sm.title}</div>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextSave = safeClone(saveData);
                                  nextSave.specialMissions = nextSave.specialMissions.filter((x) => x.id !== sm.id);
                                  setSaveData(nextSave);
                                }}
                                className="px-2 py-0.5 rounded bg-slate-800 hover:bg-rose-950 text-[10px] text-slate-400 hover:text-rose-200 shrink-0"
                              >
                                破棄
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-300 leading-relaxed">{sm.description}</p>
                            <div className="text-[10px] text-slate-400">
                              達成条件：{sm.clearCondition}
                            </div>
                            <EnemyHint mission={sm} />
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[11px] font-mono font-extrabold text-amber-300">
                                報酬：{formatYen(sm.rewardYen)}（全{sm.steps?.length || 3}行程）
                              </span>
                              <button
                                type="button"
                                onClick={() => handleStartMission(sm)}
                                className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs"
                              >
                                特殊依頼に出撃
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-3 space-y-2.5 text-xs">
                    <div>
                      <h2 className="text-xs font-extrabold text-amber-200">
                        仲間の悲願に挑む個人特命ミッション（{unlockedPersonalNpcs.length}件解放中）
                      </h2>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        好感度200以上の人物の「人生の目的」に挑む高難度任務。達成すると勧誘・1回同行が解放されます。
                      </p>
                    </div>

                    {unlockedPersonalNpcs.length === 0 ? (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-center text-[11px] text-slate-500">
                        現在解放されている個人特命はありません。「会話」や贈り物で好感度を200以上にすると出現します。
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {unlockedPersonalNpcs.map((npc) => {
                          const pMission = buildPersonalMissionForNpc(npc, saveData);
                          return (
                            <div
                              key={pMission.id}
                              className="bg-slate-950 border border-amber-500/30 rounded-xl p-2.5 space-y-1.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 text-[9px] font-bold">
                                      {npc.sourceLabel}
                                    </span>
                                    {npc.goalContributed && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-950 border border-emerald-500/40 text-emerald-300 text-[9px] font-bold">
                                        目的貢献済
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-extrabold text-amber-200 mt-1">{pMission.title}</div>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-rose-950/80 border border-rose-500/40 text-rose-200 font-mono text-[10px] font-bold shrink-0">
                                  危険Lv.{pMission.enemyLevel}
                                </span>
                              </div>

                              <p className="text-[11px] text-slate-300 leading-relaxed">{pMission.description}</p>
                              <div className="text-[10px] text-slate-400">
                                達成条件：{pMission.clearCondition}
                              </div>
                              <EnemyHint mission={pMission} />

                              <div className="flex items-center justify-between pt-1">
                                <span className="text-[11px] font-mono font-extrabold text-amber-300">
                                  報酬：{formatYen(pMission.rewardYen)}（全3行程）
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleStartMission(pMission)}
                                  className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-xs"
                                >
                                  特命に出撃
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {lockedPersonalNpcs.length > 0 && (
                      <div className="border-t border-slate-800 pt-2 space-y-1">
                        <div className="text-[10px] font-bold text-slate-400">未解放の特命候補（要好感度200）：</div>
                        <div className="flex flex-wrap gap-1">
                          {lockedPersonalNpcs.map((npc) => (
                            <button
                              key={`lock_${npc.id}`}
                              type="button"
                              onClick={() => {
                                setTalkTargetId(npc.id);
                                setActiveTab('talk');
                              }}
                              className="px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300"
                            >
                              {npc.name}（好感度 {npc.affection || 0}/200）
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* 選択中ギルドのギルド長＆依頼掲示板 */}
              {!activeQuest && selectedGuildTab !== 'special' && (() => {
                const gMeta = GUILD_META[selectedGuildTab] || GUILD_META.subjugation;
                const gState = guilds[selectedGuildTab] || { rankIndex: 0, contribution: 0, nextContrib: 100 };
                const rankLabel = RANK_LABELS[gState.rankIndex] || 'G3';
                const guildMissions = boardMissions.filter((m) => m.guildId === selectedGuildTab);

                return (
                  <section className="space-y-2.5">
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className={`text-xs font-extrabold ${gMeta.color}`}>{gMeta.name}</span>
                            <span className="px-2 py-0.5 rounded bg-amber-950 border border-amber-400/50 text-amber-300 text-[10px] font-extrabold">
                              階梯 {rankLabel}
                            </span>
                          </div>
                          <div className="text-[11px] font-bold text-slate-200 mt-0.5">
                            ギルド長：{gMeta.master.name}（{gMeta.master.title}）
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isGenerating}
                          onClick={handleRefreshBoardWithAI}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-amber-300 shrink-0"
                        >
                          {isGenerating ? '更新中...' : '掲示板更新'}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-300 bg-slate-950 border border-slate-800/80 rounded-xl p-2 leading-relaxed">
                        「{gMeta.master.greeting}」
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>{gMeta.desc}</span>
                        <span className="font-mono shrink-0 ml-2">
                          貢献 {gState.contribution}/{gState.nextContrib || CONTRIB_PER_RANK}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-300 bg-slate-950/70 border border-slate-800 rounded-lg px-2 py-1">
                        {(() => {
                          const tier = RANK_TIERS[rankTierIndex(gState.rankIndex)];
                          const nextLabel = RANK_LABELS[gState.rankIndex + 1];
                          return (
                            <>
                              {tier.letter}ランク帯：推奨Lv.{tier.lo}〜{tier.hi}（{RECOMMENDED_PARTY_SIZE}人基準）
                              {nextLabel &&
                                (isTierPromotion(gState.rankIndex)
                                  ? `／貢献度を満たすと「${nextLabel}」への昇格試験に挑戦できます`
                                  : `／貢献度を満たすと「${nextLabel}」に昇進`)}
                            </>
                          );
                        })()}
                      </div>
                    </div>

                    {/* 昇格試験（ランクアップミッション） */}
                    {gState.rankUpReady && (() => {
                      const ru = buildRankUpMission(saveData, selectedGuildTab);
                      const locked = (gState.rankUpAvailableDay || 0) > worldState.day;
                      return (
                        <div className="bg-amber-950/40 border-2 border-amber-400/70 rounded-2xl p-3 space-y-2 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-extrabold text-sm text-amber-200 leading-snug">{ru.title}</h3>
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-extrabold shrink-0 ${DIFFICULTY_META.rankup.badge}`}>
                              推奨Lv.{ru.enemyLevel}・{RECOMMENDED_PARTY_SIZE}人
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">{ru.description}</p>
                          <div className="text-[10px] text-slate-300">達成条件：{ru.clearCondition}</div>
                          <EnemyHint mission={ru} />
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] font-mono font-extrabold text-amber-300">報酬：{formatYen(ru.rewardYen)}・ランク昇格</span>
                            <button
                              type="button"
                              disabled={locked}
                              onClick={() => handleStartMission(ru)}
                              className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-extrabold text-xs shadow"
                            >
                              {locked ? '明日から挑戦可' : '昇格試験に挑む'}
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="space-y-2.5">
                      {guildMissions.map((m) => (
                        <div
                          key={m.id}
                          className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-extrabold text-sm text-slate-100 leading-snug">{m.title}</h3>
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span
                                className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${(DIFFICULTY_META[m.difficulty] || DIFFICULTY_META.normal).badge}`}
                              >
                                {(DIFFICULTY_META[m.difficulty] || DIFFICULTY_META.normal).label}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[10px] font-bold">
                                推奨Lv.{m.enemyLevel}・{RECOMMENDED_PARTY_SIZE}人
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">{m.description}</p>
                          <div className="bg-slate-950 border border-slate-800/90 rounded-xl p-2 space-y-1 text-[10px] text-slate-300">
                            <div>
                              <span className="text-slate-400">依頼人：</span>
                              <span className="font-bold">{m.clientName}</span>
                            </div>
                            <div>
                              <span className="text-slate-400">目的：</span>
                              <span>{m.purpose}</span>
                            </div>
                            <div>
                              <span className="text-slate-400">達成条件：</span>
                              <span>{m.clearCondition}</span>
                            </div>
                            <EnemyHint mission={m} />
                            <div>
                              <span className="text-slate-400">行程ルート：</span>
                              <span>{(m.steps || []).map((s) => s.name.replace(/^第\d行程：/, '')).join(' → ')}</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <div className="text-[11px]">
                              <span className="text-slate-400">報酬：</span>
                              <span className="font-mono font-extrabold text-amber-300">{formatYen(m.rewardYen)}</span>
                              <span className="text-[10px] text-slate-400 ml-1.5">
                                （全{m.steps?.length || 2}行程・貢献+{m.rewardContrib || 0}）
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleStartMission(m)}
                              className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-xs shadow transition"
                            >
                              依頼を受託
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })()}
            </div>
          )}

          {/* ==================== 2. 街・取引タブ ==================== */}
          {activeTab === 'town' && (
            <div className="space-y-3">
              {townSubTab === 'tavern' && (
                <div className="space-y-3">
                  {/* 酒場の店主・裏情報購入カード */}
                  <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-extrabold text-amber-200">冒険者酒場「赤獅子亭」</h2>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          店主バーンズから裏情報を買うと、手動で破棄するまで固定される特殊ミッションが追加されます。
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const infoCost = 8000;
                          if (worldState.yen < infoCost) {
                            enqueuePopups([
                              {
                                title: '資金不足',
                                bullets: [`裏情報の購入には ${formatYen(infoCost)} が必要です`],
                                dialogues: [],
                              },
                            ]);
                            return;
                          }
                          const nextSave = safeClone(saveData);
                          nextSave.worldState.yen -= infoCost;
                          const lv = nextSave.status.level;
                          const specId = `spec_${Date.now()}`;
                          const guildKeys = ['subjugation', 'exploration', 'commerce', 'mediation'];
                          const chosenGuild = guildKeys[Math.floor(Math.random() * guildKeys.length)];
                          const rumorLevel = missionEnemyLevel(guilds[chosenGuild]?.rankIndex || 0, 'hard') + 1;
                          const rumorRewards = missionRewards(rumorLevel, 'hard');
                          const rumorTemplates = [
                            {
                              title: '【裏情報】封鎖された旧王家地下宝物庫の隠し扉',
                              clientName: '酒場店主バーンズ（情報提供）',
                              purpose: '古地図の切れ端に記された隠し宝物庫へ潜入し、古王国の遺宝を持ち帰る',
                              clearCondition: '全3行程を踏破し、宝物庫の「古代魔導守護兵」を撃破する',
                              enemyName: '古代魔導守護兵',
                              archetype: 'caster',
                              desc: 'バーンズが酔っ払いの古参探索者から買い取った極秘ルート。危険だが高値で売れる秘宝が眠る。',
                            },
                            {
                              title: '【裏情報】闇商人の密輸キャラバン強襲計画の阻止',
                              clientName: '酒場店主バーンズ（情報提供）',
                              purpose: '禁制品を運ぶ闇商人の隠れ家を突き止め、裏社会の頭目を制圧する',
                              clearCondition: '全3行程を踏破し、「闇ギルドの護衛隊長」を撃破する',
                              enemyName: '闇ギルドの護衛隊長',
                              archetype: 'agile',
                              desc: '街の治安を脅かす密輸ルートの核心情報。ギルドの正規掲示板には載らない極秘案件。',
                            },
                            {
                              title: '【裏情報】深緑の峡谷に現れた変異古竜の巣穴調査',
                              clientName: '酒場店主バーンズ（情報提供）',
                              purpose: '峡谷の奥で目撃された変異亜竜の巣穴を調査し、希少な鱗と結晶を持ち帰る',
                              clearCondition: '全3行程を踏破し、「峡谷の変異飛竜」を撃破する',
                              enemyName: '峡谷の変異飛竜',
                              archetype: 'brute',
                              desc: '職人たちが喉から手が出るほど欲しがる希少素材の宝庫に関する耳寄り情報。',
                            },
                          ];
                          const picked = rumorTemplates[Math.floor(Math.random() * rumorTemplates.length)];
                          const newSpecial = {
                            id: specId,
                            guildId: chosenGuild,
                            clientName: picked.clientName,
                            purpose: picked.purpose,
                            clearCondition: picked.clearCondition,
                            battles: 3,
                            nights: 0,
                            enemyName: picked.enemyName,
                            archetype: picked.archetype,
                            enemyLevel: rumorLevel,
                            rewardYen: Math.round(rumorRewards.rewardYen * 1.2),
                            rewardExp: rumorRewards.rewardExp,
                            rewardContrib: 40,
                            title: picked.title,
                            description: picked.desc,
                            steps: [
                              {
                                stepNumber: 1,
                                name: '第1行程：裏ルートの潜入と痕跡追跡',
                                desc: '酒場で得た合言葉と地図を頼りに、警戒網を潜り抜けて奥地へ進む。',
                                checkStat: 'agi',
                                relatedPerson: '裏路地の案内人',
                                isFinalBossStep: false,
                              },
                              {
                                stepNumber: 2,
                                name: '第2行程：仕掛けられた防衛罠の解除',
                                desc: '侵入者を阻む仕掛けと巡回兵の目を欺き、最深部への扉を開く。',
                                checkStat: 'int',
                                relatedPerson: '見張りの斥候',
                                isFinalBossStep: false,
                              },
                              {
                                stepNumber: 3,
                                name: `第3行程：${picked.enemyName}との決戦`,
                                desc: '特殊依頼の核心となる強敵を打ち倒し、秘宝と報酬を確保する。',
                                checkStat: 'str',
                                relatedPerson: picked.enemyName,
                                isFinalBossStep: true,
                              },
                            ],
                          };
                          nextSave.specialMissions = [newSpecial, ...(nextSave.specialMissions || [])];
                          setSaveData(nextSave);
                          enqueuePopups([
                            {
                              title: '特殊ミッション追加！',
                              bullets: [
                                `情報料 ${formatYen(infoCost)} を支払い、極秘情報を入手`,
                                `「${picked.title}」が冒険・依頼タブの「特命」欄に追加されました`,
                              ],
                              dialogues: [
                                {
                                  speaker: '酒場店主バーンズ',
                                  text: `「ほらよ、${saveData.profile.name}。表のギルド掲示板には絶対に出回らないとっておきのネタだ。あんたが手動で破棄するまでずっと残しておくから、準備が整ったら挑んでみな！」`,
                                },
                              ],
                            },
                          ]);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-[11px] shrink-0"
                      >
                        情報を買う (8,000円)
                      </button>
                    </div>
                  </section>

                  {/* 酒場に集う冒険者候補 */}
                  <section className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-extrabold text-slate-200">
                        酒場の顔ぶれ（仲間枠 {party.length}/3人）
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextSave = safeClone(saveData);
                          nextSave.tavernCandidates = nextSave.tavernCandidates.map((c) =>
                            c.isFavorite
                              ? c
                              : generateSingleTavernCandidate(nextSave.status.level, nextSave.profile.freeText.innateTraits)
                          );
                          setSaveData(nextSave);
                          enqueuePopups([
                            {
                              title: '酒場の顔ぶれ更新',
                              bullets: ['★お気に入り以外の席に新しい冒険者たちが訪れました'],
                              dialogues: [],
                            },
                          ]);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-amber-300"
                      >
                        ★以外をまとめて入れ替え
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {tavernCandidates.map((cand, idx) => {
                        const roleMeta = ROLE_META[cand.combatRole] || ROLE_META.striker;
                        const canAcceptPersonal = cand.affection >= 200;
                        const canRecruit = cand.affection >= 200 && Boolean(cand.goalContributed) && party.length < 3;
                        const canEscort = cand.affection >= 200 && Boolean(cand.goalContributed);
                        const isCurrentlyEscorting = escortCompanion?.id === cand.id;
                        return (
                          <div
                            key={cand.id}
                            className={`bg-slate-900 border rounded-2xl p-3 space-y-2 text-xs ${
                              cand.isFavorite ? 'border-amber-400/60' : 'border-slate-800'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0">
                                <Portrait src={cand.portrait} name={cand.name} size="md" />
                                <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-extrabold text-sm text-slate-100">{cand.name}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      cand.gender === 'male'
                                        ? 'bg-sky-950 text-sky-300 border border-sky-500/40'
                                        : 'bg-rose-950 text-rose-300 border border-rose-500/40'
                                    }`}
                                  >
                                    {cand.gender === 'male' ? '男' : '女'}・一人称「{cand.firstPerson}」
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-200 text-[10px] font-bold">
                                    {roleMeta.label} Lv.{cand.level}
                                  </span>
                                </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleFavoriteCandidate(idx)}
                                  title="お気に入り固定"
                                  className={`p-1.5 rounded-lg border ${
                                    cand.isFavorite
                                      ? 'bg-amber-950/80 border-amber-400 text-amber-300'
                                      : 'bg-slate-800 border-slate-700 text-slate-400'
                                  }`}
                                >
                                  <StarIcon filled={cand.isFavorite} className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRefreshSingleTavernSlot(idx)}
                                  title="この席の候補を入れ替え"
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
                                >
                                  <RefreshIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-[10px]">
                              <div className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                                <span className="text-rose-300 font-bold">
                                  好感度：{cand.affection}/1000 {cand.affection >= 200 ? '（特命解放）' : '（要200）'}
                                </span>
                              </div>
                              <div className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
                                <span className={`font-bold ${cand.goalContributed ? 'text-emerald-300' : 'text-amber-300'}`}>
                                  {cand.goalContributed ? '目的貢献済（覚悟完了）' : '特命ミッション未達成'}
                                </span>
                              </div>
                            </div>

                            <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1 text-[11px] text-slate-300">
                              <div>
                                <span className="text-amber-300 font-bold">目的：</span>
                                {cand.freeText.lifeGoal}
                              </div>
                              <div>
                                <span className="text-sky-300 font-bold">方針：</span>
                                {cand.freeText.growthStrategy}
                              </div>
                              <div>
                                <span className="text-emerald-300 font-bold">特徴：</span>
                                {cand.freeText.innateTraits}
                              </div>
                              <div>
                                <span className="text-purple-300 font-bold">専門/コネ：</span>
                                {cand.freeText.specialtyAndConnections}
                              </div>
                            </div>

                            <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2 flex items-center justify-between gap-2 text-[10px]">
                              <div className="min-w-0">
                                <div className="font-bold text-amber-200 truncate">
                                  固有特命（ギリギリ難度）
                                </div>
                                <div className="text-slate-400 truncate">
                                  {cand.goalContributed
                                    ? '達成済み（再挑戦も可能）'
                                    : canAcceptPersonal
                                    ? '人生の目的に貢献して勧誘・同行を解放'
                                    : '好感度200以上で特命ミッションを受託可能'}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={!canAcceptPersonal}
                                onClick={() => handleStartPersonalMission(cand)}
                                className={`px-2.5 py-1.5 rounded-lg font-extrabold shrink-0 ${
                                  canAcceptPersonal
                                    ? 'bg-amber-600 hover:bg-amber-500 text-slate-950'
                                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                }`}
                              >
                                {canAcceptPersonal ? '特命を受注' : '要好感度200'}
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 pt-1 text-[11px]">
                              <button
                                type="button"
                                onClick={() => {
                                  setTalkTargetId(cand.id);
                                  setActiveTab('talk');
                                }}
                                className="py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 font-bold border border-slate-700"
                              >
                                会話する
                              </button>
                              <button
                                type="button"
                                disabled={!canEscort || isCurrentlyEscorting}
                                onClick={() => handleRequestEscort(cand)}
                                className={`py-1.5 rounded-xl font-extrabold ${
                                  isCurrentlyEscorting
                                    ? 'bg-indigo-900 text-indigo-200 border border-indigo-400'
                                    : canEscort
                                    ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                }`}
                              >
                                {isCurrentlyEscorting ? '同行中' : canEscort ? '1回同行' : '要特命達成'}
                              </button>
                              <button
                                type="button"
                                disabled={!canRecruit}
                                onClick={() => handleRecruitCandidate(idx)}
                                className={`py-1.5 rounded-xl font-extrabold ${
                                  canRecruit
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                }`}
                              >
                                {party.length >= 3
                                  ? '枠満員'
                                  : canRecruit
                                  ? 'パーティ勧誘'
                                  : !canAcceptPersonal
                                  ? '要好感度200'
                                  : '要特命達成'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}

              {/* 武器屋・防具屋・装飾屋の3専門店 */}
              {townSubTab !== 'tavern' && (() => {
                const crafter = npcs.find((n) => n.specialtySlot === townSubTab) || npcs[0];
                const slotMeta = EQUIPMENT_SLOT_META[townSubTab] || EQUIPMENT_SLOT_META.weapon;
                const expPct = Math.min(100, Math.round(((crafter.craftExp || 0) / Math.max(1, crafter.nextCraftExp || craftExpToNext(1))) * 100));

                const getLootTargetSlot = (lootDef) => {
                  if (!lootDef) return 'accessory';
                  if (lootDef.specialtySlot) return lootDef.specialtySlot;
                  if (['ore', 'fang', 'weapon'].includes(lootDef.category)) return 'weapon';
                  if (['pelt', 'scale', 'herb', 'armor'].includes(lootDef.category)) return 'armor';
                  return 'accessory';
                };

                const eligibleLoots = (saveData.lootBag || []).filter((item) => {
                  const def = LOOT_MASTER[item.lootId];
                  return getLootTargetSlot(def) === townSubTab;
                });
                const eligibleEquips = (saveData.inventoryEquipments || []).filter((eq) => eq.slot === townSubTab);

                const equippedTargets = [
                  equipments[townSubTab]
                    ? { ownerId: 'player', ownerName: profile.name, eq: equipments[townSubTab] }
                    : null,
                  ...party
                    .filter((m) => m.equipments?.[townSubTab])
                    .map((m) => ({ ownerId: m.id, ownerName: m.name, eq: m.equipments[townSubTab] })),
                ].filter(Boolean);

                // 取引の結果を反映し、店主の一言をAIで生成する（deal: { kind, facts[] }）
                const addCrafterExpAndNotify = (nextSave, targetCrafter, gainedExp, title, bullets, deal) => {
                  targetCrafter.craftExp = (targetCrafter.craftExp || 0) + gainedExp;
                  targetCrafter.affection = clamp((targetCrafter.affection || 0) + 6, 0, 1000);
                  targetCrafter.trust = clamp((targetCrafter.trust || 0) + 5, 0, 1000);
                  const popups = [{ title, bullets }];
                  const rankUps = [];
                  while (targetCrafter.craftExp >= targetCrafter.nextCraftExp) {
                    targetCrafter.craftExp -= targetCrafter.nextCraftExp;
                    targetCrafter.craftLevel += 1;
                    rankUps.push(targetCrafter.craftLevel);
                    targetCrafter.nextCraftExp = craftExpToNext(targetCrafter.craftLevel);
                    popups.push({
                      title: '職人ランクアップ！',
                      bullets: [
                        `${targetCrafter.name}の店主Lvが Lv.${targetCrafter.craftLevel} に上昇！`,
                        `鍛錬強化の上限が +${targetCrafter.craftLevel * 2} に解放`,
                        targetCrafter.craftLevel === 2
                          ? '「匠の極上特注」の製作依頼が解放されました'
                          : targetCrafter.craftLevel === 4
                          ? '「秘伝・神話級特注」の製作依頼が解放されました'
                          : '特注装備の基礎性能と強化上昇幅がさらに向上！',
                      ],
                    });
                  }
                  // 取引後の状態（装備・店主Lv・所持金）で一言を作る
                  popups[0].sceneId = startScene(buildShopSceneSpec(nextSave, targetCrafter, townSubTab, deal, rankUps));
                  setSaveData(nextSave);
                  enqueuePopups(popups);
                };

                const orderTiers = [
                  {
                    id: 'standard',
                    name: `標準特注${slotMeta.label}`,
                    reqLv: 1,
                    cost: 6000 + status.level * 1200,
                    rarity: crafter.craftLevel >= 3 ? 'rare' : 'uncommon',
                    desc: '現在の冒険者Lvと店主の腕前に合わせて鍛える実用的な特注品。',
                  },
                  {
                    id: 'masterwork',
                    name: `匠の極上特注${slotMeta.label}`,
                    reqLv: 2,
                    cost: 18000 + status.level * 2800,
                    rarity: crafter.craftLevel >= 4 ? 'epic' : 'rare',
                    desc: '店主Lv.2以上で解放。特殊パッシブ効果が必ず宿る上質な一品。',
                  },
                  {
                    id: 'mythic',
                    name: `秘伝・神話級特注${slotMeta.label}`,
                    reqLv: 4,
                    cost: 48000 + status.level * 5500,
                    rarity: 'legendary',
                    desc: '店主Lv.4以上で解放。複数の能力を大きく引き上げる最高峰の逸品。',
                  },
                ];

                return (
                  <div className="space-y-3">
                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-extrabold text-amber-200">{crafter.name}</span>
                            <span className="px-2 py-0.5 rounded bg-amber-950 border border-amber-400/50 text-amber-300 text-[10px] font-extrabold">
                              店主Lv.{crafter.craftLevel}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{crafter.roleLabel}</div>
                          <div className="text-[10px] text-purple-300 mt-0.5">
                            {crafter.freeText?.specialtyAndConnections}
                          </div>
                        </div>
                        <div className="text-right text-[10px] text-slate-300 shrink-0">
                          <div>好感度 {crafter.affection}/1000</div>
                          <div>信頼度 {crafter.trust}/1000</div>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span>職人経験値（売却・特注購入で上昇）</span>
                          <span className="font-mono">
                            {crafter.craftExp} / {crafter.nextCraftExp}
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                          <div className="h-full bg-amber-400 transition-all" style={{ width: `${expPct}%` }} />
                        </div>
                      </div>

                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2 flex items-center justify-between gap-2 text-[10px]">
                        <div className="min-w-0">
                          <div className="font-bold text-amber-200">
                            {crafter.goalContributed ? '人生の目的貢献済（同行依頼可）' : '店主の特命ミッション（好感度200で解放）'}
                          </div>
                          <div className="text-slate-400 truncate">目的：{crafter.freeText?.lifeGoal}</div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={(crafter.affection || 0) < 200}
                            onClick={() => handleStartPersonalMission(crafter)}
                            className={`px-2 py-1 rounded-lg font-extrabold ${
                              (crafter.affection || 0) >= 200
                                ? 'bg-amber-600 hover:bg-amber-500 text-slate-950'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            特命受注
                          </button>
                          <button
                            type="button"
                            disabled={!crafter.goalContributed || escortCompanion?.id === crafter.id}
                            onClick={() => handleRequestEscort(crafter)}
                            className={`px-2 py-1 rounded-lg font-extrabold ${
                              escortCompanion?.id === crafter.id
                                ? 'bg-indigo-900 text-indigo-200'
                                : crafter.goalContributed
                                ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                            }`}
                          >
                            {escortCompanion?.id === crafter.id ? '同行中' : '1回同行'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        {[
                          { id: 'buy', label: '購入（特注製作）' },
                          { id: 'sell', label: `売却 (${eligibleLoots.length + eligibleEquips.length})` },
                          { id: 'enhance', label: `強化 (${equippedTargets.length})` },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setShopMode(m.id)}
                            className={`py-1.5 rounded-xl text-[11px] font-extrabold border transition ${
                              shopMode === m.id
                                ? 'bg-amber-500 text-slate-950 border-amber-400'
                                : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </section>

                    {shopMode === 'buy' && (
                      <section className="space-y-2">
                        {orderTiers.map((tierBase) => {
                          const tier = { ...tierBase, cost: Math.round(tierBase.cost * shopMult(saveData).buy) };
                          const unlocked = crafter.craftLevel >= tier.reqLv;
                          const rMeta = EQUIPMENT_RARITY_META[tier.rarity] || EQUIPMENT_RARITY_META.uncommon;
                          return (
                            <div
                              key={tier.id}
                              className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-extrabold text-slate-100">{tier.name}</span>
                                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${rMeta.badge}`}>
                                    {rMeta.label}
                                  </span>
                                </div>
                                <span className="font-mono font-extrabold text-amber-300">{formatYen(tier.cost)}</span>
                              </div>
                              <p className="text-[11px] text-slate-300">{tier.desc}</p>
                              <div className="flex justify-end gap-2 flex-wrap">
                                {(townSubTab === 'weapon'
                                  ? [
                                      { type: 'physical', label: '物理武器を依頼' },
                                      { type: 'magic', label: '魔法武器を依頼' },
                                    ]
                                  : [{ type: null, label: '製作を依頼する' }]
                                ).map((opt) => (
                                <button
                                  key={opt.label}
                                  type="button"
                                  disabled={!unlocked}
                                  onClick={() => {
                                    if (worldState.yen < tier.cost) {
                                      enqueuePopups([
                                        {
                                          title: '資金不足',
                                          bullets: [`特注費用 ${formatYen(tier.cost)} が不足しています`],
                                          dialogues: [],
                                        },
                                      ]);
                                      return;
                                    }
                                    const nextSave = safeClone(saveData);
                                    const targetCrafter = nextSave.npcs.find((n) => n.id === crafter.id);
                                    nextSave.worldState.yen -= tier.cost;

                                    const lv = nextSave.status.level;
                                    const powerBase = Math.round((4 + lv * 2.1 + targetCrafter.craftLevel * 2) * rMeta.mult);
                                    const stats = { str: 0, vit: 0, agi: 0, int: 0, mnd: 0, luk: 0 };
                                    if (townSubTab === 'weapon') {
                                      Object.assign(stats, weaponStats(opt.type, powerBase));
                                      if (tier.id === 'mythic') {
                                        if (opt.type === 'magic') stats.agi = Math.ceil(powerBase * 0.35);
                                        else stats.int = Math.ceil(powerBase * 0.35);
                                      }
                                    } else if (townSubTab === 'armor') {
                                      stats.vit = Math.ceil(powerBase * 0.6);
                                      stats.mnd = Math.floor(powerBase * 0.4);
                                      if (tier.id === 'mythic') stats.agi = Math.ceil(powerBase * 0.35);
                                    } else {
                                      stats.luk = Math.ceil(powerBase * 0.5);
                                      stats.int = Math.floor(powerBase * 0.3);
                                      stats.mnd = Math.floor(powerBase * 0.3);
                                    }

                                    const prefixes = ['蒼鋼の', '星詠みの', '竜鱗の', '王都銘・', '月光の'];
                                    const bases =
                                      townSubTab === 'weapon'
                                        ? opt.type === 'magic'
                                          ? ['魔導杖', '魔導書', '錫杖', '宝珠']
                                          : ['長剣', '戦槍', '短剣', '戦斧']
                                        : townSubTab === 'armor'
                                        ? ['胸当て', '旅装束', '重甲冑', '魔導外套']
                                        : ['護符', '指輪', '腕輪', '聖印'];

                                    const craftedEq = {
                                      uid: `eq_craft_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                      name: `${pickRandom(prefixes)}${pickRandom(bases)}`,
                                      slot: townSubTab,
                                      ...(opt.type ? { weaponType: opt.type } : {}),
                                      rarity: tier.rarity,
                                      enhanceLevel: 0,
                                      enhanceBonusRatio: 0,
                                      stats,
                                      passive: tier.id !== 'standard' ? { type: 'craft_grace', label: '匠の特製加護' } : null,
                                      baseValue: Math.round(tier.cost * 0.45),
                                    };
                                    nextSave.inventoryEquipments.push(craftedEq);
                                    const expGain = Math.round(tier.cost * 0.25);

                                    addCrafterExpAndNotify(
                                      nextSave,
                                      targetCrafter,
                                      expGain,
                                      '特注装備が完成！',
                                      [
                                        `${targetCrafter.name}に ${formatYen(tier.cost)} で製作を依頼`,
                                        `【${craftedEq.name}】（${rMeta.label}）を入手`,
                                        `店主経験値 +${expGain}`,
                                      ],
                                      {
                                        kind: 'craft',
                                        facts: [
                                          `${tier.name}を ${formatYen(tier.cost)} で依頼され、製作して手渡す`,
                                          `完成品：${describeEquipment(craftedEq)}${craftedEq.passive ? '・特製加護つき' : ''}`,
                                        ],
                                      }
                                    );
                                  }}
                                  className={`px-3.5 py-1.5 rounded-xl font-extrabold text-xs ${
                                    unlocked
                                      ? 'bg-amber-600 hover:bg-amber-500 text-slate-950'
                                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                  }`}
                                >
                                  {unlocked ? opt.label : `店主Lv.${tier.reqLv}で解放`}
                                </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </section>
                    )}

                    {shopMode === 'sell' && (
                      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5 text-xs">
                        <div className="text-[11px] text-slate-400">
                          ※{crafter.name}は「{slotMeta.label}系素材・{slotMeta.label}装備」のみ専門買取します。
                        </div>

                        {eligibleLoots.length === 0 && eligibleEquips.length === 0 ? (
                          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-center text-[11px] text-slate-500">
                            この店舗で買い取れる戦利品や未装備品はありません。
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {eligibleLoots.map((item) => {
                              const def = LOOT_MASTER[item.lootId] || { name: '戦利品', baseValue: 1500 };
                              const sellPrice = Math.round(def.baseValue * (1 + (crafter.craftLevel - 1) * 0.08) * shopMult(saveData).sell);
                              return (
                                <div
                                  key={item.uid}
                                  className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2"
                                >
                                  <div>
                                    <div className="font-bold text-slate-200">{def.name}</div>
                                    <div className="text-[10px] text-amber-300 font-mono">買取額：{formatYen(sellPrice)}</div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextSave = safeClone(saveData);
                                      const targetCrafter = nextSave.npcs.find((n) => n.id === crafter.id);
                                      nextSave.lootBag = nextSave.lootBag.filter((x) => x.uid !== item.uid);
                                      nextSave.worldState.yen += sellPrice;
                                      const expGain = Math.round(sellPrice * 0.45);
                                      addCrafterExpAndNotify(
                                        nextSave,
                                        targetCrafter,
                                        expGain,
                                        '戦利品を売却！',
                                        [
                                          `「${def.name}」を ${formatYen(sellPrice)} で売却`,
                                          `${targetCrafter.name}の店主経験値 +${expGain}`,
                                        ],
                                        {
                                          kind: 'sell_loot',
                                          facts: [
                                            `素材「${def.name}」を ${formatYen(sellPrice)} で買い取った`,
                                            `素材の格：${def.rarity === 'super_rare' ? '滅多に見ない超希少品' : def.rarity === 'rare' ? '希少品' : '一般的な素材'}（相場${formatYen(def.baseValue)}）`,
                                          ],
                                        }
                                      );
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px]"
                                  >
                                    売却する
                                  </button>
                                </div>
                              );
                            })}

                            {eligibleEquips.map((eq) => {
                              const sellPrice = Math.round((eq.baseValue || 1500) * (1 + (eq.enhanceLevel || 0) * 0.25) * shopMult(saveData).sell);
                              return (
                                <div
                                  key={eq.uid}
                                  className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between gap-2"
                                >
                                  <div>
                                    <div className="font-bold text-slate-200">
                                      {eq.name} {(eq.enhanceLevel || 0) > 0 ? `+${eq.enhanceLevel}` : ''}
                                    </div>
                                    <div className="text-[10px] text-amber-300 font-mono">買取額：{formatYen(sellPrice)}</div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextSave = safeClone(saveData);
                                      const targetCrafter = nextSave.npcs.find((n) => n.id === crafter.id);
                                      nextSave.inventoryEquipments = nextSave.inventoryEquipments.filter((x) => x.uid !== eq.uid);
                                      nextSave.worldState.yen += sellPrice;
                                      const expGain = Math.round(sellPrice * 0.45);
                                      addCrafterExpAndNotify(
                                        nextSave,
                                        targetCrafter,
                                        expGain,
                                        '装備品を売却！',
                                        [
                                          `「${eq.name}」を ${formatYen(sellPrice)} で売却`,
                                          `${targetCrafter.name}の店主経験値 +${expGain}`,
                                        ],
                                        {
                                          kind: 'sell_equip',
                                          facts: [
                                            `未装備の「${describeEquipment(eq)}」を ${formatYen(sellPrice)} で買い取った`,
                                          ],
                                        }
                                      );
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px]"
                                  >
                                    売却する
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}

                    {shopMode === 'enhance' && (
                      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400">現在の強化上限：+{crafter.craftLevel * 2}</span>
                          <span className="text-amber-300 font-bold">
                            1回上昇率：+{12 + crafter.craftLevel * 3}%
                          </span>
                        </div>

                        {equippedTargets.length === 0 ? (
                          <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-center text-[11px] text-slate-500">
                            主人公およびパーティメンバーが装備中の{slotMeta.label}がありません。
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {equippedTargets.map(({ ownerId, ownerName, eq }) => {
                              const curEnh = eq.enhanceLevel || 0;
                              const maxEnh = crafter.craftLevel * 2;
                              const enhCost = Math.round(enhanceCost(curEnh) * shopMult(saveData).buy);
                              const canEnh = curEnh < maxEnh;
                              return (
                                <div
                                  key={`${ownerId}_${eq.uid}`}
                                  className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div>
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 font-bold mr-1.5">
                                        {ownerName}装備中
                                      </span>
                                      <span className="font-extrabold text-slate-100">
                                        {eq.name} {curEnh > 0 ? `+${curEnh}` : ''}
                                      </span>
                                    </div>
                                    <span className="font-mono text-amber-300 text-[11px]">{formatYen(enhCost)}</span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-[10px] text-slate-400">
                                      強化補正：+{Math.round((eq.enhanceBonusRatio || curEnh * 0.12) * 100)}%
                                    </span>
                                    <button
                                      type="button"
                                      disabled={!canEnh}
                                      onClick={() => {
                                        if (worldState.yen < enhCost) {
                                          enqueuePopups([
                                            {
                                              title: '資金不足',
                                              bullets: [`鍛錬費用 ${formatYen(enhCost)} が不足しています`],
                                              dialogues: [],
                                            },
                                          ]);
                                          return;
                                        }
                                        const nextSave = safeClone(saveData);
                                        const targetCrafter = nextSave.npcs.find((n) => n.id === crafter.id);
                                        const targetEq =
                                          ownerId === 'player'
                                            ? nextSave.equipments[townSubTab]
                                            : nextSave.party.find((m) => m.id === ownerId)?.equipments?.[townSubTab];
                                        if (!targetEq) return;

                                        nextSave.worldState.yen -= enhCost;
                                        const isGreat = Math.random() < Math.min(0.45, 0.08 + targetCrafter.craftLevel * 0.04);
                                        const stepGain = (0.12 + targetCrafter.craftLevel * 0.03) * (isGreat ? 1.5 : 1.0);
                                        targetEq.enhanceLevel = (targetEq.enhanceLevel || 0) + 1;
                                        targetEq.enhanceBonusRatio = Number(
                                          ((targetEq.enhanceBonusRatio || 0) + stepGain).toFixed(2)
                                        );
                                        const expGain = Math.round(enhCost * 0.35);

                                        addCrafterExpAndNotify(
                                          nextSave,
                                          targetCrafter,
                                          expGain,
                                          isGreat ? '鍛錬大成功！' : '鍛錬強化完了！',
                                          [
                                            `${ownerName}の「${targetEq.name}」を +${targetEq.enhanceLevel} に鍛錬`,
                                            `装備性能補正が +${Math.round(targetEq.enhanceBonusRatio * 100)}% に上昇`,
                                            `${targetCrafter.name}の店主経験値 +${expGain}`,
                                          ],
                                          {
                                            kind: isGreat ? 'enhance_great' : 'enhance',
                                            facts: [
                                              `${ownerName}の装備を ${formatYen(enhCost)} で鍛え直した${isGreat ? '（会心の大成功）' : ''}`,
                                              `鍛錬後：${describeEquipment(targetEq)}`,
                                            ],
                                          }
                                        );
                                      }}
                                      className={`px-3 py-1 rounded-lg font-extrabold text-[11px] ${
                                        canEnh
                                          ? 'bg-amber-600 hover:bg-amber-500 text-slate-950'
                                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                      }`}
                                    >
                                      {canEnh ? '鍛錬強化する' : '店主Lv上限到達'}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* ==================== 3. 会話タブ ==================== */}
          {activeTab === 'talk' && (
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'chat', label: '会話' },
                { id: 'roster', label: '人物録' },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setTalkView(v.id)}
                  aria-pressed={talkView === v.id}
                  className={`py-1.5 rounded-xl text-[11px] font-extrabold border ${
                    talkView === v.id ? 'bg-amber-500/20 border-amber-400 text-amber-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}

          {/* ==================== 人物録 ==================== */}
          {activeTab === 'talk' && talkView === 'roster' && (() => {
            const entries = STORY_NPCS.map((n) => ({ n, st: storyNpcState(saveData, n.id) })).sort(
              (a, b) => (b.st.stage > 0) - (a.st.stage > 0) || b.st.stage - a.st.stage || b.st.affection - a.st.affection
            );
            const metCount = entries.filter((e) => e.st.stage > 0).length;
            const placeNames = (ids) => ids.map((id) => STORY_PLACE_BY_ID[id]?.name).filter(Boolean).join('・');
            return (
              <div className="space-y-3 text-xs">
                <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-sm font-extrabold text-amber-200">人物録</h2>
                    <span className="text-[10px] text-slate-400">出会った人物 {metCount}/{STORY_NPCS.length}</span>
                  </div>
                  <p className="text-[10px] text-slate-400">宿に泊まると、その宿に今夜いる人物と語らえます。人物ごとによく現れる場所が違います。</p>
                </section>
                {entries.map(({ n, st }) => {
                  const known = st.stage > 0;
                  const fate = STORY_FATE_LABELS[st.fate];
                  return (
                    <section
                      key={n.id}
                      className={`border rounded-2xl p-2.5 flex gap-2.5 ${
                        known ? 'bg-slate-900 border-slate-800' : 'bg-slate-950/60 border-slate-900'
                      } ${fate ? 'opacity-70' : ''}`}
                    >
                      <Portrait src={known ? storyPortrait(n) : null} name={known ? n.name : '？'} size="md" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-slate-100">{known ? n.name : '？？？'}</span>
                          <span className="text-[10px] text-slate-400">{n.role}</span>
                          {known && (
                            <span className="px-1.5 py-0.5 rounded border text-[9px] font-extrabold bg-amber-950 border-amber-400/50 text-amber-200">
                              {STORY_STAGE_LABELS[st.stage]}
                            </span>
                          )}
                          {fate && (
                            <span className="px-1.5 py-0.5 rounded border text-[9px] font-extrabold bg-slate-800 border-slate-600 text-slate-300">
                              {fate}
                            </span>
                          )}
                        </div>
                        {known && (
                          <div className="flex items-center gap-1.5">
                            <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                              <div className="h-full bg-rose-400" style={{ width: `${Math.round((st.affection / 1000) * 100)}%` }} />
                            </div>
                            <span className="text-[9px] font-mono text-rose-200 shrink-0">好感度 {st.affection}</span>
                          </div>
                        )}
                        {known && st.memory && <p className="text-[10px] text-slate-300 leading-relaxed">{st.memory}</p>}
                        <div className="text-[9px] text-slate-500">よく現れる場所：{placeNames(n.placeIds)}</div>
                      </div>
                    </section>
                  );
                })}
                {(saveData.story?.log || []).length > 0 && (
                  <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-1">
                    <h3 className="font-extrabold text-amber-200">物語の記録</h3>
                    {saveData.story.log.slice(0, 12).map((l, i) => (
                      <div key={`lg_${i}`} className="text-[10px] text-slate-300">
                        <span className="text-slate-500 mr-1">{l.day}日目</span>
                        {l.text}
                      </div>
                    ))}
                  </section>
                )}
              </div>
            );
          })()}

          {activeTab === 'talk' && talkView === 'chat' && (() => {
            const allTalkables = [
              ...party.map((m) => ({ ...m, groupLabel: '仲間' })),
              ...tavernCandidates.map((c) => ({ ...c, groupLabel: '酒場' })),
              ...npcs.map((n) => ({ ...n, groupLabel: '店主' })),
            ];
            const currentTarget = allTalkables.find((x) => x.id === talkTargetId) || allTalkables[0];
            const history = saveData.talkHistories?.[currentTarget?.id] || [];

            return (
              <div className="space-y-3">
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {allTalkables.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => setTalkTargetId(person.id)}
                      className={`pl-1 pr-2.5 py-1 rounded-xl text-[11px] font-bold border shrink-0 transition flex items-center gap-1.5 ${
                        currentTarget?.id === person.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Portrait src={portraitById(person.id)} name={person.name} size="xs" />
                      <span>
                        [{person.groupLabel}] {person.name}
                      </span>
                    </button>
                  ))}
                </div>

                {currentTarget && (
                  <>
                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
                      <div className="h-64 overflow-y-auto space-y-2.5 pr-1">
                        {history.length === 0 ? (
                          <div className="h-full flex flex-col items-center justify-center text-center text-[11px] text-slate-500 px-4">
                            <p>{currentTarget.name}との会話履歴はまだありません。</p>
                            <p className="mt-1">下の入力欄から自由に話しかけてみましょう！</p>
                          </div>
                        ) : (
                          history.map((turn) => (
                            <div key={turn.id} className="space-y-1.5 text-xs">
                              <div className="flex justify-end items-end gap-1.5">
                                <div className="max-w-[72%] bg-amber-600/25 border border-amber-500/40 rounded-2xl rounded-br-sm px-3 py-2 text-amber-100">
                                  <div className="text-[9px] text-amber-300/80 font-bold mb-0.5">{profile.name}</div>
                                  <p className="leading-relaxed">{turn.playerText}</p>
                                </div>
                                <Portrait src={profile.portrait} name={profile.name} size="sm" />
                              </div>
                              <div className="flex justify-start items-end gap-1.5">
                                <Portrait src={portraitById(currentTarget.id)} name={currentTarget.name} size="sm" />
                                <div className="max-w-[75%] bg-slate-950 border border-slate-800 rounded-2xl rounded-bl-sm px-3 py-2 text-slate-200">
                                  <div className="flex items-center justify-between gap-2 text-[9px] mb-0.5">
                                    <span className="font-bold text-sky-300">{currentTarget.name}</span>
                                    <span
                                      className={`font-mono font-bold ${
                                        turn.delta >= 0 ? 'text-rose-300' : 'text-slate-400'
                                      }`}
                                    >
                                      好感度 {turn.delta >= 0 ? `+${turn.delta}` : turn.delta}
                                    </span>
                                  </div>
                                  <p className="leading-relaxed">{turn.npcReply}</p>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                        <div ref={chatEndRef} />
                      </div>

                      <form onSubmit={handleSendTalkMessage} className="flex gap-1.5 pt-1 border-t border-slate-800">
                        <input
                          type="text"
                          value={talkInput}
                          onChange={(e) => setTalkInput(e.target.value)}
                          placeholder={`${currentTarget.name}に話しかける...`}
                          disabled={isGenerating}
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={isGenerating || !talkInput.trim()}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-extrabold text-xs shrink-0"
                        >
                          送信
                        </button>
                      </form>
                    </section>

                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-extrabold text-sm text-slate-100">{currentTarget.name}</span>
                          <span className="text-[10px] text-slate-400 ml-2">
                            一人称「{currentTarget.firstPerson}」
                          </span>
                        </div>
                        <div className="flex gap-2 text-[10px] font-bold">
                          <span className="text-rose-300">好感度 {currentTarget.affection}/1000</span>
                          <span className="text-sky-300">信頼度 {currentTarget.trust}/1000</span>
                        </div>
                      </div>

                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1 text-[11px] text-slate-300">
                        <div>
                          <span className="text-amber-300 font-bold">目的：</span>
                          {currentTarget.freeText?.lifeGoal}
                        </div>
                        <div>
                          <span className="text-emerald-300 font-bold">特徴：</span>
                          {currentTarget.freeText?.innateTraits}
                        </div>
                        <div>
                          <span className="text-purple-300 font-bold">専門/コネ：</span>
                          {currentTarget.freeText?.specialtyAndConnections}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-amber-200">贈り物を渡して親睦を深める</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {GIFT_CATALOG.map((gift) => (
                            <button
                              key={gift.id}
                              type="button"
                              onClick={() => {
                                if (worldState.yen < gift.cost) {
                                  enqueuePopups([
                                    {
                                      title: '資金不足',
                                      bullets: [`「${gift.name}」の購入には ${formatYen(gift.cost)} が必要です`],
                                      dialogues: [],
                                    },
                                  ]);
                                  return;
                                }
                                const nextSave = safeClone(saveData);
                                nextSave.worldState.yen -= gift.cost;
                                const updateAff = (arr) => {
                                  const found = arr.find((x) => x.id === currentTarget.id);
                                  if (found) {
                                    gainAny(nextSave, found, gift.baseAffection, Math.round(gift.baseAffection * 0.5));
                                  }
                                };
                                updateAff(nextSave.party);
                                updateAff(nextSave.tavernCandidates);
                                updateAff(nextSave.npcs);
                                setSaveData(nextSave);
                                enqueuePopups([
                                  {
                                    title: '贈り物を渡した！',
                                    bullets: [
                                      `${currentTarget.name}に「${gift.name}」を贈った`,
                                      `好感度 +${gift.baseAffection} / 信頼度 +${Math.round(gift.baseAffection * 0.5)}`,
                                    ],
                                    dialogues: [
                                      {
                                        speaker: currentTarget.name,
                                        text: `「えっ、これを${currentTarget.firstPerson}に？ ありがとう、${profile.name}！ 大切に受け取っておくよ！」`,
                                      },
                                    ],
                                  },
                                ]);
                              }}
                              className="bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl p-2 text-left transition"
                            >
                              <div className="font-bold text-slate-200 text-[10px] truncate">{gift.name}</div>
                              <div className="flex justify-between text-[9px] mt-0.5">
                                <span className="text-amber-300 font-mono">{formatYen(gift.cost)}</span>
                                <span className="text-rose-300">好感度+{gift.baseAffection}</span>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </div>
            );
          })()}

          {/* ==================== 4. 編成・人物タブ ==================== */}
          {activeTab === 'party' && (() => {
            const rosterList = [
              { id: 'player', name: profile.name, isPlayer: true },
              ...party.map((m) => ({ id: m.id, name: m.name, isPlayer: false })),
            ];
            const activeUnit =
              selectedRosterId === 'player'
                ? null
                : party.find((m) => m.id === selectedRosterId) || null;
            const isPlayerSelected = !activeUnit;

            const displayName = isPlayerSelected ? profile.name : activeUnit.name;
            const displayLevel = isPlayerSelected ? status.level : activeUnit.level;
            const displayAttr = isPlayerSelected ? effAttr : getMemberEffectiveAttributes(activeUnit);
            const displayRes = isPlayerSelected ? status.resources : activeUnit.resources;
            const displayFreeText = isPlayerSelected ? profile.freeText : activeUnit.freeText;

            return (
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-1">
                  {rosterList.map((r) => (
                    <button
                      key={`rs_${r.id}`}
                      type="button"
                      onClick={() => setSelectedRosterId(r.id)}
                      className={`py-1.5 px-1 rounded-xl text-[10px] font-extrabold border truncate ${
                        (isPlayerSelected && r.isPlayer) || activeUnit?.id === r.id
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400'
                      }`}
                    >
                      {r.name}
                    </button>
                  ))}
                </div>

                {/* サブタブ①：ステータス＆人物設定 */}
                {partySubTab === 'status' && (
                  <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-3 text-xs">
                    {(() => {
                      const lines = personMemo(saveData, isPlayerSelected ? 'player' : activeUnit.id);
                      const lp = !isPlayerSelected ? saveData.care?.people?.[activeUnit.id] : null;
                      return (
                        <div className="rounded-xl border border-sky-800/50 bg-sky-950/20 p-2.5 space-y-1">
                          <div className="text-[10px] font-extrabold text-sky-200">
                            {isPlayerSelected ? '仲間が気づいた、あなたのこと' : '分かってきたこと'}
                            {lp?.lead && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-800 text-amber-200">{maturityName(lp)}</span>}
                            {lp?.lead?.benched && <span className="ml-1 text-rose-300">（次の依頼は外れている）</span>}
                          </div>
                          {lines.length === 0 ? (
                            <p className="text-[10px] text-slate-500">
                              {isPlayerSelected ? 'まだ誰も、あなたの本当の様子を知らない。' : 'まだよく分からない。向き合ううちに、少しずつ見えてくる。'}
                            </p>
                          ) : (
                            lines.map((l, k) => (
                              <p key={k} className="text-[11px] text-slate-200 leading-snug">・{l}</p>
                            ))
                          )}
                        </div>
                      );
                    })()}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Portrait
                          src={isPlayerSelected ? profile.portrait : activeUnit.portrait}
                          name={displayName}
                          size="lg"
                        />
                        <div className="min-w-0 space-y-1.5 pt-0.5">
                          <div>
                            <span className="text-sm font-extrabold text-slate-100">{displayName}</span>
                            <span className="ml-2 px-2 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[10px] font-bold">
                              Lv.{displayLevel}
                            </span>
                          </div>
                          {isPlayerSelected && (
                            <button
                              type="button"
                              onClick={() => setIsEditingPortrait((v) => !v)}
                              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-sky-300"
                            >
                              {isEditingPortrait ? '閉じる' : '顔を変更'}
                            </button>
                          )}
                        </div>
                      </div>
                      {isPlayerSelected ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!isEditingProfile) {
                              setEditGoal(profile.freeText.lifeGoal);
                              setEditStrategy(profile.freeText.growthStrategy);
                              setEditTraits(profile.freeText.innateTraits);
                              setEditSpecialty(profile.freeText.specialtyAndConnections || '');
                            }
                            setIsEditingProfile(!isEditingProfile);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-amber-300"
                        >
                          {isEditingProfile ? 'キャンセル' : '方針・専門を編集'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const nextSave = safeClone(saveData);
                            nextSave.party = nextSave.party.filter((m) => m.id !== activeUnit.id);
                            setSelectedRosterId('player');
                            setSaveData(nextSave);
                            enqueuePopups([
                              {
                                title: 'パーティ離脱',
                                bullets: [`${activeUnit.name}と一度パーティを解散しました`],
                                dialogues: [
                                  {
                                    speaker: activeUnit.name,
                                    text: `「わかったよ、${profile.name}。また力が必要になったらいつでも声をかけてくれ！」`,
                                  },
                                ],
                              },
                            ]);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-[10px] font-bold text-rose-200"
                        >
                          パーティから外す
                        </button>
                      )}
                    </div>

                    {isPlayerSelected && isEditingPortrait && (
                      <PortraitPicker
                        gender={profile.gender}
                        value={profile.portrait}
                        name={profile.name}
                        onChange={(key) => {
                          const nextSave = safeClone(saveData);
                          nextSave.profile.portrait = key || pickPortrait(profile.gender, null);
                          setSaveData(nextSave);
                          setIsEditingPortrait(false);
                        }}
                      />
                    )}

                    <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
                        <div className="text-emerald-300 font-bold">生命力 HP</div>
                        <div className="font-mono font-extrabold text-xs mt-0.5">
                          {displayRes.hp.current} / {displayRes.hp.max}
                        </div>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
                        <div className="text-amber-300 font-bold">体力 SP</div>
                        <div className="font-mono font-extrabold text-xs mt-0.5">
                          {displayRes.sp.current} / {displayRes.sp.max}
                        </div>
                      </div>
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2">
                        <div className="text-sky-300 font-bold">魔力 MP</div>
                        <div className="font-mono font-extrabold text-xs mt-0.5">
                          {displayRes.mp.current} / {displayRes.mp.max}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      {Object.values(STAT_META).map((st) => (
                        <div
                          key={st.key}
                          className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 flex items-center justify-between"
                        >
                          <span className="text-slate-400 font-bold">{st.label}</span>
                          <span className="font-mono font-extrabold text-slate-100">{displayAttr[st.key]}</span>
                        </div>
                      ))}
                    </div>

                    {isPlayerSelected && isEditingProfile ? (
                      <div className="bg-slate-950 border border-amber-400/50 rounded-xl p-3 space-y-2">
                        <div>
                          <label className="block text-[10px] font-bold text-amber-200 mb-1">人生の目的</label>
                          <textarea
                            rows={2}
                            value={editGoal}
                            onChange={(e) => setEditGoal(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-sky-200 mb-1">成長方針</label>
                          <textarea
                            rows={2}
                            value={editStrategy}
                            onChange={(e) => setEditStrategy(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-emerald-200 mb-1">心身の特徴</label>
                          <textarea
                            rows={2}
                            value={editTraits}
                            onChange={(e) => setEditTraits(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-[10px] font-bold text-purple-200">専門・コネ</label>
                            <button
                              type="button"
                              onClick={() => setEditSpecialty(pickRandomSpecialtyConnection())}
                              className="text-[10px] text-amber-300 underline"
                            >
                              ランダム提案
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={editSpecialty}
                            onChange={(e) => setEditSpecialty(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-100"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const nextSave = safeClone(saveData);
                            nextSave.profile.freeText = {
                              lifeGoal: editGoal.trim() || nextSave.profile.freeText.lifeGoal,
                              growthStrategy: editStrategy.trim() || nextSave.profile.freeText.growthStrategy,
                              innateTraits: editTraits.trim() || nextSave.profile.freeText.innateTraits,
                              specialtyAndConnections:
                                editSpecialty.trim() || nextSave.profile.freeText.specialtyAndConnections,
                            };
                            const reAnalysis = analyzeFreeTextTraits(
                              nextSave.profile.freeText.lifeGoal,
                              nextSave.profile.freeText.growthStrategy,
                              `${nextSave.profile.freeText.innateTraits} ${nextSave.profile.freeText.specialtyAndConnections}`
                            );
                            nextSave.profile.traitBiases.weights = reAnalysis.weights;
                            setSaveData(nextSave);
                            setIsEditingProfile(false);
                          }}
                          className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-xs"
                        >
                          変更を保存する
                        </button>
                      </div>
                    ) : (
                      <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5 text-[11px] text-slate-300">
                        <div>
                          <span className="text-amber-300 font-bold">人生の目的：</span>
                          {displayFreeText?.lifeGoal}
                        </div>
                        <div>
                          <span className="text-sky-300 font-bold">成長方針：</span>
                          {displayFreeText?.growthStrategy}
                        </div>
                        <div>
                          <span className="text-emerald-300 font-bold">心身の特徴：</span>
                          {displayFreeText?.innateTraits}
                        </div>
                        <div>
                          <span className="text-purple-300 font-bold">専門/コネ：</span>
                          {displayFreeText?.specialtyAndConnections}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {/* サブタブ②：隊列・戦略 */}
                {partySubTab === 'formation' && (
                  <div className="space-y-3 text-xs">
                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <h3 className="font-extrabold text-amber-200">{displayName}の隊列ポジション</h3>
                      <div className="grid grid-cols-3 gap-1.5">
                        {Object.values(FORMATION_META).map((fm) => {
                          const currentForm = isPlayerSelected ? profile.formation : activeUnit.formation;
                          return (
                            <button
                              key={fm.id}
                              type="button"
                              onClick={() => {
                                const nextSave = safeClone(saveData);
                                if (isPlayerSelected) {
                                  nextSave.profile.formation = fm.id;
                                } else {
                                  const m = nextSave.party.find((x) => x.id === activeUnit.id);
                                  if (m) m.formation = fm.id;
                                }
                                setSaveData(nextSave);
                              }}
                              className={`py-2 rounded-xl font-extrabold border ${
                                currentForm === fm.id
                                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                                  : 'bg-slate-950 border-slate-800 text-slate-400'
                              }`}
                            >
                              {fm.label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-slate-400">
                        {FORMATION_META[isPlayerSelected ? profile.formation : activeUnit.formation]?.desc}
                      </p>
                    </section>

                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <h3 className="font-extrabold text-purple-200">{displayName}の個別AIスタンス</h3>
                      <div className="grid grid-cols-2 gap-1.5">
                        {Object.values(UNIT_STANCE_META).map((st) => {
                          const curStance = isPlayerSelected ? profile.stance || 'balanced' : activeUnit.stance || 'balanced';
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => {
                                const nextSave = safeClone(saveData);
                                if (isPlayerSelected) {
                                  nextSave.profile.stance = st.id;
                                } else {
                                  const m = nextSave.party.find((x) => x.id === activeUnit.id);
                                  if (m) m.stance = st.id;
                                }
                                setSaveData(nextSave);
                              }}
                              className={`p-2 rounded-xl border text-left ${
                                curStance === st.id
                                  ? 'bg-purple-950 border-purple-400 text-purple-200'
                                  : 'bg-slate-950 border-slate-800 text-slate-400'
                              }`}
                            >
                              <div className="font-extrabold text-[11px]">{st.label}</div>
                              <div className="text-[9px] mt-0.5 opacity-85">{st.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <h3 className="font-extrabold text-sky-200">パーティ全体の戦闘作戦</h3>
                      <div className="grid grid-cols-2 gap-1.5">
                        {Object.values(TACTICS_PRIORITY_META).map((tp) => (
                          <button
                            key={tp.id}
                            type="button"
                            onClick={() => {
                              const nextSave = safeClone(saveData);
                              nextSave.tactics.priority = tp.id;
                              setSaveData(nextSave);
                            }}
                            className={`p-2 rounded-xl border text-left ${
                              saveData.tactics?.priority === tp.id
                                ? 'bg-sky-950 border-sky-400 text-sky-200'
                                : 'bg-slate-950 border-slate-800 text-slate-400'
                            }`}
                          >
                            <div className="font-extrabold text-[11px]">{tp.label}</div>
                            <div className="text-[9px] mt-0.5 opacity-85">{tp.desc}</div>
                          </button>
                        ))}
                      </div>
                    </section>
                  </div>
                )}

                {/* サブタブ③：装備 */}
                {partySubTab === 'equip' && (
                  <div className="space-y-3 text-xs">
                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <h3 className="font-extrabold text-amber-200">{displayName}の装備中武具</h3>
                      {['weapon', 'armor', 'accessory'].map((slot) => {
                        const eq = isPlayerSelected ? equipments[slot] : activeUnit.equipments?.[slot];
                        const slotLabel = EQUIPMENT_SLOT_META[slot].label;
                        return (
                          <div
                            key={slot}
                            className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-start justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] text-slate-400 font-bold">{slotLabel}</div>
                              <div className="font-extrabold text-slate-100 mt-0.5">
                                {eq ? `${eq.name} ${(eq.enhanceLevel || 0) > 0 ? `+${eq.enhanceLevel}` : ''}` : '未装備'}
                              </div>
                              {eq && renderEquipmentSpecs(eq)}
                            </div>
                            {eq && isPlayerSelected && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextSave = safeClone(saveData);
                                  nextSave.inventoryEquipments.push(nextSave.equipments[slot]);
                                  nextSave.equipments[slot] = null;
                                  setSaveData(nextSave);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-slate-300 shrink-0"
                              >
                                外す
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </section>

                    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                      <h3 className="font-extrabold text-slate-200">
                        所持装備バッグ（{saveData.inventoryEquipments?.length || 0}点）
                      </h3>
                      {(saveData.inventoryEquipments || []).length === 0 ? (
                        <div className="text-[11px] text-slate-500 text-center py-3">予備の装備品はありません</div>
                      ) : (
                        <div className="space-y-2">
                          {saveData.inventoryEquipments.map((item) => (
                            <div
                              key={item.uid}
                              className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-extrabold text-slate-100">
                                  <span className="text-amber-300 mr-1">[{EQUIPMENT_SLOT_META[item.slot]?.label}]</span>
                                  {item.name} {(item.enhanceLevel || 0) > 0 ? `+${item.enhanceLevel}` : ''}
                                </div>
                                {renderEquipmentSpecs(item)}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextSave = safeClone(saveData);
                                  nextSave.inventoryEquipments = nextSave.inventoryEquipments.filter((x) => x.uid !== item.uid);
                                  if (isPlayerSelected) {
                                    if (nextSave.equipments[item.slot]) {
                                      nextSave.inventoryEquipments.push(nextSave.equipments[item.slot]);
                                    }
                                    nextSave.equipments[item.slot] = item;
                                  } else {
                                    const member = nextSave.party.find((m) => m.id === activeUnit.id);
                                    if (member) {
                                      if (member.equipments[item.slot]) {
                                        const oldSell = Math.round((member.equipments[item.slot].baseValue || 1000) * 0.6);
                                        nextSave.worldState.yen += oldSell;
                                      }
                                      member.equipments[item.slot] = item;
                                      gainAny(nextSave, member, 15, 12);
                                    }
                                  }
                                  setSaveData(nextSave);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-slate-950 font-extrabold text-[10px] shrink-0"
                              >
                                {isPlayerSelected ? '装備する' : '贈与して装備'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* サブタブ④：スキル（職種の系統ツリー・アクティブ4枠／パッシブ2枠） */}
                {partySubTab === 'skill' && (
                  <SkillTreePanel
                    key={isPlayerSelected ? 'player' : activeUnit.id}
                    state={isPlayerSelected ? skills : activeUnit.skills || createSkillState(activeUnit.combatRole, activeUnit.level || 1)}
                    role={isPlayerSelected ? saveData.profile.role : activeUnit.combatRole}
                    level={isPlayerSelected ? saveData.status.level : activeUnit.level || 1}
                    weaponType={getWeaponType(isPlayerSelected ? equipments.weapon : activeUnit.equipments?.weapon)}
                    onChange={(nextState) => {
                      const nextSave = safeClone(saveData);
                      if (isPlayerSelected) nextSave.skills = nextState;
                      else {
                        const member = nextSave.party.find((m) => m.id === activeUnit.id);
                        if (!member) return;
                        member.skills = nextState;
                      }
                      setSaveData(nextSave);
                    }}
                  />
                )}
              </div>
            );
          })()}

          {/* ==================== 5. 休息・情勢タブ ==================== */}
          {activeTab === 'rest' && (
            <div className="space-y-3 text-xs">
              {/* 指導のスタイル（主人公の器） */}
              {saveData.care?.leader?.style && (() => {
                const L = saveData.care.leader;
                const cur = STYLE_BY_ID[L.style];
                const ri = leaderRankIndex(L);
                const nextRank = LEADER_DATA.ranks[ri + 1];
                const tier = styleTier(L, L.style);
                const nextTier = LEADER_RULES.tiers[tier];
                const got = learnedOptions(L).map((id) => OPTION_BY_ID[id]).filter((o) => o.style);
                return (
                  <section className="bg-slate-900 border border-amber-500/30 rounded-2xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-extrabold text-amber-200">指導のスタイル：{cur.name}</h2>
                      <span className="px-2 py-0.5 rounded bg-amber-950 border border-amber-500/40 text-amber-200 text-[10px] font-bold shrink-0">器：{leaderRankName(L)}</span>
                    </div>
                    <p className="text-[11px] text-slate-300">{cur.stance}</p>
                    <div className="text-[10px] text-slate-400">
                      {cur.name}の経験 {L.xp?.[L.style] || 0}
                      {nextTier ? `（次の声のかけ方まで ${nextTier}）` : '（このスタイルの声のかけ方はすべて覚えた）'}
                      ／ 指導の経験の合計 {L.total || 0}
                      {nextRank ? `（「${nextRank.name}」まで ${nextRank.xp}）` : ''}
                    </div>
                    {got.length > 0 && (
                      <div className="text-[10px] text-emerald-300">覚えた声のかけ方：{got.map((o) => o.name).join('、')}</div>
                    )}
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-slate-300">今夜、スタイルを改める（宿に泊まると切り替わる）</div>
                      <div className="grid grid-cols-3 gap-1">
                        {LEADER_DATA.styles.map((st) => {
                          const on = (L.nextStyle || L.style) === st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => handlePlanStyle(st.id)}
                              className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold ${on ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-slate-950 text-slate-300 border-slate-700'}`}
                            >
                              {st.name}
                            </button>
                          );
                        })}
                      </div>
                      {L.nextStyle && L.nextStyle !== L.style && (
                        <p className="text-[10px] text-amber-300">
                          今夜「{STYLE_BY_ID[L.nextStyle].name}」に改める。
                          {saveData.worldState.day - (L.changedDay ?? -99) < LEADER_RULES.quickDays && ' 少し前に改めたばかりなので、仲間は戸惑うだろう。'}
                        </p>
                      )}
                    </div>
                  </section>
                );
              })()}
              {/* 現在の世界情勢 */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                <h2 className="text-sm font-extrabold text-amber-200">城塞都市と大陸の情勢</h2>
                <div className="bg-slate-950 border border-rose-500/30 rounded-xl p-2.5 space-y-1">
                  <div className="text-[10px] font-extrabold text-rose-300">【大情勢・30日周期】{majorEvt.title}</div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{majorEvt.summary}</p>
                </div>
                <div className="bg-slate-950 border border-sky-500/30 rounded-xl p-2.5 space-y-1">
                  <div className="text-[10px] font-extrabold text-sky-300">【地域動向・5日周期】{minorEvt.title}</div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{minorEvt.summary}</p>
                </div>
              </section>

              {/* 本日の行動記録 */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                <h3 className="font-extrabold text-slate-200">{worldState.day}日目の行動ログ</h3>
                <ul className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1 text-[11px] text-slate-300">
                  {(worldState.dailyLogs || []).map((lg, idx) => (
                    <li key={`dlg_${idx}`}>・{lg}</li>
                  ))}
                </ul>
              </section>

              {/* 支え合い：町の昼（依頼を1件使って、仲間とじっくり過ごす） */}
              {party.length > 0 && (
                <section className="bg-slate-900 border border-sky-800/50 rounded-2xl p-3 space-y-2">
                  <CareSignList save={saveData} compact />
                  <button
                    type="button"
                    disabled={(worldState.missionsToday || 0) >= (worldState.maxMissionsPerDay || 3) || activeMemberIds(saveData).length === 0}
                    onClick={() => openCareTalk('day', null)}
                    className="w-full py-2 rounded-xl bg-sky-700 text-slate-50 font-extrabold text-[11px] disabled:opacity-40"
                  >
                    仲間とじっくり過ごす（今日の依頼を1件使う）
                  </button>
                </section>
              )}

              {/* 宿泊・野営と一日の終わりの物語選択 */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
                <div>
                  <h3 className="font-extrabold text-amber-200">宿泊・野営して翌日へ進む</h3>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    一晩休むとHP・SP・MPと本日の行動回数・会話回数が回復します。
                  </p>
                </div>

                {/* 一日の終わりの物語テーマ選択 */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold text-sky-300">一日の終わりの手記テーマ</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.values(STORY_THEMES).map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => setSelectedStoryTheme(th.id)}
                        className={`p-2 rounded-xl border text-left transition ${
                          selectedStoryTheme === th.id
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <div className="font-extrabold text-[11px]">{th.label}</div>
                        <div className="text-[9px] mt-0.5 opacity-80 line-clamp-2">{th.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 宿泊・野営スポット一覧 */}
                <div className="space-y-2 pt-1">
                  {LODGING_SPOTS.map((spot) => {
                    const lockedFame = spot.minFame && reputation.fame < spot.minFame;
                    return (
                      <div
                        key={spot.id}
                        className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-100">{spot.name}</span>
                          <span className="font-mono font-extrabold text-amber-300 shrink-0">
                            {spot.cost === 0 ? '無料' : formatYen(lodgingCost(spot, saveData))}
                            {spot.cost > 0 && lodgingHeads(saveData) > 1 && (
                              <span className="block text-[9px] font-bold text-slate-400 text-right">
                                {formatYen(spot.cost)}×{lodgingHeads(saveData)}人
                              </span>
                            )}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400">{spot.desc}</p>
                        <div className="text-[10px] font-bold text-sky-300">
                          回復：{spot.hpRate >= 1 ? 'HP・SP・MP 全快' : `HP・SP・MP 最大値の${Math.round(spot.hpRate * 100)}%まで`}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[10px] text-emerald-300 font-bold truncate">{spot.buffLabel}</span>
                          <button
                            type="button"
                            disabled={isGenerating || Boolean(lockedFame)}
                            onClick={() => handleChooseLodging(spot)}
                            className={`px-3 py-1.5 rounded-lg font-extrabold text-[11px] shrink-0 ${
                              lockedFame
                                ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                                : 'bg-amber-600 hover:bg-amber-500 text-slate-950'
                            }`}
                          >
                            {lockedFame ? `要知名度${spot.minFame}` : 'ここで休む'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 冒険者の手記（クロニクル履歴） */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                <h3 className="font-extrabold text-slate-200">ギルド年代記・冒険者の手記（最新{Math.min(10, chronicle.length)}件）</h3>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {chronicle.slice(0, 10).map((entry) => (
                    <div key={entry.id} className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 font-bold">
                          {entry.day}日目・{entry.tag}
                        </span>
                      </div>
                      <div className="font-extrabold text-slate-100 text-[11px]">{entry.title}</div>
                      <p className="text-[11px] text-slate-300 leading-relaxed whitespace-pre-wrap">{entry.text}</p>
                    </div>
                  ))}
                </div>
              </section>

              <AiSettingsPanel />

              {/* セーブデータ管理（書き出し・読み込み・初期化） */}
              <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2">
                <h3 className="font-extrabold text-slate-200">冒険記録（セーブデータ）管理</h3>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(saveData, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `chronicle_of_guilds_${profile.name}_day${worldState.day}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-sky-300"
                  >
                    JSON書き出し保存
                  </button>

                  {!confirmResetStep ? (
                    <button
                      type="button"
                      onClick={() => setConfirmResetStep(true)}
                      className="py-2 rounded-xl bg-slate-800 hover:bg-rose-950 border border-slate-700 text-[11px] font-bold text-rose-300"
                    >
                      最初からやり直す
                    </button>
                  ) : (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          localStorage.removeItem(SAVE_KEY);
                          BACKUP_KEYS.forEach((k) => localStorage.removeItem(k));
                          try {
                            sessionStorage.removeItem(SAVE_KEY);
                            window.name = '';
                          } catch (_e) {
                            // ignore
                          }
                          setConfirmResetStep(false);
                          setSaveData(null);
                        }}
                        className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-[10px]"
                      >
                        本当に削除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetStep(false)}
                        className="px-2 py-2 rounded-xl bg-slate-800 text-slate-300 text-[10px]"
                      >
                        戻る
                      </button>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </main>

        {/* ==================== 下部固定メインナビゲーションバー ==================== */}
        <nav className="fixed bottom-0 z-30 w-full max-w-md bg-slate-950/95 backdrop-blur border-t border-slate-800 px-1.5 py-1.5">
          <div className="grid grid-cols-5 gap-1">
            {[
              { id: 'adventure', label: '冒険・依頼', Icon: CompassIcon },
              { id: 'town', label: '街・取引', Icon: StoreIcon },
              { id: 'talk', label: '会話', Icon: ChatIcon },
              { id: 'party', label: '編成・人物', Icon: UsersIcon },
              { id: 'rest', label: '休息・情勢', Icon: MoonIcon },
            ].map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={`nav_${id}`}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 transition ${
                    active
                      ? 'bg-amber-500/20 border border-amber-400/70 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[10px] font-extrabold leading-none">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* ==================== リアルタイム戦闘チャットウインドウ（0.5秒ステップ進行） ==================== */}
      {liveBattle && (
        <BattleScreen
          key={liveBattle.id}
          initial={liveBattle.state}
          initialEvents={liveBattle.events || []}
          title={liveBattle.title}
          onUpdate={handleBattleUpdate}
          onFinish={handleBattleFinish}
        />
      )}

      {/* ==================== 行程ダイス判定結果＆掛け合いモーダル ==================== */}
      {dicePopup && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border-2 border-amber-400/70 rounded-2xl p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-extrabold text-amber-300">{dicePopup.step.name}</span>
              <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-xs font-extrabold text-sky-300">
                2D6({dicePopup.die1}+{dicePopup.die2}) + {dicePopup.statBonus} = {dicePopup.totalRoll}
                {dicePopup.dc ? ` ／ 目標 ${dicePopup.dc}` : ''}
              </span>
            </div>

            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5 text-xs">
              <div className={`font-extrabold text-sm ${DICE_TIER_META[dicePopup.tier]?.color || 'text-amber-200'}`}>
                {dicePopup.titleLabel}
              </div>
              <p className="text-slate-300 leading-relaxed">{dicePopup.summaryText}</p>
              {(dicePopup.newEffects || []).length > 0 && (
                <div className="flex gap-1 flex-wrap pt-0.5">
                  {dicePopup.newEffects.map((e, i) => (
                    <span
                      key={`nfx_${i}`}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${
                        DICE_EFFECT_META[e.id]?.kind === 'buff'
                          ? 'bg-emerald-950 border-emerald-400/50 text-emerald-200'
                          : 'bg-rose-950 border-rose-400/50 text-rose-200'
                      }`}
                    >
                      {DICE_EFFECT_META[e.id]?.label}：{DICE_EFFECT_META[e.id]?.desc}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <SceneDialogue key={dicePopup.sceneId} scene={sceneMap[dicePopup.sceneId]} portraitFor={portraitByName} />

            <SceneGatedButton
              scene={sceneMap[dicePopup.sceneId]}
              onClick={handleConfirmStepOutcome}
              label={dicePopup.needsCombat ? '戦闘を開始する' : '次の行程へ進む'}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs shadow-lg"
            />
          </div>
        </div>
      )}

      {/* ==================== 画面中央ポップアップウィンドウ（キュー順次表示） ==================== */}
      {/* 支え合い：夜の過ごし方 */}
      {careNight && !careTalk && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border-2 border-amber-500/60 rounded-2xl p-4 space-y-3 shadow-2xl">
            {!careNight.done ? (
              <>
                <div className="border-b border-slate-800 pb-2">
                  <div className="text-[10px] font-bold text-amber-400">{careNight.spot.name}</div>
                  <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">今夜の過ごし方</h3>
                </div>
                <CareSignList save={saveData} compact />
                <div className="grid grid-cols-1 gap-2">
                  {[
                    { id: 'talk', label: careLabel('夜の選択肢', '1人に関わる'), sub: '誰か1人とじっくり向き合う' },
                    { id: 'meal', label: careLabel('夜の選択肢', '皆で食卓を囲む'), sub: '全員の疲れが少しずつ和らぐ' },
                    { id: 'lean', label: careLabel('夜の選択肢', '頼る'), sub: '仲間があなたを気にかけてくれる' },
                    { id: 'none', label: 'このまま眠る', sub: '' },
                  ].map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => runCareNight(o.id)}
                      className="text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-amber-500/60"
                    >
                      <div className="text-xs font-extrabold text-slate-100">{o.label}</div>
                      {o.sub && <div className="text-[10px] text-slate-400">{o.sub}</div>}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-extrabold text-amber-200">{careNight.done.title}</h3>
                <div className="space-y-1.5 text-xs text-slate-200 leading-relaxed">
                  {careNight.done.lines.map((l, i) => (
                    <p key={i}>{l}</p>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const spot = careNight.spot;
                    setCareNight(null);
                    proceedLodging(spot);
                  }}
                  className="w-full py-2 rounded-xl bg-amber-600 text-slate-950 font-extrabold text-xs"
                >
                  眠りにつく
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 支え合い：関わる（相手 → 見立て → 関わり方 → 反応） */}
      {careTalk && (() => {
        const names = careNames(saveData);
        const members = activeMemberIds(saveData);
        const target = careTalk.targetId;
        const memberOf = (id) => saveData.party.find((m) => m.id === id);
        const signOf = (id) => [...(saveData.care?.signs || [])].reverse().find((sg) => sg.personId === id);
        const modeLabel = { night: '夜のひととき', expedition: '小休止', day: '町での昼下がり' }[careTalk.mode];
        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border-2 border-sky-500/50 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
              <div className="border-b border-slate-800 pb-2 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold text-sky-300">{modeLabel}</div>
                  <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">
                    {careTalk.step === 'who' ? '誰と向き合う？' : `${names[target]}と向き合う`}
                  </h3>
                </div>
                {['who', 'topic'].includes(careTalk.step) && (
                  <button
                    type="button"
                    onClick={() => (careTalk.step === 'who' ? finishCareTalk() : setCareTalk({ ...careTalk, step: 'who', targetId: null, hyp: null, topic: null, log: [], open: 0 }))}
                    className="px-2 py-1 rounded bg-slate-800 border border-slate-600 text-[11px] text-slate-200"
                  >
                    {careTalk.step === 'who' ? (careTalk.after ? 'やめて眠る' : 'やめる') : '戻る'}
                  </button>
                )}
              </div>

              {careTalk.step === 'who' &&
                members.map((id) => {
                  const m = memberOf(id);
                  const sg = signOf(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setCareTalk({ ...careTalk, step: 'topic', targetId: id, log: [], open: 0 })}
                      className="w-full flex items-center gap-2 text-left px-2 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60"
                    >
                      <Portrait src={m?.portrait} name={m?.name} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-100">{m?.name}</div>
                        <div className="text-[10px] text-slate-400 leading-snug">{sg ? sg.text : '今日は特に変わった様子はない。'}</div>
                      </div>
                    </button>
                  );
                })}

              {careTalk.step !== 'who' && (careTalk.log || []).length > 0 && (
                <div className="space-y-1.5">
                  {careTalk.log.map((l, k) => (
                    <div key={k} className="space-y-0.5">
                      {l.player && <p className="text-[11px] text-slate-300">{saveData.profile.name}「{l.player.replace(/^（|）$/g, '')}」</p>}
                      <div className="flex items-start gap-2">
                        <Portrait src={memberOf(target)?.portrait} name={names[target]} size="sm" />
                        <p className="text-[11px] text-slate-100 leading-snug pt-0.5">
                          {l.member && (l.member.startsWith('（') ? l.member : `${names[target]}「${l.member}」`)}
                        </p>
                      </div>
                      <div className={`text-[9px] font-bold ${l.res === 'good' ? 'text-emerald-300' : l.res === 'ok' ? 'text-slate-400' : 'text-rose-300'}`}>
                        {['切り出し', '本題', '締め'][k]}：{l.res === 'good' ? '手応えあり' : l.res === 'ok' ? 'まずまず' : '手応えなし'}
                        {l.note ? `　${l.note}` : ''}
                      </div>
                      {l.hint && <p className="text-[10px] text-slate-400 italic">{l.hint}</p>}
                      {l.reveal && <p className="text-[10px] text-sky-200">人物メモに書き加えた：{l.reveal}</p>}
                    </div>
                  ))}
                </div>
              )}

              {careTalk.step === 'topic' && (() => {
                const topics = talkTopics(saveData.care || {}, target, saveData.worldState.day);
                return (
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold text-sky-200">何について話す？（1on1：切り出し・本題・締めの3回のやり取り）</div>
                    {topics.map((e) => {
                      const mf = MANIFEST_BY_ID[e.manifestId];
                      const ago = saveData.worldState.day - e.day;
                      return (
                        <button
                          key={e.key}
                          type="button"
                          onClick={() => setCareTalk({ ...careTalk, step: 'open', topic: e })}
                          className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100"
                        >
                          <span className={e.side === 'light' ? 'text-amber-300 font-extrabold' : 'text-violet-300 font-extrabold'}>{e.side === 'light' ? '表' : '裏'}</span>
                          <span className="ml-1">{mf?.name}</span>
                          <span className="ml-1 text-[10px] text-slate-400">（{ago === 0 ? '今日' : ago === 1 ? '昨日' : `${ago}日前`}）</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setCareTalk({ ...careTalk, step: 'open', topic: { kind: 'cond' } })}
                      className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100"
                    >
                      最近の調子のこと
                      <span className="block text-[10px] text-slate-400">{signOf(target)?.text || `${names[target]}の様子を思い返す。`}</span>
                    </button>
                  </div>
                );
              })()}

              {careTalk.step === 'open' && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-sky-200">1．どう切り出す？</div>
                  {openerOptions(saveData.care || {}).map((o) => (
                    <button key={o.id} type="button" onClick={() => talkPickOpen(o.id)} className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100">
                      {o.name}
                      {o.requires && <span className="block text-[9px] font-bold text-slate-400">{STYLE_BY_ID[OPTION_BY_ID[o.requires]?.style]?.name}で覚えた</span>}
                    </button>
                  ))}
                </div>
              )}

              {careTalk.step === 'core' && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-sky-200">2．{careTalk.topic.kind === 'cond' ? 'あなたの見立ては？' : '本題にどう向き合う？'}</div>
                  {careTalk.topic.kind === 'cond'
                    ? CARE_HYPS.map((h) => (
                        <button key={h.key} type="button" onClick={() => talkPickCore(h.key)} className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100">
                          {h.label}
                        </button>
                      ))
                    : coreOptions(saveData.care || {}, careTalk.topic.side).map((o) => (
                        <button key={o.id} type="button" onClick={() => talkPickCore(o.id)} className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100">
                          {o.style ? o.name : LEAD_DATA.responseLabels[o.id]}
                          {o.style && <span className="block text-[9px] font-bold text-slate-400">{STYLE_BY_ID[o.style].name}で覚えた</span>}
                        </button>
                      ))}
                </div>
              )}

              {careTalk.step === 'close' && (
                <div className="space-y-1.5">
                  {(careTalk.coreNotes || []).length > 0 && <p className="text-[10px] text-slate-300">{careTalk.coreNotes.join('。')}</p>}
                  <div className="text-[11px] font-bold text-sky-200">3．{careTalk.topic.kind === 'cond' ? 'どう関わる？' : 'どう締めくくる？'}</div>
                  {careTalk.topic.kind === 'cond'
                    ? (careTalk.hyp === 'leave' ? [{ key: 'leave', label: 'そのまま、そばにいる' }] : CARE_WAYS).map((w) => (
                        <button key={w.key} type="button" onClick={() => talkPickClose(w.key)} className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100">
                          {w.label}
                        </button>
                      ))
                    : closerOptions(saveData.care || {}).map((o) => (
                        <button key={o.id} type="button" onClick={() => talkPickClose(o.id)} className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-sky-500/60 text-xs text-slate-100">
                          {o.name}
                          {o.requires && <span className="block text-[9px] font-bold text-slate-400">{STYLE_BY_ID[OPTION_BY_ID[o.requires]?.style]?.name}で覚えた</span>}
                        </button>
                      ))}
                </div>
              )}

              {careTalk.step === 'result' && careTalk.fin && (
                <div className="space-y-2">
                  <div className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${careTalk.fin.result === 'deep' ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-200' : careTalk.fin.result === 'good' ? 'border-sky-500/40 bg-sky-950/40 text-sky-200' : 'border-rose-500/40 bg-rose-950/40 text-rose-200'}`}>
                    {names[target]}と{careTalk.fin.label}。
                    {careTalk.fin.result !== 'bad' && careTalk.fin.bond?.aff ? `（好感度+${careTalk.fin.bond.aff}・信頼度+${careTalk.fin.bond.trust}）` : ''}
                    {careTalk.fin.result === 'bad' && careTalk.fin.bond ? `（${dropText(careTalk.fin.bond).split('（').pop()}` : ''}
                    {careTalk.grew ? ` ${names[target]}は「${careTalk.grew}」になった。` : ''}
                    {careTalk.awareUp ? ` 人物メモ：${careTalk.awareUp}。` : ''}
                    {careTalk.fin.rankUp ? ' 主人公の器が上がった。' : ''}
                  </div>
                  <button type="button" onClick={finishCareTalk} className="w-full py-2 rounded-xl bg-sky-600 text-slate-950 font-extrabold text-xs">
                    {careTalk.after ? '眠りにつく' : '閉じる'}
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 指導のスタイル：宣言 */}
      {saveData && saveData.care && !saveData.care.leader?.style && !currentPopup && !liveBattle && !dicePopup && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border-2 border-amber-400/60 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="border-b border-slate-800 pb-2">
              <div className="text-[10px] font-bold text-amber-300">指導のスタイルを宣言する</div>
              <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">あなたは、どんなふうに仲間を導きたい？</h3>
              <p className="text-[10px] text-slate-400 mt-1">選んだスタイルで声をかけるたびに経験が積もり、新しい声のかけ方を覚えます。スタイルはあとで宿に泊まる夜に改められます。</p>
            </div>
            {LEADER_DATA.styles.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => handleDeclareStyle(st.id)}
                className="w-full text-left px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-amber-400/60 space-y-0.5"
              >
                <div className="text-xs font-extrabold text-amber-200">{st.name}</div>
                <div className="text-[11px] text-slate-200">{st.stance}</div>
                <div className="text-[10px] text-slate-400">元になった考え：{st.origin}</div>
                <div className="text-[10px] text-slate-300">{myWords(saveData, st.oath)}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 人を導く：ふり返り（戦闘のあと／夜）。出来事を1つ選んで声をかける */}
      {review && !currentPopup && !dicePopup && !liveBattle && !careTalk && !careNight && !pendingPoint && !nightStoryModal && (() => {
        const names = careNames(saveData);
        const fill = (t, ev) =>
          String(t || '')
            .replace(/\{名前\}/g, names[ev.memberId] || '')
            .replace(/\{相手\}/g, names[ev.other] || '仲間')
            .replace(/\{依頼人\}/g, ev.client || '依頼人')
            .replace(/\{主人公\}/g, saveData.profile.name);
        const ev = review.pick !== null ? review.events[review.pick] : null;
        const memberOf = (id) => saveData.party.find((x) => x.id === id);
        const RESULT_LABEL = { improve: '自分の悪い面に向き合った', defy: '反発した', shrink: '萎縮してしまった', none: '響かなかったようだ', accept: '自分の持ち味を受け止めた', cocky: '少し調子に乗ってしまった', pending: '何かを感じ取ろうとしている', team: '少し肩の力が抜けたようだ' };
        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border-2 border-orange-400/60 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <div>
                  <div className="text-[10px] font-bold text-orange-300">{review.source === 'battle' ? '戦闘のふり返り' : '今日のふり返り'}</div>
                  <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">
                    {!ev ? '誰に、どの場面で声をかける？（1つだけ）' : review.result ? '声をかけた' : `${names[ev.memberId]}に声をかける`}
                  </h3>
                </div>
                {!review.result && (
                  <button
                    type="button"
                    onClick={() => (ev ? setReview({ ...review, pick: null }) : closeReview())}
                    className="px-2 py-1 rounded bg-slate-800 border border-slate-600 text-[11px] text-slate-200 shrink-0"
                  >
                    {ev ? '戻る' : '今回は声をかけない'}
                  </button>
                )}
              </div>

              {!ev &&
                review.events.map((e, k) => {
                  const m = MANIFEST_BY_ID[e.manifestId];
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setReview({ ...review, pick: k })}
                      className="w-full flex items-start gap-2 text-left px-2 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-orange-400/60"
                    >
                      <Portrait src={memberOf(e.memberId)?.portrait} name={names[e.memberId]} size="sm" />
                      <div className="min-w-0">
                        <div className="text-[10px] font-extrabold">
                          <span className={e.side === 'light' ? 'text-amber-300' : 'text-violet-300'}>{e.side === 'light' ? '表' : '裏'}</span>
                          <span className="text-slate-300 ml-1">{names[e.memberId]}：{m?.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-200 leading-snug">{fill(m?.narration, e)}</div>
                        {e.harm && <div className={`text-[10px] ${e.side === 'light' ? 'text-emerald-300' : 'text-rose-300'}`}>{e.harm}</div>}
                      </div>
                    </button>
                  );
                })}

              {ev && !review.result && (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-300">{fill(MANIFEST_BY_ID[ev.manifestId]?.narration, ev)}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {optionsFor(saveData.care?.leader, ev.side).map((o, i, arr) => (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => answerReview(o.id)}
                        className={`px-2 py-2 rounded-xl bg-slate-950 border border-slate-700 hover:border-orange-400/60 text-xs font-extrabold text-slate-100 text-left ${arr.length % 2 === 1 && i === arr.length - 1 ? 'col-span-2' : ''}`}
                      >
                        {o.style ? o.name : LEAD_DATA.responseLabels[o.id]}
                        {o.style && <span className="block text-[9px] font-bold text-slate-400">{STYLE_BY_ID[o.style].name}で覚えた</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {ev && review.result && (
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-start gap-2">
                    <Portrait src={memberOf(ev.memberId)?.portrait} name={names[ev.memberId]} size="md" />
                    <div className="space-y-1 pt-0.5">
                      <p className="text-slate-300">{saveData.profile.name}：{fill(review.result.playerLine, ev)}</p>
                      <p className="text-slate-100">
                        {review.result.memberLine.startsWith('（') ? fill(review.result.memberLine, ev) : `${names[ev.memberId]}「${fill(review.result.memberLine, ev)}」`}
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] font-bold text-orange-200">
                    {names[ev.memberId]}は{RESULT_LABEL[review.result.result]}。
                    {review.result.awareUp && ` 人物メモ：${review.result.awareUp}。`}
                    {review.result.grew && ` ${names[ev.memberId]}は「${review.result.grew}」になった。`}
                    {review.result.refund > 0 && ` ${formatYen(review.result.refund)}を取り戻した。`}
                    {review.result.response === 'bench' && ' 次の依頼から外れてもらう。'}
                  </p>
                  {(review.result.bondNotes || []).length > 0 && (
                    <p className="text-[11px] font-bold text-rose-300">{review.result.bondNotes.join('／')}</p>
                  )}
                  {(review.result.notes || []).length > 0 && (
                    <p className="text-[11px] text-slate-300">{review.result.notes.join('。')}。</p>
                  )}
                  {review.result.hint && (
                    <p className="text-[11px] font-bold text-sky-200">気づいたこと：{fill(review.result.hint, ev)}</p>
                  )}
                  {(review.result.learned || []).length > 0 && (
                    <p className="text-[11px] font-extrabold text-emerald-300">指導の経験を積み、新しい声のかけ方を覚えた：{review.result.learned.join('、')}</p>
                  )}
                  {review.result.rankUp && (
                    <p className="text-[11px] font-extrabold text-amber-300">主人公の器が「{review.result.rankUp}」になった。</p>
                  )}
                  <button type="button" onClick={closeReview} className="w-full py-2 rounded-xl bg-orange-500 text-slate-950 font-extrabold text-xs">
                    閉じる
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 助け合い：仲間が主人公を支える */}
      {pendingSupport && !currentPopup && !liveBattle && !review && !careTalk && !pendingPoint && (() => {
        const ps = pendingSupport;
        const m = saveData.party.find((x) => x.id === ps.memberId);
        const res = ps.result;
        return (
          <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border-2 border-emerald-400/60 rounded-2xl p-4 space-y-3 shadow-2xl">
              <div className="text-[10px] font-bold text-emerald-300">仲間が、あなたを支えようとしている：{ps.name}</div>
              <p className="text-[11px] text-slate-300">{ps.narration}</p>
              <div className="flex items-start gap-2">
                <Portrait src={m?.portrait} name={m?.name} size="md" />
                <p className="text-xs text-slate-100 leading-relaxed pt-1">{m?.name}「{ps.line}」</p>
              </div>
              {!res ? (
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => answerSupportChoice('accept')} className="px-2 py-2 rounded-xl bg-emerald-600 text-slate-950 text-xs font-extrabold">
                    {supportAnswerLine('accept')}
                  </button>
                  <button type="button" onClick={() => answerSupportChoice('decline')} className="px-2 py-2 rounded-xl bg-slate-800 border border-slate-600 text-slate-200 text-xs font-extrabold">
                    {supportAnswerLine('decline')}
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5 text-[11px]">
                  <p className="text-slate-300">{saveData.profile.name}「{supportAnswerLine(res.choice)}」</p>
                  {res.choice === 'accept' ? (
                    <p className="font-bold text-emerald-200">
                      {m?.name}の気づかいを受け取った。少し肩が軽くなった。{(res.notes || []).join('。')}
                      {res.bond?.aff ? `（${m?.name}の好感度+${res.bond.aff}・信頼度+${res.bond.trust}）` : ''}
                    </p>
                  ) : (
                    <p className="font-bold text-rose-200">{res.drop ? dropText(res.drop) : `${m?.name}は黙って引き下がった。`}</p>
                  )}
                  <button type="button" onClick={closeSupport} className="w-full py-2 rounded-xl bg-emerald-600 text-slate-950 font-extrabold text-xs">
                    閉じる
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 支え合い：仲間の指摘（主人公へ） */}
      {pendingPoint && !currentPopup && !dicePopup && !liveBattle && !careTalk && !careNight && (() => {
        const speaker = saveData.party.find((m) => m.id === pendingPoint.speakerId);
        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border-2 border-rose-400/60 rounded-2xl p-4 space-y-3 shadow-2xl">
              <div className="text-[10px] font-bold text-rose-300">仲間が、あなたの様子に気づいた</div>
              <div className="flex items-start gap-2">
                <Portrait src={speaker?.portrait} name={speaker?.name} size="md" />
                <div className="pt-1">
                  <div className="text-[10px] font-extrabold text-amber-300">{speaker?.name}</div>
                  <p className="text-xs text-slate-100 leading-relaxed">「{pendingPoint.text}」</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => answerPoint('accept')} className="py-2 rounded-xl bg-emerald-600 text-slate-950 font-extrabold text-xs">
                  {careLabel('指摘への返し', '受け入れる')}
                </button>
                <button type="button" onClick={() => answerPoint('push')} className="py-2 rounded-xl bg-slate-700 text-slate-100 font-extrabold text-xs">
                  {careLabel('指摘への返し', '押し切る')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {currentPopup && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border-2 border-amber-400/80 rounded-2xl p-4 space-y-3 shadow-2xl">
            <div className="border-b border-slate-800 pb-2">
              <h3 className="text-base font-extrabold text-amber-300 text-center">{currentPopup.title}</h3>
            </div>

            {Array.isArray(currentPopup.bullets) && currentPopup.bullets.length > 0 && (
              <ul className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5 text-xs text-slate-200">
                {currentPopup.bullets.map((b, idx) => (
                  <li key={`pb_${idx}`} className="leading-relaxed">
                    ・{b}
                  </li>
                ))}
              </ul>
            )}

            {currentPopup.sceneId && <SceneDialogue key={currentPopup.sceneId} scene={sceneMap[currentPopup.sceneId]} portraitFor={portraitByName} />}

            {Array.isArray(currentPopup.dialogues) && currentPopup.dialogues.length > 0 && (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {currentPopup.dialogues.map((d, idx) => (
                  <div key={`pd_${idx}`} className="bg-slate-950/90 border border-slate-800 rounded-xl p-2.5 text-xs">
                    <div className="font-extrabold text-[11px] text-sky-300 mb-1">{d.speaker}</div>
                    <p className="text-slate-200 leading-relaxed">{d.text}</p>
                  </div>
                ))}
              </div>
            )}

            <SceneGatedButton
              scene={currentPopup.sceneId ? sceneMap[currentPopup.sceneId] : null}
              onClick={() => setPopupQueue((prev) => prev.slice(1))}
              label="確認して閉じる"
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs shadow"
            />
          </div>
        </div>
      )}



      {/* ==================== 物語の出来事 ==================== */}
      {storyEvent && (() => {
        const { beat, sceneId } = storyEvent;
        const scene = sceneMap[sceneId];
        const ready = scene && scene.status !== 'loading';
        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border-2 border-amber-400/70 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
              <div className="border-b border-slate-800 pb-2">
                <div className="text-[10px] font-bold text-amber-400">
                  {storyChapter(saveData.story.chapter)?.label}・{STORY_PLACE_BY_ID[beat.placeId]?.name}
                </div>
                <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">{beat.title}</h3>
              </div>
              <SceneDialogue key={sceneId} scene={scene} portraitFor={portraitByName} />
              {beat.choices ? (
                <div className="space-y-1.5">
                  {beat.irreversible && (
                    <div className="text-[10px] font-extrabold text-rose-300">この選択は取り消せない。</div>
                  )}
                  {beat.choices.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!ready && scene?.startedAt && Date.now() - scene.startedAt < SCENE_SKIP_AFTER_MS}
                      onClick={() => closeStoryEvent(c)}
                      className="w-full text-left bg-amber-950/30 hover:bg-amber-900/40 disabled:opacity-50 border border-amber-500/40 rounded-xl px-3 py-2"
                    >
                      <span className="block text-xs font-extrabold text-amber-100">{c.label}</span>
                      <span className="block text-[10px] text-slate-400 mt-0.5">{c.desc}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <SceneGatedButton
                  scene={scene}
                  onClick={() => closeStoryEvent()}
                  label={beat.isChapterEnd ? '次の章へ' : '閉じる'}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
                />
              )}
            </div>
          </div>
        );
      })()}
      {/* ==================== 宿での出会い ==================== */}
      {innEncounter && (() => {
        const enc = innEncounter;
        const npc = enc.npcId ? STORY_NPC_BY_ID[enc.npcId] : null;
        const lineView = (l, i) => (
          <StoryLine key={`il_${i}`} line={l} portrait={portraitByName(l.speaker)} isPlayer={l.speaker === profile.name} />
        );
        return (
          <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-slate-900 border border-amber-400/60 rounded-2xl p-4 space-y-3 shadow-2xl max-h-[92vh] overflow-y-auto">
              <div className="border-b border-slate-800 pb-2">
                <div className="text-[10px] font-bold text-amber-400">{worldState.day}日目の夜・{enc.place.name}</div>
                <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">
                  {enc.phase === 'choose' ? '今夜、この宿にいる人' : npc ? `${npc.name}との夜` : ''}
                </h3>
              </div>

              {enc.phase === 'choose' && (
                <div className="space-y-2">
                  {enc.presentIds.map((id) => {
                    const n = STORY_NPC_BY_ID[id];
                    const st = storyNpcState(saveData, id);
                    const known = st.stage > 0;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => startInnEncounter(id)}
                        className="w-full flex items-center gap-2.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-xl p-2 text-left"
                      >
                        <Portrait src={storyPortrait(n)} name={n.name} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-extrabold text-slate-100">{known ? n.name : `見知らぬ${n.gender === 'male' ? '男' : '女'}`}</div>
                          <div className="text-[10px] text-slate-400">{n.role}</div>
                          {known ? (
                            <div className="text-[10px] text-amber-300 mt-0.5">
                              {STORY_STAGE_LABELS[st.stage]}・好感度 {st.affection}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-500 mt-0.5">まだ言葉を交わしたことがない</div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      const spot = enc.spot;
                      setInnEncounter(null);
                      handleSleepAtLodging(spot);
                    }}
                    className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-300"
                  >
                    誰とも話さず眠る
                  </button>
                </div>
              )}

              {enc.phase === 'opening' && <StoryLoading text={`${npc.name}が口を開こうとしている…`} />}

              {['choice', 'reply', 'done'].includes(enc.phase) && enc.opening && (
                <div className="space-y-2">
                  {enc.opening.atmosphere && <p className="text-[11px] text-slate-400 italic leading-relaxed px-1">{enc.opening.atmosphere}</p>}
                  {enc.opening.lines.map(lineView)}
                </div>
              )}

              {enc.phase === 'choice' && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold text-slate-400">どう返す？</div>
                  {enc.opening.choices.map((c, i) => (
                    <button
                      key={`ch_${i}`}
                      type="button"
                      onClick={() => chooseInnEncounterOption(c)}
                      className="w-full text-left bg-amber-950/30 hover:bg-amber-900/40 border border-amber-500/40 rounded-xl px-3 py-2 text-xs text-amber-100"
                    >
                      <span className="text-[9px] font-extrabold text-amber-400 mr-1.5">［{c.tone}］</span>
                      {c.text}
                    </button>
                  ))}
                </div>
              )}

              {['reply', 'done'].includes(enc.phase) && enc.chosen && (
                <StoryLine line={{ speaker: profile.name, text: enc.chosen.text }} portrait={profile.portrait} isPlayer />
              )}
              {enc.phase === 'reply' && <StoryLoading text={`${npc.name}が答えを探している…`} />}

              {enc.phase === 'done' && enc.reply && (
                <div className="space-y-2">
                  {enc.reply.lines.map(lineView)}
                  <div className="flex gap-1.5 flex-wrap pt-1">
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${
                        enc.reply.delta >= 0
                          ? 'bg-emerald-950 border-emerald-400/50 text-emerald-200'
                          : 'bg-rose-950 border-rose-400/50 text-rose-200'
                      }`}
                    >
                      好感度 {enc.reply.delta >= 0 ? '+' : ''}
                      {enc.reply.delta}
                    </span>
                    {(enc.raisedLabels || []).map((label) => (
                      <span key={label} className="px-2 py-0.5 rounded border text-[10px] font-extrabold bg-amber-950 border-amber-400/60 text-amber-200">
                        関係が「{label}」になった
                      </span>
                    ))}
                    {enc.missionCreated && (
                      <span className="px-2 py-0.5 rounded border text-[10px] font-extrabold bg-purple-950 border-purple-400/50 text-purple-200">
                        {npc.name}の個人の依頼が発生（冒険タブの物語欄）
                      </span>
                    )}
                    {enc.ending && (
                      <span className="px-2 py-0.5 rounded border text-[10px] font-extrabold bg-purple-950 border-purple-400/50 text-purple-200">
                        {npc.name}の物語が結末を迎えた
                      </span>
                    )}
                  </div>
                  {enc.reply.memory && (
                    <p className="text-[10px] text-slate-400 leading-relaxed">{npc.name}の記憶：{enc.reply.memory}</p>
                  )}
                </div>
              )}

              {enc.phase === 'failed' && (
                <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 text-[11px] text-slate-400 leading-relaxed">
                  ※通信エラーのため、今夜の会話は省略されました
                  {enc.message && <span className="block text-[10px] text-slate-500 mt-0.5">（{enc.message}）</span>}
                </div>
              )}

              {['done', 'failed'].includes(enc.phase) && (
                <button
                  type="button"
                  onClick={finishInnEncounter}
                  className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
                >
                  眠りにつく
                </button>
              )}
            </div>
          </div>
        );
      })()}
      {/* ==================== 一日の終わりの物語モーダル ==================== */}
      {nightStoryModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-amber-400/60 rounded-2xl p-4 space-y-3 shadow-2xl">
            <div className="border-b border-slate-800 pb-2">
              <div className="text-[10px] font-bold text-amber-400">
                {nightStoryModal.day}日目の夜 — {nightStoryModal.spotName}
              </div>
              <h3 className="text-sm font-extrabold text-slate-100 mt-0.5">{nightStoryModal.title}</h3>
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 max-h-72 overflow-y-auto text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
              {nightStoryModal.story}
            </div>
            <div className="text-[11px] text-emerald-300 font-bold">
              翌日の効果：{nightStoryModal.buffLabel}
            </div>
            <button
              type="button"
              onClick={() => setNightStoryModal(null)}
              className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
            >
              新しい朝を迎える
            </button>
          </div>
        </div>
      )}

      {/* ==================== AI生成中オーバーレイ ==================== */}
      {isGenerating && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-amber-400/60 rounded-2xl px-5 py-4 text-center space-y-2 shadow-2xl">
            <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
            <div className="text-xs font-bold text-amber-200">{loadingLabel || '読み込み中...'}</div>
          </div>
        </div>
      )}
    </div>
  );
}