from pathlib import Path
from sys import argv
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED

out=Path(argv[1])
out.mkdir(parents=True,exist_ok=True)
sheet_ns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
doc_rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
pkg_rel="http://schemas.openxmlformats.org/package/2006/relationships"

def name_column(i):
    name=""
    i+=1
    while i:
        i,r=divmod(i-1,26)
        name=chr(65+r)+name
    return name

def save(filename,subjects,total,round_no,month,grade='中2',title='検証用の同一模試',
         students=('テスト用 生徒A','テスト用 生徒B'), classes=None, class_header='クラス'):
    rows=[
      ["模試名",f"{title} 第{round_no}回"],
      ["学年",grade],
      ["実施日",f"2026-{month:02d}-15"],
      ["氏名"] + [c for label in subjects for c in [label,None,None]],
      [None]+['得点','順位','偏差値']*len(subjects),
    ]
    if classes is not None:
        rows[3].append(class_header)
    for j,student in enumerate(students):
        vals=[]
        for k,label in enumerate(subjects):
            dev=total+j if label in ('3教科総合','総合','5教科総合','3・4教科','2教科') else 50+round_no+k+j
            vals.extend([70+k,2+j,dev])
        rows.append([student]+vals+([classes[j]] if classes is not None else []))
    # Use standards-compliant minimal OOXML rather than any real student's spreadsheet.
    data=[]
    for i,row in enumerate(rows,1):
        cells=[]
        for j,v in enumerate(row):
            if v is None:continue
            ref=f"{name_column(j)}{i}"
            cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{escape(v)}</t></is></c>' if isinstance(v,str) else f'<c r="{ref}" t="n"><v>{v}</v></c>')
        data.append(f'<row r="{i}">' + ''.join(cells) + '</row>')
    with ZipFile(out/filename,'w',ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        z.writestr('_rels/.rels',f'<Relationships xmlns="{pkg_rel}"><Relationship Id="rId1" Type="{doc_rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr('xl/workbook.xml',f'<workbook xmlns="{sheet_ns}" xmlns:r="{doc_rel}"><sheets><sheet name="架空の成績" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels',f'<Relationships xmlns="{pkg_rel}"><Relationship Id="rId1" Type="{doc_rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr('xl/worksheets/sheet1.xml',f'<worksheet xmlns="{sheet_ns}"><sheetData>'+''.join(data)+'</sheetData></worksheet>')

common=['英語','数学','国語']
save('three-1.xlsx',common+['3教科総合'],41,1,5)
save('three-2-no-total.xlsx',common,0,2,6)
save('three-3-generic-total.xlsx',common+['総合'],50,3,7)
save('three-4.xlsx',common+['3教科総合'],56,4,8)
for i in range(1,4):
    save(f'five-{i}.xlsx',common+['理科','社会','5教科総合'],68-i*3,i,4+i)
save('incomplete-five.xlsx',common+['理科','5教科総合'],60,5,9)
save('elementary.xlsx',['国語','算数','理科','社会','2教科','3・4教科','総合'],60,1,5,grade='小5')

select_subjects=common+['理科','社会','5教科総合']
for round_no,month,roster in [(1,5,['架空 受験A']), (3,7,['架空 受験B']), (4,8,['架空 受験D'])]:
    save(f'range-{round_no}.xlsx',select_subjects,56,round_no,month,title='範囲選択模試',students=roster)
save('range-other.xlsx',select_subjects,61,1,6,title='別シリーズ模試',students=['架空 対象外C'])

save('class-legacy.xlsx',select_subjects,64,1,5,title='クラス検証模試')
save('class-legacy-source.xlsx',select_subjects,64,1,5,title='クラス検証模試',classes=['A','A'])
save('class-wrong.xlsx',select_subjects,30,1,5,title='クラス検証模試',classes=['A','A'])
save('class-latest.xlsx',select_subjects,63,2,6,title='クラス検証模試',classes=['Ｂ',''],class_header='所属クラス')
save('class-later-blank.xlsx',select_subjects,68,3,7,title='クラス検証模試',classes=['',''],class_header='組')
save('class-elementary.xlsx',['国語','算数','理科','社会','2教科','3・4教科','総合'],58,1,5,grade='小5',classes=['青','黄'],class_header='学級')
