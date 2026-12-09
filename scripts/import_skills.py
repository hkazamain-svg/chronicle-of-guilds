"""design/skill_draft.xlsx（スキル表）を読み、ゲームが使う src/skills.generated.json を作る。
Excel を書き換えたら、このスクリプトを実行してからビルドする:
    python3 scripts/import_skills.py && npm run build
"""
import json
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'design' / 'skill_draft.xlsx'
OUT = ROOT / 'src' / 'skills.generated.json'

ROLE_BY_NAME = {'重装盾兵': 'tank', '遊撃剣士': 'striker', '斥候弓手': 'scout', '魔導士': 'caster', '治癒神官': 'healer', '付与術師': 'enchanter'}
EFFECT = {
    'ダメージ': 'damage', 'ダメージ＋気絶': 'damage_stun', '溜め攻撃': 'charge', '回復': 'heal',
    '強化:攻撃': 'buff_atk', '強化:防御': 'buff_def', '強化:素早さ': 'buff_spd',
    '弱体:攻撃': 'debuff_atk', '弱体:防御': 'debuff_def', '弱体:素早さ': 'debuff_spd', '弱体:命中': 'debuff_hit',
    '挑発': 'taunt',
    'ダメージ＋弱体:攻撃': 'damage_debuff_atk', 'ダメージ＋弱体:防御': 'damage_debuff_def',
    'ダメージ＋弱体:素早さ': 'damage_debuff_spd', 'ダメージ＋弱体:命中': 'damage_debuff_hit',
    '（パッシブ）能力上昇': 'p_stats', '（パッシブ）最大HP上昇': 'p_maxhp', '（パッシブ）会心率上昇': 'p_crit',
    '（パッシブ）回復量上昇': 'p_heal', '（パッシブ）効果の持続＋': 'p_duration',
}
TARGET = {'敵単体': 'enemy', '敵全体': 'enemies', '味方単体': 'ally', '味方全体': 'allies', '自分': 'self'}
STAT = {'筋力': 'str', '耐久': 'vit', '敏捷': 'agi', '知力': 'int', '精神': 'mnd', '幸運': 'luk'}
RULE_KEYS = {
    'レベルが1上がるごとに': 'pointsPerLevel', 'はじめに持っているポイント': 'startPoints',
    '覚えたスキルのLvを1上げる費用': 'levelUpCost', 'スキルLvの上限': 'maxLevel',
    'アクティブスキル': 'activeSlots', 'パッシブスキル': 'passiveSlots',
}


def rows(ws):
    header = [c.value for c in ws[1]]
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not any(v not in (None, '') for v in r):
            continue
        yield {h: v for h, v in zip(header, r) if h}


def num(v, default=0):
    if v in (None, ''):
        return default
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    return int(f) if f.is_integer() else f


def main():
    wb = load_workbook(SRC, data_only=True)
    errors = []
    rules = {}
    for r in rows(wb['ルール']):
        key = RULE_KEYS.get(str(r.get('項目') or '').strip())
        if key:
            rules[key] = num(r.get('値'))
    roles = []
    for r in rows(wb['職種']):
        roles.append({'id': r['職種ID'], 'label': r['職種名'], 'style': 'magic' if 'MP' in str(r['系統']) else 'physical',
                      'formation': {'前列': 'front', '中列': 'middle', '後列': 'back'}.get(r['初期の隊列'], 'middle'),
                      'desc': r['説明'] or ''})
    skills = []
    for r in rows(wb['スキル']):
        sid = str(r['スキルID']).strip()
        role = ROLE_BY_NAME.get(str(r['職種']).strip())
        effect = EFFECT.get(str(r['効果'] or '').strip())
        passive = str(r['種別']).strip() == 'パッシブ'
        if not role:
            errors.append(f'{sid}: 職種「{r["職種"]}」が不明')
        if not effect:
            errors.append(f'{sid}: 効果「{r["効果"]}」が不明')
        target = TARGET.get(str(r['対象'] or '').strip(), 'self' if passive else 'enemy')
        desc = str(r['説明'] or '')
        sk = {
            'id': sid, 'role': role, 'line': r['系統'], 'tier': num(r['段'], 1), 'name': r['名前'],
            'kind': 'passive' if passive else 'active', 'requires': str(r['前提スキルID'] or '').strip() or None,
            'reqLevel': num(r['必要Lv'], 1), 'learnCost': num(r['習得ポイント'], 1), 'maxLevel': num(r['最大Lv'], 5),
            'effect': effect, 'target': target, 'desc': desc, 'starter': str(r['はじめから習得'] or '').strip() == '○',
        }
        if not passive:
            res = str(r['資源'] or 'SP').strip().lower()
            sk.update({'resource': 'mp' if res == 'mp' else 'sp', 'cost': num(r['消費'])})
        for key, col in (('power', '威力(Lv1)'), ('powerGrowth', '威力の伸び/Lv'), ('amount', '効果量(Lv1)'),
                         ('amountGrowth', '効果量の伸び/Lv'), ('turns', '続く回数'), ('chance', '確率%(Lv1)'),
                         ('chanceGrowth', '確率の伸び/Lv')):
            v = num(r.get(col), None)
            if v is not None:
                sk[key] = v
        if effect == 'p_stats':
            sk['stats'] = [STAT[k] for k in STAT if k in desc][:2]
            if len(sk['stats']) < 2:
                errors.append(f'{sid}: 能力上昇の説明に能力値の名前が2つ必要（{desc}）')
        skills.append(sk)
    ids = {s['id'] for s in skills}
    for s in skills:
        if s['requires'] and s['requires'] not in ids:
            errors.append(f'{s["id"]}: 前提スキル {s["requires"]} がない')
    if errors:
        print('\n'.join(errors))
        sys.exit(1)
    OUT.write_text(json.dumps({'rules': rules, 'roles': roles, 'skills': skills}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'skills: {len(skills)} / roles: {len(roles)} / rules: {rules}')


main()
