from openpyxl import Workbook
from docx import Document
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = root / "examples"
out.mkdir(exist_ok=True)

wb = Workbook()
ws = wb.active
ws.title = "期末复习计划"
ws.append(["日期", "开始", "结束", "任务", "重复", "优先级", "备注"])
ws.append(["2026-12-24", "08:00", "08:40", "背单词", "每天", "高", "复习 Unit 3–4"])
ws.append(["2026-12-24", "14:00", "15:40", "高数课", "每周一、三、五", "普通", "带教材和错题本"])
ws.append(["2026-12-25", "19:00", "20:00", "英语听力", "每周二、四", "普通", ""])
ws.append(["2026-12-26", "09:00", "09:30", "晨间计划", "", "低", "写下今天最重要的三件事"])
ws2 = wb.create_sheet("任务清单")
ws2.append(["任务", "计划时长", "优先级"])
ws2.append(["整理 Python 笔记", "45 分钟", "普通"])
ws2.append(["读完《纳瓦尔宝典》", "30 分钟", "低"])
wb.save(out / "study-plan.xlsx")

doc = Document()
doc.add_heading("期末复习安排", level=1)
doc.add_paragraph("请把下面的安排导入噜噜的工作台，所有日程都需要人工确认后才会生效。")
table = doc.add_table(rows=1, cols=7)
headers = ["日期", "开始时间", "结束时间", "事项", "重复", "优先级", "备注"]
for i, text in enumerate(headers):
    table.rows[0].cells[i].text = text
rows = [
    ["2026-12-24", "10:00", "11:30", "线性代数复习", "", "高", "重点看特征值与二次型"],
    ["2026-12-25", "20:00", "20:30", "英语单词", "每天", "普通", "List 13–14"],
    ["2026-12-26", "15:00", "16:00", "模拟考试", "", "高", "限时完成"],
]
for row in rows:
    cells = table.add_row().cells
    for i, text in enumerate(row):
        cells[i].text = text
doc.add_paragraph("注：以上日期均为 2026 年 12 月。")
doc.save(out / "review-plan.docx")
print("generated sample xlsx/docx")
