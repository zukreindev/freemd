use std::fmt::{self, Write};
use std::sync::{LazyLock, Mutex};

use base64::prelude::{BASE64_STANDARD, Engine};
use comrak::adapters::{HeadingAdapter, HeadingMeta};
use comrak::nodes::NodeValue;
use comrak::options::Plugins;
use comrak::{Anchorizer, Arena, Node, Options, format_html_with_plugins, parse_document};
use syntect::parsing::{ParseState, Scope, ScopeStack, SyntaxReference, SyntaxSet};
use syntect::util::LinesWithEndings;

use super::{ExportOptions, HtmlOptions, Margins, PdfOptions, TextWidth, clamp, paper_mm};
use crate::access::check_link;

macro_rules! fonts {
    ($($name:literal),* $(,)?) => {
        [$((
            $name,
            include_bytes!(concat!("../../../app/assets/fonts/", $name)).as_slice(),
        )),*]
    };
}

const FONTS: [(&str, &[u8]); 8] = fonts![
    "schibsted-grotesk-latin-ext-wght-normal.woff2",
    "schibsted-grotesk-latin-wght-normal.woff2",
    "schibsted-grotesk-latin-ext-wght-italic.woff2",
    "schibsted-grotesk-latin-wght-italic.woff2",
    "jetbrains-mono-latin-ext-400-normal.woff2",
    "jetbrains-mono-latin-400-normal.woff2",
    "jetbrains-mono-latin-ext-500-normal.woff2",
    "jetbrains-mono-latin-500-normal.woff2",
];
const CSP: &str = "default-src 'none'; style-src 'unsafe-inline'; font-src data:";

// takes the place of `&` while parsing, so that entities stay as they are written
const AMPERSAND: char = '\u{FDD0}';
const AMPERSAND_IN_URL: &str = "%EF%B7%90";

const LONG_WORD: usize = 20;
const FENCE: &str = "---";

static STYLE: LazyLock<String> = LazyLock::new(|| {
    let css = concat!(
        include_str!("../../../app/assets/css/tokens.css"),
        include_str!("../../../app/assets/css/document.css"),
    );

    FONTS.iter().fold(css.to_owned(), |css, (name, bytes)| {
        let data = BASE64_STANDARD.encode(bytes);

        css.replace(
            &format!("../fonts/{name}"),
            &format!("data:font/woff2;base64,{data}"),
        )
    })
});

// names the editor knows and the syntax set does not
const LANGUAGE_NAMES: [(&str, &str); 17] = [
    ("cjs", "js"),
    ("csharp", "cs"),
    ("fortran", "f90"),
    ("fs", "f#"),
    ("fsharp", "f#"),
    ("json5", "json"),
    ("jsx", "tsx"),
    ("ksh", "sh"),
    ("mjs", "js"),
    ("mysql", "sql"),
    ("node", "js"),
    ("objc", "objective-c"),
    ("plsql", "sql"),
    ("postgresql", "sql"),
    ("scheme", "scm"),
    ("shell", "sh"),
    ("sqlite", "sql"),
];

// the innermost scope found here decides, a scope without a color hides the ones around it
static COLORS: LazyLock<Vec<(Scope, &str)>> = LazyLock::new(|| {
    [
        ("comment", "comment"),
        ("meta.mapping.key.json", "key"),
        ("meta.interpolation", ""),
        ("constant.character.escape", ""),
        ("entity", ""),
        ("string.regexp", ""),
        ("string.unquoted", ""),
        ("string", "string"),
        ("keyword.operator", "word"),
        ("keyword", "keyword"),
        ("storage.modifier.lifetime", ""),
        ("storage", "word"),
        ("constant.language.boolean", ""),
        ("constant.language", "keyword"),
        ("variable.language", "keyword"),
    ]
    .into_iter()
    .filter_map(|(prefix, color)| Some((Scope::new(prefix).ok()?, color)))
    .collect()
});

