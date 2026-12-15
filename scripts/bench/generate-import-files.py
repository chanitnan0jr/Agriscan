#!/usr/bin/env python3
"""Generate realistic large CSV and XLSX import fixtures matching AgriScan's 53-column create schema."""

import csv
import os
import sys
import zipfile
from xml.sax.saxutils import escape

HEADERS = [
    "sample_id", "food_feed_type", "sub_type", "region", "province", "district",
    "collection_date", "purpose", "sample_type", "processing_type",
    "collected_by", "additional_info", "screening_result",
    "AFB1", "AFB2", "DON", "FB1", "FB2", "ZEA", "OTA", "T-2", "AFG1", "AFG2",
    "AFM1", "15ADON", "3ADON", "ALT", "AME", "BEA", "CIT", "CPA", "DAS", "D3G",
    "EMO", "ENNA", "ENNA1", "ENNB", "ENNB1", "FUSA", "HT2", "MON", "MPA", "NEOS",
    "NIV", "OTB", "PAT", "PAX", "PEN", "STC", "TEN", "TEA", "TMP", "TRY",
]
COL_LETTERS = [
    chr(65 + i) if i < 26 else chr(64 + i // 26) + chr(65 + i % 26)
    for i in range(len(HEADERS))
]
REGIONS = [
    ("Central", "Bangkok", "Chatuchak"),
    ("Northern", "Chiang Mai", "Mueang"),
    ("Northeastern", "Khon Kaen", "Mueang"),
    ("Eastern", "Chon Buri", "Si Racha"),
    ("Western", "Kanchanaburi", "Tha Maka"),
    ("Southern", "Songkhla", "Hat Yai"),
]
COMMODITIES = [("food", "Rice"), ("feed", "Maize"), ("food", "Peanut"), ("food", "Chili")]
PURPOSES = ["research", "customer"]
SAMPLE_TYPES = ["field", "market", "storage", "export"]
PROC_TYPES = ["raw", "dried", "milled", "processed", "fermented"]
QC_NOTE_PAD = (
    " | LC-MS/MS batch QC replicate verified under ISO-17025 protocol, humidity 62%, "
    "storage bin B14, extraction solvent ACN/H2O 80:20, calibration curve R2=0.9994, "
    "matrix matched standard, instrument Agilent 6470 triple-quadrupole, retention check OK, "
    "analyst sign-off complete."
)

XLSX_PARTS = {
    "[Content_Types].xml": (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        "</Types>"
    ),
    "_rels/.rels": (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    ),
    "xl/workbook.xml": (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<sheets><sheet name="Samples" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    ),
    "xl/_rels/workbook.xml.rels": (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        "</Relationships>"
    ),
    "xl/styles.xml": (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
        '<fills count="1"><fill><patternFill patternType="none"/></fill></fills>'
        '<borders count="1"><border/></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>'
        "</styleSheet>"
    ),
}

FIXTURES = [
    ("bench-valid-12mb.csv", "VALCSV", 25000, QC_NOTE_PAD),
    ("bench-large.csv", "PREVCSV", 90000, ""),
    ("bench-large.xlsx", "PREVXLSX", 15000, ""),
    ("bench-commit-2000.csv", "IMPCSV", 2000, ""),
    ("bench-commit-1000.xlsx", "IMPXLSX", 1000, ""),
]


def make_row(prefix: str, i: int, note_pad: str = "") -> list[str]:
    region, province, district = REGIONS[i % len(REGIONS)]
    ff, sub = COMMODITIES[i % len(COMMODITIES)]
    toxins = [""] * 40
    toxins[0] = "0.00001" if i % 10 == 0 else f"{(i % 250) / 10.0:.4f}"
    toxins[1] = "<LOD" if i % 4 == 0 else "0"
    toxins[2] = f"{(i % 1200) / 3.0:.3f}"
    toxins[3] = "<LOD"
    toxins[5] = f"{(i % 80) / 2.0:.2f}"
    toxins[6] = "0.125" if i % 5 == 0 else "<LOD"
    return [
        f"{prefix}-{i:06d}", ff, sub, region, province, district,
        f"2026-{(i % 9) + 1:02d}-{(i % 27) + 1:02d}",
        PURPOSES[i % 2], SAMPLE_TYPES[i % 4], PROC_TYPES[i % 5],
        f"Lab Tech {(i % 8) + 1}", f"Streaming import benchmark lot {i}{note_pad}",
        "positive" if i % 3 != 0 else "negative",
        *toxins,
    ]


def write_csv(path: str, prefix: str, num_rows: int, note_pad: str = "") -> None:
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(HEADERS)
        w.writerows(make_row(prefix, i, note_pad) for i in range(1, num_rows + 1))


def write_xlsx(path: str, prefix: str, num_rows: int) -> None:
    def row_xml(row_num: int, vals: list[str]) -> bytes:
        cells = "".join(
            f'<c r="{COL_LETTERS[idx]}{row_num}" t="inlineStr"><is><t>{escape(v)}</t></is></c>'
            for idx, v in enumerate(vals) if v
        )
        return f'<row r="{row_num}">{cells}</row>'.encode("utf-8")

    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for name, body in XLSX_PARTS.items():
            zf.writestr(name, body)
        with zf.open("xl/worksheets/sheet1.xml", "w") as sf:
            sf.write(
                b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                b'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            )
            sf.write(row_xml(1, HEADERS))
            for i in range(1, num_rows + 1):
                sf.write(row_xml(i + 1, make_row(prefix, i)))
            sf.write(b"</sheetData></worksheet>")


def main() -> None:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "/tmp/agriscan-bench-files"
    os.makedirs(out_dir, exist_ok=True)
    for filename, prefix, num_rows, note_pad in FIXTURES:
        path = os.path.join(out_dir, filename)
        extra = ""
        if filename.endswith(".xlsx"):
            write_xlsx(path, prefix, num_rows)
            with zipfile.ZipFile(path) as zf:
                xml_sz = zf.getinfo("xl/worksheets/sheet1.xml").file_size
                extra = f" (uncompressed sheet1.xml: {xml_sz / 1048576:.2f} MiB)"
        else:
            write_csv(path, prefix, num_rows, note_pad)
        print(f"{filename}: {os.path.getsize(path) / 1048576:.2f} MiB{extra}")


if __name__ == "__main__":
    main()
