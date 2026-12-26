<div align="center">
    <img src="src-tauri/icons/icon.svg" width="88" alt="" />
    <h1>FreeMD</h1>
    <p>Windows için sade bir Markdown editörü. Yazdığın yer ile okuduğun yer aynıdır.</p>
</div>

![FreeMD gündüz görünümü: solda dosyalar, ortada başlık, görev listesi, alıntı ve tablo](docs/images/gunduz.png)

## Neler yapar

- **Yazarken biçimlenir.** Başlık, liste, görev, alıntı, tablo ve kod anında görünür, ayrı bir önizleme yoktur. Markdown işaretleri yalnızca imleç o bölümdeyken belirir, `##` gibi olanlar sol boşlukta durur.
- **Metnine dokunmaz.** Dosya her zaman düz Markdown'dır. Açıp kaydetmek onu değiştirmez.
- **Dosyalar ve başlıklar yanında.** Kenar çubuğu açtığın klasörü veya belgenin anahatını gösterir.
- **Gündüz ve gece.** Önce Windows'un temasını izler, istersen sağ alttaki düğmeyle değiştirirsin.
- **Çökmeden sonra geri getirir.** Kaydedilmemiş metin birkaç saniyede bir yedeklenir ve sonraki açılışta geri gelir.
- **Üstüne yazmadan sorar.** Dosya başka bir yerde değiştiyse diskteki hali mi yoksa seninki mi kalsın, sen seçersin.
- **PDF ve HTML olarak dışa aktarır.** Dört kenar boşluğunu sayfanın üzerinde sürükleyerek veya yazarak ayarlarsın. HTML tek dosyadır.
- **Çift tıklamayla açılır.** `.md` ve `.markdown` dosyaları FreeMD'de, açıksa aynı pencerede açılır.

FreeMD internete bağlanmaz. Bu sürüm resimleri göstermez, belge içinde arama ve otomatik güncelleme de yoktur.

![FreeMD gece görünümü: solda anahat, ortada numaralı liste ve renkli kod bloğu](docs/images/gece.png)

## İndirme

**[Son sürümü indir](https://github.com/zukreindev/freemd/releases/latest)** ve `setup.exe` ile biten dosyayı çalıştır.

- Yalnızca Windows içindir. Windows 11'de geliştirildi.
- Kurulum dosyası imzalı değildir, Windows "bilinmeyen yayıncı" uyarısı gösterebilir.
- WebView2 bilgisayarda yoksa kurulum onu Microsoft'tan indirir. Windows 11'de hazır gelir.
- Yalnızca senin hesabına kurulur, yönetici izni istemez.
- `.md` ve `.markdown` dosyalarını FreeMD'ye bağlar. Windows ilk açışta hangi uygulamayı kullanacağını bir kez sorabilir.

## Kısayollar

| Kısayol                                                     | Ne yapar                                                                      |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| <kbd>Ctrl</kbd> <kbd>N</kbd>                                | Yeni belge                                                                    |
| <kbd>Ctrl</kbd> <kbd>O</kbd>                                | Dosya aç                                                                      |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>O</kbd>               | Klasör aç                                                                     |
| <kbd>Ctrl</kbd> <kbd>S</kbd>                                | Kaydet                                                                        |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>S</kbd>               | Farklı kaydet                                                                 |
| <kbd>Ctrl</kbd> <kbd>E</kbd>                                | Dışa aktar                                                                    |
| <kbd>Ctrl</kbd> <kbd>\\</kbd>                               | Kenar çubuğunu aç veya kapat (Türkçe Q klavyede <kbd>Ctrl</kbd> <kbd>*</kbd>) |
| <kbd>Ctrl</kbd> <kbd>B</kbd> / <kbd>Ctrl</kbd> <kbd>I</kbd> | Kalın / italik                                                                |
| <kbd>Ctrl</kbd> <kbd>Z</kbd> / <kbd>Ctrl</kbd> <kbd>Y</kbd> | Geri al / yinele                                                              |
| <kbd>Tab</kbd> / <kbd>Shift</kbd> <kbd>Tab</kbd>            | Liste maddesini içeri / dışarı al                                             |
| <kbd>Shift</kbd> <kbd>Enter</kbd>                           | Paragrafı bitirmeden alt satıra geç                                           |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd>                            | Görevi işaretle veya işaretini kaldır                                         |
| <kbd>Ctrl</kbd> + tıklama                                   | Bağlantıyı tarayıcıda aç                                                      |

## Kaynaktan derleme

Gerekenler:

- Windows 11
- Node.js 26 ve pnpm 11
- Rust, `stable-msvc` araç zinciri
- Visual Studio Build Tools, "Desktop development with C++"

```
git clone https://github.com/zukreindev/freemd.git
cd freemd
pnpm install
pnpm tauri build
```

Kurulum dosyası `src-tauri/target/release/bundle/nsis/` altında oluşur. İlk derleme NSIS araçlarını da indirir.

Geliştirirken uygulamayı `pnpm tauri dev` açar. `pnpm dev` yalnızca arayüzü sunar, dosya işlemleri uygulama penceresi dışında çalışmaz.

```
pnpm test
pnpm test:browser
pnpm test:rust
pnpm typecheck
pnpm lint
```

`pnpm test:browser` için Microsoft Edge gerekir. Bağımlılıklar değişince `pnpm notices` lisans metinlerini yeniler.

## Nasıl yapıldı

Arayüz Nuxt 4 ve CodeMirror 6, diske ve sisteme dokunan işler Rust ile yazıldı, ikisini Tauri 2 birleştirir. Belge bellekte de düz metindir, görünüm onun üzerine çizilir. Önizleme, HTML ve PDF aynı çıktıdan üretilir, PDF'i WebView2 yazdırır. Ayrıntılar [tasarım dokümanında](docs/superpowers/specs/2026-12-23-freemd-design.md).

FreeMD'nin içindeki üçüncü taraf yazılımların ve yazı tiplerinin lisansları [THIRD-PARTY-NOTICES.txt](src-tauri/THIRD-PARTY-NOTICES.txt) dosyasındadır. Aynı dosya uygulamayla birlikte kurulur.
