# Keçiören: Tam Gaz

Gerçek Keçiören'de geçen **açık dünya festival yarış oyunu**. Sokaklar, mahalle
sınırları, binaların yeri ve biçimi, tepeler: hepsi gerçek harita verisinden,
**1:1 ölçekte**. Haritaya sokağının adını yaz, evinin önüne ışınlan, oradan sür.

Tarayıcıda çalışır; kurulum, eklenti ya da sunucu istemez.

## Oynamak için: tek dosya

**[`index.html`](index.html)** dosyasını indir, çift tıkla, oyna. Motor, harita,
kod, yazı tipleri ve arayüz bu 2,9 MB'lık dosyanın içindedir. WebGL 2 destekli
güncel bir Chrome, Edge, Firefox ya da Safari yeter. Telefonda da oynanır.

Tek başına sürmek için internet gerekmez. Bağlantı varsa oyun, diğer oyuncuları
bulmak için dışarıdaki bir buluşma servisine bağlanır (bkz. *Ortak çevrim içi
dünya*).

GitHub Pages'te yayınlamak için Pages kaynağını **bu dal + `/ (root)`** seç.

> Kökteki `index.html` üretilmiş dosyadır, elle düzenleme. `npm run build` onu
> yeniden yazar. Şablonu `src/index.html`'dir.

## Harita

| | |
| --- | --- |
| Alan | 10,4 × 10,4 km, Keçiören ilçesi ve çevresi |
| Mahalle | 92 (sınırlarıyla) |
| Adı bilinen sokak ve cadde | 2.870 |
| Bina | 47.923, hepsi gerçek köşeleriyle |
| Kapı numarası | 8.000 |
| Yükseklik | 40 m aralıklı gerçek arazi |

- **Sokağını bul.** Menüden *SOKAĞINI BUL* ya da oyunda `M`. Sokak, mahalle ya da
  yer adı yaz; kapı numarası haritada varsa onu da ekle. Çıkan karttan
  *IŞINLAN*, *ROTA ÇİZ* ya da *EVİM YAP*. Evini seçersen oyun oradan başlar.
- **Tabelalar gerçek.** Köşelerdeki mavi tabelalarda ve ekranın altında
  bulunduğun sokağın ve mahallenin adı yazar.
- M4 metrosu (istasyondan istasyona binilir), teleferik, Estergon Kalesi ve
  ilçenin bilinen yerleri haritadadır.

### Binalar ne kadar birebir?

