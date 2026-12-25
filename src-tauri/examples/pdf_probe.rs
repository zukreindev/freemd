// makes PDFs in hidden windows and measures them: cargo run --example pdf_probe [folder to keep them]

use std::collections::BTreeMap;
use std::fmt::Debug;
use std::fs::{self, OpenOptions};
use std::os::windows::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use freemd_lib::export::{ExportOptions, PdfOptions, paper_mm, render, write_pdf};
use lopdf::content::Operation;
use lopdf::{Dictionary, Document, Encoding, Object};
use serde_json::{Value, json};
use tauri::utils::config::AppDirectoriesOverride;
use tauri::{AppHandle, Manager, RunEvent, Url};

const TITLE: &str = "Ekşi maya ekmeği";
const URL: &str = "https://example.com/a?b=1&c=2";
const SAMPLE: &str = "# Ekşi maya ekmeği

Hamurun işi çoğunlukla **beklemek**. Senin payın yarım saat, gerisi un, su ve *zaman*.
İstanbul'da ıhlamur, ğ ş ç İ ı. Ayrıntı [burada](https://example.com/a?b=1&c=2), başı
[malzemede](#malzeme), ne [dosya](not.md) ne de [boşluk](#yok) açılır.

## Malzeme

| Malzeme | Gram | Oran |
|---|---:|---:|
| Ekmeklik un | 450 | %90 |
| Tam buğday unu | 50 | %10 |
| Su | 360 | %72 |

## Akşam

- [x] Mayayı besle, ~~unutma~~
- [ ] Unu ve suyu `karıştır`
  - [ ] 40 dakika bekle

1. Tuzu ekle
2. Üç kez katla

### Kod

```js
// hamur sıcaklığı
const sıcaklık = 'yirmi dört';
if (sıcaklık) return bekle(30);
```

## Sabah

- Döküm tencereyi fırında **250 °C** olana kadar ısıt
- Kapaklı 20, kapaksız 25 dakika pişir

> Kesmeden önce bir saat bekle. En zor kısmı bu.

![ekmek](ekmek.png) <b>kalın</b> &amp;

---

";
const FILE_SHARE_READ: u32 = 1;
const MARGIN_TOLERANCE: f64 = 3.0;

type Matrix = [f64; 6];

#[derive(Debug)]
struct Text {
    x: f64,
    y: f64,
    text: String,
}

#[derive(Debug, Default)]
struct Page {
    width: f64,
    height: f64,
    texts: Vec<Text>,
    // left, bottom, right, top of everything painted in a color
    shapes: Vec<[f64; 4]>,
    urls: Vec<String>,
    targets: Vec<String>,
}

impl Page {
    fn text(&self) -> String {
        self.texts.iter().map(|text| text.text.as_str()).collect()
    }

    fn texts_in_margins(&self, top: u16, bottom: u16) -> Vec<&str> {
        self.texts
            .iter()
            .filter(|text| text.y < pt(bottom) || text.y > self.height - pt(top))
            .map(|text| text.text.as_str())
            .collect()
    }

    fn left_of_texts(&self) -> f64 {
        self.texts
            .iter()
            .map(|text| text.x)
            .fold(f64::MAX, f64::min)
    }

    fn ink(&self) -> [f64; 4] {
        self.shapes.iter().fold(
            [f64::MAX, f64::MAX, f64::MIN, f64::MIN],
            |[left, bottom, right, top], shape| {
                [
                    left.min(shape[0]),
                    bottom.min(shape[1]),
                    right.max(shape[2]),
                    top.max(shape[3]),
                ]
            },
        )
    }
}

#[derive(Clone, Copy)]
struct State {
    matrix: Matrix,
    is_white: bool,
    clip: [f64; 4],
}

struct Probe {
    app: AppHandle,
    folder: PathBuf,
    failures: usize,
}

impl Probe {
    fn check(&mut self, name: &str, is_good: bool, measured: impl Debug) {
        println!(
            "{} {name}: {measured:?}",
            if is_good { "ok  " } else { "FAIL" }
        );
        self.failures += usize::from(!is_good);
    }

    async fn export(&self, name: &str, text: &str, options: Value) -> Vec<Page> {
        let out = self.folder.join(name);
        export(&self.app, text, options, &out).await.unwrap();

        read_pages(&out)
    }

    async fn sizes(&mut self) {
        for (name, paper, landscape) in [
            ("A4", "a4", false),
            ("A5", "a5", false),
            ("Letter", "letter", false),
            ("A4 landscape", "a4", true),
        ] {
            let options = json!({ "format": "pdf", "paper": paper, "landscape": landscape });
            let ExportOptions::Pdf(pdf) = read_options(&options) else {
                unreachable!()
            };
            let (width, height) = paper_mm(pdf.paper, pdf.landscape);
            let pages = self
                .export(&format!("{name}.pdf"), &SAMPLE.repeat(3), options)
                .await;
            let first = &pages[0];
            let size = [first.width, first.height];
            let is_right =
                (size[0] - pt(width)).abs() <= 1.0 && (size[1] - pt(height)).abs() <= 1.0;
            let numbers: Vec<_> = pages
                .iter()
                .map(|page| page.texts_in_margins(20, 20))
                .collect();
            let is_numbered = numbers
                .iter()
                .enumerate()
                .all(|(index, texts)| *texts == [(index + 1).to_string()]);

            self.check(&format!("{name} size in pt"), is_right, size);
            self.check(&format!("{name} pages"), pages.len() >= 2, pages.len());
            self.check(
                &format!("{name} margins hold the page number only"),
                is_numbered,
                numbers,
            );
        }
    }

    async fn content(&mut self) {
        let pages = self
            .export("content.pdf", &SAMPLE.repeat(3), json!({ "format": "pdf" }))
            .await;
        // spaces between two fonts are only written as a distance
        let without_spaces = |text: &str| text.replace(' ', "");
        let text = without_spaces(&pages[0].text());
        for part in [
            TITLE,
            "Hamurun işi çoğunlukla beklemek",
            "İstanbul'da ıhlamur, ğ ş ç İ ı.",
            "![ekmek](ekmek.png) <b>kalın</b> &amp;",
        ] {
            let is_found = text.contains(&without_spaces(part));
            self.check("text can be selected", is_found, part);
        }
        self.check("web link", pages[0].urls == [URL], &pages[0].urls);
        self.check(
            "link in the document",
            pages[0].targets == ["malzeme"],
            &pages[0].targets,
        );

        let everything: String = pages.iter().map(Page::text).collect();
        let is_clean = !everything.contains("http") && !everything.contains(":\\");
        self.check("no address or path in the text", is_clean, everything.len());

        let document = Document::load(self.folder.join("content.pdf")).unwrap();
        let info = document.trailer.get(b"Info").unwrap();
        let info = document.dereference(info).unwrap().1.as_dict().unwrap();
        let title = lopdf::decode_text_string(info.get(b"Title").unwrap()).unwrap();
        self.check("title of the document", title == TITLE, title);
    }

    async fn numbers_off(&mut self) {
        let options = json!({ "format": "pdf", "pageNumbers": false });
        let pages = self
            .export("no-numbers.pdf", &SAMPLE.repeat(3), options)
            .await;
        let texts: Vec<_> = pages
            .iter()
            .map(|page| page.texts_in_margins(20, 20))
            .collect();
        let is_empty = texts.iter().all(Vec::is_empty);
        self.check(
            "no page numbers when they are off",
            is_empty && pages.len() >= 2,
            texts,
        );
    }

    async fn margins(&mut self) {
        let margins = json!({ "top": 20, "right": 20, "bottom": 20, "left": 40 });
        let options = json!({ "format": "pdf", "margins": margins });
        let pages = self.export("left-40.pdf", &SAMPLE.repeat(3), options).await;
        let left = pages
            .iter()
            .map(Page::left_of_texts)
            .fold(f64::MAX, f64::min);
        self.check(
            "left 40 mm is 113 pt",
            (left - 113.0).abs() <= MARGIN_TOLERANCE,
            left,
        );

        // the box around the code reaches all four margins of the first page
        let code = format!("```\n{}```\n", "satır\n".repeat(200));
        for (name, [top, right, bottom, left]) in [
            ("uneven", [15, 55, 35, 40]),
            ("none", [0, 0, 0, 0]),
            ("widest", [118, 84, 118, 84]),
            ("too wide", [500, 500, 500, 500]),
        ] {
            let margins = json!({ "top": top, "right": right, "bottom": bottom, "left": left });
            let options = json!({ "format": "pdf", "margins": margins });
            let pages = self.export(&format!("{name}.pdf"), &code, options).await;
            let ink = pages[0].ink();
            let measured = [
                pages[0].height - ink[3],
                pages[0].width - ink[2],
                ink[1],
                ink[0],
            ];
            let expected = [top.min(118), right.min(84), bottom.min(118), left.min(84)].map(pt);
            let is_right = measured
                .iter()
                .zip(expected)
                .all(|(measured, expected)| (measured - expected).abs() <= MARGIN_TOLERANCE);
            self.check(
                &format!("{name} margins, top right bottom left"),
                is_right,
                (measured.map(f64::round), expected.map(f64::round)),
            );
        }
    }

    async fn page_breaks(&mut self) {
        let sections: String = (0..120)
            .map(|index| {
                let text = "Uzun bir satır. ".repeat(index * 7 % 31 + 1);
                format!("## Başlık {index}\n\n{text}\n\n")
            })
            .collect();
        let pages = self
            .export("headings.pdf", &sections, json!({ "format": "pdf" }))
            .await;
        let last_lines: Vec<String> = pages.iter().map(last_line).collect();
        let is_kept = !last_lines.iter().any(|line| line.contains("Başlık"));
        self.check("no heading alone at a page end", is_kept, last_lines);

        let rows: String = (0..60)
            .map(|index| {
                format!(
                    "| {} | b |\n",
                    format!("s{index}k ").repeat(index * 7 % 90 + 1)
                )
            })
            .collect();
        let table = format!("| a | b |\n|---|---|\n{rows}");
        let pages = self
            .export("table.pdf", &table, json!({ "format": "pdf" }))
            .await;
        let texts: Vec<String> = pages.iter().map(Page::text).collect();
        let split: Vec<usize> = (0..60)
            .filter(|index| {
                let name = format!("s{index}k");
                texts.iter().filter(|text| text.contains(&name)).count() != 1
            })
            .collect();
        self.check(
            "no table row on two pages",
            split.is_empty(),
            (pages.len(), split),
        );

        // shows that the check above sees a split row, and that no text is lost in one
        let table = format!("| a |\n|---|\n| {} |\n", "uzun ".repeat(3000));
        let pages = self
            .export("long-row.pdf", &table, json!({ "format": "pdf" }))
            .await;
        let words: Vec<usize> = pages
            .iter()
            .map(|page| page.text().matches("uzun").count())
            .collect();
        self.check(
            "a row longer than a page goes on",
            words.len() >= 2 && words.iter().sum::<usize>() == 3000,
            words,
        );
    }

    async fn wide_table(&mut self) {
        let url = "https://example.com/uzun/adres/yol/klasor/dosya/sayfa";
        let table =
            format!("| a | b | c | d |\n|---|---|---|---|\n| {url} | {url} | `{url}` | son |\n");
        let pages = self
            .export(
                "wide-table.pdf",
                &table,
                json!({ "format": "pdf", "paper": "a5" }),
            )
            .await;
        let text = pages[0].text().replace(' ', "");
        let count = text.matches("example.com").count();
        let right = pages[0]
            .texts
            .iter()
            .map(|text| text.x)
            .fold(f64::MIN, f64::max);
        let is_on_page = right < pages[0].width - pt(20);
        self.check(
            "every column of a wide table is on the page",
            is_on_page && count == 3 && text.contains("son"),
            (right, count),
        );
    }

    async fn large_document(&mut self) {
        let text = SAMPLE.repeat(1_048_576 / SAMPLE.len() + 1);
        let start = Instant::now();
        let html = render(&text, TITLE, &read_options(&json!({ "format": "pdf" }))).unwrap();
        println!(
            "     1 MB to HTML: {:.1?}, {} KB",
            start.elapsed(),
            html.len() / 1024
        );

        let start = Instant::now();
        let out = self.folder.join("large.pdf");
        export(&self.app, &text, json!({ "format": "pdf" }), &out)
            .await
            .unwrap();
        let time = start.elapsed();
        let pages = Document::load(&out).unwrap().get_pages().len();
        self.check("1 MB document, pages and time", pages > 500, (pages, time));
    }

    async fn parallel(&mut self) {
        let texts = [
            "birinci belge\n\n".repeat(400),
            "ikinci belge\n\n".repeat(900),
        ];
        let outs = ["parallel-1.pdf", "parallel-2.pdf"].map(|name| self.folder.join(name));
        let tasks: Vec<_> = texts
            .into_iter()
            .zip(["a4", "a5"])
            .zip(outs.clone())
            .map(|((text, paper), out)| {
                let app = self.app.clone();
                tauri::async_runtime::spawn(async move {
                    let options = json!({ "format": "pdf", "paper": paper });
                    export(&app, &text, options, &out).await
                })
            })
            .collect();
        for task in tasks {
            task.await.unwrap().unwrap();
        }

        let counts = outs.map(|out| {
            let pages = read_pages(&out);
            let text: String = pages.iter().map(Page::text).collect();
            let [first, second] = ["birinci", "ikinci"].map(|word| text.matches(word).count());
            (pages[0].width.round(), first, second)
        });
        let expected = [(595.0, 400, 0), (420.0, 0, 900)];
        self.check("two exports at the same time", counts == expected, counts);
    }

    async fn leaving_the_page(&mut self) {
        let out = self.folder.join("leaving.pdf");
        let task = tauri::async_runtime::spawn({
            let (app, out) = (self.app.clone(), out.clone());
            let text = SAMPLE.repeat(300);
            async move { export(&app, &text, json!({ "format": "pdf" }), &out).await }
        });
        let app = self.app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            while app.webview_windows().is_empty() {
                thread::sleep(Duration::from_millis(10));
            }
            thread::sleep(Duration::from_secs(2));
            for window in app.webview_windows().into_values() {
                window
                    .navigate(Url::parse("http://127.0.0.1:1").unwrap())
                    .unwrap();
            }
        })
        .await
        .unwrap();
        let result = task.await.unwrap();
        let size = fs::metadata(&out).map(|file| file.len());
        let is_whole = Document::load(&out).is_ok_and(|pdf| pdf.get_pages().len() > 100);
        self.check(
            "leaving the page is blocked and does not cut the export",
            result.is_ok() && is_whole,
            (result, size),
        );
    }

    async fn failures_leave_nothing(&mut self) {
        let out = self.folder.join("locked.pdf");
        fs::write(&out, "eski").unwrap();
        let lock = OpenOptions::new()
            .read(true)
            .share_mode(FILE_SHARE_READ)
            .open(&out)
            .unwrap();
        let options = json!({ "format": "pdf" });
        let error = export(&self.app, "a", options.clone(), &out)
            .await
            .unwrap_err();
        drop(lock);
        let is_kept = fs::read(&out).unwrap() == b"eski";
        self.check(
            "open target is denied and kept",
            is_kept && error.starts_with("Denied"),
            error,
        );

        // a page without the embedded fonts is not the page that was asked for
        let out = self.folder.join("no-fonts.pdf");
        let error = write_pdf(&self.app, "a".to_owned(), &PdfOptions::default(), &out)
            .await
            .unwrap_err();
        self.check("failure in the window", !out.exists(), error);

        let gone = self.folder.join("yok").join("a.pdf");
        let error = export(&self.app, "a", options, &gone).await.unwrap_err();
        self.check("missing folder", error.starts_with("NotFound"), error);

        let left: Vec<_> = [self.folder.clone(), tempfile::env::temp_dir()]
            .iter()
            .flat_map(|folder| fs::read_dir(folder).unwrap())
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .filter(|name| name.starts_with(".tmp"))
            .collect();
        self.check("no temporary file is left", left.is_empty(), left);

        let windows: Vec<_> = self.app.webview_windows().into_keys().collect();
        self.check("no window is left", windows.is_empty(), windows);
    }
}

