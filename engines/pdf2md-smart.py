#!/home/arona/tools/markitdown/.venv/bin/python
"""pdf2md-smart: text pages -> markitdown, visual pages -> Ollama vision model, merged into one tidy .md

Usage: pdf2md-smart in.pdf [out.md] [--pages 1-5,9] [--dry-run] [--model qwen3.5:9b]
                          [--img-threshold 0.05] [--draw-threshold 25] [--dpi 80] [--force-vision] [--no-cache]

Cloud models: --model bedrock:<model id> (e.g. bedrock:amazon.nova-pro-v1:0) sends visual pages to Amazon Bedrock
instead of Ollama. Needs a Bedrock API key in $AWS_BEARER_TOKEN_BEDROCK or ~/.config/pdf2md/bedrock-api-key;
region from --region, $AWS_REGION or us-east-1. Page images and their text leave this machine.
"""
import argparse, hashlib, io, base64, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from collections import Counter
from pathlib import Path
import pymupdf
from markitdown import MarkItDown
from openai import OpenAI

ap = argparse.ArgumentParser()
ap.add_argument("pdf"); ap.add_argument("out", nargs="?")
ap.add_argument("--pages", help="e.g. 1-5,9 (1-based)")
ap.add_argument("--dry-run", action="store_true", help="only show per-page decision")
ap.add_argument("--model", default="qwen3.5:9b")
ap.add_argument("--base-url", default="http://localhost:11434/v1")
ap.add_argument("--region", default=os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or "us-east-1",
                help="AWS region for bedrock:<model>")
ap.add_argument("--img-threshold", type=float, default=0.05, help="image area / page area to count as visual")
ap.add_argument("--draw-threshold", type=int, default=25, help="vector drawing ops to count as visual")
ap.add_argument("--block-threshold", type=int, default=10, help="many short scattered text boxes = text-drawn diagram")
ap.add_argument("--dpi", type=int, default=80)
ap.add_argument("--force-vision", action="store_true")
ap.add_argument("--no-validate", action="store_true")
ap.add_argument("--no-cache", action="store_true")
a = ap.parse_args()

pdf = Path(a.pdf).expanduser()
out = Path(a.out).expanduser() if a.out else pdf.with_suffix(".smart.md")
doc = pymupdf.open(pdf)
n = len(doc)

def parse_pages(s):
    if not s: return list(range(n))
    r = []
    for part in s.split(","):
        lo, _, hi = part.partition("-")
        r += range(int(lo) - 1, int(hi or lo))
    return [p for p in r if 0 <= p < n]
pages = parse_pages(a.pages)

def analyse(page):
    area = page.rect.width * page.rect.height
    img = 0.0
    for info in page.get_image_info():
        r = pymupdf.Rect(info["bbox"]) & page.rect
        img += max(r.width, 0) * max(r.height, 0)
    return img / area, len(page.get_drawings()), len(page.get_text().strip())

def is_visual(page):
    if a.force_vision: return True, ""
    ratio, draws, chars = analyse(page)
    blocks = [b for b in page.get_text("blocks") if b[6] == 0 and b[4].strip()]
    short = sum(1 for b in blocks if len(b[4].strip()) <= 20)
    scattered = len(blocks) >= a.block_threshold and short >= 0.7 * len(blocks)
    info = f"img={ratio:.0%} drawings={draws} chars={chars} blocks={len(blocks)}"
    return (ratio >= a.img_threshold or draws >= a.draw_threshold or scattered), info

if a.dry_run:
    for p in pages:
        v, info = is_visual(doc[p])
        print(f"page {p+1:3d}: {'VISION' if v else 'text  '}  {info}")
    sys.exit()

mdconv = MarkItDown()
BEDROCK = a.model.startswith("bedrock:")
client = None if BEDROCK else OpenAI(base_url=a.base_url, api_key="ollama", timeout=600)

def bedrock_key():
    key = os.environ.get("AWS_BEARER_TOKEN_BEDROCK", "").strip()
    f = Path.home() / ".config/pdf2md/bedrock-api-key"
    if not key and f.is_file():
        key = f.read_text().strip()
    if not key:
        sys.exit("No Bedrock API key: set AWS_BEARER_TOKEN_BEDROCK or put it in ~/.config/pdf2md/bedrock-api-key")
    return key

if BEDROCK:
    BEDROCK_KEY = bedrock_key()
    print(f"Using Amazon Bedrock ({a.model[8:]}, {a.region}): visual pages are sent to AWS", file=sys.stderr)

