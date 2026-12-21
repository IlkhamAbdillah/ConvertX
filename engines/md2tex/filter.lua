-- Second step of Markdown → LaTeX (src/render.ts markdownToLatex): the HTML page of the preview,
-- read back by pandoc, keeps what its inline styles meant and what the preview shows.

local function style(el)
  return ((el.attributes and el.attributes.style) or ""):lower():gsub("%s+", "")
end

local function latex(text)
  return pandoc.RawBlock("latex", text)
end

-- font-size in px (the preview's body is 16px) → a LaTeX size command
local function size_command(px)
  if px >= 32 then return "\\huge" end
  if px >= 26 then return "\\LARGE" end
  if px >= 21 then return "\\Large" end
  if px >= 18 then return "\\large" end
  if px <= 13 then return "\\small" end
  return "\\normalsize"
end

-- <h3 style="font-size:35px"> is a styled title, not a section: show it at that size
function Header(el)
  local px = tonumber(style(el):match("font%-size:(%d+)px"))
  if not px then return nil end
  local content = pandoc.Inlines({ pandoc.RawInline("latex", "{" .. size_command(px) .. "\\bfseries\\color{mdheading} ") })
  content:extend(el.content)
  content:insert(pandoc.RawInline("latex", "\\par}"))
  return pandoc.Plain(content)
end

function Div(el)
  local s = style(el)
  local blocks = pandoc.List(el.content)
  if s:match("text%-align:center") then
    blocks:insert(1, latex("\\begin{center}"))
    blocks:insert(latex("\\end{center}"))
  end
  if s:match("page%-break%-before:always") or s:match("break%-before:page") then
    blocks:insert(1, latex("\\clearpage"))
  end
  if s:match("page%-break%-after:always") or s:match("break%-after:page") then
    blocks:insert(latex("\\clearpage"))
  end
  return blocks
end

-- code blocks without a language get the same grey box as highlighted ones (Shaded)
function CodeBlock(el)
  if #el.classes > 0 then return nil end
  return { latex("\\begin{mdcode}"), el, latex("\\end{mdcode}") }
end

-- math of the HTML page (pandoc --mathjax: <span class="math inline">\(...\)</span>)
function Span(el)
  if not el.classes:includes("math") then return nil end
  local text = pandoc.utils.stringify(el)
  if el.classes:includes("display") then
    return pandoc.Math("DisplayMath", (text:gsub("^%s*\\%[", ""):gsub("\\%]%s*$", "")))
  end
  return pandoc.Math("InlineMath", (text:gsub("^%s*\\%(", ""):gsub("\\%)%s*$", "")))
end

-- task lists ("[x] done", "[ ] open" at the start of an item) as boxes
local DONE = pandoc.RawInline("latex", "$\\boxtimes$")
local OPEN = pandoc.RawInline("latex", "$\\square$")

local function task_box(block)
  if block.t ~= "Plain" and block.t ~= "Para" then return end
  local c = block.content
  if c[1] and c[1].t == "Str" and (c[1].text == "[x]" or c[1].text == "[X]") then
    c[1] = DONE
  elseif #c >= 3 and c[1].t == "Str" and c[1].text == "[" and c[2].t == "Space"
    and c[3].t == "Str" and c[3].text == "]" then
    c:remove(1); c:remove(1); c[1] = OPEN
  elseif c[1] and c[1].t == "Str" and (c[1].text == "☒" or c[1].text == "☐") then
    c[1] = c[1].text == "☒" and DONE or OPEN
  end
end

function BulletList(el)
  for _, item in ipairs(el.content) do
    if item[1] then task_box(item[1]) end
  end
  return el
end

-- tables with a grid and a grey header row, like the preview
local ALIGN = { AlignLeft = "l", AlignRight = "r", AlignCenter = "c", AlignDefault = "l" }

local function cell_latex(blocks)
  return pandoc.write(pandoc.Pandoc(blocks), "latex"):gsub("%s+$", ""):gsub("\n\n+", " \\newline ")
end

function Table(el)
  local simple = pandoc.utils.to_simple_table(el)
  local ncols = #simple.aligns
  if ncols == 0 then return nil end
  -- long text wraps in columns sharing the line width; short text keeps its natural width
  local longest = 0
  for _, row in ipairs(simple.rows) do
    for _, cell in ipairs(row) do
      longest = math.max(longest, #pandoc.utils.stringify(cell))
    end
  end
  local cols = {}
  for i, align in ipairs(simple.aligns) do
    if longest > 60 then
      cols[i] = string.format(">{\\raggedright\\arraybackslash}p{\\dimexpr%.3f\\linewidth-2\\tabcolsep\\relax}", 1 / ncols)
    else
      cols[i] = ALIGN[tostring(align)] or "l"
    end
  end
  local lines = { "\\begin{mdtable}{|" .. table.concat(cols, "|") .. "|}", "\\hline" }
  local has_header = false
  for _, cell in ipairs(simple.headers) do
    if #cell > 0 then has_header = true end
  end
  if has_header then
    local cells = {}
    for i, cell in ipairs(simple.headers) do cells[i] = "\\textbf{" .. cell_latex(cell) .. "}" end
    table.insert(lines, "\\rowcolor{mdcodebg}" .. table.concat(cells, " & ") .. " \\\\ \\hline")
    table.insert(lines, "\\endhead")
  end
  for _, row in ipairs(simple.rows) do
    local cells = {}
    for i, cell in ipairs(row) do cells[i] = cell_latex(cell) end
    table.insert(lines, table.concat(cells, " & ") .. " \\\\ \\hline")
  end
  table.insert(lines, "\\end{mdtable}")
  local blocks = { latex(table.concat(lines, "\n")) }
  if #simple.caption > 0 then
    table.insert(blocks, 1, pandoc.Plain(simple.caption))
  end
  return blocks
end
