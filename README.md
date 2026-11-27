# Ankara Sürüş

Ankara'da geçen **3D serbest sürüş oyunu**. Tarayıcıda çalışır, hiçbir eklenti
veya indirme gerektirmez. Keçiören'in tepelerinden Ulus'a, Kızılay'dan
Çankaya'ya, Anıtkabir'den Sincan'a ve Esenboğa'ya uzanan **10 × 10 km'lik bir
şehir**; içinde sürebileceğin **45 farklı araç**, caddeleri dolduran **canlı
trafik** ve viyadükleri üzerinde gerçekten işleyen **beş hatlı metro** var.

![tür](https://img.shields.io/badge/tür-serbest%20sürüş-ff8a3d) ![motor](https://img.shields.io/badge/motor-three.js-34d3ff)

---

## Oynamak için: tek dosya

**[`index.html`](index.html)** — indir, çift tıkla, oyna.

Hepsi bu. Kurulum yok, sunucu yok, internet bağlantısı bile gerekmiyor. Three.js
motoru, oyunun tüm kodu ve arayüzü bu tek 0,7 MB'lık HTML dosyasının içine
gömülüdür; açıldığında dışarıya **hiçbir istek** göndermez. USB'ye atıp başka
bilgisayarda da açabilirsin, dilediğin ismi verebilirsin.

Gereken tek şey WebGL 2 destekli güncel bir tarayıcı (Chrome, Edge, Firefox,
Safari). Harita, binalar, araçlar, dokular ve seslerin çoğu şu an açılışta
koddan üretiliyor; bu bir kural değil, gerektiğinde hazır model (GLB), doku
veya ses dosyaları da eklenebilir.

### GitHub Pages

Aynı dosya sitenin kökünde durduğu için Pages'te ek ayar gerekmez: deponun
Pages kaynağını **bu dal + `/ (root)`** olarak seçmen yeterli, adres açıldığında
oyun doğrudan başlar. Sayfa yüklenirken tek bir HTTP isteği yapılır (dosyanın
kendisi); harici script, CDN veya varlık dosyası yoktur.

> Kökteki `index.html` **üretilmiş** dosyadır — elle düzenleme, `npm run build`
> onu her seferinde yeniden yazar. Geliştirme şablonu `src/index.html`'dir.

### Geliştirmek için

Oyunu değiştirmek istersen kaynak, `src/` altında okunabilir modüller hâlinde
duruyor:

```bash
npm install
npm run dev        # canlı yenilemeli geliştirme sunucusu
npm run build      # kaynağı tekrar kökteki index.html içine paketler
npm run build:dist # isteyen olursa klasik çok dosyalı dist/ çıktısı
```

---

## Ortak çevrim içi dünya

Yayınlanan siteyi açan herkes `928417` numaralı ortak dünyaya otomatik
bağlanır. Oda kodu yazmak veya bir co-op düğmesine basmak gerekmez. İlk gelen
oyuncu geçici WebRTC aktarıcısı olur; bu oyuncu ayrılırsa bağlı oyuncular kısa
bir gecikmeden sonra yeniden buluşup yeni aktarıcıyı otomatik seçer.

Oyuna başlayan her sürücü, ana yol ağı üzerindeki rastgele bir şehir sokağında
doğar; başka bir oyuncunun üstüne doğmamak için yakın çevresi kontrol edilir.
Çevrim içi araçlar ve yayalar birbirinin içinden geçmez: temas iki istemcide
de konum düzeltmesi, hız kaybı ve araçlarda çarpışma darbesi oluşturur. Diğer
oyuncular adlarıyla tam ekran haritada, yönleriyle mini haritada görünür; mini
harita menzilinin dışındalarsa işaretleri doğru yönde çembere sabitlenir.

**Yıkım herkeste aynı.** Bir oyuncunun kırdığı her şey (bina duvarındaki
delikler, sökülen tuğlalar, devrilen direk, ağaç ve park etmiş arabalar) odadaki
herkesin ekranında da kırılır. Gönderilen tek şey kısa bir olaydır: ne kırıldı,
nerede durduğu, darbe noktası ve hızı. Her makine aynı darbeyi kendi şehrine
uygular. Tuğlaların "şansı" rastgele değil konumlarından türetildiği için delik
herkeste tuğlası tuğlasına aynı açılır; oyuncular farklı grafik profilinde olsa
bile. Uzaktaki bir oyuncunun çarpması sana yalnızca toz olarak yansır, yakınsa
sesi ve sarsıntısı mesafeyle azalarak duyulur. Odaya sonradan katılan oyuncuya
o ana kadar açılmış delikler de gönderilir: aktarıcı gördüğü her şeyi, diğerleri
kendi açtıklarını yollar. Tek başına sürerken açtığın delikler de buna dahildir.
Her olayın sahibi ve sıra numarası vardır, hiçbir olay iki kez uygulanmaz.

## Özel odalar (eski co-op altyapısı)

Duraklat ekranındaki **CO-OP** düğmesi, 6 haneli bir oda kodu ve varsan
adın. Aynı kodu giren herkes aynı Ankara'da buluşur; arkadaşının aracı
haritada ve yolda görünür.

**İkiniz de aynı kodu yazıp BAĞLAN diyorsunuz** — kimin oda kuracağına oyun
kendi karar veriyor, yanlış düğme diye bir şey yok. Kurulum yok, sunucu yok:
bağlantı kurulduktan sonra araçlar WebRTC veri kanalıyla doğrudan cihazdan
cihaza gider. Oyun verisi kimsenin sunucusundan geçmez.

Roller şöyle dağıtılıyor: iki taraf da odanın `-lobby` konusuna bir selam
bırakır, kısa bir dinleme penceresinden sonra **küçük id odayı alır**. Sonradan
gelen, oda sahibinin "buradayım" cevabını duyup id'sine bakmadan misafir olur.
Selam kaybolur da iki oda birden açılırsa taraflar birbirini duyduğu anda
büyük id çekilip misafir olarak geri girer. (Eskiden bunu düğmeyle seçmek
gerekiyordu; ikisi de aynı düğmeye basınca oda sessizce hiç kurulmuyordu.)

Tek bir yerde dışarıya ihtiyaç var: iki cihazın birbirini **bulması**. WebRTC
bağlanmadan önce iki tarafın adres bilgisini (SDP ve ICE adayları) takas
etmesi gerekir ve tarayıcı gelen bağlantı dinleyemediği için bu takasa bir
aracı şarttır. Aracı olarak `ntfy.sh` kullanılıyor — kayıt istemeyen, ücretsiz
bir bildirim servisi. 6 haneli kod orada yalnızca bir konu adı:
`anksur-483920-join`. Tanışma bitince o servisle işimiz kalmaz.

Tek nokta arıza olmasın diye her mesaj **iki aynaya** birden gönderilir
(`ntfy.sh` ve `ntfy.envs.net`) ve ikisi birden dinlenir; aynı mesaj id'siyle
tekilleştirilir. Servisin mesaj sınırını aşan oturum tanımları numaralı
parçalara bölünüp karşıda birleştirilir.

**Arkadaşın haritada.** Odaya giren herkes hem köşedeki küçük haritada hem de
tam ekran haritada görünür: aracının renginde bir işaret ve adı. Küçük haritanın
dışında kalanlar kaybolmaz, hangi yöndeyse çemberin o kenarına sivri uçlu bir
işaretle tutturulur — "nerede bu?" sorusunun cevabı haritaya bakmanın sebebidir.

**Olmuyorsa ne olduğunu söyler.** Bağlanamamanın iki ayrı sebebi var ve
ikisinin çaresi ayrı. 7 saniye içinde aracıya tek bir mesaj bile geçmediyse
ekran *"buluşma servisine ulaşılamıyor"* der ve elle bağlanma bölümünü kendisi
açar. Mesajlar gidiyor ama 32 saniyede kimse gelmediyse *"arkadaşına
ulaşılamadı"* der. Sessizce dönen bir tekerlek yok.

**Aracı engellenirse.** Okul ve iş ağları böyle servisleri kapatabiliyor. O
zaman co-op ekranındaki *Elle bağlan* bölümünden kendi kodunu üretip
(yaklaşık 900 karakter, WhatsApp'a rahat sığar) karşı tarafa yollayabilir,
onun kodunu yapıştırıp bağlanabilirsin. Burada aday toplama bitene kadar
beklenir, çünkü tek seferlik metnin içinde her adresin bulunması gerekir.

Bilinen sınır: yalnızca STUN var, TURN yok. İki taraf da katı simetrik NAT
arkasındaysa doğrudan bağlantı kurulamaz — TURN sunucusu hesap ve para
istediği için "bağımlılık yok" kuralını bozmamak adına konmadı.

### Araçlar neden zıplamıyor

Gelen her paketi geldiği anda uygulamak, aracın paketler arasında durup
sonra sıçraması demektir — ışınlanma hissi buradan gelir. Onun yerine uzak
oyuncular **140 ms geçmişte** çizilir: elde neredeyse her zaman ileride bir
paket daha olduğu için araç iki anlık görüntü arasında **süzülür**. Ara
değer düz bir doğru değil, iki uçtaki hızı teğet alan bir Hermite eğrisidir;
böylece viraja giren araç köşeyi kesip geri sıçramaz, virajı takip eder.
Paketin gecikmesi hâlinde son bilinen hızla en fazla 0,35 saniye tahmin
yürütülür, sonrası beklenir.

---

## Kontroller

| Tuş | İşlev |
| --- | --- |
| `W` / `↑` | Gaz |
| `S` / `↓` | Fren, dururken geri vites |
| `A` `D` / `←` `→` | Direksiyon |
| `Boşluk` | El freni (drift) |
| `C` | Kamera değiştir (takip, geniş, kaput, tampon, serbest, kuşbakışı) |
| `V` | Farlar |
| `H` | Klakson |
| `R` | Aracı yola geri al ve kaportayı onar (hurdaysa yenisini getir) |
| `E` | Araçtan in / bin |
| `T` | Saati 3 saat ilerlet |
| `N` | Haritada rastgele bir noktaya ışınlan |
| `M` | Haritayı aç / kapat |
| `G` | Garaja dön |
| `X` | Sesi aç/kapat |
| `F` | Tam ekran |
| `Esc` / `P` | Duraklat |

Fare ile sürükleyerek çevrede dönebilir, tekerlekle uzaklaşıp
yakınlaşabilirsin. Oyun kolu (gamepad) da desteklenir. Küçük haritanın üstünde
tekerlek çevirerek yakınlaştırma, üstüne tıklayarak büyük haritayı açma
yapılır.

### Telefon ve tablet

Oyun dokunmatik cihazlarda tam olarak oynanabilir; kumanda ekrana kendiliğinden
gelir:

- **Sol yarı** — direksiyon. Parmağını basılı tutup sağa sola kaydır; direksiyon
  ne kadar kaydırdığına göre kademeli döner (sadece sağ/sol düğmesi değil).
- **Sağ alt** — GAZ ve FREN pedalları.
- **Sağ üst** — el freni, klakson, kamera, harita ve duraklat düğmeleri.

Yatay tutuş önerilir; oyun başlarken tam ekrana geçmeyi ve ekranı yatay
kilitlemeyi dener. Telefonlar **Orta**, bilgisayarlar **Yüksek** grafik
profiliyle açılır. Profili Ayarlar → Görüntü → **Grafik profili** satırından
değiştirebilir ya da adresin sonuna `?kalite=dusuk`, `?kalite=orta`,
`?kalite=yuksek`, `?kalite=cokyuksek` veya `?kalite=ultra` ekleyebilirsin.

### Harita ve hedef işaretleme

`M` tuşu, küçük harita üzerine tıklama ya da mobildeki 🗺 düğmesi tüm ilçeyi
gösteren haritayı açar. Harita açıkken oyun duraklar.

- **Sürükle** kaydırır, **tekerlek / çift parmak** yakınlaştırır
- **Haritaya dokun** → oraya bir hedef işareti koyar
- İşaret koyduğunda küçük haritada bayrak, ekranda ise hedefe olan **yön oku ve
  uzaklık** belirir; hedefe vardığında kendiliğinden silinir
- **HEDEFİ SİL** ve **ARACIMA GİT** düğmeleri üst şeritte

---

## Haritada ne var

Harita 9.2 × 9.2 km'lik bir alan. Ankara'nın gerçek yerleşimi yaklaşık 3,5'te
bire sıkıştırılmıştır: ilçeler doğru yönde ve doğru sırada, ama aralarındaki
mesafe bir oyunda sürülebilecek kadar. Kuzeyde Keçiören'in vadisi, ortada Ulus
ve kale tepesi, güneyde Kızılay ve Çankaya sırtı, batıda ova boyunca Etimesgut
ve Sincan, doğuda Elmadağ'ın etekleri.

**Ana arterler** — Atatürk Bulvarı (Keçiören'den Çankaya'ya inen omurga),
İstanbul Yolu (Batıkent–Etimesgut–Sincan), Eskişehir Yolu (Söğütözü–ODTÜ–
Çayyolu), Samsun Yolu (Mamak), Esenboğa Yolu, Konya Yolu, Anıtkabir ve Cebeci
caddeleri, şehri saran Çevre Yolu, ve kuzeyde Keçiören'in kendi caddeleri
(Fatih, Kızlarpınarı, Gazino, Sanatoryum, Estergon, Kalaba…). Yerleşim
alanlarının içini ara sokak ızgaraları doldurur; aradaki tepeler boştur.

**İlçeler** — Keçiören, Altındağ/Ulus, Çankaya, Kızılay, Cebeci, Dikmen,
Bahçelievler, Balgat, Söğütözü, Yenimahalle, Ostim, Batıkent, Etimesgut,
Sincan, ODTÜ/Bilkent/Çayyolu, Mamak, Pursaklar, Esenboğa ve Gölbaşı.

**Metro** — beş hat, elli istasyon, viyadük üzerinde: **M4** Keçiören–Kızılay,
**M1** Kızılay–Batıkent, **M3** Batıkent–Sincan, **M2** Kızılay–Çayyolu ve
**Ankaray** AŞTİ–Dikimevi. Trenler istasyondan kalkar, hat hızına çıkar, bir
sonraki perona tam yerinde frenler, bekler ve yeniden hareket eder; hattın
ucunda yön değiştirir. Hatlar haritada kendi renkleriyle çizilidir.

**Yapılar**

- **Estergon Kalesi** — doğudaki tepede, köşe kuleleri, konik kırmızı çatıları
  ve Türk bayrağıyla
- **Keçiören Teleferiği** — kaleden vadinin karşısına uzanan, kabinleri sürekli
  gidip gelen hat
- **Etlik Şehir Hastanesi** — üç bloklu külliye, giriş saçağı ve çatı pisti
- **Keçiören Belediyesi**, **Atapark Camii** (kubbe + iki minare),
  **Aktepe Stadyumu**, **Keçiören Botanik Parkı** (gölet, sera, kameriye),
  **Keçiören Metro İstasyonu**, **Neşet Ertaş Sanat Merkezi**,
  **Kalaba Pazar Yeri**, **Keçiören AVM**
- **Anıtkabir**, **Ankara Kalesi**, **Kocatepe Camii**, **TBMM**, **Atakule**,
  **Gençlik Parkı**, **AŞTİ**, **Ankara Hipodromu**, **19 Mayıs Stadyumu**,
  **ODTÜ** ve **Bilkent** kampüsleri, **Armada AVM**, **Esenboğa Havalimanı**,
  **Mogan Gölü**, **Ostim Sanayi**

**Mahalleler** — Aşağı ve Yukarı Eğlence, Etlik, Subayevleri, Kalaba, Aktepe,
Kuşcağız, Estergon, Sanatoryum, Güçlükaya, Esertepe, Yayla, İncirli, Ovacık,
Şenlik, Pınarbaşı, Hasköy, Basınevleri, Gümüşdere, Yükseltepe. Hangisinde
olduğun ekranın üstünde yazar.

---

## Araçlar

| Araç | Sınıf | Karakteri |
| --- | --- | --- |
| Şehir Hatchback | Şehir içi | Küçük, çevik, dar sokaklar için |
| Klasik Sedan | Nostalji | Arkadan itiş, kolay savrulur |
| Keçiören Taksi | Ticari | Tepe lambalı sarı taksi |
| Kırmızı Spor | Performans | 0-100 ≈ 3 sn, 280 km/s |
| Dağ SUV | Arazi | Yüksek, ağır, toprakta da tutunur |
| Kamyonet | Ticari | Açık kasa, arkası hafif |
| Dolmuş Minibüs | Toplu taşıma | Yüksek ve ağır |
| Polis Aracı | Resmî | Güçlü motor, tepe lambaları |
| Elektrikli Sedan | Elektrikli | Sessiz, anında tork |
| Belediye Otobüsü | Toplu taşıma | 10,5 metre, yavaş ama durdurulamaz |
| Canavar Kamyonet | Canavar | 92 cm tekerler, her yerden geçer |
| Dehşet Motorlu Kamyon | Canavar | 12 ton, 210 kW, önüne geleni siler |

Tablo garajdaki **45 aracın** ilk onunu ve iki canavarı gösteriyor; kalanlar
aile arabalarından hiper otomobillere ve elektriklilere uzanır (tam liste
`src/vehicles/catalog.js` ve `catalogExtra.js` içindedir).

Her aracın rengi, jantı, motoru ve turbosu garajda değiştirilebilir; araç
Estergon Kalesi'nin altında dönen kamerayla sergilenir.

---

## Sistemler

**Sürüş fiziği.** İki akslı bisiklet modeli: her aks kayma açısından (slip
angle) yanal kuvvet üretir. Araçlar bu yüzden hızlı girilen virajda dışa
kaçar, el freniyle arkadan savrulur ve düşük hızda park manevrası yapabilir
(kinematik moda yumuşak geçişle). Yokuşta yerçekimi, asfalt dışında düşük
tutuş, kaldırıma çıkarken tümsek, çarpışmada itki — hepsi modellenmiştir.

**Trafik.** 90'a kadar yapay zekâ aracı yol grafiği üzerinde dolaşır: sağdan
gider, kavşaklarda genelde düz devam eder, önündeki araca göre yavaşlar,
kırmızı ışıkta durur ve çarptığında itilir. Oyuncunun etrafında sürekli
doğar/silinir, böylece nerede olursan ol cadde dolu görünür.

**Yayalar ve ragdoll.** Şehirdeki insanlar kapsül değildir: yüzü modellenmiş
baş, gövde, pelvis, eklemli kollar, eller, bacaklar ve ayaklar tek bir instanced
iskelet sistemiyle çizilir. Yürürken eklemleri ayrı ayrı hareket eder. Bir araç
çarptığında beden parçalarına ayrılmaz; eklemler bağlı kalır, kalça balistik
harekete geçer ve bütün vücut çarpan aracın gerçek hızına göre dönerek savrulur.
Yere çarpınca sekme ve sürtünmeyle durur, bir süre sonra başka bir kaldırımda
yeniden dolaşıma katılır.

**Apartmanlar.** Uzaktaki bloklar, üzerine pencere ızgarası boyanmış kutulardır;
şehrin silueti bu şekilde ucuza çizilir. Etrafındaki bloklar ise gerçek 3B
modeldir ve boyalı cepheyle birebir hizalanır (3,4 m'lik her bölmede bir
pencere, 3 m'lik her katta bir sıra). Her pencerenin altında gölge düşüren
mermer bir denizlik, çevresinde sıva söve ve üstünde bir başlık vardır. Katları
binanın etrafını dolaşan kat silmeleri ayırır, köşelerde pilastırlar, çatı
kenarında bir korniş bulunur. Dükkânsız blokların sokak cephesinde kapı, saçak
ve iki basamaklı bir giriş vardır. Bazı pencerelere de klima ünitesi asılıdır.
Sokağa bakan cephede her katta beton döşemeli, dolu korkuluklu 3B balkonlar
vardır. Yakın ayrıntı tek bir `BatchedMesh` içinde durur: bütün mahalle tek çizim
çağrısıdır ama görüş alanı dışındaki bloklar yine tek tek ayıklanır. Uzaklaştığın
bloklar yuvalarını yaklaştığın bloklara bırakır. Her karede, kare süresinden en
fazla 1,6 ms ayrılarak en yakındakiler önce kurulur. Kurucu her blok için
önceden ayrılmış tek tip dizilere doğrudan yazar ve köşe başına hiç bellek
ayırmaz.

**Yıkım.** Şehirdeki hiçbir şey kendiliğinden yıkılmaz; kırılması için senin
çarpman gerekir ve her şeyin bir eşiği vardır: lamba direği 18 km/s, ağaç
25 km/s, park etmiş araba 29 km/s, bina duvarı 79 km/s. Eşiği geçince nesne
birleştirilmiş meshten silinir, yerini rijit gövde çözücüsüne bırakır ve
gerçekten devrilir, savrulur, yuvarlanır. Duvarlar bütün hâlinde yıkılmaz,
**tuğla tuğla** dağılır. Duvara çarptığında görünüşte hiçbir şey değişmez: o
bölge, Ankara apartmanlarının sıvasının altındaki gibi şaşırtmalı örülmüş kırmızı
tuğla sıralarıyla (≈42 × 21 cm, 24 cm kalınlık) sessizce yeniden kurulur. Her
tuğlanın dış yüzü, yerini aldığı cephe parçasını taşır: aynı doku, aynı
pencereler ve gece aynı ışıklar. Tuğlalar derzsiz ve cepheyle aynı hizada
dizildiği için bina dışarıdan apartman olarak kalır. Tuğlalar
binanın kendi parçasıdır: her tuğla, yerini aldığı cephe parçasının rengindedir,
içi de dışı da. Beyaz sıvadan kopan tuğla beyaz, pencere camından kopan
siyah, çerçeveden kopan çerçeve rengindedir. Renk, cephe dokusundan tuğla başına
alınan örneklerin parlaklıkça ortadakidir; ortalama değildir, bu yüzden cam ile
sıvanın sınırındaki tuğla gri değil, gerçekten orada olan iki renkten biri
çıkar. Kırık kenarlarda tuğlanın yan yüzleri aynı rengin biraz koyusudur, derzler
ve delikli tuğla gözleri bu renk üzerinde gölge olarak görünür. Tamponun ulaştığı tuğlalar pürüzlü bir kenarla yerinden
sökülür ve aracın hızıyla binanın içine fırlar.
ardından her sıra yeniden taşıyıcı arar — bir tuğla ya alttakinin üstünde durur
ya da komşuları onu en fazla bir tuğla boyu boşluğa taşıyabilir. Bu yüzden
deliğin üstü kendiliğinden kademeli bir kemer biçiminde çöker, kenarda kalan
tuğlalar da birkaç santim kayarak sıvada kılcal çatlaklar açar. Düşen her
parça, koptuğu yerin rengindedir. Parçalar kendi rijit gövde havuzlarında
yere çarpar ve devrilir. Aracın fırlattığı tuğlalar 2,5–6 saniye yerde kalır,
sonra 2–4 saniye içinde ekranda eriyerek yavaşça kaybolur. Duvarın üstünden
çöken tuğlaların yaklaşık yarısı daha düşerken erir; kalanlar delik önünde yığın
olarak kalır. Erime saydamlık yerine ekran uzayında sabit bir dither ile
yapılır, bu yüzden sıralama ya da derinlik sorunu çıkarmaz. O duvar parçasına asılı denizlik ve
söveler de modelden kaldırılır, yani boşlukta asılı kalmaz. 79 km/s'nin
altındaki darbeler duvarı delmez ama çarptığın yerden birkaç tuğla koparır
(32 km/s üstü). Araba genişliğindeki açıklıktan binanın içine girilir; deliğin
arkasına iç zemin çizilir, yüksek hızlı darbe daha geniş bir açıklık açar ve
aynı binanın başka duvarlarında da yeni delikler
açılabilir. Çarpma sesi
sertliğe göre değişir (teneke ezilmesi, cam, çeliğin çınlaması), moloz ve toz
saçılır.

**Aracının hasarı.** Kaportan da nasibini alır: çarptığın panel gerçekten içeri
göçer. Köşe noktası aracın kendi eksenine çevrilir, o noktanın çevresindeki
köşeler darbe yönünde bastırılır ve üstüne düşük frekanslı bir gürültü
eklenerek metal kırışır. Yer değiştirme yalnızca köşenin başlangıç konumuna
bağlıdır; bu yüzden dikiş yerlerinde üst üste duran ikizler hep birlikte hareket
eder ve gövde asla yırtılmaz (ölçüldü: en kötü dikiş açıklığı 1,2 × 10⁻⁷ m).
Göstergedeki **HASAR** çubuğu dolunca — üç şeritte 150 ile duvara, ya da birkaç
binadan geçerek — araç patlar: alev ve isin yanında metal kaporta, ağır şasi,
motor, yarı saydam camlar ve silindir biçiminde gerçekten yuvarlanan dört
tekerlek ayrı rijit gövdelere dönüşür. Çok sert vurulan trafik araçları da aynı
parçalanma sistemine girer.
`R` her an kaportayı düzeltir. Patlamayı istemiyorsan **Ayarlar → Oyun →
Araç hurdaya çıksın** kapatılır: kaporta yine yamulur ama araç asla hurdaya
çıkmaz.

**Gece / gündüz.** Saat sürekli akar. Güneşin açısına göre gökyüzü, sis,
gölgeler, yıldızlar ve ay değişir; hava kararınca apartman pencereleri yanar,
sokak lambaları asfalta ışık havuzu düşürür, araçlar farlarını yakar.

**Arazi ve yol kotu.** Yollar araziyi izleyen, yumuşatılmış bir profili takip
eder ve doğal zeminden en fazla birkaç metre ayrılabilir; kavşaklara küçük bir
doğrusal düzeltmeyle bağlanır. Kalan dolgular yol kenarına inen şevlerle
desteklenir, böylece hiçbir yerde yol havada asılı kalmaz.

**Metro.** Beş hat kendi viyadüğü üzerinde kurulur: kirişler, ayaklar, raylar,
ada peronlar, saçaklar ve merdiven kuleleri. Ayaklar asfaltın üstüne düşmesin
diye her biri yoldan uzağa kaydırılır; kaydıracak yer yoksa o açıklık boş
geçilir. Trenler bir zaman çizelgesiyle işler ve oyuncudan uzaktakiler çizim
dışı bırakılır.

**Dünya akışı.** Ankara 90 km²; hepsini tek seferde örgülemek dakikalar
sürerdi. Uzak manzara tek ve kaba bir arazi meshiyle karşılanır, oyuncunun
çevresindeki ayrıntılı arazi ise 620 m'lik karelere bölünüp araba yaklaştıkça
kare başına birkaç milisaniyelik bütçeyle örülür ve bir daha atılmaz. 150
km/h'te bile arabanın altında örülmemiş zemin kalmaz.

**Diğer.** Lastik izleri ve duman, sentezlenmiş motor sesi (elektrikli araçta
uğultu), hıza ve pedala bağlı **fren sesi** (yavaşlarken gıcırtıya döner),
fren/geri/sinyal lambaları, yayalar, park etmiş araçlar, otobüs
durakları, elektrik telleri, çatılarda su depoları ve çanak antenler,
dönen trafik ışıkları, analog gösterge paneli ve dönebilen küçük harita.

---

## Kod düzeni

```
index.html               ← oynanan tek dosya (üretilmiş; Pages de bunu sunar)
scripts/build-single.mjs   her şeyi o tek dosyaya gömen paketleyici
src/
├── index.html           geliştirme şablonu (tek dosyanın iskeleti)
├── main.js              oyun döngüsü, durumlar, gece/gündüz sürücüsü
├── quality.js           masaüstü / telefon kalite kademesi
├── textures.js          canvas ile üretilen tüm dokular
├── effects.js           lastik izi, duman ve alev havuzları
├── audio.js             WebAudio ile sentezlenen motor/lastik/klakson/patlama
├── input.js             klavye + gamepad + dokunmatik
├── cameraRig.js         6 kamera modu
├── util/math.js         yardımcı matematik, deterministik rastgelelik
├── world/
│   ├── mapData.js       caddeler, mahalleler, yapılar — haritanın kaynağı
│   ├── heightfield.js   Keçiören tepelerinin yükseklik fonksiyonu
│   ├── network.js       yol grafiği: kesişimler, kenarlar, kotlar, ışıklar
│   ├── ground.js        arazi ağı ve zemin yüksekliği sorguları
│   ├── terrainChunks.js oyuncunun çevresinde örülen ayrıntılı arazi
│   ├── roads.js         asfalt, kaldırım, bordür, yol çizgileri
│   ├── ramps.js         yol dolgularını araziye bağlayan şevler
│   ├── buildings.js     apartmanlar, dükkânlar, 3B balkonlar, çatı detayları, duvar hücreleri
│   ├── props.js         ağaçlar, lambalar, ışıklar, park hâlindeki araçlar
│   ├── pedestrianCrowd.js eklemli instanced yayalar ve ragdoll fiziği
│   ├── landmarks.js     Estergon, hastane, cami, stadyum, teleferik…
│   ├── metro.js         viyadükler, peronlar, tarifeyle işleyen trenler
│   ├── colliders.js     statik çarpışma ızgarası, delikler ve kabuklar
│   ├── breakables.js    kırılan direk, ağaç, araba ve duvarlar
│   ├── masonry.js       çarpılan duvarları sıvalı tuğla olarak örüp yıkan katman
│   ├── apartmentDetail.js yakın blokların 3B modeli (söve, denizlik, silme, giriş)
│   ├── rigid.js         enkaz için rijit gövde çözücüsü
│   ├── tiles.js         şehri karelere bölen çizim/eleme katmanı
│   ├── reflections.js   araç yansımaları için ortam sondası
│   ├── route.js         hedefe yol tarifi
│   └── skyEnv.js        gökyüzü, güneş, gece
├── vehicles/
│   ├── catalog.js       araç listesi ve sürüş değerleri
│   ├── catalogExtra.js  ek araçlar (canavar kamyonet, dehşet motorlu kamyon…)
│   ├── tuning.js        modifiye: renk, jant, motor, turbo
│   ├── carModel.js      prosedürel araç gövdeleri
│   ├── vehicle.js       sürüş fiziği
│   ├── damage.js        gövde yamulması ve aracın parçalanması
│   ├── traffic.js       yapay zekâ trafiği
│   ├── onFoot.js        araçtan inip yürüme, metroya binme
│   └── person.js        yaya modeli ve yürüyüş animasyonu
├── net/
│   ├── coop.js          oda kurma/katılma ve oyuncu senkronu
│   ├── rtc.js           WebRTC veri kanalı, yıldız topolojisi
│   └── signal.js        ntfy üzerinden SDP/ICE takası
└── ui/
    ├── hud.js           gösterge paneli
    ├── mapPlan.js       bir kez çizilen sokak planı
    ├── minimap.js       köşedeki küçük harita
    ├── mapview.js       tam ekran harita ve hedef işareti
    ├── settings.js      video ve ses ayarları
    └── menu.js          garaj
```

Harita rastgele değil ama **deterministik**: her açılışta aynı şehir kurulur.
Yeni bir cadde eklemek için `src/world/mapData.js` içindeki `ROADS` dizisine
bir satır yazmak yeterli — kesişimler, kotlar, kaldırımlar, binalar, trafik ve
küçük harita otomatik olarak güncellenir.

---

## Performans notları

Masaüstünde, şehrin ortasında, sahne karede ~1,16 milyon üçgen ve ~333 çizim
çağrısı üretir (ölçüldü; aynı yer daha önce 2,21 milyon üçgen ve 521 çağrıydı).
Geometriler malzeme başına birleştirilir; ağaçlar, lambalar ve trafik
`InstancedMesh` ile çizilir. Oyuncunun aracı yaklaşık 22.000 üçgenlik yoğun bir
ağ kullanır, trafik araçları ise ayrı bir düşük detay seviyesiyle üretilir.

Kareyi asıl ucuzlatan dört şey, hepsi ölçüme bakılarak seçildi:

- **Katman başına çizim uzaklığı.** Her katman aynı ufka kadar çizilmez. Çatı
  klimaları tek başına karede 385 bin üçgendi — altındaki cephelerden fazla —
  çünkü iki kilometre ötede bir buçuk piksel kaplayan su deposu tam detayla
  çiziliyordu. Siluet (cephe, çatı, asfalt, ağaç) tam ufku korur; direk, kaldırım,
  yol çizgisi, park etmiş araba ve çatı detayı çok daha yakında kesilir.
  Birbirine ait olanlar aynı uzaklığı paylaşır, yoksa direksiz lamba başı ya da
  gövdesiz ağaç tacı kalır.
- **Gölge haritasına mesafeyle giriş.** Güneşin gölge kutusu aracın çevresinde
  bir kare; sınırlarına ulaşamayacak hiçbir parça oraya ikinci kez çizilmez.
  Gölge pası 252 bin üçgenden 90 bine indi.
- **İki kademeli arazi.** Aracın çevresindeki 3×3 kare sekiz metre çözünürlükte
  örülür, ötesi on altı metrede — arazi 450 binden 134 bin üçgene iner. Uzak
  ağ 28 cm aşağı çekilir, yoksa köşe kesen yamaç asfaltın içinden çıkar.
- **Üç kademeli trafik.** Bir trafik arabasının 3.688 üçgeninin %47'si
  tekerlekti; arkadaki araçlar artık 72 üçgenlik tekerlek kullanıyor. 95
  metreye kadar her şey ve gölge, 210 metreye kadar gövde ile tampon, ötesinde
  yalnız gövde. Yakın ve uzak takım ayrı `InstancedMesh`'ler: bir örnek yığını
  ya tamamen gölge atar ya hiç atmaz, ikiye bölmenin sebebi bu.
- **Kadraj dışı da ağaçtan çıkar.** Herhangi bir anda şehrin yarısı arkanda.
  three onları zaten çizmiyordu — çizim öncesi kadraj testi yapar — ama ne
  olduklarını anlamak için her karede hepsini ziyaret etmesi gerekiyordu. Test
  artık burada yapılıyor ve kalmayan ağaçtan çıkarılıyor, yani hiç ziyaret
  edilmiyorlar. Ağaçtaki mesh 418'den ~342'ye iner. İki şey kameraya
  bakılmaksızın kalır: güneşin gölge kutusundaki her şey (arkandaki bina
  gölgesini önündeki yola düşürür) ve 150 metre yakındaki her şey (kamera bir
  karede kadrajın affettiğinden hızlı dönebilir). Sekiz yönde denendi: kadraj
  elemesi açık ve kapalı kareler **piksel piksel aynı** ve çizim çağrısı sayısı
  birebir eşit — yani ekranda görünen hiçbir şey elenmiyor.
- **Görünmeyen parça sahne ağacından çıkar.** `visible = false` bir meshin
  çizilmesini durdurur ama *düşünülmesini* durdurmaz: three her karede bütün
  ağacı dolaşıp dünya matrislerini günceller ve kadraja gireni ayıklar. Şehir
  oraya 4.418 mesh koyuyordu ve 3.681'i gizliydi. Ölçüldü: sahneyi 16×16'lık
  bir tampona çizmek — yani doldurulacak neredeyse hiç piksel olmadan — 5,2
  ms'lik karenin 4,3 ms'sini alıyordu. **Ayarları kısmanın kare hızını neredeyse
  hiç değiştirmemesinin sebebi buydu**: hepsi sorunun olmadığı yeri hedefliyordu.
  Menzil dışındaki parça artık ağaçtan çıkarılıyor; ağaçta olmayan nesnenin
  maliyeti tam olarak sıfır. Ağaçtaki mesh 4.418'den 568'e indi.
- **Katman başına parça boyu.** Bir parça hem bir çizim çağrısı hem de eleme
  birimi, dolayısıyla doğru boy katmanın ne kadar geometri taşıdığına bağlı.
  Asfalt çağrı başına 767 üçgendi — boşa harcanan bir çağrı. Kare CPU'ya
  bağlı olduğu ortaya çıkınca üçgeni çizim çağrısına takas etmek açık ara
  doğru oldu: cephe, asfalt, şev, çatı, kaldırım, dükkân ve metro iki kat
  büyük parçalara geçti. Üçgen %7 arttı, kare 4,23 ms'den 3,25 ms'ye indi.
- **Kapaksız ağaç gövdesi.** Alt kapak toprağın içinde, üst kapak tacın
  içindeydi: gövdenin 24 üçgeninin 12'si, üç bin ağaç çarpı.

FPS göstergesi açıkken köşede karenin nereye gittiği de yazar:
`60 fps · oyun 1,1 ms · çizim 3,2 ms · 304 çağrı`. "Çizim" GPU'nun işini değil,
sahneyi dolaşıp çizim komutlarını göndermenin CPU maliyetini gösterir — çünkü
bu oyunda darboğaz oydu ve grafik ayarlarının asla kıpırdatamadığı sayı da odur.

Gölge pası 252 bin üçgen ve 49 çağrıdan 56 bin üçgen ve 16 çağrıya indi.
Sürerken kare başına CPU 3,23 ms'den 2,64 ms'ye, yeni araziye girerken en kötü
kare 90,6 ms'den 30,1 ms'ye indi: bir kare artık bölünmez bir iş değil, önce
ucuz kaba ağ konur, ince ağ birkaç kare sonra sırasını bulur.

### Kare hızını sen belirle

Buraya kadarki her şey kareyi belli bir miktar ucuzlatıp yettiğini umuyor.
**Kare hızı hedefi** ayarı bunun yerine bir hıza nişan alıp orada tutuyor:
makine yetişemezse sahne daha küçük bir tampona çizilip ekrana ölçekleniyor,
yer kalınca tampon geri büyüyor. Alt sınır %60 — altında yumuşaklık,
kazanılan kareden pahalı. Varsayılan 60 fps; kapatırsan çözünürlük senin
seçtiğin orana sabitlenir.

Değişim küçük ve seyrek: yarım saniyede bir, yirmide bir adımlarla ve hedefin
%12'lik bandı dışına çıkılmadıkça hiç. Tamponu yeniden boyutlamak bir karelik
iş, ve inip çıkan bir çözünürlük sabit duran hafif yumuşak bir görüntüden daha
rahatsız edici.

Ayarların altındaki **PERFORMANS** düğmesi tek dokunuşta hepsini birden
ayarlar: çözünürlük %75, gölgeler düşük, yansıma yalnız gökyüzü, görüş mesafesi
normal, parçacıklar az, kenar yumuşatma kapalı. Çözünürlüğün %75'e inmesi tek
başına doldurulan piksel sayısını 1,78 kat azaltıyor; kenar yumuşatmanın
kapanması yeni açılışta geçerli olur (çoklu örnekleme bağlam kurulurken
seçiliyor, sonradan değiştirilemiyor).

**İçinden geçilen çimler.** Uzaktaki tepeleri çizen kaba zemin (60–110 m'lik
üçgenler) yolları bilmiyor ve her zaman çiziliyordu. Yol bir tepeyi yararak
geçtiği yerde bu zemin asfaltın üstüne çıkıyordu. Ölçüldü: yol noktalarının
%16'sında, en kötü yerde 2,84 m. Arabayla içinden geçilen çim duvarlar
bunlardı. Artık ayrıntılı zeminin döşendiği her kare bu kaba zeminden kesilip
çıkarılıyor; aradaki fark gölgelendiricide (shader) kare kare yapılıyor. Ölçümde
ayrıntılı zemin olan karelerde yolun üstünde çim kalmadı. Binalar da eğimli
arazide yamacın içine gömülüyordu: köşelerin dörtte birinde çim zemin kata
ya da dükkân camına çıkıyordu (en kötü 3,85 m) ve delinen binanın içinde
çimenli bir şev vardı. Artık her bina arsası kendi tabanı hizasında düzleniyor
ve 5 m içinde yumuşakça yamaca bağlanıyor. Yol ve kaldırım buna dokunmuyor. Bu
oran %27'den %2,3'e indi; kalanlar bina köşesinin başka bir sokağın
kaldırımına taştığı yerler, yani orada çim değil gerçek kaldırım var.

**Hata taraması (29 Ekim).** Kaynak kod ESLint'ten geçirildi; kullanılmayan
import ve ölü kod temizlendi. Oyun, her profilde sürüş, yaya, garaj, harita,
yarış, tüm ayarlar, yıkım, hurdaya çıkma, gece ve çevrim içi olaylar üzerinden
otomatik olarak koşturuldu; her adımdan sonra araç, kamera ve enkaz değerleri
NaN için denetlendi. Bulunan ve düzeltilenler:
- Enkaz fiziği her parçanın sekiz köşesinde zemini, değen her köşede de normali
  ayrı ayrı soruyordu: taze bir delikte kare başına yaklaşık 6.000 zemin
  sorgusu. Havadaki parça artık tek sorguyla eleniyor, küçük parçalarda zemin
  merkezdeki tek bir düzlemle temsil ediliyor; sorgu 424'e, süre dörtte bire
  indi. Durulan hiçbir tuğla zemine gömülmüyor (ölçüldü).
- `normalAt` her çağrıda yeni bir vektör ayırıyordu; artık doldurulacak vektör
  verilebiliyor.
- Çevrim içi gelen yıkım olayları doğrulanmıyordu: bozuk bir olay enkaza NaN
  sokuyor ya da tuğlaları milyonlarca metre fırlatıyordu. Artık tür, sayılar ve
  mesafe denetleniyor, hız sınırlanıyor; geçersiz konumda parça doğmuyor.

**Ara sıra kararan dünya.** iPad'de bazen yakındaki her şey simsiyah
oluyordu, gökyüzü ise normaldi. Sebep gökyüzündeki güneş diskiydi: yaklaşık
760.000 parlaklıkla çiziliyor, yansıma küpünün yarım hassasiyetli dokusu ise en
fazla 65.504 tutabiliyor. Küpün bir pikseli diske denk gelince sonsuz kaydediliyor,
bulanıklaştırma adımı bunu bütün haritaya NaN olarak yayıyor ve aydınlatılan her
yüzey siyaha dönüyor. Disk yarım derece, küp pikseli bir buçuk derece olduğu için
bu yalnızca güneşin bazı konumlarında oluyordu (ölçüldü: dört yönden birinde 2
sonsuz piksel, sahne parlaklığı 79'dan 40,7'ye düşüyor). Artık küp çekilirken
güneş diski gizleniyor; güneş ışığını zaten yönlü ışık veriyor. Ortam haritası
da yalnızca ilk seferde değil, 20 saniyede bir yeniden sınanıyor. Bozuk çıkarsa
hemen kaldırılıp yeniden çekiliyor, üç kez bozuk çıkarsa yansımalar kapatılıyor.

**Yansıma sondası.** Araç boyasının yansıttığı ortam haritası altı sahne
çizimiyle alınıyor. Eskiden araba altı metre gittiğinde yenileniyordu: 60
km/s'te on saniyede 28 yakalama, yani saniyede 17 fazladan sahne çizimi — hepsi
64 pikselliğe indirilip bulanıklaştırılan bir küp için. Eşik 22 metreye çıktı,
on saniyede 28 yakalama 7'ye indi (ölçüldü) ve görüntüde fark yok.

**Grafik profilleri.** Beş profil var: **Düşük, Orta, Yüksek, Çok yüksek,
Ultra**. Her profil, oyunun kuracağı dünyanın tam tanımıdır:

| | Düşük | Orta | Yüksek | Çok yüksek | Ultra |
|---|---|---|---|---|---|
| Bina | 3 000 | 4 200 | 10 000 | 12 000 | 14 000 |
| Ağaç | 1 800 | 3 200 | 8 000 | 9 000 | 12 000 |
| Trafik aracı | 26 | 40 | 80 | 92 | 120 |
| 3B apartman ayrıntısı | yok | 110 m | 190 m | 270 m | 360 m |
| Balkonlar | yok | var | var | var | var |
| Gölge haritası | 1024 | 1024 | 2048 | 2048 | 4096 |
| Tuğla (duvarda / uçuşan) | 3 500 / 90 | 7 000 / 150 | 18 000 / 360 | 26 000 / 460 | 40 000 / 700 |
| Piksel oranı | 1 | 1,15 | 1,5 | 1,75 | 2 |

Profil seçildiği anda çözünürlük ölçeği, gölge, yansıma, görüş ve sis mesafesi,
parçacıklar ve yüz ayıklama değişir. Şehrin boyutu, yakın ayrıntı, gölge haritası
ve tuğla sayısı yeniden yüklemede uygulanır. Ayarlarda beliren **YENİDEN YÜKLE**
düğmesi bunu tek dokunuşla yapar. Bina ve ağaç yoğunluğu ayarları artık
profilin şehrini gerçekten ölçekliyor; önceden kaydediliyordu ama hiçbir şey
okumuyordu.

**Optimizasyon.** Rijit gövde çözücüsü artık köşe ve temas başına vektör ya da
matris ayırmıyor. Yüzlerce tuğla yere otururken saniyede on binlerce nesne
çöpe gidiyordu. Hareket eden gövde yoksa enkaz matrisleri de her karede
yeniden yüklenmiyor. Cephe hücrelerini gizleyen kod, aynı karede gizlenen
birden fazla hücrenin güncelleme aralıklarını birbirinin üstüne yazıyordu;
artık hepsi tek yüklemede gidiyor.

Bütün profiller tek yerde: `src/quality.js`.

## Görüntü kalitesi: bloom ve keskin yansımalar

Ayarlar → Görüntü altında iki yeni seçenek var:

- **Işık taşması (bloom):** farların, sokak lambalarının ve güneş parlamalarının
  etrafa taşan ışığı. Eşik gün ışığına göre değişir: gündüz yalnızca güneş ve
  yanan lambalar, gece sokak lambaları da parlar. Düşük ve Orta profillerde
  kapalı, Yüksek'te hafif, Çok yüksek ve Ultra'da güçlü.
- **Yansımalar → Keskin:** çevre küpü 64 yerine 256 piksel çözünürlükte ve daha
  sık yakalanır; araç boyasında binalar net görünür. Çok yüksek ve Ultra
  profillerinde varsayılan, Düşük'te yansıma kapalıdır.