def bedrock_converse(text, png):
    """Bedrock Converse API with an API key (bearer token); retries when throttled."""
    url = f"https://bedrock-runtime.{a.region}.amazonaws.com/model/{urllib.parse.quote(a.model[8:], safe='')}/converse"
    body = json.dumps({"messages": [{"role": "user", "content": [
        {"image": {"format": "png", "source": {"bytes": base64.b64encode(png).decode()}}}, {"text": text}]}],
        "inferenceConfig": {"temperature": 0.1, "maxTokens": 5000}}).encode()
    for attempt in range(5):
        req = urllib.request.Request(url, data=body, method="POST", headers={
            "content-type": "application/json", "authorization": "Bearer " + BEDROCK_KEY})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                out = json.load(r)
            return "".join(c.get("text", "") for c in out["output"]["message"]["content"])
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors="replace")[:300]
            if e.code in (429, 503) and attempt < 4:
                time.sleep(2 ** attempt * 3); continue
            raise RuntimeError(f"Bedrock HTTP {e.code}: {msg}") from None

def text_md(i):
    one = pymupdf.open(); one.insert_pdf(doc, from_page=i, to_page=i)
    return mdconv.convert_stream(io.BytesIO(one.tobytes()), file_extension=".pdf").text_content.strip()

PROMPT = """You convert one slide of a document into Markdown. Output ONLY the Markdown of the slide content.
Rules:
- Transcribe all visible text exactly, in its original language. '## ' for the slide title, '- ' for bullets (indent for sub-bullets).
- NEVER write meta-commentary such as "The image shows/illustrates" or "On the right side". Describe content, not the layout of the picture.
- Diagrams, charts, photos and screenshots: add ONE short line each, formatted '> **Figure:** <what it depicts / what it communicates>'. Keep labels that are inside the figure.
- If the slide is a diagram made of labelled groups or items (e.g. Group A: Fact 1, Fact 2), reproduce the grouping as a nested list or a Markdown table.
- Decorative images (logos, clip art, cartoons that carry no information) get NO description.
- Tables become Markdown tables. Do not invent content.
{hint}"""

cache = Path.home() / ".cache/pdf2md-smart" / (hashlib.sha1(pdf.read_bytes()).hexdigest()[:16] + "-" + a.model.replace(":", "_").replace("/", "_") + "-" + hashlib.sha1(PROMPT.encode()).hexdigest()[:6])
cache.mkdir(parents=True, exist_ok=True)

