"""指導のスタイル（design/leader_draft.xlsx）→ src/leader.generated.json"""
import json
import pathlib
import re

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
wb = openpyxl.load_workbook(ROOT / 'design' / 'leader_draft.xlsx', data_only=True)


def rows(name):
    ws = wb[name]
    out = []
    for r in ws.iter_rows(min_row=2, values_only=True):
        if r[0] is None or str(r[0]).strip() == '':
            break
        out.append(r)
    return out


def mult(v):
    m = re.search(r'[\d.]+', str(v))
    return float(m.group()) if m else 1.0


SCENE = {'戦闘': 'battle', 'ダイス': 'dice', '依頼': 'mission', '町': 'town', '休息': 'rest'}

styles = [{'id': r[0], 'name': r[1], 'origin': r[2], 'stance': r[3], 'strong': r[4], 'weak': r[5], 'oath': r[6]} for r in rows('スタイル')]
style_by_name = {s['name']: s['id'] for s in styles}
TARGET = {'裏': ['shadow'], '表': ['light'], '表・裏': ['light', 'shadow'], '全員': ['light', 'shadow']}
options = []
for r in rows('選択肢'):
    options.append({
        'id': r[0], 'name': r[1], 'style': style_by_name.get(r[2]), 'tier': r[3] if isinstance(r[3], int) else 0,
        'sides': TARGET.get(r[4], ['shadow']), 'team': r[4] == '全員', 'effect': r[5], 'cost': r[6] or 0,
    })
style_ids = [s['id'] for s in styles]
affinity = {r[0]: dict(zip(style_ids, r[2:7])) for r in rows('相性')}
aff_fx = {r[0]: {'improve': mult(r[1]), 'bad': mult(r[2]), 'cost': mult(r[3]), 'trust': 2 if r[0] == '×' else 0} for r in rows('相性の効き目')}
ranks = [{'name': r[1], 'xp': r[2], 'improve': mult(r[3]), 'bad': mult(r[4]), 'desc': r[5]} for r in rows('器')]
prefs = {}
for r in rows('仲間の好み'):
    m = re.match(r'(F-\d)', str(r[0]))
    if m:
        prefs[m.group(1)] = {'like': style_by_name[r[1]], 'dislike': style_by_name[r[2]], 'hintLike': r[3], 'hintDislike': r[4]}
lines = {}
for r in rows('台詞'):
    key, scene, text = r
    lines.setdefault(key, {})[SCENE.get(scene, scene)] = text
numbers = {}
for sheet in ['経験', '恐れ', '数値']:
    for r in rows(sheet):
        if r[1] is not None:
            numbers[f'{sheet}:{r[0]}' if sheet != '数値' else r[0]] = r[1]

out = {'styles': styles, 'options': options, 'affinity': affinity, 'affFx': aff_fx, 'ranks': ranks, 'prefs': prefs, 'lines': lines, 'numbers': numbers}
(ROOT / 'src' / 'leader.generated.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
print(f"styles {len(styles)} options {len(options)} affinity {len(affinity)} ranks {len(ranks)} prefs {len(prefs)} lines {len(lines)}")
