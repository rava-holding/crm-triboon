import openpyxl, os, subprocess, re
D = os.path.expanduser("~/Downloads/")
goods = {}
def add(name, g, note=""):
    goods.setdefault(name.strip(), []).append((g or "").strip())
wb = openpyxl.load_workbook(D+"گزارش_اول_اردیبهشت_تا_اخر_خرداد_1405.xlsx", read_only=True, data_only=True)
for r in wb["هادی"].iter_rows(min_row=2, values_only=True):
    if r[0] and r[1]: add(r[0], r[6])
for r in wb["ایلیا"].iter_rows(min_row=2, values_only=True):
    if r[1] and r[0]: add(r[1], r[8])
wb = openpyxl.load_workbook(D+"گزارش 05-1405 امیرمحسنی.xlsx", read_only=True, data_only=True)
for r in wb.worksheets[0].iter_rows(min_row=3, values_only=True):
    if r[0] and r[1]: add(r[0], r[6])
for n, g in goods.items(): print(n, "|", "; ".join(dict.fromkeys(x[:35] for x in g))[:90])
