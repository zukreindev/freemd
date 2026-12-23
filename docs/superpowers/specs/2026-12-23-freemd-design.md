# FreeMD tasarım dokümanı

Tarih: 23 Aralık 2026
Durum: onaylandı (23 Aralık 2026). Kullanıcının onayla birlikte istediği iki ekleme işlendi: `.md` dosyalarını FreeMD ile açma, ayarlanabilir boşluklarla PDF ve HTML dışa aktarma.

"(Karar)" ile işaretli maddeler kullanıcının söylemediği, doküman yazılırken verilen kararlardır. Değiştirilebilir.

## Amaç

Typora gibi, yazılan yer ile okunan yerin aynı olduğu bir Markdown editörü. Çok sade, görünüşü özenli, çekirdeği Rust. Küçük başlar, özellikler kullanıcı istedikçe eklenir.

## Hedefler

1. Markdown yazarken biçim anında görünür, ayrı bir önizleme paneli yoktur.
2. İşaretler (`##`, `-`, `>`) sol kenar boşluğunda durur, satıra tıklamak metni kaydırmaz.
3. Dosya her zaman düz Markdown metnidir. Açmak, gezinmek ve kaydetmek metni değiştirmez, yalnızca kullanıcının düzenlemesi değiştirir.
4. Hiçbir durumda sessizce veri kaybolmaz.
5. Yeni özellik eklemek mevcut parçaları yeniden yazmayı gerektirmez.
6. Belge PDF veya HTML olarak, boşlukları kullanıcının ayarladığı biçimde dışa aktarılır.

## İlk sürümde olmayanlar

Resim gösterme (dışa aktarmada da resim yazımı metin olarak kalır), matematik, diyagram, dipnot, arama ve değiştirme, sekmeler, tema mağazası, eşitleme, otomatik kaydetme, sürükleyip bırakarak açma, otomatik güncelleme, imzalı dağıtım. Hiçbiri için şimdiden altyapı yazılmaz.

## Kaçınılacaklar

- Araç çubukları ve ayar ekranlarıyla dolu bir arayüz.
- Kaydedince dosyanın biçimini değiştiren bir editör.
- İnternete istek atan bir uygulama. Yazı tipleri uygulamanın içindedir.

## Kısıtlar

- Hedef sistem Windows 11. Tauri macOS ve Linux'u da destekler ama ilk sürümde denenmez. (Karar)
- Arayüz dili Türkçe. (Karar)
- Kurulu olanlar: Node 26, pnpm 11, WebView2. Eksik olanlar: Rust (MSVC araç zinciri) ve Microsoft C++ Build Tools ("Desktop development with C++"). İndirme kullanıcının ayrı onayıyla yapılır.
- Klasör henüz git deposu değil. Planın ilk adımı depoyu başlatmaktır.

## Yaklaşımlar

| Yaklaşım | Artısı | Eksisi |
|---|---|---|
| **Tauri 2 (seçilen)** | Dosya işlemleri Rust'ta, tasarım neredeyse birebir taşınır, özellik eklemek kolay | Arayüz TypeScript ile yazılır |
| Saf Rust arayüz (GPUI, egui) | Her şey Rust | Metin düzenlemenin çoğu elle yazılır, ilk sürüm çok gecikir |

Kullanıcı Tauri'yi seçti, çünkü en zor iş olan metin düzenlemede olgun araçlar bu yolda hazır.

## Görünüm

Kaynak: `docs/design/Main.dc.html` (renkler, ölçüler, yazı tipleri ve davranış), `Gece.dc.html`, `IlkAcilis.dc.html`, `Aktar.dc.html` (dışa aktarma ekranı). Çevrimiçi hali: https://claude.ai/artifact/AFJVwvTtF6EzopBzmmFZsW

Prototip görünüm için kaynaktır, kodu ürüne taşınmaz. Prototipteki metin alanı tekniğinin yerini CodeMirror alır. Davranışta ikisi çelişirse bu doküman geçerlidir.