static SYNTAXES: LazyLock<SyntaxSet> = LazyLock::new(two_face::syntax::extra_newlines);

pub fn render(text: &str, title: &str, options: &ExportOptions) -> String {
    let title = escape(title);
    let style = &*STYLE;
    let page = match options {
        ExportOptions::Pdf(pdf) => pdf_page(pdf, clamp(pdf.margins, options)),
        ExportOptions::Html(html) => html_page(html, clamp(html.margins, options)),
    };
    let body = body(text);

    format!(
        "<!doctype html>
<html lang=\"tr\" data-theme=\"light\">
<head>
<meta charset=\"utf-8\">
<meta name=\"viewport\" content=\"width=device-width\">
<meta http-equiv=\"Content-Security-Policy\" content=\"{CSP}\">
<title>{title}</title>
<style>
{style}{page}
</style>
</head>
<body>
<main>
{body}</main>
</body>
</html>
"
    )
}

fn pdf_page(options: &PdfOptions, margins: Margins) -> String {
    let (width, height) = paper_mm(options.paper, options.landscape);
    let margins = sides(margins, "mm");
    let size = options.font_pt.clamp(8, 16);
    let number = if options.page_numbers {
        "@bottom-center{content:counter(page)}"
    } else {
        ""
    };

    format!(
        ":root{{--text-size:{size}pt}}\
         pre{{white-space:pre-wrap;overflow:visible}}\
         @page{{size:{width}mm {height}mm;margin:{margins};{number}}}"
    )
}

fn html_page(options: &HtmlOptions, margins: Margins) -> String {
    let margins = sides(margins, "px");
    let size = options.font_px.clamp(14, 22);
    let width = match options.text_width {
        TextWidth::Narrow => "640px",
        TextWidth::Medium => "760px",
        TextWidth::Full => "none",
    };

    format!(":root{{--text-size:{size}px}}body{{padding:{margins}}}main{{max-width:{width}}}")
}

fn sides(margins: Margins, unit: &str) -> String {
    let Margins {
        top,
        right,
        bottom,
        left,
    } = margins;

    format!("{top}{unit} {right}{unit} {bottom}{unit} {left}{unit}")
}

fn body(text: &str) -> String {
    // the parser ends a line at a lone `\r`, `lines` does not
    let text = &text.replace("\r\n", "\n").replace('\r', "\n");
    let mut options = Options::default();
    options.extension.table = true;
    options.extension.tasklist = true;
    options.extension.strikethrough = true;
    options.extension.subscript = true;
    options.extension.autolink = true;
    options.extension.front_matter_delimiter = has_front_matter(text).then(|| FENCE.to_owned());
    options.render.escape = true;
    // the editor does not join the lines of a paragraph either
    options.render.hardbreaks = true;

    let source = text.replace('&', AMPERSAND.encode_utf8(&mut [0; 4]));
    let lines: Vec<&str> = source.lines().collect();
    let arena = Arena::new();
    let root = parse_document(&arena, &source, &options);

    for node in root.descendants().collect::<Vec<_>>() {
        adapt(&arena, node, &lines);
    }
    for cell in root.descendants().filter(|node| has_long_word(node)) {
        wrap(&arena, cell, "long");
    }

    let headings = Headings(Mutex::default());
    let mut plugins = Plugins::default();
    plugins.render.heading_adapter = Some(&headings);

    fmt::from_fn(|output| format_html_with_plugins(root, &options, output, &plugins))
        .to_string()
        .replace(AMPERSAND, "&amp;")
        .replace(AMPERSAND_IN_URL, "&amp;")
}

// a rule at the top looks the same, but no `key: value` lines follow it
fn has_front_matter(text: &str) -> bool {
    let mut lines = text.lines();
    let is_open = lines.next() == Some(FENCE);
    let yaml: Vec<&str> = lines.take_while(|line| line.trim_end() != FENCE).collect();
    let mut keys = yaml
        .iter()
        .filter(|line| !line.is_empty() && !line.starts_with([' ', '\t', '-', '#']))
        .peekable();

    is_open
        && yaml.first().is_some_and(|line| !line.trim().is_empty())
        && keys.peek().is_some()
        && keys.all(|line| line.ends_with(':') || line.contains(": "))
}