fn pt(mm: u16) -> f64 {
    f64::from(mm) * 72.0 / 25.4
}

fn read_options(options: &Value) -> ExportOptions {
    serde_json::from_value(options.clone()).unwrap()
}

async fn export(app: &AppHandle, text: &str, options: Value, out: &Path) -> Result<(), String> {
    let options = read_options(&options);
    let html = render(text, TITLE, &options).unwrap();
    let ExportOptions::Pdf(pdf) = options else {
        unreachable!()
    };

    write_pdf(app, html, &pdf, out)
        .await
        .map_err(|error| format!("{error:?}"))
}

fn last_line(page: &Page) -> String {
    let body = |text: &&Text| text.y > pt(20);
    let bottom = page
        .texts
        .iter()
        .filter(body)
        .map(|text| text.y)
        .fold(f64::MAX, f64::min);

    page.texts
        .iter()
        .filter(body)
        .filter(|text| text.y - bottom < 1.0)
        .map(|text| text.text.as_str())
        .collect()
}

fn read_pages(path: &Path) -> Vec<Page> {
    let document = Document::load(path).unwrap();

    document
        .get_pages()
        .into_values()
        .map(|id| {
            let dictionary = document.get_dictionary(id).unwrap();
            let size = numbers(dictionary.get(b"MediaBox").unwrap().as_array().unwrap());
            let fonts = document.get_page_fonts(id).unwrap();
            let encodings = fonts
                .iter()
                .map(|(name, font)| (name.clone(), font.get_font_encoding(&document).unwrap()))
                .collect();
            let content = document.get_and_decode_page_content(id).unwrap();
            let mut page = Page {
                width: size[2],
                height: size[3],
                ..Page::default()
            };
            read_operations(&mut page, &content.operations, &encodings);
            for link in document.get_page_annotations(id).unwrap() {
                read_link(&mut page, link);
            }

            page
        })
        .collect()
}

