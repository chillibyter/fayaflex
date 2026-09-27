from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor

OUT = "exports/FayaFlex_Production_User_Report_2026-09-27.pptx"
p = Presentation()
p.slide_width, p.slide_height = Inches(13.333), Inches(7.5)
NAVY, GREEN, WHITE, MUTED = "0B1220", "10B981", "F8FAFC", "CBD5E1"

def text(s, x, y, w, h, value, size=20, color=WHITE, bold=False):
    box = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = box.text_frame
    tf.word_wrap = True
    for i, line in enumerate(value.split("\n")):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.text = line
        para.space_after = Pt(15)
        para.font.name = "Aptos"
        para.font.size = Pt(size)
        para.font.bold = bold
        para.font.color.rgb = RGBColor.from_string(color)

def slide(title, subtitle):
    s = p.slides.add_slide(p.slide_layouts[6])
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = RGBColor.from_string(NAVY)
    text(s, .55, .25, 12, .4, "FayaFlex  /  Production intelligence", 15, GREEN, True)
    text(s, .55, .85, 12, .65, title, 30, WHITE, True)
    text(s, .55, 1.55, 12, .7, subtitle, 15, MUTED)
    text(s, .55, 7.02, 12, .25, f"Production snapshot • 27 Sep 2026 • Rolling 30-day comparison                         {len(p.slides)}", 10, MUTED)
    return s

def table(s, headers, rows, widths=None):
    t = s.shapes.add_table(len(rows)+1, len(headers), Inches(.65), Inches(2.35), Inches(12), Inches(.43*(len(rows)+1))).table
    if widths:
        for col, width in zip(t.columns, widths):
            col.width = Inches(width)
    for ri, row in enumerate([headers]+rows):
        for ci, val in enumerate(row):
            cell = t.cell(ri, ci)
            cell.text = str(val)
            cell.fill.solid()
            cell.fill.fore_color.rgb = RGBColor.from_string("164E42" if ri==0 else "182336")
            for para in cell.text_frame.paragraphs:
                para.font.size = Pt(15)
                para.font.name = "Aptos"
                para.font.bold = ri==0
                para.font.color.rgb = RGBColor.from_string(WHITE)

s = slide("Production User Report", "Latest: 28 Aug–27 Sep 2026  |  Previous: 29 Jul–28 Aug 2026")
text(s,.8,2.65,11.6,3.7,
     "57 registered users • 11 active users • 31 health-connected users\n"
     "Active participation declined despite much higher sync volume.\n"
     "New-user activation remains the main improvement opportunity.",
     26)
text(s,.8,6.15,11.6,.5,"Data cutoff: 27 September 2026, 18:16 SAST (16:16 UTC).",14,MUTED)

s = slide("Month-on-month scorecard","Equal rolling 30-day windows; counts describe records currently retained in production.")
table(s,["Metric","Previous","Latest","Change"],[
    ["Registered users at cutoff",54,57,"+5.6%"],
    ["New registrations",3,3,"0.0%"],
    ["Active users",14,11,"−21.4%"],
    ["Activity records",347,281,"−19.0%"],
    ["Synced workout records",295,794,"+169.2%"],
    ["Users syncing workouts",8,7,"−12.5%"],
    ["Feed posts",288,797,"+176.7%"],
    ["Users with feed posts",8,8,"0.0%"],
    ["Users joining teams",2,5,"+150.0%"],
], [5.4,2,2,2.6])

s = slide("Activation and returning users","Small cohorts: percentages are descriptive, not evidence that an onboarding change caused the result.")
table(s,["Metric","Previous","Latest"],[
    ["New registrations",3,3],
    ["New users with recorded activity",2,1],
    ["New-user activation rate","66.7%","33.3%"],
    ["Active share of registered users","25.9%","19.3%"],
],[7,2.5,2.5])
text(s,.8,4.95,11.5,1.75,
     "9 of the previous period’s 14 active users returned: 64.3%.\n"
     "Activation fell 33.3 percentage points. Later signups have had less time to activate.",
     20)

s = slide("Usage depth versus participation","Workout imports grew, but fewer people were active or syncing workouts.")
text(s,.8,2.4,11.6,4.2,
     "• 794 synced workout records came from 7 users, versus 295 from 8 users.\n"
     "• Feed posts increased to 797, but the number of posting users stayed at 8.\n"
     "• Activity records declined to 281; these are not equivalent to individual workouts.\n"
     "• Sync imports may include historical workouts. More imported records do not prove more exercise or app visits.\n"
     "• Feed totals include automated posts; do not interpret them as voluntary social engagement.",
     21)

s = slide("Health connections and source mix","31 unique users currently have a connected source: 54.4% of the registered base.")
table(s,["Activity source","Previous records","Latest records","Latest share"],[
    ["Apple Health",312,211,"75.1%"],
    ["Android Health",32,44,"15.7%"],
    ["Manual",3,26,"9.3%"],
],[4.4,2.7,2.7,2.2])
text(s,.8,4.55,11.6,1.9,
     "Current connected users: Apple Health 25 • Android Health 10.\n"
     "Provider counts overlap; they represent 31 unique users, not 35.\n"
     "Manual records increased, but this does not establish how many unique people logged manually.",
     19)

s = slide("Priorities for the next 30 days","Focus on successful first actions and growing the number of participating users.")
text(s,.8,2.4,11.6,4.25,
     "1. Verify newcomers can complete health connection, manual logging or team joining without getting stuck.\n"
     "2. Measure activation within a fixed time after signup (for example, seven days), rather than only within the reporting window.\n"
     "3. Build on the increase in team joins: encourage a first activity after joining.\n"
     "4. Track unique active people separately from imported workouts and automated feed posts.\n"
     "5. Use the newly added analytics once enabled and published; these database figures do not confirm event collection.",
     20)

s = slide("Definitions and reporting limits","Read-only production queries; no personal identifiers or health measurements exported.")
text(s,.8,2.25,11.6,4.55,
     "• Active user: a distinct user with an activity record, synced workout record or feed post in the window. Background sync can qualify; this is not app-open MAU.\n"
     "• Activation: a new registrant with one of those records during the same window. Team-only joins and connections without activity are not included in this metric.\n"
     "• Windows use an inclusive start and exclusive end, at 16:16:52 UTC on the displayed dates.\n"
     "• Activity/workout counts use created_at (record/import time). Feed posts may be backdated to workout time. Last-sync timestamps are not used for historical active-user comparisons.\n"
     "• Current retained records only: deletions may affect historical totals. No test-account filter was available. Team joins count retained memberships.\n"
     "• Sources: users, activities, synced_workouts, feed_posts, device_connections, team_members. Prior slide deck may use a slightly different active-user proxy.",
     16)
p.core_properties.title = "FayaFlex Production User Report — 27 September 2026"
p.core_properties.subject = "Latest 30 days versus preceding 30 days"
p.save(OUT)
check = Presentation(OUT)
assert len(check.slides) == 7
for s in check.slides:
    for shape in s.shapes:
        assert shape.left + shape.width <= check.slide_width
        assert shape.top + shape.height <= check.slide_height
print(OUT, "— 7 slides; structure and shape bounds validated")