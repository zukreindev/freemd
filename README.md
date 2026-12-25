# FreeMD

Windows 11 için sade bir Markdown editörü. Yazılan yer ile okunan yer aynıdır, ayrı bir önizleme yoktur. Dosya her zaman düz metindir: açmak ve kaydetmek metni değiştirmez. Belgeler PDF veya HTML olarak dışa aktarılır. İnternete bağlanmaz.

Arayüz Nuxt 4 ve CodeMirror 6, dosya işleri Rust (Tauri 2) ile yazıldı. Ayrıntılar: [tasarım dokümanı](docs/superpowers/specs/2026-12-23-freemd-design.md).

## Gerekenler

- Windows 11 (WebView2 içinde gelir)
- Node 26 ve pnpm 11
- Rust, `stable-msvc` araç zinciri
- Visual Studio Build Tools, "Desktop development with C++"
- Tarayıcı testleri için Microsoft Edge

## Geliştirme

```
pnpm install
pnpm tauri dev
```

`pnpm dev` yalnızca arayüzü sunar. Dosya işlemleri uygulama penceresi dışında çalışmaz.

## Testler

```
pnpm test
pnpm test:browser
pnpm test:rust
pnpm typecheck
pnpm lint
```

## Derleme

```
pnpm tauri build --no-bundle
pnpm tauri build
```

İlki yalnızca `src-tauri/target/release/freemd.exe` dosyasını üretir. İkincisi kurulum dosyasını da `src-tauri/target/release/bundle/nsis/` altına koyar ve ilk seferinde NSIS araçlarını indirir. Kurulum yalnızca o kullanıcı içindir, yönetici izni istemez ve `.md` ile `.markdown` dosyalarını FreeMD'ye bağlar.

Bağımlılıklar değişince `pnpm notices` çalıştırılır. Uygulamayla dağıtılan lisans metinlerini `src-tauri/THIRD-PARTY-NOTICES.txt` dosyasına yeniden yazar.