fn adapt<'a>(arena: &'a Arena<'a>, node: Node<'a>, lines: &[&str]) {
    let add = |value: NodeValue| arena.alloc(value.into());
    let add_lines = |text: &str, place: &dyn Fn(Node<'a>)| {
        for (index, line) in text.lines().enumerate() {
            if index > 0 {
                place(add(NodeValue::LineBreak));
            }
            place(add(NodeValue::Text(line.to_owned().into())));
        }
    };
    let value = node.data().value.clone();

    match value {
        NodeValue::Image(_) => {
            add_lines(&source_of(node, lines), &|line| node.insert_before(line));
            node.detach();
        }
        NodeValue::HtmlInline(html) if html.contains('\n') => {
            add_lines(&html, &|line| node.insert_before(line));
            node.detach();
        }
        // the editor strikes through with two tildes only
        NodeValue::Subscript => {
            node.insert_before(add(NodeValue::Text("~".into())));
            node.insert_after(add(NodeValue::Text("~".into())));
            unwrap(node);
        }
        NodeValue::Link(link) if !link.url.starts_with('#') && check_link(&link.url).is_err() => {
            unwrap(node);
        }
        NodeValue::TaskItem(task) if task.symbol.is_some() => {
            if let Some(text) = node.first_child() {
                wrap(arena, text, "done");
            }
        }
        NodeValue::HtmlBlock(html) => {
            node.data_mut().value = NodeValue::Paragraph;
            add_lines(&html.literal, &|line| node.append(line));
        }
        NodeValue::CodeBlock(code) => {
            let language = code.info.split_whitespace().next().unwrap_or_default();
            let code = highlight(&code.literal.replace(AMPERSAND, "&"), language);
            node.data_mut().value = NodeValue::Raw(format!("<pre><code>{code}</code></pre>\n"));
        }
        _ => {}
    }
}

// a column is as wide as its longest word, long ones would push the others off the page
fn has_long_word(node: Node<'_>) -> bool {
    matches!(node.data().value, NodeValue::TableCell)
        && node.descendants().any(|child| match &child.data().value {
            NodeValue::Text(text) => is_long(text),
            NodeValue::Code(code) => is_long(&code.literal),
            _ => false,
        })
}

fn is_long(text: &str) -> bool {
    text.split_whitespace()
        .any(|word| word.chars().count() > LONG_WORD)
}

fn wrap<'a>(arena: &'a Arena<'a>, node: Node<'a>, class: &str) {
    let add = |html: String| arena.alloc(NodeValue::Raw(html).into());

    node.prepend(add(format!("<span class=\"{class}\">")));
    node.append(add("</span>".to_owned()));
}

fn unwrap(node: Node<'_>) {
    while let Some(child) = node.first_child() {
        node.insert_before(child);
    }
    node.detach();
}

fn source_of(node: Node<'_>, lines: &[&str]) -> String {
    let position = node.data().sourcepos;
    let (start, end) = (position.start, position.end);
    let first = &lines[start.line - 1][start.column - 1..];

    if start.line == end.line {
        return first[..=end.column - start.column].to_owned();
    }

    let between = &lines[start.line..end.line - 1];
    let last = &lines[end.line - 1][..end.column];
    let rest = between.iter().chain([&last]);

    // the marks of a quote around the image are not part of it
    rest.fold(first.to_owned(), |source, line| {
        source + "\n" + line.trim_start_matches([' ', '\t', '>'])
    })
}

struct Headings(Mutex<Anchorizer>);

impl HeadingAdapter for Headings {
    fn enter(&self, output: &mut dyn Write, heading: &HeadingMeta) -> fmt::Result {
        let id = self
            .0
            .lock()
            .map_err(|_| fmt::Error)?
            .anchorize(&heading.content);

        write!(output, "<h{} id=\"{id}\">", heading.level)
    }

