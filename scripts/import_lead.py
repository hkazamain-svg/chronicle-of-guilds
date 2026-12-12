"""design/lead_draft.xlsx（人を導く：特性の表と裏・自覚・フィードバック）を読み、src/lead.generated.json を作る。
Excel を書き換えたら:  python3 scripts/import_lead.py && npm run build
"""
import json
import re
import sys
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'design' / 'lead_draft.xlsx'
OUT = ROOT / 'src' / 'lead.generated.json'
CAUSE = {'消耗': 'e', 'ささくれ': 'r', '揺らぎ': 'w'}
SCENE = {'戦闘': 'battle', 'ダイス': 'dice', '依頼': 'mission', '町': 'town', '休息': 'rest'}
RESP = {'叱る': 'scold', '諭す（問いかける）': 'coach', '任せて見守る': 'trust', '罰（次の依頼から外す）': 'bench', 'かばう（頭を下げる）': 'cover', '見逃す': 'ignore', '認める': 'praise'}
RESULT = {'改める': 'improve', '反発する': 'defy', '萎縮する': 'shrink', '効かない': 'none', '受け止める': 'accept', '調子に乗る': 'cocky'}
VENT = {'言える': 'say', '隠す': 'hide', '当たる': 'lash'}
STAGES = ['新人', '一人前', '頼れる仲間', '任せられる人']


def cell(v):
    return '' if v is None else str(v).strip()


def rows(ws):
    header = [cell(c.value) for c in ws[1]]
    for r in ws.iter_rows(min_row=2, values_only=True):
        if not any(cell(v) for v in r):
            break
        yield {h: v for h, v in zip(header, r) if h}


def ids(text, prefix='F'):
    return re.findall(prefix + r'-\d+', cell(text))


def num(v, d=0.0):
    try:
        return float(v)
    except (TypeError, ValueError):
        return d


def main():
    wb = load_workbook(SRC, data_only=True)
    out = {}
    out['traits'] = [{'id': cell(r['ID']), 'name': cell(r['特性']), 'cause': CAUSE.get(cell(r['裏に傾きやすい状態']), 'r'),
                      'light': cell(r['表（良く出ると）']), 'shadow': cell(r['裏（悪く出ると）']),
                      'keywords': [k for k in cell(r['性格の文にあると付きやすい言葉']).split(',') if k]} for r in rows(wb['特性'])]
    out['manifests'] = [{'id': cell(r['ID']), 'traits': ids(r['特性']), 'side': 'light' if cell(r['表／裏']) == '表' else 'shadow',
                         'scene': SCENE[cell(r['場面'])], 'name': cell(r['名前']), 'effect': cell(r['効果（仕組み）']), 'narration': cell(r['語り']),
                         'lines': {'say': cell(r['台詞（表はこの列だけ／裏は言える）']), 'hide': cell(r['台詞（裏・隠す）']), 'lash': cell(r['台詞（裏・当たる）'])}}
                        for r in rows(wb['現れ方'])]
    trait_names = [t['name'] for t in out['traits']]
    out['awareness'] = [{'name': cell(r['段階']), 'xp': num(r['必要な経験']), 'lightPct': num(r['表が出る割合%']) / 100,
                         'memo': {t['id']: cell(r[t['name']]) for t in out['traits'] if t['name'] in r}} for r in rows(wb['自覚'])]
    table = {}
    for r in rows(wb['対処（裏）']):
        key = RESP[cell(r['対処'])]
        probs = {'improve': num(r['改める%']), 'defy': num(r['反発する%']), 'shrink': num(r['萎縮する%']), 'none': num(r['効かない%'])}
        stage = cell(r['成熟の段階'])
        if stage in STAGES:
            table.setdefault(key, [None] * 4)[STAGES.index(stage)] = probs
        else:
            table[key] = [probs] * 4
    out['responses'] = table
    praise = [None] * 4
    for r in rows(wb['認める（表）']):
        praise[STAGES.index(cell(r['成熟の段階']))] = {'accept': num(r['受け止める%（自覚+）']), 'cocky': num(r['調子に乗る%']), 'none': num(r['響かない%'])}
    out['praise'] = praise
    out['responseLabels'] = {v: k for k, v in RESP.items()}
    lines = {'player': {}, 'result': {}}
    for r in rows(wb['台詞']):
        k = cell(r['対処／結果'])
        who = cell(r['場面（主人公の台詞）／弱音の出し方（本人の台詞）'])
        if k in RESP:
            lines['player'].setdefault(RESP[k], {})[SCENE.get(who, 'default')] = cell(r['台詞'])
        elif k in RESULT:
            lines['result'].setdefault(RESULT[k], {})[VENT[who]] = cell(r['台詞'])
    out['responseLines'] = lines
    out['maturity'] = [{'name': cell(r['段階']), 'points': num(r['必要な成長点']), 'incidentMult': num(r['裏の出やすさ（倍）'], 1), 'goodChance': num(r['良い行動の確率%']) / 100}
                       for r in rows(wb['成熟'])]
    out['goods'] = [{'id': cell(r['ID']), 'name': cell(r['良い行動']), 'narration': cell(r['語り']), 'line': cell(r['台詞'])} for r in rows(wb['良い行動'])]
    out['shocks'] = [{'id': cell(r['ID']), 'name': cell(r['出来事']), 'text': cell(r['語り']), 'e': num(r['消耗']), 'r': num(r['ささくれ']), 'w': num(r['揺らぎ'])}
                     for r in rows(wb['防げない出来事'])]
    out['numbers'] = {f"{cell(r['区分'])}:{cell(r['項目'])}": r['値'] for r in rows(wb['数値'])}
    if any(None in v for v in table.values()) or None in praise:
        print('対処の表に抜けがあります'); sys.exit(1)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f"lead: 特性{len(out['traits'])} 現れ方{len(out['manifests'])} 自覚{len(out['awareness'])} 対処{len(table)} 成熟{len(out['maturity'])}")


main()