fn read_link(page: &mut Page, link: &Dictionary) {
    if let Ok(target) = link.get(b"Dest").and_then(Object::as_name) {
        page.targets
            .push(String::from_utf8_lossy(target).into_owned());
    }
    if let Ok(action) = link.get(b"A").and_then(Object::as_dict) {
        let url = action.get(b"URI").and_then(Object::as_str).unwrap();
        page.urls.push(String::from_utf8_lossy(url).into_owned());
    }
}

fn read_operations(
    page: &mut Page,
    operations: &[Operation],
    encodings: &BTreeMap<Vec<u8>, Encoding>,
) {
    let mut state = State {
        matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        is_white: false,
        clip: [0.0, 0.0, page.width, page.height],
    };
    let mut stack = Vec::new();
    let mut path = Vec::new();
    let mut text_matrix = state.matrix;
    let mut encoding = None;

    for Operation { operator, operands } in operations {
        let State { matrix, .. } = state;
        match operator.as_str() {
            "q" => stack.push(state),
            "Q" => state = stack.pop().unwrap(),
            "cm" => state.matrix = multiply(numbers(operands).try_into().unwrap(), matrix),
            "rg" => state.is_white = numbers(operands) == [1.0; 3],
            "g" => state.is_white = numbers(operands) == [1.0],
            "re" => {
                let values = numbers(operands);
                let (x, y) = (values[0], values[1]);
                path.push(apply(matrix, x, y));
                path.push(apply(matrix, x + values[2], y + values[3]));
            }
            "m" | "l" | "c" => {
                let values = numbers(operands);
                path.extend(
                    values
                        .chunks(2)
                        .map(|point| apply(matrix, point[0], point[1])),
                );
            }
            "W" | "W*" => state.clip = overlap(state.clip, bounds(&path)),
            "f" | "f*" if !state.is_white => {
                page.shapes.push(overlap(state.clip, bounds(&path)));
                path.clear();
            }
            "f" | "f*" | "n" | "S" => path.clear(),
            "Tf" => encoding = encodings.get(operands[0].as_name().unwrap()),
            "Tm" => text_matrix = multiply(numbers(operands).try_into().unwrap(), matrix),
            "Tj" => {
                let bytes = operands[0].as_str().unwrap();
                let text = Document::decode_text(encoding.unwrap(), bytes).unwrap();
                let [.., x, y] = text_matrix;
                page.texts.push(Text { x, y, text });
            }
            "Td" => {
                let values = numbers(operands);
                text_matrix = multiply([1.0, 0.0, 0.0, 1.0, values[0], values[1]], text_matrix);
            }
            "TJ" | "TD" | "T*" | "'" | "\"" => panic!("{operator} is not measured"),
            _ => {}
        }
    }
}