    fn exit(&self, output: &mut dyn Write, heading: &HeadingMeta) -> fmt::Result {
        writeln!(output, "</h{}>", heading.level)
    }
}

fn escape(text: &str) -> String {
    fmt::from_fn(|output| comrak::html::escape(output, text)).to_string()
}

fn highlight(code: &str, language: &str) -> String {
    let mut html = String::new();
    let mut open = None;

    for (color, text) in color_pieces(code, language) {
        if color != open {
            html += if open.is_some() { "</span>" } else { "" };
            html += &color.map_or_else(String::new, |name| format!("<span class=\"{name}\">"));
            open = color;
        }
        html += &escape(text);
    }

    html + if open.is_some() { "</span>" } else { "" }
}

fn color_pieces<'c>(code: &'c str, language: &str) -> Vec<(Option<&'static str>, &'c str)> {
    let Some(syntax) = find_syntax(language) else {
        return vec![(None, code)];
    };
    let mut state = ParseState::new(syntax);
    let mut scopes = ScopeStack::new();
    let mut pieces = Vec::new();

    for line in LinesWithEndings::from(code) {
        let mut start = 0;

        for (end, change) in state.parse_line(line, &SYNTAXES).unwrap_or_default() {
            pieces.push((color_of(&scopes, &line[start..end]), &line[start..end]));
            // a grammar that closes too much only costs colors
            let _ = scopes.apply(&change);
            start = end;
        }
        pieces.push((color_of(&scopes, &line[start..]), &line[start..]));
    }

    pieces.retain(|(_, text)| !text.is_empty());
    pieces
}

fn find_syntax(language: &str) -> Option<&'static SyntaxReference> {
    let language = language.to_lowercase();
    let token = LANGUAGE_NAMES
        .iter()
        .find(|(name, _)| *name == language)
        .map_or(language.as_str(), |(_, token)| token);

    SYNTAXES.find_syntax_by_token(token)
}