| | Nereden geliyor |
| --- | --- |
| Yeri, yönü, taban biçimi | Harita. Girintisi, köşesi, çıkmasıyla; dikdörtgene yuvarlanmaz. OpenStreetMap'te eksik olan 12 bin kadar bina Microsoft'un taban haritasından eklendi |
| Çatının cinsi ve rengi | Uydu görüntüsü (10 m çözünürlük): kiremit mi düz mü, hangi tonda |
| Kat sayısı | 624 binada haritada yazılı, 67 binada sokak fotoğrafından sayıldı. Kalanı açık yükseklik verileri ve kış gölgelerinden **tahmin** |
| Hangi cephe sokağa bakıyor | Adresi kayıtlı 7.500 kadar binada adresindeki sokak, diğerlerinde en yakın sokak |
| Duvar rengi, ikinci renk, balkon, dükkân | **118 binada gerçek**: açık sokak fotoğraflarından ([KartaView](https://kartaview.org)) tek tek okundu. Diğerlerinde **tahmin**: renkler ve oranlar fotoğraflardaki binalardan alınır, ama o binanın kendi rengi değildir |
| Asfaltın tonu | Aynı fotoğraflardan |

Kat tahmini, kat sayısı bilinen 760 binada (her bölge kendi verisi görülmeden)
sınandı: 3-4 katlı binaların %90'ı en fazla bir kat şaşıyor. Fotoğraftan sayılan
69 binada (ikisi belirsiz diye oyunda kullanılmadı) tahminin %48'i tam, %84'ü en
fazla bir kat farkla tutuyordu. Bina yükseldikçe
hata büyüyor; 15 kat ve üstünde ortalama 5 kat. Atatürk Cumhuriyet Kulesi'nin
yeri, taban çapı ve 197 metresi gerçektir, tepesinin ayrıntıları temsilîdir.

Açık sokak fotoğrafları ilçenin yalnız ana yollarında var; görünen binalar
hepsinin %2'sini geçmiyor. Duvar rengini ve balkonu uydudan okumak mümkün
olmadığı için gerisi ancak fotoğrafla birebir olur. Bunun yolu oyunun içinde:

**Kendi binanı birebir yap.** Haritada evinin üstüne dokun (ya da adresini
yaz), *BİNAYI DÜZENLE*'ye bas.

- **Cepheye fotoğraf koy.** Duvarı seç, telefonunla çektiğin fotoğrafı aç, dört
  köşesini işaretle, *DUVARA AS*. Oyun fotoğrafı düzeltip duvara gerçek
  boyutunda asar, binanın kalanını da fotoğraftaki sıva rengine boyar. Fotoğraf
  yalnız bu tarayıcıda saklanır, hiçbir yere gönderilmez.
- **Elle ayarla.** Kat, cephe tipi, duvar rengi, ikinci renk ve deseni, çatı,
  dükkân, balkonun yeri ve camlı olup olmadığı.

Değişiklik şehirde hemen görünür; *Sıfırla* geri alır. Ortak dünyada yalnız sen
görürsün.

OpenStreetMap'te eksik olan sokak adı ya da kapı numarası oyunda da eksiktir.
Kapı numarası bulunamazsa haritada evinin üstüne dokunman yeter.

## Oynanış

- **9 yarış**, beş rakiple: 2,2 km'lik *İlk Gaz*'dan ilçenin dört köşesini
  dolaşan 19,8 km'lik *Büyük Keçiören Turu*'na. Seviye atladıkça açılırlar.
- **15 radar, 7 hız bölgesi, 8 drift bölgesi, 9 atlama** ve mahallelere
  saklanmış **47 keçi panosu**.
- Drift, kıl payı geçiş, uçuş ve hız **zincir puan** getirir; çarparsan zincir
  gider. Puan seviyeye, para garaja.
- Keşfettiğin her sokak sayılır.
- Yarışta ağır kaza yaparsan son kapıdan devam edersin.
- *Ayarlar → Oyun → Her şey açık* bütün araçları ve yarışları açar.

## Araçlar

**45 araç**: dolmuş, taksi ve belediye otobüsünden hot-hatch, kas arabası,
V12, prototip ve canavar kamyona. Gövdeler
özgün tasarımdır; yalnızca Tesla Model S ve Togg T10X gerçek adını taşır, onların
gövdesi de temsilîdir. Her araç bir stil sayfasından kod ile preslenir; üç ayrıntı düzeyi vardır (oyuncu
aracı ortalama 90 bin, trafikteki hâli 4 bin üçgen). Kokpitte direksiyon
döner, göstergeler yanar. Garajda boya, jant, cam, rüzgârlık, süspansiyon ve
performans parçaları değişir.

### Çarpışmalar

Çarpınca hiçbir şey parçalara ayrılıp saçılmaz; sac bükülür, araçlar itilir.

- **Arabalar:** İki araç da hıza ve ağırlığa göre, vurulduğu yerden ezilir:
  kaput katlanır, kapı göçer, aks kayar, far söner. Çarpılan araba itilir,
  savrulur, gerekirse devrilir ve önündekine çarpar. Hafif dokunduğun araç
  birkaç saniye sonra yoluna devam eder. Hurdaya çıkan araba da bütün kalır.
- **Ağaçlar:** Hızın yetmezse sallanır, yaprak döker ve biraz eğri kalır;
  yeterse köküyle devrilir ya da arkasındaki binaya yaslanır.
- **Direkler ve ışıklar:** Dibinden kopar, arabanın üstünden dönerek düşer.
  Durak katlanır, çöp kutusu yuvarlanır.
- **Duvarlar:** Araba ezilir, duvardan birkaç tuğla dökülür. İçinden geçmek
  için yaklaşık 80 km/s gerekir; o zaman duvar tuğla tuğla açılır.

## Kontroller

| Tuş | İşlev |
| --- | --- |
| `W` `S` / `↑` `↓` | Gaz, fren ve geri |
| `A` `D` / `←` `→` | Direksiyon |
| `Boşluk` | El freni |
| `E` | Yarışa gir, araçtan in, bin, metroya bin |
| `R` | Yola dön ve onar; yarışta son kapıya dön |
| `C` | Kamera: takip, geniş, kokpit, kaput, tampon, serbest, kuşbakışı |
| `M` | Harita ve sokak arama |
| `Y` | Yarış listesi |
| `G` | Garaj |
| `B` / `H` | Radyo / korna |
| `V` / `T` | Farlar / saati 3 saat ilerlet |
| `N` | Rastgele bir yere ışınlan |
| `O` / `F` / `X` | Ayarlar / tam ekran / ses |
| `Esc` / `P` | Duraklat |

Oyun kolu desteklenir. Telefonda solda direksiyon, sağda gaz ve fren, üstünde
diğer düğmeler çıkar.

## Performans

Şehir parça parça yüklenir; uzaktaki bina, ağaç ve araçlar sade hâlleriyle
çizilir, aynı türden nesneler tek çağrıda gider. Oyun kare hızını izler ve
gerekirse çözünürlüğü kendisi düşürür. *Ayarlar → Video* altında Düşük'ten
Ultra'ya beş profil vardır; telefonda hafif bir profille başlar.

Üç farklı noktada ölçülen kare içeriği:

| Profil | Çizim çağrısı | Üçgen |
| --- | --- | --- |
| Düşük | 225–312 | 0,4–0,5 milyon |
| Telefon (varsayılan) | 284–403 | 0,6–0,76 milyon |
| Yüksek | 431–505 | 1,3–1,4 milyon |
| Ultra | 578–707 | 2,0–2,3 milyon |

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
herkesin ekranında da olur. Gönderilen tek şey kısa bir olaydır: neye çarpıldı,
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
adın. Aynı kodu giren herkes aynı Keçiören'de buluşur; arkadaşının aracı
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

## Geliştirmek için

```bash
npm install
npm run dev        # canlı yenilemeli geliştirme sunucusu
npm run build      # kaynağı kökteki index.html içine paketler
```

| Klasör | İçinde |
| --- | --- |
| `src/world/` | harita verisi, yollar, binalar, arazi, ağaçlar, gökyüzü |
| `src/vehicles/` | sürüş fiziği, araç modelleri (`styles.js`, `build/`), trafik, hasar |
| `src/game/` | yarışlar, rakipler, etkinlikler, puan ve seviye |
| `src/ui/` | menü, garaj, harita, arama, ayarlar |
| `src/net/` | ortak dünya ve özel odalar |
| `src/post.js` | parlama, güneş huzmesi, hız bulanıklığı, renk |

`src/world/realData.js` üretilmiş dosyadır, iki adımda yazılır:

```bash
# çatı rengi, kat sayısı, eksik binalar
python3 -I scripts/measure-buildings.py <veri> <osm> <dem.npy> binalar.json
# yollar, mahalleler, binalar: hepsi tek dosyaya
python3 -I scripts/build-world.py <osm> <dem.npy> binalar.json src/world/realData.js
```

Ham verilerin ne olduğu ve gereken Python paketleri iki betiğin başında yazar.

## Kaynaklar ve lisanslar

- Harita verisi **© OpenStreetMap katkıcıları**,
  [ODbL](https://www.openstreetmap.org/copyright). `src/world/realData.js` bu
  veriden türetilmiştir ve aynı lisansa tabidir.
- OpenStreetMap'te eksik binaların tabanı: Microsoft Building Footprints,
  [Overture Maps](https://overturemaps.org) üzerinden, ODbL.
- Kat tahmininde kullanılan yükseklikler: 3D-GloBFP ve GHS-BUILT-H
  (Avrupa Komisyonu, JRC), ikisi de CC BY 4.0.
- Çatı renkleri ve gölgeler: değiştirilmiş Copernicus Sentinel verisi içerir.
- Cephe renkleri, balkonlar ve fotoğraftan sayılan katlar: **© KartaView
  katkıcıları**, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Bu fotoğraflardan okunan `src/world/facadeData.js` aynı lisansa tabidir.
- Yükseklik: Terrarium karoları (SRTM ve diğer açık kaynaklar).
- Yazı tipleri: Barlow ve Barlow Condensed, SIL Open Font License
  (`src/fonts/OFL.txt`).
- 3B motor: [three.js](https://threejs.org), MIT.

Bu oyun bağımsız bir çalışmadır; başka bir oyunun, markanın ya da kurumun ürünü
değildir.
