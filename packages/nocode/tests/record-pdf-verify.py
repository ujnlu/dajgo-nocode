"""Read real integration artifacts: python record-pdf-verify.py OUTPUT_DIR.

Requires pypdf/pdfplumber. This is local engineering verification, not scoring.
"""
import re
import sys
import unicodedata
from pathlib import Path

import pdfplumber
from pypdf import PdfReader


def canonical(text):
    return re.sub(r"[\s\b\v]+", "", unicodedata.normalize("NFC", text))


root = Path(sys.argv[1])
expected_files = sorted(root.glob("*.expected.txt"))
assert len(expected_files) == 6, "Generate all six vector/font fixtures first"
for expected_file in expected_files:
    name = expected_file.name.removesuffix(".expected.txt")
    source = root / f"{name}.pdf"
    reader = PdfReader(source)
    actual = "".join(page.extract_text() or "" for page in reader.pages)
    assert canonical(actual) == canonical(expected_file.read_text()), f"Content differs: {name}"
    with pdfplumber.open(source) as pdf:
        for page in pdf.pages:
            lines = {}
            for char in page.chars:
                if not char["text"].strip():
                    continue
                assert char["x0"] >= 53.9 and char["x1"] <= page.width - 53.9, (name, "horizontal overflow", char)
                assert char["top"] >= 53.9 and char["bottom"] <= page.height - 53.9, (name, "vertical overflow", char)
                baseline = round(char["matrix"][5], 2)
                bounds = lines.setdefault(baseline, [char["top"], char["bottom"]])
                bounds[0] = min(bounds[0], char["top"])
                bounds[1] = max(bounds[1], char["bottom"])
            ordered = sorted(lines.values())
            for previous, following in zip(ordered, ordered[1:]):
                assert following[0] >= previous[1], (name, "overlapping rows", previous, following)
    print(f"{name}: all content preserved in order; {len(reader.pages)} pages; glyph bounds and line separation pass")

for name in ["unicode-short", "unicode-long"]:
    reader = PdfReader(root / f"{name}.pdf")
    assert len(reader.pages) == 1 if name.endswith("short") else len(reader.pages) > 1
    for page in reader.pages:
        assert len(page.images) == 1, "One fixed-size canvas per PDF page"
        image = page.images[0].image
        assert image.width == 1240 and image.height == 1754, image.size
    print(f"{name}: {len(reader.pages)} pages; one 1240 × 1754 image on every page (visual review also required)")