fn color_of(scopes: &ScopeStack, text: &str) -> Option<&'static str> {
    let mut colors = scopes.as_slice().iter().rev().filter_map(|scope| {
        let (_, color) = COLORS.iter().find(|(name, _)| name.is_prefix_of(*scope))?;

        Some(*color)
    });

    match colors.next()? {
        "" | "key" => None,
        "word" => text.starts_with(char::is_alphabetic).then_some("keyword"),
        "string" if colors.any(|color| color == "key") => None,
        color => Some(color),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn options(raw: Value) -> ExportOptions {
        serde_json::from_value(raw).unwrap()
    }

    fn html(raw: Value) -> String {
        render("a", "a", &options(raw))
    }

    fn body(text: &str) -> String {
        let html = render(text, "a", &options(json!({ "format": "html" })));
        let (_, body) = html.split_once("<main>").unwrap();

        body.split_once("</main>").unwrap().0.trim().to_owned()
    }

    #[test]
    fn renders_gfm() {
        let html =
            body("| a | b |\n|---|--:|\n| c | d |\n\n- [x] e\n- [ ] f\n\n~~x~~\n\nwww.a.com");
        for part in [
            "<table>",
            "<th>a</th>",
            "<td align=\"right\">d</td>",
            "<li><input type=\"checkbox\" checked=\"\" disabled=\"\" /> <span class=\"done\">e</span>",
            "<li><input type=\"checkbox\" disabled=\"\" /> f</li>",
            "<del>x</del>",
            "<a href=\"http://www.a.com\">www.a.com</a>",
        ] {
            assert!(html.contains(part), "{part}: {html}");
        }
    }

    #[test]
    fn single_tilde_is_text() {
        assert_eq!(body("5~10 dk, 20~30 gr"), "<p>5~10 dk, 20~30 gr</p>");
        assert_eq!(body("~*a*~"), "<p>~<em>a</em>~</p>");
    }

    #[test]
    fn raw_html_is_text() {
        let html = body("<script>x</script>\n\na <b>c</b> <!-- d -->\n\n<!-- e\nf -->");
        assert!(
            html.contains("<p>&lt;script&gt;x&lt;/script&gt;</p>"),
            "{html}"
        );
        assert!(
            html.contains("<p>a &lt;b&gt;c&lt;/b&gt; &lt;!-- d --&gt;</p>"),
            "{html}"
        );
        assert!(html.contains("<p>&lt;!-- e<br />\nf --&gt;</p>"), "{html}");
        assert_eq!(
            body("a <!-- b\nc --> d"),
            "<p>a &lt;!-- b<br />\nc --&gt; d</p>"
        );
        assert!(!html.contains("<script"));
    }

    #[test]
    fn entities_are_text() {
        assert_eq!(
            body("&copy; &#65; a&b `&lt;`"),
            "<p>&amp;copy; &amp;#65; a&amp;b <code>&amp;lt;</code></p>"
        );
        assert_eq!(
            body("[a](http://b.c/?d=1&e=2)"),
            "<p><a href=\"http://b.c/?d=1&amp;e=2\">a</a></p>"
        );
        assert!(body("```rust\nlet a = &b;\n```").contains("</span> a = &amp;b;"));
    }

    #[test]
    fn images_stay_as_text() {
        for image in [
            "![a](b.png)",
            "![ş *c*](b.png 'd')",
            "![a][r]",
            "![r]",
            "![a](http://b.c/d.png)",
        ] {
            let definition = "\n\n[r]: b.png";
            assert_eq!(
                body(&format!("{image}{definition}")),
                format!("<p>{image}</p>")
            );
            assert_eq!(
                body(&format!("ğ [{image}](http://b.c) ğ{definition}")),
                format!("<p>ğ <a href=\"http://b.c\">{image}</a> ğ</p>")
            );
            for around in [
                "- ğ\n  - {}\n",
                "> ğ {}\n",
                "| ğ | {} |\n|---|---|\n",
                "## ğ {}",
            ] {
                let html = body(&(around.replace("{}", image) + definition));
                assert!(html.contains(image), "{html}");
                assert!(!html.contains("<img"));
            }
        }
        assert_eq!(body("![a & b](c.png)"), "<p>![a &amp; b](c.png)</p>");
        assert!(body("> ![a\n> b](c.png)").contains("<p>![a<br />\nb](c.png)</p>"));
    }

    #[test]
    fn lone_carriage_return_ends_a_line() {
        assert_eq!(body("a\r![x](y.png)"), "<p>a<br />\n![x](y.png)</p>");
        assert_eq!(body("a\rb\r\nc\r\rd"), body("a\nb\nc\n\nd"));
        assert_eq!(body("---\rtitle: a\r---\rb"), "<p>b</p>");
        assert_eq!(body("```\ra\rb\r```"), "<pre><code>a\nb\n</code></pre>");
    }

    #[test]
    fn line_breaks_inside_a_paragraph_stay() {
        for (text, html) in [
            (
                "Ali\nCad. 5\nİzmir",
                "<p>Ali<br />\nCad. 5<br />\nİzmir</p>",
            ),
            ("a  \nb\\\nc", "<p>a<br />\nb<br />\nc</p>"),
            ("> a\n> b", "<blockquote>\n<p>a<br />\nb</p>\n</blockquote>"),
            (
                "- a\n  b\n- c",
                "<ul>\n<li>a<br />\nb</li>\n<li>c</li>\n</ul>",
            ),
        ] {
            assert_eq!(body(text), html);
        }
        for text in [
            "a\n\nb",
            "- a\n- b\n\n  c\n\n1. d\n2. e",
            "- [x] a\n- [ ] b",
            "> a\n>\n> b\n\nc",
            "| a | b |\n|---|---|\n| c | d |",
            "# a\n## b\nc\n\nd\n---",
            "```\na\nb\n```\n\n    c\n    d",
        ] {
            assert!(!body(text).contains("<br"), "{text}");
        }
    }

    #[test]
    fn unsafe_links_are_inert() {
        for url in [
            "javascript:x",
            "JaVaScRiPt:x",
            "vbscript:x",
            "data:text/html,x",
            "file:///C:/x",
            "ms-settings:about",
            "not.md",
            "//a.com",
            "",
        ] {
            assert_eq!(body(&format!("[*a*](<{url}>)")), "<p><em>a</em></p>");
        }
        for url in [
            "http://a.com",
            "https://a.com/b?c#d",
            "mailto:a@b.com",
            "#d",
        ] {
            let link = format!("<p><a href=\"{url}\">a</a></p>");
            assert_eq!(body(&format!("[a]({url})")), link);
        }
    }

    #[test]
    fn long_words_may_break_in_cells() {
        let word = "https://example.com/uzun/adres";
        let cell = |text: &str| body(&format!("| a |\n|---|\n| {text} |"));

        for text in [word, &format!("`{word}`"), &format!("![a]({word})")] {
            let html = cell(text);
            assert!(html.contains("<td><span class=\"long\">"), "{html}");
        }
        for text in ["kısa bir metin, uzun değil", &format!("[a]({word})")] {
            let html = cell(text);
            assert!(!html.contains("class=\"long\""), "{html}");
        }
        assert!(!body(word).contains("class=\"long\""));
    }

    #[test]
    fn headings_are_link_targets() {
        assert_eq!(
            body("# Ekşi & *Maya*\n\n## A\n\n## A"),
            "<h1 id=\"ekşi--maya\">Ekşi &amp; <em>Maya</em></h1>\n<h2 id=\"a\">A</h2>\n<h2 id=\"a-1\">A</h2>"
        );
        assert_eq!(
            body("# a <b>c</b>"),
            "<h1 id=\"a-c\">a &lt;b&gt;c&lt;/b&gt;</h1>"
        );
    }

    #[test]
    fn front_matter_is_dropped() {
        for text in [
            "---\ntitle: a\n---\nb",
            "---\r\ntitle: a\r\n---\r\nb",
            "---\n# not\ntags:\n  - c\n- d\n\nurl: http://e.f\n---\n\nb",
        ] {
            assert_eq!(body(text), "<p>b</p>");
        }
    }

    #[test]
    fn rule_at_the_top_keeps_the_text() {
        for text in [
            "---\n\nkalan: a\n\n---\n\nb",
            "---\nkalan\n---\nb",
            "---\n# kalan\n\nc\n\n---\nb",
            "---\nkalan: a\nc\n---\nb",
            "---\nkalan: a\n",
            "\n---\nkalan: a\n---\nb",
        ] {
            let html = body(text);
            assert!(html.contains("kalan"), "{html}");
            assert!(html.contains("<hr />"), "{html}");
        }
    }

    #[test]
    fn code_has_the_colors_of_the_editor() {
        for (language, code, expected) in [
            (
                "js",
                "return 'a'; // b",
                [
                    ("keyword", "return"),
                    ("string", "'a'"),
                    ("comment", "// b"),
                ],
            ),
            (
                "python",
                "def a(): 'b' # c",
                [("keyword", "def"), ("string", "'b'"), ("comment", "# c")],
            ),
            (
                "Rust",
                "fn a() { \"b\" } // c",
                [("keyword", "fn"), ("string", "\"b\""), ("comment", "// c")],
            ),
            (
                "shell",
                "if a \"b\" # c",
                [("keyword", "if"), ("string", "\"b\""), ("comment", "# c")],
            ),
        ] {
            let html = body(&format!("```{language} x\n{code}\n```"));
            for (class, text) in expected {
                let text = text.replace('"', "&quot;");
                assert!(
                    html.contains(&format!("<span class=\"{class}\">{text}")),
                    "{html}"
                );
            }
        }
        let json = body("```json\n{ \"a\": \"b\" }\n```");
        assert!(
            json.contains("{ &quot;a&quot;: <span class=\"string\">&quot;b&quot;</span> }"),
            "{json}"
        );
        assert_eq!(
            body("```yok\n<b> 'a'\n```"),
            "<pre><code>&lt;b&gt; 'a'\n</code></pre>"
        );
        assert_eq!(body("    if 'a'"), "<pre><code>if 'a'\n</code></pre>");
    }

    #[test]
    fn html_is_self_contained() {
        let html = render("a", "a", &options(json!({ "format": "html" })));
        assert!(html.contains("@font-face"));
        assert!(html.contains("url('data:font/woff2;base64,d09GMg"));
        assert_eq!(
            html.matches("url(").count(),
            html.matches("url('data:").count()
        );
        for source in [
            "http://", "https://", "<script", "<link", "@import", "src=", "../",
        ] {
            assert!(!html.contains(source), "{source}");
        }
        assert!(
            html.contains(
                "content=\"default-src 'none'; style-src 'unsafe-inline'; font-src data:\""
            )
        );
    }

    #[test]
    fn document_is_turkish_in_daytime_colors_with_an_escaped_title() {
        let html = render(
            "a",
            "</title><b> & \"c\"",
            &options(json!({ "format": "html" })),
        );
        assert!(html.starts_with("<!doctype html>\n<html lang=\"tr\" data-theme=\"light\">"));
        assert!(html.contains("<meta charset=\"utf-8\">"));
        assert!(html.contains("<title>&lt;/title&gt;&lt;b&gt; &amp; &quot;c&quot;</title>"));
    }

    #[test]
    fn html_margins_and_width() {
        let margins = json!({ "top": 10, "right": 20, "bottom": 30, "left": 40 });
        let medium = html(json!({ "format": "html", "margins": margins, "textWidth": "medium" }));
        assert!(medium.contains("padding:10px 20px 30px 40px"));
        assert!(medium.contains("max-width:760px"));
        assert!(medium.contains("--text-size:17px"));
        assert!(!medium.contains("counter(page)"));

        assert!(
            html(json!({ "format": "html", "textWidth": "narrow" })).contains("max-width:640px")
        );
        assert!(html(json!({ "format": "html", "textWidth": "full" })).contains("max-width:none"));
    }

    #[test]
    fn pdf_page_has_the_size_and_margins() {
        let margins = json!({ "top": 10, "right": 20, "bottom": 30, "left": 40 });
        let pdf =
            html(json!({ "format": "pdf", "paper": "a5", "landscape": true, "margins": margins }));
        assert!(pdf.contains("size:210mm 148mm;margin:10mm 20mm 30mm 40mm"));
        assert!(!pdf.contains("padding:10mm"));
        assert!(pdf.contains("pre{white-space:pre-wrap;overflow:visible}"));
        assert!(!pdf.contains("@media screen"));
        assert!(pdf.contains("--text-size:11pt"));
        assert!(pdf.contains("counter(page)"));

        let plain = html(json!({ "format": "pdf", "pageNumbers": false }));
        assert!(!plain.contains("counter(page)"));
    }

    #[test]
    fn margins_are_clamped() {
        let wide = json!({ "top": 900, "right": 900, "bottom": 900, "left": 200 });
        let pdf = html(json!({ "format": "pdf", "margins": wide }));
        assert!(pdf.contains("margin:118mm 84mm 118mm 84mm"));
        let page = html(json!({ "format": "html", "margins": wide }));
        assert!(page.contains("padding:304px 440px 304px 200px"));
    }

    #[test]
    fn font_sizes_are_clamped() {
        for (given, pt, px) in [(0, 8, 14), (16, 16, 16), (255, 16, 22)] {
            assert!(
                html(json!({ "format": "pdf", "fontPt": given }))
                    .contains(&format!("--text-size:{pt}pt"))
            );
            assert!(
                html(json!({ "format": "html", "fontPx": given }))
                    .contains(&format!("--text-size:{px}px"))
            );
        }
    }
}
