"""絆・1on1・助け合い（design/bond_draft.xlsx）→ src/bond.generated.json"""
import json
import pathlib
import re

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
wb = openpyxl.load_workbook(ROOT / 'design' / 'bond_draft.xlsx', data_only=True)


def rows(name):
    out = []
    for r in wb[name].iter_rows(min_row=2, values_only=True):
        if r[0] is None or str(r[0]).strip() == '':
            break
        out.append(r)
    return out


def tid(s):
    m = re.match(r'(F-\d)', str(s or ''))
    return m.group(1) if m else None


TRAITS = [f'F-{i}' for i in range(1, 8)]
drops = {r[0]: {'label': r[1], 'aff': r[2] or 0, 'trust': r[3] or 0, 'traits': dict(zip(TRAITS, [x if x is not None else 1 for x in r[4:11]]))} for r in rows('下がる場面')}
maturity = [r[1] for r in rows('成熟の補正')]


def approaches(name, follow_col):
    out = []
    for r in rows(name):
        out.append({
            'id': r[0], 'name': r[1], 'requires': r[2], 'base': r[3] or 0,
            'vent': {'say': r[4] or 0, 'hide': r[5] or 0, 'lash': r[6] or 0},
            **({'traits': [t.strip() for t in str(r[7] or '').split(',') if t.strip()], 'line': r[8]} if not follow_col else {'follow': r[7], 'line': r[8]}),
        })
    return out


openers = approaches('1on1の切り出し', False)
closers = approaches('1on1の締め', True)
hypLines = {r[0]: r[1] for r in rows('1on1の見立て')}
wayLines = {r[0]: r[1] for r in rows('1on1の関わり')}
RN = {'切り出し': 'open', '締め': 'close', '見立て': 'hyp'}
replies = {}
for r in rows('1on1の返事'):
    replies.setdefault(RN[r[0]], {}).setdefault(r[1], {})[r[2]] = r[3]
results = [{'id': r[0], 'min': r[1], 'aff': r[2], 'trust': r[3], 'u': r[4], 'xp': r[5], 'label': r[6]} for r in rows('1on1の結果')]
scenes = [{'id': r[0], 'name': r[1], 'place': r[2], 'cond': r[3], 'chance': r[4], 'e': r[5] or 0, 'r': r[6] or 0, 'w': r[7] or 0, 'hp': r[8] or 0, 'narration': r[9]} for r in rows('支えの場面')]
supportLines = {}
for r in rows('支えの台詞'):
    supportLines.setdefault(r[0], {})[tid(r[1])] = r[2]
answers = {r[0]: {'line': r[1], 'effect': r[2]} for r in rows('支えへの応え')}
BURDEN_KEYS = ['shadow', 'memberLimit', 'missionFail', 'memberFell', 'defied', 'memberLeft']
burden = {k: {'e': r[1] or 0, 'r': r[2] or 0, 'w': r[3] or 0} for k, r in zip(BURDEN_KEYS, rows('主人公の負担'))}
numbers = {r[0]: r[1] for r in rows('数値')}

out = {'drops': drops, 'maturity': maturity, 'openers': openers, 'closers': closers, 'hypLines': hypLines, 'wayLines': wayLines,
       'replies': replies, 'results': results, 'scenes': scenes, 'supportLines': supportLines, 'answers': answers, 'burden': burden, 'numbers': numbers}
(ROOT / 'src' / 'bond.generated.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
print(f"drops {len(drops)} openers {len(openers)} closers {len(closers)} scenes {len(scenes)} lines {sum(len(v) for v in supportLines.values())} burden {len(burden)}")
