#!/usr/bin/env python3
"""pdf2slides: PDF -> PPTX/ODP through LibreOffice Impress, with the fonts embedded.

Usage: pdf2slides.py in.pdf out.pptx|out.odp profile-dir

Opens the PDF with Impress' PDF import (one slide per page, text as text boxes), turns on
"embed fonts" and saves. Fonts are embedded only when their files are installed (in ConvertX:
the Windows font folders, mounted into the container); PDFs carry only subsets of their fonts,
which are not enough. Prints one line per font used by the text:

  EMBEDDED <family>   the presentation carries the font
  MISSING <family>    not installed here, so not embedded: install it on Windows
"""
import re
import subprocess
import sys
import time
import uuid
import zipfile

import uno
from com.sun.star.beans import PropertyValue

FILTERS = {"pptx": "Impress Office Open XML", "odp": "impress8"}


def prop(name, value):
    p = PropertyValue()
    p.Name, p.Value = name, value
    return p


def key(family):
    """Font names compared without case, spaces, hyphens and underscores."""
    return re.sub(r"[\s_-]+", "", family).lower()


def installed_families():
    out = subprocess.run(["fc-list", ":", "family"], capture_output=True, text=True).stdout
    return {key(f) for line in out.splitlines() for f in line.split(",") if f.strip()}


def used_and_embedded(path, fmt):
    """Families of the fonts the text runs use, and families embedded in the file."""
    z = zipfile.ZipFile(path)
    if fmt == "pptx":
        used = set()
        for name in z.namelist():
            if re.fullmatch(r"ppt/slides/slide\d+\.xml", name):
                for run in re.findall(r"<a:r>(.*?)</a:r>", z.read(name).decode(), re.S):
                    m = re.search(r'<a:latin typeface="([^"]+)"', run)
                    if m and re.search(r"<a:t>[^<]*\S[^<]*</a:t>", run):
                        used.add(m.group(1))
        pres = z.read("ppt/presentation.xml").decode()
        # LibreOffice also lists fonts it could not find, without font data (no r:id)
        embedded = set(re.findall(
            r'<p:embeddedFont><p:font typeface="([^"]+)"[^>]*/><p:(?:regular|bold|italic|boldItalic) r:id=',
            pres))
    else:
        content = z.read("content.xml").decode()
        # fonts the slides' text styles name; embedded ones have a font-face-uri into Fonts/
        used = set(re.findall(r'style:font-name="([^"]+)"', content))
        embedded = set(re.findall(
            r'<style:font-face style:name="([^"]+)"[^>]*><svg:font-face-src><svg:font-face-uri',
            content))
    return used, embedded


def convert(src, dst, profile):
    fmt = dst.rsplit(".", 1)[-1]
    pipe = f"convertx-{uuid.uuid4().hex}"
    office = subprocess.Popen([
        "soffice", "--headless", "--invisible", "--norestore", "--nologo",
        f"-env:UserInstallation={uno.systemPathToFileUrl(profile)}",
        f"--accept=pipe,name={pipe};urp;",
    ])
    try:
        local = uno.getComponentContext()
        resolver = local.ServiceManager.createInstanceWithContext(
            "com.sun.star.bridge.UnoUrlResolver", local)
        ctx = None
        for _ in range(240):  # the first start creates the profile: allow up to a minute
            try:
                ctx = resolver.resolve(f"uno:pipe,name={pipe};urp;StarOffice.ComponentContext")
                break
            except Exception:
                if office.poll() is not None:
                    sys.exit(f"LibreOffice exited with code {office.returncode}")
                time.sleep(0.25)
        if ctx is None:
            sys.exit("LibreOffice did not start")

        desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
        doc = desktop.loadComponentFromURL(
            uno.systemPathToFileUrl(src), "_blank", 0,
            (prop("Hidden", True), prop("FilterName", "impress_pdf_import")))
        if doc is None:
            sys.exit("LibreOffice could not open the PDF")
        try:
            settings = doc.createInstance("com.sun.star.document.Settings")
            info = settings.getPropertySetInfo()
            for name in ("EmbedFonts", "EmbedOnlyUsedFonts", "EmbedLatinScriptFonts",
                         "EmbedAsianScriptFonts", "EmbedComplexScriptFonts"):
                if info.hasPropertyByName(name):
                    settings.setPropertyValue(name, True)
            doc.storeToURL(uno.systemPathToFileUrl(dst), (prop("FilterName", FILTERS[fmt]),))
        finally:
            doc.close(True)
        try:
            desktop.terminate()
        except Exception:
            pass  # the connection drops while LibreOffice quits
        office.wait(timeout=30)
    finally:
        if office.poll() is None:
            office.kill()

    used, embedded = used_and_embedded(dst, fmt)
    installed = installed_families()
    embedded_keys = {key(f) for f in embedded}
    for family in sorted(used):
        if key(family) in embedded_keys:
            print(f"EMBEDDED {family}")
        elif key(family) not in installed:
            print(f"MISSING {family}")
        # else: installed but not embedded (LibreOffice skips fonts every PC has, like Arial)


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[2].rsplit(".", 1)[-1] not in FILTERS:
        sys.exit(__doc__)
    convert(*sys.argv[1:])
