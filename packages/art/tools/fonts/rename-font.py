"""Rename a subset font's family (OFL: a modified font must not use a Reserved Font Name)."""
import sys
from fontTools.ttLib import TTFont
src, dst, family, style = sys.argv[1:5]
f = TTFont(src, recalcTimestamp=False)
full = f"{family} {style}" if style != "Regular" else family
ps = f"{family.replace(' ', '')}-{style}"
for rec in list(f["name"].names):
    if rec.nameID in (1, 16): rec.string = family
    elif rec.nameID in (2, 17): rec.string = style
    elif rec.nameID == 4: rec.string = full
    elif rec.nameID == 6: rec.string = ps
    elif rec.nameID == 3: rec.string = f"{ps};lucky-garage-subset"
f.save(dst)