def vision_md(i, text_hint):
    png = doc[i].get_pixmap(dpi=a.dpi).tobytes("png")
    hint = f"\nThe PDF text layer for this page (use it for exact wording, it may be incomplete):\n{text_hint}" if text_hint else ""
    if BEDROCK:
        return clean_answer(bedrock_converse(PROMPT.format(hint=hint), png))
    b64 = base64.b64encode(png).decode()
    # reasoning_effort="none" turns thinking off (qwen3.5:9b: ~7s instead of ~4min per page); other models ignore it
    r = client.chat.completions.create(model=a.model, temperature=0.1, reasoning_effort="none", messages=[{"role": "user", "content": [
        {"type": "text", "text": PROMPT.format(hint=hint)},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64," + b64}}]}])
    return clean_answer(r.choices[0].message.content)

def clean_answer(t):
    t = (t or "").strip()
    if not t:
        raise RuntimeError("empty answer from the model")
    t = re.sub(r"^```(?:markdown)?\n|\n```$", "", t)
    return t

results = {}
t0 = time.time()
for k, i in enumerate(pages, 1):
    f = cache / f"p{i+1}.md"
    visual, info = is_visual(doc[i])
    kind = "vision" if visual else "text"
    if f.exists() and not a.no_cache and f.read_text().startswith(f"<!--{kind}-->"):
        results[i] = (kind, f.read_text().split("\n", 1)[1]); print(f"[{k}/{len(pages)}] p{i+1} {kind} (cached)", file=sys.stderr); continue
    s = time.time()
    try:
        body = vision_md(i, text_md(i)) if visual else text_md(i)
    except Exception as e:
        print(f"  vision failed on p{i+1} ({e}); falling back to text", file=sys.stderr)
        kind, body = "text", text_md(i)
    f.write_text(f"<!--{kind}-->\n{body}")
    results[i] = (kind, body)
    print(f"[{k}/{len(pages)}] p{i+1} {kind} {info} {time.time()-s:.0f}s", file=sys.stderr)

# --- merge & tidy ---------------------------------------------------------
BUL = re.compile(r"^\s*[•●▪◦·]\s+(.*)")
def norm(x): return re.sub(r"^[#>\s*-]+", "", x.strip()).strip("* ")
allines = Counter()
for _, (_, b) in results.items():
    for l in {norm(x) for x in b.replace("\t", " ").splitlines() if x.strip() and len(x.strip()) < 80}:
        allines[l] += 1
need = max(4, int(0.3 * len(pages)))
boiler = {l for l, c in allines.items() if c >= need}

def tidy(kind, body):
    lines = [l.replace("\t", " ").rstrip() for l in body.splitlines() if norm(l) not in boiler]
    txt = "\n".join(lines)
    if kind == "vision":
        txt = re.sub(r"(?m)^\s*```[a-z]*\s*$\n?", "", txt)   # model sometimes opens a code fence and never closes it
        txt = re.sub(r"(?m)^# ", "## ", txt)           # one heading level for all slides
        txt = re.sub(r"(?m)^(>\s*)+>", ">", txt)        # flatten nested blockquotes
        txt = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", txt)        # images: the model cannot know real URLs, it invents them
        txt = "\n".join(l for l in txt.splitlines() if not (l.strip().startswith("|") and not re.sub(r"[|\s:-]", "", l)  and "---" not in l))  # table rows left empty
        keep = []
        for l in txt.splitlines():                       # 'Figure' lines that only contain footer text
            m = re.match(r">\s*\*\*Figure:\*\*\s*(.*)", l)
            if m:
                rest = m.group(1)
                for b in sorted(boiler, key=len, reverse=True): rest = rest.replace(b, "")
                if len(re.sub(r"\W", "", rest)) < 3: continue
            keep.append(l)
        txt = "\n".join(keep)
        txt = re.sub(r"(?m)^(> .*)\n(?=\S)(?!> )", r"\1\n\n", txt)   # blank line after a figure line
        txt = re.sub(r"(?m)^(> \*\*Figure:\*\*.*)\n(?=> \*\*Figure:)", r"\1\n\n", txt)  # one blockquote per figure
    txt = re.sub(r"\n{3,}", "\n\n", txt).strip()
    if kind == "text":
        paras = txt.split("\n\n")
        first = paras[0].splitlines() if paras else []
        if first and len(first) <= 2 and sum(map(len, first)) < 90 and not BUL.match(first[0]) and not first[0].startswith("#"):
            paras[0] = "## " + " ".join(first)
        res = []
        for l in "\n\n".join(paras).splitlines():
            m = BUL.match(l)
            if m: res.append("- " + m.group(1))
            elif res and res[-1].startswith("- ") and l.strip(): res[-1] += " " + l.strip()
            else: res.append(l)
        txt = "\n".join(res)
    return txt.strip()

def add_source_urls(i, md):
    """URLs present in the PDF text of this page but lost in the Markdown are appended."""
    lost = [u.rstrip(".,)") for u in re.findall(r"https?://\S+", doc[i].get_text()) if u.rstrip(".,)") not in md]
    return md + "".join(f"\n\nSource: <{u}>" for u in dict.fromkeys(lost)) if lost else md

tidied = {i: add_source_urls(i, tidy(*results[i])) for i in pages}
parts = [f"<!-- page {i+1} -->\n" + t for i in pages if (t := tidied[i])]
out.write_text("\n\n---\n\n".join(parts) + "\n", encoding="utf-8")
nv = sum(1 for k, _ in results.values() if k == "vision")
print(f"Saved: {out}  ({len(pages)} pages, {nv} via vision, {time.time()-t0:.0f}s)")

# --- validation -------------------------------------------------------------
def words(t): return {w for w in re.findall(r"[^\W\d_]{3,}|\d{2,}", t.lower())}
if not a.no_validate:
    boiler_words = words(" ".join(boiler))
    issues = []
    for i in pages:
        md, kind = tidied[i], results[i][0]
        pdf_words = words(doc[i].get_text()) - boiler_words
        miss = sorted(pdf_words - words(md))
        ratio = len(miss) / len(pdf_words) if pdf_words else 0
        p = []
        if len(pdf_words) >= 5 and ratio > 0.25:
            p.append(f"{len(miss)}/{len(pdf_words)} words from the PDF text are missing: {', '.join(miss[:8])}{'...' if len(miss) > 8 else ''}")
        if len(md) < 20 and len(pdf_words) >= 3: p.append("page is (almost) empty in the Markdown")
        if md.count("```") % 2: p.append("unclosed code fence")
        if re.search(r"\]\((#|)\)", md): p.append("image/link with empty target")
        for tb in re.findall(r"(?:^\|.*\|\n?)+", md, re.M):
            cols = {r.count("|") for r in tb.strip().splitlines()}
            if len(cols) > 1: p.append("table rows have different column counts"); break
        if kind == "text" and any(w in md for w in ("(cid:",)): p.append("(cid:...) font-encoding garbage")
        if p: issues.append((i + 1, kind, p))
    rep = out.with_suffix(".validation.txt")
    lines = [f"Validation: {len(issues)} of {len(pages)} pages flagged"] + [f"- p{n} [{k}]: " + "; ".join(p) for n, k, p in issues]
    rep.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines)); print(f"Report: {rep}")