- **Pencere:** Kendi başlık çubuğu (44 px), sistem çerçevesi yok. Solda kenar çubuğu düğmesi, ortada dosya adı ve kaydedilmemişse mavi nokta, sağda pencere düğmeleri. Başlık çubuğu pencereyi sürükler, çift tıklama ekranı kaplar.
- **Dosya menüsü (Karar):** Dosya adına tıklayınca tek menü açılır: Yeni, Dosya aç, Klasör aç, Kaydet, Farklı kaydet, Dışa aktar. Kısayolları yanında yazar. Uygulamada başka menü yoktur.
- **Belge:** Ortalanmış, en fazla 680 px metin sütunu, solda 64 px kenar boşluğu. Bütün metin aynı dikey çizgide başlar. İşaretler, madde noktaları ve onay kutuları boşluktadır. İç içe listelerde her düzey 28 px içeri girer, işareti kendi metninin hemen solunda durur. (Karar)
- **Kenar çubuğu:** 248 px, "Dosyalar" ve "Anahat" sekmeleri. 720 px altındaki pencerede belgenin üstüne açılır ve kapalı başlar.
- **Alt satır:** Kelime sayısı ve gece/gündüz düğmesi. Kelime sayısına kod blokları girmez.
- **Sessiz mod:** Yazmaya başlayınca başlık çubuğu ve alt satır kaybolur, kenar çubuğu soluklaşır. Fare oynayınca veya klavye odağı bu alanlara geçince geri gelir.
- **Tema:** İlk açılışta sistemin temasını izler. Düğmeye basılınca seçim kalıcı olur. (Karar)
- Vurgu rengi mürekkep mavisi `#2347d9`, yazı boyutu 17 px. İkisi de tek yerde tanımlı değişkendir, ilk sürümde ayar ekranı yoktur.

## Editör davranışı

Desteklenen yazım: 1-6 düzey başlık, kalın, italik, üstü çizili, satır içi kod, bağlantı, sırasız ve sıralı liste, iç içe liste, görev listesi, alıntı, kod bloğu (dile göre renklendirme), tablo, yatay çizgi. Diğer her şey (resim, HTML, matematik) düz metin olarak görünür ve olduğu gibi korunur.

