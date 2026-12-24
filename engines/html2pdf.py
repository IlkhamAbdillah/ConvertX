#!/usr/bin/env python3
"""Prints an HTML file to PDF with Qt WebEngine (Chromium), the way the browser shows it.

Used by the "rendered" converter (src/converters/rendered.ts): Markdown is rendered by pandoc to the
same HTML page the preview shows, then printed here, so the PDF looks like the preview.
Also prints Word HTML (.doc files saved by Word as a web page, src/converters/wordHtml.ts). A page
size and margins set in the page's CSS (@page) win over the A4 / 18 mm used here.
Qt WebEngine and its Python bindings come with calibre's packages in the image.

Usage: html2pdf.py <input.html> <output.pdf>
JavaScript is off; the page cannot load other files or anything from the network.
"""

import os
import sys

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", "--no-sandbox")

from PyQt6.QtCore import QMarginsF, QTimer, QUrl  # noqa: E402
from PyQt6.QtGui import QPageLayout, QPageSize  # noqa: E402
from PyQt6.QtWidgets import QApplication  # noqa: E402
from PyQt6.QtWebEngineCore import QWebEnginePage, QWebEngineSettings  # noqa: E402

TIMEOUT_MS = 120_000


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    source, target = (os.path.abspath(p) for p in sys.argv[1:])

    app = QApplication([sys.argv[0]])
    page = QWebEnginePage()
    settings = page.settings()
    settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptEnabled, False)
    settings.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, False)
    # the page itself loads, but raw HTML in the Markdown cannot pull other local files in
    settings.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessFileUrls, False)
    settings.setAttribute(QWebEngineSettings.WebAttribute.PrintElementBackgrounds, True)

    result = {"code": 1}

    def finished(path: str, ok: bool) -> None:
        if ok and os.path.getsize(path) > 0:
            os.chmod(path, 0o644)  # Chromium writes it readable by the owner only
            result["code"] = 0
        else:
            print("ERROR printing to PDF failed", file=sys.stderr)
        app.quit()

    def loaded(ok: bool) -> None:
        if not ok:
            print(f"ERROR could not load {source}", file=sys.stderr)
            app.quit()
            return
        layout = QPageLayout(
            QPageSize(QPageSize.PageSizeId.A4),
            QPageLayout.Orientation.Portrait,
            QMarginsF(18, 18, 18, 18),
            QPageLayout.Unit.Millimeter,
        )
        page.printToPdf(target, layout)

    def timeout() -> None:
        print("ERROR timed out", file=sys.stderr)
        app.quit()

    page.pdfPrintingFinished.connect(finished)
    page.loadFinished.connect(loaded)
    QTimer.singleShot(TIMEOUT_MS, timeout)
    page.load(QUrl.fromLocalFile(source))
    app.exec()
    return result["code"]


if __name__ == "__main__":
    sys.exit(main())