fn numbers(objects: &[Object]) -> Vec<f64> {
    objects
        .iter()
        .map(|object| f64::from(object.as_float().unwrap()))
        .collect()
}

fn multiply(a: Matrix, b: Matrix) -> Matrix {
    [
        a[0] * b[0] + a[1] * b[2],
        a[0] * b[1] + a[1] * b[3],
        a[2] * b[0] + a[3] * b[2],
        a[2] * b[1] + a[3] * b[3],
        a[4] * b[0] + a[5] * b[2] + b[4],
        a[4] * b[1] + a[5] * b[3] + b[5],
    ]
}

fn apply(matrix: Matrix, x: f64, y: f64) -> (f64, f64) {
    (
        x * matrix[0] + y * matrix[2] + matrix[4],
        x * matrix[1] + y * matrix[3] + matrix[5],
    )
}

fn bounds(points: &[(f64, f64)]) -> [f64; 4] {
    points.iter().fold(
        [f64::MAX, f64::MAX, f64::MIN, f64::MIN],
        |[left, bottom, right, top], (x, y)| {
            [left.min(*x), bottom.min(*y), right.max(*x), top.max(*y)]
        },
    )
}

fn overlap(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[0].max(b[0]),
        a[1].max(b[1]),
        a[2].min(b[2]),
        a[3].min(b[3]),
    ]
}