- **İmleç blokta değilken:** Başlık ve satır içi işaretler gizlidir. Liste işareti nokta, sıralı liste numarası kendisi, görev işareti kutu olarak görünür.
- **İmleç bloktayken:** Blok işareti kenarda vurgu renginde belirir, satır içi işaretler (`**`, `*`, `` ` ``) metnin içinde soluk görünür. Başlık, liste ve alıntıda metin yatayda ve dikeyde kaymaz. Satır içi işaretlerin görünmesi o satırdaki metni kaydırabilir, bu kabul edilir.
- **Blok sınırı:** Başlıkta satır, listede madde, paragraf, alıntı, kod ve tabloda bütün blok. Birden çok bloğa yayılan seçimde dokunulan bütün bloklar etkin sayılır.
- **Tablo:** İmleç dışarıdayken tablo, içerideyken eş aralıklı yazıyla ham metin. Tabloya tıklamak ham metni açar ve imleci tıklanan hücreye en yakın yere koyar.
- **Kod bloğu:** Metin her zaman görünür, ` ``` ` satırları imleç dışarıdayken gizlidir. Uzun satırlar kaydırılmaz, blok yatay kayar.
- **Enter (Karar, Typora ile aynı):** Paragrafta ve başlıkta yeni paragraf açar, yani dosyaya araya bir boş satır yazar. Shift+Enter tek satır sonu koyar. Listede yeni madde, alıntıda yeni `>` satırı açar, boş madde veya boş alıntı satırında bloktan çıkar. Yeni görev her zaman işaretsizdir.
- **Boş satırlar (Karar):** İki blok arasındaki ilk boş satır paragraf aralığı kadar (0,8 em) yer kaplar, fazlası tam satır görünür. İmleç hepsine girebilir ve girince yükseklik değişmez. Elle bölünmüş paragraflar dosyadaki gibi satır satır görünür, birleştirilmez.
- **Kenardaki işaret tek parçadır (Karar):** İmleç işaretin içine girmez, ok tuşları üstünden atlar. Metnin başında Backspace işaretin tamamını siler ve satır düz paragrafa döner. Başlık düzeyi, işareti silip yenisini yazarak değişir. Satırı kopyalamak işareti de kopyalar. Etkin görevde `- [ ]` yazısı çıkmaz, kutu vurgu rengini alır.
- **İç içe bloklar (Karar):** Alıntı da liste gibi bir düzey sayılır, her dış düzey 28 px girinti ekler. Alıntı içindeki başlık veya listenin işareti kendi metninin hemen solunda durur. Liste veya alıntı içindeki tablo ve kod bloğu ilk sürümde işaretleriyle birlikte ham, eş aralıklı metin olarak görünür.
- **Tab ve Shift+Tab:** Liste maddesini içeri ve dışarı alır.
- **Onay kutusu:** Tıklayınca dosyadaki `[ ]` ve `[x]` değişir, imleç yerinden oynamaz.
- **Bağlantı:** Ctrl ile tıklayınca varsayılan tarayıcıda açılır. Yalnızca `http`, `https` ve `mailto` açılır. (Karar)
- **Kısayollar:** Ctrl+B kalın, Ctrl+I italik, Ctrl+Z ve Ctrl+Y geri alma ve yineleme.
- Geri alma geçmişi dosya başınadır ve uygulama açık kaldıkça korunur.

## Dosya davranışı

| İşlem | Kısayol | Davranış |
|---|---|---|
| Yeni | Ctrl+N | Boş "Adsız" belge, başlık ipucuyla |
| Dosya aç | Ctrl+O | Sistem penceresi, `.md` ve `.markdown` |
| Klasör aç | Ctrl+Shift+O | Klasör kenar çubuğunda listelenir |
| Kaydet | Ctrl+S | Adsız belgede "Farklı kaydet" açılır |
| Farklı kaydet | Ctrl+Shift+S | Belge yeni yola geçer |
| Dışa aktar | Ctrl+E | Dışa aktarma ekranını açar |
| Kenar çubuğu | Ctrl+\ | Açar veya kapatır |

- **Klasör listesi:** Klasörler ve Markdown dosyaları, önce klasörler, ada göre Türkçe sıralı. Alt klasör tıklanınca açılır ve o an okunur. Noktayla başlayanlar ve `node_modules` gösterilmez. Pencere yeniden odaklanınca liste tazelenir.
- **Açık belgeler:** Kenar çubuğundan başka dosyaya geçmek kaydetmeyi gerektirmez. Değişiklikler bellekte kalır, dosyanın yanında mavi nokta görünür. Açık klasörün dışındaki ve adsız kaydedilmemiş belgeler listenin üstünde durur. (Karar)
- **Yeni belge (Karar):** Dosya gerçekten boştur. Kenardaki `#` ve "Başlık" yazısı yalnızca ipucudur, dokunulmamış belge kaydedilmemiş sayılmaz. İlk harf yazılınca `# ` metne eklenir, çünkü ekran bunu vaat eder. Backspace onu düz paragrafa çevirir.
- **Kurtarma (Karar):** Kaydedilmemiş metinlerin bir kopyası, yazma durduktan en geç 2 saniye sonra uygulamanın kendi klasörüne alınır. Çökme, elektrik kesintisi veya Windows'un kapanmasından sonraki açılışta bu belgeler kaydedilmemiş olarak geri gelir. Asıl dosyaya dokunulmaz. Belge kaydedilince veya "Kaydetme" seçilince kopya silinir.
- **Kapatma:** Kaydedilmemiş belge varsa uygulama sorar: "Kaydet", "Kaydetme", "Vazgeç". Birden çok belge varsa tek pencerede adları listelenir ve seçim hepsine uygulanır.
- **Dışarıda değişen dosya:** Pencere odaklanınca ve kaydetmeden hemen önce diskteki içerik kontrol edilir. Belgede değişiklik yoksa sessizce yenilenir. Değişiklik varsa belgenin üstünde ince bir satır çıkar: "Bu dosya dışarıda değişti", "Diskteki hali yükle", "Benimkini koru". Seçim yapılmadan üstüne yazılmaz. Dosya silinmişse metin bellekte kalır ve belge kaydedilmemiş sayılır.
- **Açılış:** İlk açılışta boş belge ve iki kısayol satırı görünür. Sonraki açılışlarda son klasör ve son dosya açılır, bulunamazsa boş belge gelir. (Karar)

- **FreeMD ile açma:** Kurulum `.md` ve `.markdown` türlerini FreeMD'ye bağlar. Dosyaya çift tıklayınca veya "Birlikte aç" denince belge açılır. FreeMD zaten açıksa ikinci pencere açılmaz, dosya açık pencerede gösterilir ve pencere öne gelir. Başlangıçta dosya verilmişse son dosya yerine o açılır, son klasör yine kenar çubuğundadır. Bir komutla gelen birden çok dosyanın hepsi açık belgelere eklenir, ilki gösterilir. Windows varsayılan uygulamayı değiştirmek için kullanıcıya bir kez sorabilir, bunu uygulama aşamaz.

### Dosya güvenliği

- Kaydetme aynı klasördeki geçici dosyaya yazar, diske işler, sonra asıl dosyanın yerine taşır. Yarıda kalırsa asıl dosya bozulmaz.
- UTF-8 imi (BOM), satır sonu türü (CRLF veya LF) ve dosya sonundaki boş satır korunur. Karışık satır sonu olan dosyada çoğunlukta olan kullanılır, yalnızca dosya değiştirilip kaydedildiğinde.
- UTF-8 olmayan dosya açılmaz: "Bu dosya UTF-8 değil, bozulmaması için açılmadı."
- Hatalar aynı ince satırda, ne olduğu ve ne yapılabileceğiyle gösterilir. Kaydetme hatasında metin bellekte kalır.

## Dışa aktarma

Editörün yerine tam pencere bir ekran açılır. Solda ilk sayfanın gerçek ölçülü önizlemesi, sağda ayarlar vardır. Sol üstteki ok veya Esc editöre döner, imleç kaldığı yerdedir.

- **Boşluklar:** Üst, sağ, alt ve sol ayrı ayrı ayarlanır. Sayfanın kenarındaki kutuya yazarak veya önizlemedeki mavi çizgiyi sürükleyerek. Hazır değerler dört kenara birden uygulanır: PDF için Dar 12, Normal 20, Geniş 32 mm, HTML için 24, 48, 96 px. Bir kenar en fazla sayfanın o yöndeki ölçüsünün %40'ı olabilir.
- **PDF:** Kâğıt (A4, A5, Letter), yön (dikey, yatay), yazı boyutu (8-16 pt, başlangıçta 11), sayfa numarası (başlangıçta açık, alt boşluğun ortasında). Metin seçilebilir, bağlantılar tıklanabilir kalır. Başlık, ardından gelen satırdan ayrı sayfaya düşmez, tablo satırı ortadan bölünmez. Tarih ve dosya yolu gibi üst bilgi eklenmez.
- **HTML:** Dört kenar boşluğu (px), metin genişliği (Dar 640 px, Orta 760 px, Tam), yazı boyutu (14-22 px, başlangıçta 17). Tek dosyadır, yazı tipleri ve biçim içindedir, internet gerekmez, betik içermez. (Karar)
- **Görünüm:** Çıktı her zaman gündüz renklerindedir. (Karar)
- **İçerik:** Editörde o an görünen metin aktarılır, önce kaydetmek gerekmez. Markdown içindeki ham HTML editördeki gibi metin olarak yazılır, çalıştırılmaz.
- **Kaydetme:** Önerilen ad belge adıdır, klasör belgenin klasörüdür. Başarıda ince satırda "PDF kaydedildi" ve "Klasörde göster" çıkar. Hedef dosya başka bir programda açıksa bunu söyleyen hata gösterilir.
- **Hatırlama:** Son kullanılan ayarlar PDF ve HTML için ayrı ayrı saklanır. (Karar)
- **Sınır:** Önizleme yalnızca ilk sayfayı gösterir, toplam sayfa sayısını göstermez. (Karar)

**Nasıl üretilir:** Markdown'ı HTML'e Rust çevirir. Önizleme, HTML dosyası ve PDF aynı HTML'i ve aynı biçim dosyasını kullanır, bu yüzden birbirini tutar. PDF'i WebView2'nin kendi PDF çıktısı üretir: Rust, HTML'i görünmeyen bir pencerede açar ve sayfa ölçüsü, yön ve boşlukları vererek yazdırır. Ek bir program gerekmez. Bu yol Windows'a özeldir, başka sistemler hedeflenirse o parça yeniden yazılır.

## Yapı

Rust yalnızca diske ve sisteme dokunan işleri, arayüz yalnızca görünüm ve düzenlemeyi yapar.

**Rust (`src-tauri/`)**

| Parça | Görevi |
|---|---|
| `files` | Okuma, kodlama ve satır sonu tespiti, güvenli yazma, dışarıda değişti kontrolü |
| `folder` | Bir klasör düzeyini listeleme ve sıralama |
| `settings` | Tema, son klasör, son dosya, kenar çubuğu, pencere boyutu ve dışa aktarma ayarları (uygulama ayar klasöründe JSON) |
| `export` | Markdown'dan HTML üretme, tek dosyalık HTML, WebView2 ile PDF |
| `launch` | Komut satırından veya ikinci açılıştan gelen dosya yolları |
| `recovery` | Kaydedilmemiş metinlerin kurtarma kopyaları: yazma, listeleme, silme |
| `commands` | Arayüze açılan komutlar. İş mantığı içermez, diğerlerini çağırır |

Arayüze genel dosya erişimi verilmez. Rust yalnızca kullanıcının sistem penceresinden seçtiği veya Windows'tan FreeMD ile açtığı dosyaları, açtığı klasörün içini ve ayarlarda kayıtlı son dosya ile klasörü okur ve yazar. Hatalar türüyle döner: bulunamadı, erişim yok, UTF-8 değil, dışarıda değişti, diğer.

**Arayüz (Nuxt 4, `ssr: false`, TypeScript)**

Nuxt, kullanıcının yeni projelerdeki varsayılanıdır. (Karar)

| Parça | Görevi |
|---|---|
| Editör | CodeMirror 6 kurulumu ve Markdown görünümü: kenardaki işaretler, gizlenen işaretler, tablo, onay kutusu. Dosyalardan habersizdir: metin alır, değişikliği bildirir |
| Belgeler | Açık belgeler, kaydedilmemiş durumu, kaydetme ve çakışma akışı. Rust komutlarını çağıran tek yer |
| Kabuk | Başlık çubuğu, kenar çubuğu, alt satır, uyarı satırı, kapatma sorusu, sessiz mod |
| Dışa aktarma | Önizleme, sürüklenebilir boşluklar, ayar paneli. Üretimi Rust yapar |

CodeMirror seçildi çünkü belgeyi düz metin olarak tutar. Belgeyi ağaca çevirip kaydederken yeniden Markdown üreten editörler (ProseMirror tabanlılar) dosyanın biçimini değiştirebilir, bu da 3. hedefi bozar.

## En büyük risk

İşaretlerin kenar boşluğunda durması ve imlecin, seçimin, ok tuşlarının buna rağmen doğru çalışması. Bu davranış önce tek başına, tarayıcıda çalışan küçük bir deneme olarak kurulur. Bunun için Rust kurulumu gerekmez. Başarı ölçütü başlık, iç içe liste, görev, çok satırlı alıntı ve alıntı içinde listedir: ok tuşları, fareyle seçim, Backspace ve kopyalama doğru çalışmalı, metin kaymamalıdır. Olmazsa kabuğa geçmeden durulur ve kullanıcıya seçenekler sunulur.

İkinci risk PDF üretimidir: görünmeyen pencereden, istenen boşluklarla ve sayfa numarasıyla PDF almak. Rust kurulduktan sonra arayüzü yapılmadan önce küçük bir denemeyle doğrulanır.

Bilinen sınır: kendi başlık çubuğumuz olduğu için Windows 11'in ekranı kapla düğmesinde açılan yerleşim menüsü ilk sürümde çıkmaz. Win+ok tuşları çalışır.

## Doğrulama

- **Rust testleri:** CRLF, LF, karışık satır sonu, BOM, UTF-8 olmayan dosya, Türkçe karakterli dosya adı, yarıda kalan yazma, dışarıda değişen ve silinen dosya, izin verilmeyen yol, kurtarma kopyasının geri gelmesi ve silinmesi, komut satırından gelen yollar, Markdown'dan HTML üretimi (tablo, görev listesi, kod, ham HTML'in etkisizleştirilmesi), PDF'in sayfa ölçüsü.
- **Arayüz testleri:** Hangi işaretin ne zaman gizlendiği, Enter, Backspace ve Tab davranışı, boş satırlar, yeni belge ipucu, onay kutusu, belge değiştirme ve çakışma akışı.
- **Uygulamada elle:** Türkçe klavye, sessiz mod, gece ve gündüz, dar pencere, %150 ekran ölçeği, `.md` dosyasına çift tıklama (FreeMD kapalıyken ve açıkken), her kâğıt türünde bir PDF.

İlk sürüm şu durumda biter: kurulum dosyası üretilir, yukarıdaki testler geçer, dört ekran tasarımla karşılaştırılır ve değiştirilmeden kaydedilen bir dosya bayt bayt aynı kalır.

## Geliştiriciye bırakılanlar

Klasör ve dosya adlandırması, paket sürümleri, komut imzaları, CodeMirror eklentilerinin iç yapısı, durum yönetiminin ayrıntısı, test araçları, renklendirilecek kod dilleri, uygulama simgesinin geçici hali.