async fn run(app: AppHandle, folder: PathBuf) -> usize {
    let mut probe = Probe {
        app,
        folder,
        failures: 0,
    };
    probe.sizes().await;
    probe.content().await;
    probe.numbers_off().await;
    probe.margins().await;
    probe.page_breaks().await;
    probe.wide_table().await;
    probe.parallel().await;
    probe.large_document().await;
    probe.leaving_the_page().await;
    probe.failures_leave_nothing().await;

    probe.failures
}

fn main() {
    let root = std::env::temp_dir().join("freemd-pdf-probe");
    let temp = root.join("Şükrü %20 #1");
    let folder = std::env::args()
        .nth(1)
        .map_or(root.join("pdf"), PathBuf::from);
    for folder in [&temp, &folder] {
        fs::create_dir_all(folder).unwrap();
    }
    tempfile::env::override_temp_dir(&temp).unwrap();

    let mut context = tauri::generate_context!();
    let config = context.config_mut();
    config.app.windows.clear();
    config.app.app_directories_override = Some(AppDirectoriesOverride::Root(root.join("profile")));

    let app = tauri::Builder::default().build(context).unwrap();
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let failures = tauri::async_runtime::spawn(run(handle.clone(), folder)).await;
        println!("{failures:?} failures");
        handle.exit(i32::from(!matches!(failures, Ok(0))));
    });

    app.run(|_, event| {
        // there is no main window here that would keep the app open
        if let RunEvent::ExitRequested {
            code: None, api, ..
        } = event
        {
            api.prevent_exit();
        }
    });
}
